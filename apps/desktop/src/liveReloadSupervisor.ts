// FILE: liveReloadSupervisor.ts
// Purpose: Self-managed supervisor for Live Reload child processes (Vite HMR and
//          server tsdown --watch) inside packaged Synara.app. Handles Vite identity
//          verification + free-port fallback, decoupled async Vite cold-start upgrade,
//          piped stdout/stderr ring-buffer logs with build-state parsing, split Tier
//          1/2a/2b status, async APFS snapshot staging, git HEAD + bun.lock drift
//          detection, startup orphan cleanup, and idle/battery watch hibernation.
// Layer: Desktop main-process lifecycle manager
// Exports: createLiveReloadSupervisor, LiveReloadSupervisor,
//          LIVE_RELOAD_SERVER_WATCH_ARGS, resolveGitHeadPath, parseWatcherOutputLine

import * as ChildProcess from "node:child_process";
import * as FS from "node:fs";
import * as Path from "node:path";
import type { Readable } from "node:stream";
import type {
  DesktopLiveReloadLogEntry,
  DesktopLiveReloadMode,
  DesktopLiveReloadServerTierStatus,
  DesktopLiveReloadState,
  DesktopLiveReloadWarning,
  DesktopLiveReloadWebMode,
  DesktopLiveReloadWebTierStatus,
} from "@synara/contracts";
import {
  LIVE_CURRENT_LINK,
  LIVE_HOT_SWAP_DIR,
  LIVE_MANIFEST_FILENAME,
  LIVE_SERVER_SUBDIR,
  LIVE_WEB_SUBDIR,
  parseLiveWebBuildManifest,
  resolveLiveRoot,
  resolveLiveServerRoot,
  resolveLiveWebManifestPath,
  resolveLiveWebRoot,
  type LiveWebBuildManifest,
} from "@synara/shared/liveHotSwap";
import {
  MIGRATION_RUNTIME_SOURCE_RELATIVE_PATH,
  migrationRuntimeSourceDigest,
} from "@synara/shared/migrationRecovery";

import { resolveValidLiveWebDirSync } from "./desktopStaticProtocol";
import {
  DEFAULT_LIVE_RELOAD_HIBERNATION_MINUTES,
  DEFAULT_LIVE_RELOAD_WATCH_MODE,
  DEFAULT_LIVE_RELOAD_WEB_MODE,
  DEFAULT_LIVE_RELOAD_WEB_URL,
  DEV_PROMPTS_RELATIVE_DIR,
  findAvailableLoopbackPort,
  listDevPromptOverrides,
  probeSynaraViteServer,
  resolveBunExecutable,
  validateSynaraRepoLayout,
  type LiveReloadConfig,
  type SynaraViteProbeResult,
} from "./liveReloadConfig";
import {
  computeServerDistFingerprint,
  computeServerDistFingerprintAsync,
  isServerDistSnapshotDir,
  LIVE_RELOAD_SERVER_SNAPSHOT_PREFIX,
  LIVE_RELOAD_SERVER_STAGE_PREFIX,
  pruneServerDistSnapshots,
  pruneServerDistSnapshotsAsync,
  stageServerDistSnapshot,
  stageServerDistSnapshotAsync,
  type StagedServerSnapshot,
} from "./liveReloadServerSnapshots";

export {
  LIVE_RELOAD_SERVER_SNAPSHOT_PREFIX,
  LIVE_RELOAD_SERVER_STAGE_PREFIX,
  type StagedServerSnapshot,
};

export const LIVE_RELOAD_SERVER_WATCH_ARGS = ["run", "--cwd", "apps/server", "watch"] as const;

const DEFAULT_STARTUP_TIMEOUT_MS = 2_500;
const DEFAULT_COLD_START_TIMEOUT_MS = 30_000;
const DEFAULT_POLL_INTERVAL_MS = 150;
const DEFAULT_DIST_SETTLE_DEBOUNCE_MS = 350;
const DEFAULT_MAX_RESTARTS = 5;
const DEFAULT_RESTART_WINDOW_MS = 60_000;
const DEFAULT_BASE_BACKOFF_MS = 500;
const DEFAULT_MAX_BACKOFF_MS = 8_000;
const DEFAULT_HEALTHY_RESET_MS = 30_000;
const DEFAULT_KILL_ESCALATION_MS = 2_000;
const DEFAULT_MAX_LOG_ENTRIES = 150;
const DEFAULT_HIBERNATION_CHECK_INTERVAL_MS = 30_000;
const ANSI_ESCAPE_PATTERN = new RegExp(`${String.fromCharCode(0x1b)}\\[[0-9;]*[A-Za-z]`, "gu");

export interface SupervisedChildLike {
  readonly pid?: number | undefined;
  readonly exitCode: number | null;
  readonly signalCode: NodeJS.Signals | null;
  readonly stdout?: Readable | null | undefined;
  readonly stderr?: Readable | null | undefined;
  kill(signal?: NodeJS.Signals | number): boolean;
  on(event: "exit", listener: (code: number | null, signal: NodeJS.Signals | null) => void): this;
  on(event: "error", listener: (error: Error) => void): this;
}

export type SpawnSupervisedChild = (
  command: string,
  args: readonly string[],
  options: {
    readonly cwd: string;
    readonly env: NodeJS.ProcessEnv;
    readonly detached: boolean;
  },
) => SupervisedChildLike;

interface ManagedProcessSlot {
  readonly name: "vite" | "serverWatcher";
  child: SupervisedChildLike | null;
  restartTimer: ReturnType<typeof setTimeout> | null;
  healthyTimer: ReturnType<typeof setTimeout> | null;
  crashTimestamps: number[];
  stopping: boolean;
}

export interface LiveReloadApplyResult {
  readonly connectedUrl: string | null;
  readonly pendingViteUpgrade: boolean;
  readonly state: DesktopLiveReloadState;
}

export interface LiveReloadServerActivityInput {
  readonly activeTurnCount: number;
  readonly backgroundTaskCount: number;
  readonly autoReloadEligibleAt: string | null;
}

export interface LiveReloadSupervisor {
  readonly getState: () => DesktopLiveReloadState;
  readonly applyConfig: (config: LiveReloadConfig | null) => Promise<LiveReloadApplyResult>;
  readonly setMode: (mode: DesktopLiveReloadMode, lastError?: string | null) => void;
  readonly setWebTierFallback: (reason: string) => void;
  readonly setServerFallback: (
    reason: string | null,
    options?: { readonly isMigrationMismatch?: boolean },
  ) => void;
  readonly setServerActivity: (activity: LiveReloadServerActivityInput) => void;
  readonly recordServedStaticWebBuild: (buildId: string | null) => void;
  readonly markStaticWebBuildLoaded: (buildId?: string | null) => void;
  readonly refreshStaticWebManifest: () => DesktopLiveReloadState;
  readonly resolveStagedServerEntry: (sourceEntry: string) => string;
  readonly pinActiveServerEntry: (entryPath: string | null) => void;
  readonly getStagedServerSnapshot: () => StagedServerSnapshot | null;
  readonly clearLogs: () => DesktopLiveReloadState;
  readonly refreshPromptOverrides: () => DesktopLiveReloadState;
  readonly recordActivity: () => void;
  readonly setPowerState: (input: {
    readonly onBattery?: boolean;
    readonly suspended?: boolean;
  }) => void;
  readonly hibernateWatchers: (reason?: string) => DesktopLiveReloadState;
  readonly wakeWatchers: () => Promise<LiveReloadApplyResult>;
  readonly stopAll: () => void;
  readonly dispose: () => void;
}

export interface LiveReloadSupervisorOptions {
  readonly initialConfig: LiveReloadConfig | null;
  readonly expectedMigrationDigest?: string | null;
  readonly onStateChange?: (state: DesktopLiveReloadState) => void;
  readonly onLog?: (message: string) => void;
  readonly onWatcherLog?: (entry: DesktopLiveReloadLogEntry) => void;
  readonly onViteReady?: (url: string) => void;
  readonly onStaticWebBuildChanged?: (manifest: LiveWebBuildManifest) => void;
  readonly onNewServerSnapshot?: (
    snapshot: StagedServerSnapshot,
    activeSnapshotDir: string | null,
  ) => void;
  readonly onGitHeadChanged?: (input: { readonly migrationCompatible: boolean | null }) => void;
  readonly probeUrl?: (url: string, options?: { readonly timeoutMs?: number }) => Promise<boolean>;
  readonly probeViteServer?: (
    url: string,
    options?: { readonly timeoutMs?: number },
  ) => Promise<SynaraViteProbeResult>;
  readonly findAvailablePort?: () => Promise<number>;
  readonly spawnChild?: SpawnSupervisedChild;
  readonly resolveBun?: () => string;
  readonly env?: () => NodeJS.ProcessEnv;
  readonly platform?: NodeJS.Platform;
  readonly startupTimeoutMs?: number;
  readonly coldStartTimeoutMs?: number;
  readonly pollIntervalMs?: number;
  readonly distSettleDebounceMs?: number;
  readonly watchDir?: (
    dirPath: string,
    listener: (eventType?: string, filename?: string | null) => void,
  ) => { readonly close: () => void } | null;
  readonly maxRestarts?: number;
  readonly restartWindowMs?: number;
  readonly baseBackoffMs?: number;
  readonly maxBackoffMs?: number;
  readonly healthyResetMs?: number;
  readonly maxLogEntries?: number;
  readonly hibernationCheckIntervalMs?: number;
  readonly now?: () => number;
}

export type ParsedWatcherOutputEvent =
  | { readonly kind: "server-building" }
  | { readonly kind: "server-ready" }
  | { readonly kind: "server-error"; readonly message: string }
  | { readonly kind: "vite-ready" }
  | { readonly kind: "vite-error"; readonly message: string }
  | null;

export function stripAnsi(raw: string): string {
  return raw.replace(ANSI_ESCAPE_PATTERN, "");
}

export function parseWatcherOutputLine(
  source: "vite" | "server",
  stream: "stdout" | "stderr",
  rawLine: string,
): ParsedWatcherOutputEvent {
  const line = stripAnsi(rawLine).trim();
  if (!line) return null;

  if (source === "server") {
    if (
      /\b(?:build failed|rollup error|rolldown error|syntaxerror|error ts\d+)\b/iu.test(line) ||
      /^(?:error|✖|✗)\b/iu.test(line) ||
      (stream === "stderr" &&
        /\b(?:error|failed)\b/iu.test(line) &&
        !/\bwarn(?:ing)?\b/iu.test(line))
    ) {
      return { kind: "server-error", message: line };
    }
    if (/\b(?:rebuilding|change detected|building\b|watching for changes)\b/iu.test(line)) {
      if (/\bwatching for changes\b/iu.test(line)) {
        return { kind: "server-ready" };
      }
      return { kind: "server-building" };
    }
    if (/\b(?:build complete|build succeeded|built in|✔|✓)\b/iu.test(line)) {
      return { kind: "server-ready" };
    }
    return null;
  }

  // source === "vite"
  if (
    /\b(?:eaddrinuse|failed to resolve|pre-transform error|internal server error|syntaxerror)\b/iu.test(
      line,
    ) ||
    (stream === "stderr" && /\berror\b/iu.test(line) && !/\bwarn(?:ing)?\b/iu.test(line))
  ) {
    return { kind: "vite-error", message: line };
  }
  if (/\b(?:ready in|local:\s*http:\/\/)/iu.test(line)) {
    return { kind: "vite-ready" };
  }
  return null;
}

/**
 * Resolves the active git `HEAD` file path for both normal repositories
 * (`<repo>/.git/HEAD`) and linked git worktrees (where `.git` is a file
 * containing `gitdir: <path>`).
 */
export function resolveGitHeadPath(repoRoot: string): string | null {
  const dotGit = Path.join(repoRoot, ".git");
  try {
    const stats = FS.statSync(dotGit);
    if (stats.isDirectory()) {
      const headPath = Path.join(dotGit, "HEAD");
      return FS.existsSync(headPath) ? headPath : null;
    }
    if (stats.isFile()) {
      const content = FS.readFileSync(dotGit, "utf8");
      const match = /^gitdir:\s*(.+)$/imu.exec(content);
      if (!match?.[1]) return null;
      const gitDir = Path.resolve(repoRoot, match[1].trim());
      const headPath = Path.join(gitDir, "HEAD");
      return FS.existsSync(headPath) ? headPath : null;
    }
  } catch {
    return null;
  }
  return null;
}

function readFileStatSignature(filePath: string): string | null {
  try {
    const stats = FS.statSync(filePath);
    if (!stats.isFile()) return null;
    return `${stats.size}:${Math.trunc(stats.mtimeMs)}`;
  } catch {
    return null;
  }
}

function defaultSpawnChild(
  command: string,
  args: readonly string[],
  options: {
    readonly cwd: string;
    readonly env: NodeJS.ProcessEnv;
    readonly detached: boolean;
  },
): SupervisedChildLike {
  return ChildProcess.spawn(command, args, {
    cwd: options.cwd,
    env: options.env,
    detached: options.detached,
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function parsePortFromUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    return parsed.port || "5733";
  } catch {
    return "5733";
  }
}

function replaceUrlPort(rawUrl: string, port: number): string {
  try {
    const parsed = new URL(rawUrl);
    parsed.port = String(port);
    return parsed.origin;
  } catch {
    return `http://localhost:${port}`;
  }
}

function createSlot(name: "vite" | "serverWatcher"): ManagedProcessSlot {
  return {
    name,
    child: null,
    restartTimer: null,
    healthyTimer: null,
    crashTimestamps: [],
    stopping: false,
  };
}

function clearSlotTimers(slot: ManagedProcessSlot): void {
  if (slot.restartTimer !== null) {
    clearTimeout(slot.restartTimer);
    slot.restartTimer = null;
  }
  if (slot.healthyTimer !== null) {
    clearTimeout(slot.healthyTimer);
    slot.healthyTimer = null;
  }
}

function terminateChildTree(
  child: SupervisedChildLike,
  platform: NodeJS.Platform,
  signal: NodeJS.Signals,
): void {
  if (child.exitCode !== null || child.signalCode !== null) {
    return;
  }
  if (platform !== "win32" && typeof child.pid === "number" && child.pid > 0) {
    try {
      process.kill(-child.pid, signal);
      return;
    } catch {
      // Fall through to direct child.kill if process group already exited.
    }
  }
  try {
    child.kill(signal);
  } catch {
    // Already exited.
  }
}

function stopSlot(slot: ManagedProcessSlot, platform: NodeJS.Platform): void {
  slot.stopping = true;
  clearSlotTimers(slot);
  const child = slot.child;
  slot.child = null;
  if (!child) {
    return;
  }
  terminateChildTree(child, platform, "SIGTERM");
  const escalation = setTimeout(() => {
    terminateChildTree(child, platform, "SIGKILL");
  }, DEFAULT_KILL_ESCALATION_MS);
  escalation.unref();
}

function defaultWatchDir(
  dirPath: string,
  listener: (eventType?: string, filename?: string | null) => void,
): { readonly close: () => void } | null {
  try {
    if (!FS.existsSync(dirPath)) return null;
    const watcher = FS.watch(dirPath, (eventType, filename) => {
      listener(eventType, typeof filename === "string" ? filename : null);
    });
    watcher.on("error", () => undefined);
    return watcher;
  } catch {
    return null;
  }
}

function computeEffectiveError(
  enabled: boolean,
  lastError: string | null,
  serverFallbackReason: string | null,
): string | null {
  if (!enabled || serverFallbackReason === null) {
    return lastError;
  }
  if (lastError && lastError !== serverFallbackReason) {
    return `${lastError} ${serverFallbackReason}`;
  }
  return serverFallbackReason;
}

function isServerReloadPending(input: {
  readonly enabled: boolean;
  readonly watchMode: "web-and-server" | "web-only";
  readonly serverFallbackReason: string | null;
  readonly latestSnapshotDir: string | null;
  readonly activeSnapshotDir: string | null;
}): boolean {
  if (!input.enabled || input.watchMode === "web-only" || input.serverFallbackReason !== null) {
    return false;
  }
  if (!input.latestSnapshotDir || !input.activeSnapshotDir) {
    return false;
  }
  return Path.resolve(input.latestSnapshotDir) !== Path.resolve(input.activeSnapshotDir);
}

function resolveUnreachableFallbackReason(
  config: LiveReloadConfig,
  configuredUrl: string,
  probeResult: SynaraViteProbeResult,
): string {
  if (!config.repoRoot) {
    return "Repository path is not configured; using bundled UI.";
  }
  if (probeResult === "foreign") {
    return `Port in ${configuredUrl} is occupied by a non-Synara server; using bundled UI.`;
  }
  return `Synara Vite dev server not reachable at ${configuredUrl}; using bundled UI.`;
}

function resolveSupervisorTimers(options: LiveReloadSupervisorOptions) {
  const startupTimeoutMs = options.startupTimeoutMs ?? DEFAULT_STARTUP_TIMEOUT_MS;
  const coldStartTimeoutMs =
    options.coldStartTimeoutMs ??
    (options.startupTimeoutMs !== undefined
      ? Math.max(options.startupTimeoutMs, DEFAULT_COLD_START_TIMEOUT_MS)
      : DEFAULT_COLD_START_TIMEOUT_MS);
  return {
    startupTimeoutMs,
    coldStartTimeoutMs,
    pollIntervalMs: options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS,
    distSettleDebounceMs: options.distSettleDebounceMs ?? DEFAULT_DIST_SETTLE_DEBOUNCE_MS,
    maxRestarts: options.maxRestarts ?? DEFAULT_MAX_RESTARTS,
    restartWindowMs: options.restartWindowMs ?? DEFAULT_RESTART_WINDOW_MS,
    baseBackoffMs: options.baseBackoffMs ?? DEFAULT_BASE_BACKOFF_MS,
    maxBackoffMs: options.maxBackoffMs ?? DEFAULT_MAX_BACKOFF_MS,
    healthyResetMs: options.healthyResetMs ?? DEFAULT_HEALTHY_RESET_MS,
    maxLogEntries: options.maxLogEntries ?? DEFAULT_MAX_LOG_ENTRIES,
    hibernationCheckIntervalMs:
      options.hibernationCheckIntervalMs ?? DEFAULT_HIBERNATION_CHECK_INTERVAL_MS,
  };
}

function resolveSupervisorOptions(options: LiveReloadSupervisorOptions) {
  const probeViteServer: (
    url: string,
    opts?: { readonly timeoutMs?: number },
  ) => Promise<SynaraViteProbeResult> =
    options.probeViteServer ??
    (options.probeUrl
      ? async (url, opts) => ((await options.probeUrl!(url, opts)) ? "synara" : "unreachable")
      : probeSynaraViteServer);
  return {
    ...resolveSupervisorTimers(options),
    probeViteServer,
    findAvailablePort: options.findAvailablePort ?? (() => findAvailableLoopbackPort()),
    spawnChild: options.spawnChild ?? defaultSpawnChild,
    resolveBun: options.resolveBun ?? resolveBunExecutable,
    readEnv: options.env ?? (() => process.env),
    platform: options.platform ?? process.platform,
    watchDir: options.watchDir ?? defaultWatchDir,
    now: options.now ?? Date.now,
    log: options.onLog ?? (() => undefined),
  };
}

export function createLiveReloadSupervisor(
  options: LiveReloadSupervisorOptions,
): LiveReloadSupervisor {
  const {
    probeViteServer,
    findAvailablePort,
    spawnChild,
    resolveBun,
    readEnv,
    platform,
    startupTimeoutMs,
    coldStartTimeoutMs,
    pollIntervalMs,
    distSettleDebounceMs,
    watchDir,
    maxRestarts,
    restartWindowMs,
    baseBackoffMs,
    maxBackoffMs,
    healthyResetMs,
    maxLogEntries,
    hibernationCheckIntervalMs,
    now,
    log,
  } = resolveSupervisorOptions(options);

  let currentConfig: LiveReloadConfig | null = options.initialConfig;
  let mode: DesktopLiveReloadMode = currentConfig?.enabled ? "starting" : "off";
  let lastError: string | null = null;
  let serverFallbackReason: string | null = null;
  let serverFallbackIsMigrationMismatch = false;
  let disposed = false;
  let applyGeneration = 0;

  let effectiveWebDevUrl: string = currentConfig?.webDevUrl ?? DEFAULT_LIVE_RELOAD_WEB_URL;
  let portAutoPicked = false;
  let webTierStatus: DesktopLiveReloadWebTierStatus = currentConfig?.enabled ? "starting" : "off";
  let webLastError: string | null = null;
  let staticWebManifest: LiveWebBuildManifest | null = null;
  let lastServedStaticWebBuildId: string | null = null;
  let loadedStaticWebBuildId: string | null = null;
  let hasLoadedStaticWebPage = false;
  let staticWebWatcher: { readonly close: () => void } | null = null;
  let staticServerManifestWatcher: { readonly close: () => void } | null = null;

  // Server tier state
  let serverBuildState: "idle" | "watching" | "building" | "ready" | "error" = "idle";
  let serverLastBuildAt: string | null = null;
  let serverLastBuildError: string | null = null;
  let serverActivity: LiveReloadServerActivityInput = {
    activeTurnCount: 0,
    backgroundTaskCount: 0,
    autoReloadEligibleAt: null,
  };

  // Prompt overrides & warnings & logs
  let logEntrySequence = 0;
  let recentLogs: DesktopLiveReloadLogEntry[] = [];
  const warnings = new Map<DesktopLiveReloadWarning["code"], DesktopLiveReloadWarning>();
  let promptOverridesCache = listDevPromptOverrides(currentConfig?.repoRoot);

  // Hibernation & power state
  let hibernated = false;
  let lastActivityAtMs = now();
  let onBattery = false;
  let systemSuspended = false;
  let hibernationTimer: ReturnType<typeof setInterval> | null = null;

  // Snapshot & FS watch state
  let snapshotGeneration = 0;
  let latestSnapshot: StagedServerSnapshot | null = null;
  let activeSnapshotDir: string | null = null;
  let watchedDistDir: string | null = null;
  let distWatcher: { readonly close: () => void } | null = null;
  let distSettleTimer: ReturnType<typeof setTimeout> | null = null;
  let stagingInFlight = false;
  let stagingQueued = false;
  const managedSnapshotParents = new Set<string>();

  // Git HEAD & bun.lock watchers
  let gitHeadWatcher: { readonly close: () => void } | null = null;
  let lockfileWatcher: { readonly close: () => void } | null = null;
  let watchedRepoMetaRoot: string | null = null;
  let baselineLockfileSig: string | null = null;
  let lastGitHeadContent: string | null = null;

  const viteSlot = createSlot("vite");
  const serverWatcherSlot = createSlot("serverWatcher");

  const appendLog = (
    source: DesktopLiveReloadLogEntry["source"],
    stream: DesktopLiveReloadLogEntry["stream"],
    rawLine: string,
  ): void => {
    const cleaned = stripAnsi(rawLine).trimEnd();
    if (!cleaned.trim()) return;
    const entry: DesktopLiveReloadLogEntry = {
      id: (logEntrySequence += 1),
      timestamp: new Date(now()).toISOString(),
      source,
      stream,
      line: cleaned,
    };
    recentLogs = [...recentLogs.slice(-(maxLogEntries - 1)), entry];
    options.onWatcherLog?.(entry);
  };

  const setWarning = (code: DesktopLiveReloadWarning["code"], message: string | null): void => {
    if (message === null) {
      warnings.delete(code);
      return;
    }
    warnings.set(code, {
      code,
      message,
      detectedAt: new Date(now()).toISOString(),
    });
  };

  const computeServerTierStatus = (): DesktopLiveReloadServerTierStatus => {
    const enabled = currentConfig?.enabled ?? false;
    const watchMode = currentConfig?.watchMode ?? DEFAULT_LIVE_RELOAD_WATCH_MODE;
    if (!enabled || watchMode === "web-only") {
      return "off";
    }
    if (hibernated) {
      return "hibernated";
    }
    if (serverFallbackReason !== null) {
      return "fallback";
    }
    if (serverBuildState === "building") {
      return "building";
    }
    if (serverBuildState === "error") {
      return "error";
    }
    const pendingReload =
      latestSnapshot !== null &&
      activeSnapshotDir !== null &&
      Path.resolve(latestSnapshot.dir) !== Path.resolve(activeSnapshotDir);
    if (pendingReload) {
      return "pending-reload";
    }
    if (serverBuildState === "ready" || latestSnapshot !== null) {
      return "ready";
    }
    if (serverWatcherSlot.child !== null || watchedDistDir !== null) {
      return "watching";
    }
    return "off";
  };

  const resolveWebTierUrlSnapshot = (
    enabled: boolean,
    repoRoot: string | null,
    effectiveWebMode: DesktopLiveReloadWebMode,
  ): string | null => {
    if (!enabled) return null;
    if (effectiveWebMode !== "static-hot-swap") return effectiveWebDevUrl;
    return staticWebManifest && repoRoot ? resolveLiveWebRoot(repoRoot) : null;
  };

  const buildWebTierSnapshot = (
    enabled: boolean,
    repoRoot: string | null,
    effectiveWebMode: DesktopLiveReloadWebMode,
  ): DesktopLiveReloadState["tiers"]["web"] => {
    const isStatic = effectiveWebMode === "static-hot-swap";
    const status = !enabled ? "off" : hibernated ? "hibernated" : webTierStatus;
    const pendingReload =
      enabled &&
      isStatic &&
      hasLoadedStaticWebPage &&
      staticWebManifest !== null &&
      staticWebManifest.buildId !== loadedStaticWebBuildId;
    return {
      status,
      url: resolveWebTierUrlSnapshot(enabled, repoRoot, effectiveWebMode),
      managed: viteSlot.child !== null,
      portAutoPicked,
      lastError: webLastError,
      mode: effectiveWebMode,
      staticBuildId: isStatic ? (staticWebManifest?.buildId ?? null) : null,
      staticBuiltAt: isStatic ? (staticWebManifest?.builtAt ?? null) : null,
      staticGitSha: isStatic ? (staticWebManifest?.gitSha ?? null) : null,
      loadedBuildId: isStatic ? loadedStaticWebBuildId : null,
      pendingReload,
    };
  };

  const buildTiersSnapshot = (
    enabled: boolean,
    repoRoot: string | null,
    effectiveWebMode: DesktopLiveReloadWebMode,
    pendingReload: boolean,
  ): DesktopLiveReloadState["tiers"] => ({
    web: buildWebTierSnapshot(enabled, repoRoot, effectiveWebMode),
    prompts: {
      status: enabled && repoRoot ? "active" : "off",
      dirPath: enabled && repoRoot ? Path.join(repoRoot, DEV_PROMPTS_RELATIVE_DIR) : null,
      activeOverrides: enabled ? promptOverridesCache : [],
    },
    server: {
      status: computeServerTierStatus(),
      managed: serverWatcherSlot.child !== null,
      activeSnapshotDir,
      latestSnapshotDir: latestSnapshot?.dir ?? null,
      pendingReload,
      autoReloadEligibleAt: pendingReload ? serverActivity.autoReloadEligibleAt : null,
      activeTurnCount: serverActivity.activeTurnCount,
      backgroundTaskCount: serverActivity.backgroundTaskCount,
      lastBuildAt: serverLastBuildAt,
      lastError: serverFallbackReason ?? serverLastBuildError,
    },
  });

  const readConfigDefaults = () => ({
    enabled: currentConfig?.enabled ?? false,
    autoStart: currentConfig?.autoStart ?? false,
    repoRoot: currentConfig?.repoRoot ?? null,
    configuredWebDevUrl: currentConfig?.webDevUrl ?? DEFAULT_LIVE_RELOAD_WEB_URL,
    serverEntry: currentConfig?.serverEntry ?? null,
    webMode: currentConfig?.webMode ?? DEFAULT_LIVE_RELOAD_WEB_MODE,
    watchMode: currentConfig?.watchMode ?? DEFAULT_LIVE_RELOAD_WATCH_MODE,
    hibernationMinutes:
      currentConfig?.hibernationMinutes ?? DEFAULT_LIVE_RELOAD_HIBERNATION_MINUTES,
  });

  const snapshot = (): DesktopLiveReloadState => {
    const cfg = readConfigDefaults();
    const pendingReload = isServerReloadPending({
      enabled: cfg.enabled,
      watchMode: cfg.watchMode,
      serverFallbackReason,
      latestSnapshotDir: latestSnapshot?.dir ?? null,
      activeSnapshotDir,
    });
    return {
      ...cfg,
      webDevUrl: effectiveWebDevUrl,
      hibernated,
      mode: cfg.enabled && serverFallbackReason !== null ? "fallback" : mode,
      viteManaged: viteSlot.child !== null,
      serverWatcherManaged: serverWatcherSlot.child !== null,
      lastError: computeEffectiveError(cfg.enabled, lastError, serverFallbackReason),
      tiers: buildTiersSnapshot(cfg.enabled, cfg.repoRoot, cfg.webMode, pendingReload),
      warnings: Array.from(warnings.values()),
      recentLogs,
    };
  };

  const emitState = (): void => {
    options.onStateChange?.(snapshot());
  };

  const updateStatus = (nextMode: DesktopLiveReloadMode, nextError: string | null = null): void => {
    mode = nextMode;
    lastError = nextError;
    if (nextMode === "off") {
      webTierStatus = "off";
      webLastError = null;
    } else if (nextMode === "active") {
      webTierStatus = "active";
      webLastError = null;
    } else if (nextMode === "starting") {
      webTierStatus = "starting";
      webLastError = null;
    } else if (nextMode === "fallback") {
      webTierStatus = "fallback";
      webLastError = nextError;
    }
    emitState();
  };

  const clearDistWatch = (): void => {
    if (distSettleTimer !== null) {
      clearTimeout(distSettleTimer);
      distSettleTimer = null;
    }
    distWatcher?.close();
    distWatcher = null;
    watchedDistDir = null;
  };

  const clearRepoMetaWatchers = (): void => {
    gitHeadWatcher?.close();
    gitHeadWatcher = null;
    lockfileWatcher?.close();
    lockfileWatcher = null;
    watchedRepoMetaRoot = null;
  };

  const clearStaticWatchers = (): void => {
    staticWebWatcher?.close();
    staticWebWatcher = null;
    staticServerManifestWatcher?.close();
    staticServerManifestWatcher = null;
  };

  const clearHibernationTimer = (): void => {
    if (hibernationTimer !== null) {
      clearInterval(hibernationTimer);
      hibernationTimer = null;
    }
  };

  const buildKeepDirs = (keepAllActiveAndLatest: boolean): Set<string> => {
    const keepDirs = new Set<string>();
    if (keepAllActiveAndLatest) {
      if (activeSnapshotDir) keepDirs.add(activeSnapshotDir);
      if (latestSnapshot) keepDirs.add(latestSnapshot.dir);
    }
    return keepDirs;
  };

  const pruneManagedSnapshotsSync = (keepAllActiveAndLatest: boolean): void => {
    const keepDirs = buildKeepDirs(keepAllActiveAndLatest);
    for (const parentDir of managedSnapshotParents) {
      pruneServerDistSnapshots({ parentDir, keepDirs });
    }
  };

  const pruneManagedSnapshotsAsync = async (keepAllActiveAndLatest: boolean): Promise<void> => {
    const keepDirs = buildKeepDirs(keepAllActiveAndLatest);
    await Promise.all(
      Array.from(managedSnapshotParents, (parentDir) =>
        pruneServerDistSnapshotsAsync({ parentDir, keepDirs }).catch(() => 0),
      ),
    );
  };

  const pruneOrphansForConfig = (config: LiveReloadConfig | null): void => {
    const targetDistDir = config?.serverEntry
      ? Path.dirname(config.serverEntry)
      : config?.repoRoot
        ? Path.join(config.repoRoot, "apps/server/dist")
        : null;
    if (!targetDistDir) return;
    const parentDir = Path.dirname(Path.resolve(targetDistDir));
    managedSnapshotParents.add(parentDir);
    void pruneManagedSnapshotsAsync(true);
  };

  // Eagerly clean up orphaned snapshot/stage directories from any prior SIGKILL/crash at startup.
  pruneOrphansForConfig(options.initialConfig);

  const onStagedSnapshotCreated = (staged: StagedServerSnapshot): void => {
    latestSnapshot = staged;
    serverLastBuildAt = new Date(now()).toISOString();
    if (serverBuildState !== "error") {
      serverBuildState = "ready";
      serverLastBuildError = null;
    }
    const msg = `[live-reload] staged immutable server dist snapshot at ${Path.basename(staged.dir)}`;
    log(msg);
    appendLog("supervisor", "info", msg);
    emitState();
    if (
      activeSnapshotDir !== null &&
      Path.resolve(staged.dir) !== Path.resolve(activeSnapshotDir)
    ) {
      options.onNewServerSnapshot?.(staged, activeSnapshotDir);
    }
  };

  const stageFromDistDirSync = (
    sourceDistDir: string,
    entryFileName = "index.mjs",
  ): StagedServerSnapshot | null => {
    const resolvedDist = Path.resolve(sourceDistDir);
    const parentDir = Path.dirname(resolvedDist);
    managedSnapshotParents.add(parentDir);

    const fingerprint = computeServerDistFingerprint(resolvedDist, entryFileName);
    if (!fingerprint) {
      return null;
    }
    if (
      latestSnapshot &&
      latestSnapshot.sourceDistDir === resolvedDist &&
      latestSnapshot.fingerprint === fingerprint &&
      FS.existsSync(Path.join(latestSnapshot.dir, entryFileName))
    ) {
      return latestSnapshot;
    }
    snapshotGeneration += 1;
    const staged = stageServerDistSnapshot({
      sourceDistDir: resolvedDist,
      entryFileName,
      generation: snapshotGeneration,
      nowMs: now(),
    });
    if (!staged) {
      return null;
    }
    onStagedSnapshotCreated(staged);
    void pruneManagedSnapshotsAsync(true);
    return staged;
  };

  const stageFromDistDirAsync = async (
    sourceDistDir: string,
    entryFileName = "index.mjs",
  ): Promise<StagedServerSnapshot | null> => {
    if (disposed) return null;
    const resolvedDist = Path.resolve(sourceDistDir);
    const parentDir = Path.dirname(resolvedDist);
    managedSnapshotParents.add(parentDir);

    const fingerprint = await computeServerDistFingerprintAsync(resolvedDist, entryFileName);
    if (!fingerprint || disposed) {
      return null;
    }
    if (
      latestSnapshot &&
      latestSnapshot.sourceDistDir === resolvedDist &&
      latestSnapshot.fingerprint === fingerprint &&
      FS.existsSync(Path.join(latestSnapshot.dir, entryFileName))
    ) {
      return latestSnapshot;
    }
    snapshotGeneration += 1;
    const staged = await stageServerDistSnapshotAsync({
      sourceDistDir: resolvedDist,
      entryFileName,
      generation: snapshotGeneration,
      nowMs: now(),
    });
    if (!staged || disposed) {
      return null;
    }
    onStagedSnapshotCreated(staged);
    await pruneManagedSnapshotsAsync(true);
    return staged;
  };

  const runAsyncDistStage = async (sourceDistDir: string): Promise<void> => {
    if (disposed) return;
    if (stagingInFlight) {
      stagingQueued = true;
      return;
    }
    stagingInFlight = true;
    try {
      const staged = await stageFromDistDirAsync(sourceDistDir);
      if (!staged && !disposed && FS.existsSync(Path.join(sourceDistDir, "index.mjs"))) {
        // tsdown was still writing chunks; retry once after another settle interval.
        distSettleTimer = setTimeout(() => {
          distSettleTimer = null;
          if (!disposed) {
            void runAsyncDistStage(sourceDistDir);
          }
        }, distSettleDebounceMs);
        distSettleTimer.unref();
      }
    } finally {
      stagingInFlight = false;
      if (stagingQueued && !disposed) {
        stagingQueued = false;
        void runAsyncDistStage(sourceDistDir);
      }
    }
  };

  const scheduleDistSnapshot = (sourceDistDir: string): void => {
    if (disposed) return;
    lastActivityAtMs = now();
    if (distSettleTimer !== null) {
      clearTimeout(distSettleTimer);
    }
    distSettleTimer = setTimeout(() => {
      distSettleTimer = null;
      if (disposed) return;
      void runAsyncDistStage(sourceDistDir);
    }, distSettleDebounceMs);
    distSettleTimer.unref();
  };

  const ensureDistWatcher = (config: LiveReloadConfig): void => {
    if (config.watchMode === "web-only") {
      clearDistWatch();
      return;
    }
    const targetDistDir = config.serverEntry
      ? Path.dirname(config.serverEntry)
      : config.repoRoot
        ? Path.join(config.repoRoot, "apps/server/dist")
        : null;
    if (!targetDistDir) {
      clearDistWatch();
      return;
    }
    const resolvedDist = Path.resolve(targetDistDir);
    if (watchedDistDir === resolvedDist && distWatcher !== null) {
      return;
    }
    clearDistWatch();
    watchedDistDir = resolvedDist;
    managedSnapshotParents.add(Path.dirname(resolvedDist));
    distWatcher = watchDir(resolvedDist, () => scheduleDistSnapshot(resolvedDist));
    void runAsyncDistStage(resolvedDist);
  };

  const inspectCheckoutMigrationCompatibility = (repoRoot: string): boolean | null => {
    if (!options.expectedMigrationDigest) {
      return null;
    }
    const migrationsPath = Path.join(repoRoot, MIGRATION_RUNTIME_SOURCE_RELATIVE_PATH);
    try {
      const actual = migrationRuntimeSourceDigest(FS.readFileSync(migrationsPath, "utf8"));
      return actual === options.expectedMigrationDigest;
    } catch {
      return null;
    }
  };

  const handleGitHeadChange = (repoRoot: string, headPath: string): void => {
    let headContent: string | null = null;
    try {
      headContent = FS.readFileSync(headPath, "utf8").trim();
    } catch {
      return;
    }
    if (headContent === lastGitHeadContent) {
      return;
    }
    lastGitHeadContent = headContent;
    lastActivityAtMs = now();
    const compatible = inspectCheckoutMigrationCompatibility(repoRoot);
    appendLog("supervisor", "info", `[live-reload] git HEAD changed (${headContent})`);
    if (compatible === true && serverFallbackReason !== null && serverFallbackIsMigrationMismatch) {
      serverFallbackReason = null;
      serverFallbackIsMigrationMismatch = false;
      const msg =
        "[live-reload] branch switch restored compatible Migrations.ts; cleared server migration fallback.";
      log(msg);
      appendLog("supervisor", "info", msg);
      emitState();
    } else if (compatible === false && !serverFallbackIsMigrationMismatch) {
      serverFallbackReason =
        "Live Reload server skipped: checkout Migrations.ts differs from this Synara.app build. Using bundled server while Web UI HMR and prompt overrides stay active.";
      serverFallbackIsMigrationMismatch = true;
      emitState();
    }
    options.onGitHeadChanged?.({ migrationCompatible: compatible });
  };

  const handleLockfileChange = (lockfilePath: string): void => {
    const currentSig = readFileStatSignature(lockfilePath);
    if (currentSig === null) {
      return;
    }
    if (baselineLockfileSig === null) {
      baselineLockfileSig = currentSig;
      return;
    }
    if (currentSig !== baselineLockfileSig) {
      lastActivityAtMs = now();
      setWarning(
        "lockfile-changed",
        "bun.lock changed since Live Reload started — run `bun install` if packages fail to resolve.",
      );
      appendLog("supervisor", "info", "[live-reload] detected bun.lock change");
      emitState();
    }
  };

  const ensureRepoMetaWatchers = (config: LiveReloadConfig): void => {
    const repoRoot = config.repoRoot;
    if (!repoRoot) {
      clearRepoMetaWatchers();
      setWarning("lockfile-changed", null);
      setWarning("repo-layout-invalid", null);
      return;
    }

    const layoutCheck = validateSynaraRepoLayout(repoRoot);
    setWarning("repo-layout-invalid", layoutCheck.ok ? null : layoutCheck.reason);

    if (watchedRepoMetaRoot === repoRoot && (gitHeadWatcher !== null || lockfileWatcher !== null)) {
      return;
    }
    clearRepoMetaWatchers();
    watchedRepoMetaRoot = repoRoot;
    setWarning("lockfile-changed", null);

    const headPath = resolveGitHeadPath(repoRoot);
    if (headPath) {
      try {
        lastGitHeadContent = FS.readFileSync(headPath, "utf8").trim();
      } catch {
        lastGitHeadContent = null;
      }
      const headDir = Path.dirname(headPath);
      const headName = Path.basename(headPath);
      gitHeadWatcher = watchDir(headDir, (_eventType, filename) => {
        if (!filename || filename === headName) {
          handleGitHeadChange(repoRoot, headPath);
        }
      });
    }

    const lockfilePath = Path.join(repoRoot, "bun.lock");
    baselineLockfileSig = readFileStatSignature(lockfilePath);
    lockfileWatcher = watchDir(repoRoot, (_eventType, filename) => {
      if (!filename || filename === "bun.lock") {
        handleLockfileChange(lockfilePath);
      }
    });
  };

  const resolveStagedServerEntry = (sourceEntry: string): string => {
    const resolvedEntry = Path.resolve(sourceEntry);
    const sourceDistDir = Path.dirname(resolvedEntry);
    const entryFileName = Path.basename(resolvedEntry);
    if (
      distWatcher === null &&
      watchedDistDir === sourceDistDir &&
      currentConfig?.watchMode !== "web-only"
    ) {
      distWatcher = watchDir(sourceDistDir, () => scheduleDistSnapshot(sourceDistDir));
    }
    const staged = stageFromDistDirSync(sourceDistDir, entryFileName);
    if (staged) {
      return staged.entry;
    }
    if (
      latestSnapshot &&
      latestSnapshot.sourceDistDir === sourceDistDir &&
      FS.existsSync(Path.join(latestSnapshot.dir, entryFileName))
    ) {
      return Path.join(latestSnapshot.dir, entryFileName);
    }
    return resolvedEntry;
  };

  const pinActiveServerEntry = (entryPath: string | null): void => {
    if (!entryPath) {
      activeSnapshotDir = null;
      pruneManagedSnapshotsSync(true);
      emitState();
      return;
    }
    const dir = Path.dirname(Path.resolve(entryPath));
    if (isServerDistSnapshotDir(dir)) {
      managedSnapshotParents.add(Path.dirname(dir));
      activeSnapshotDir = dir;
    } else {
      activeSnapshotDir = null;
    }
    pruneManagedSnapshotsSync(true);
    emitState();
  };

  const stopAll = (): void => {
    clearDistWatch();
    clearStaticWatchers();
    clearRepoMetaWatchers();
    clearHibernationTimer();
    stopSlot(viteSlot, platform);
    stopSlot(serverWatcherSlot, platform);
    serverBuildState = "idle";
    emitState();
  };

  const attachChildStreamLogs = (
    slot: ManagedProcessSlot,
    stream: Readable | null | undefined,
    streamName: "stdout" | "stderr",
  ): void => {
    if (!stream) return;
    const source = slot.name === "vite" ? "vite" : "server";
    let remainder = "";
    stream.setEncoding("utf8");
    stream.on("data", (chunk: string | Buffer) => {
      const text = typeof chunk === "string" ? chunk : chunk.toString("utf8");
      const lines = (remainder + text).split(/\r?\n/u);
      remainder = lines.pop() ?? "";
      let changed = false;
      for (const rawLine of lines) {
        const trimmed = stripAnsi(rawLine).trim();
        if (!trimmed) continue;
        appendLog(source, streamName, trimmed);
        changed = true;
        const parsed = parseWatcherOutputLine(source, streamName, trimmed);
        if (!parsed) continue;
        if (parsed.kind === "server-building") {
          serverBuildState = "building";
          serverLastBuildError = null;
        } else if (parsed.kind === "server-ready") {
          serverBuildState = "ready";
          serverLastBuildError = null;
          serverLastBuildAt = new Date(now()).toISOString();
        } else if (parsed.kind === "server-error") {
          serverBuildState = "error";
          serverLastBuildError = parsed.message;
        } else if (parsed.kind === "vite-error") {
          webLastError = parsed.message;
        }
      }
      if (changed) {
        emitState();
      }
    });
    stream.on("end", () => {
      const trimmed = stripAnsi(remainder).trim();
      remainder = "";
      if (trimmed) {
        appendLog(source, streamName, trimmed);
        emitState();
      }
    });
    stream.on("error", () => undefined);
  };

  const scheduleRestart = (
    slot: ManagedProcessSlot,
    reason: string,
    restartFn: () => void,
  ): void => {
    if (
      disposed ||
      slot.stopping ||
      hibernated ||
      !currentConfig?.enabled ||
      !currentConfig.autoStart
    ) {
      return;
    }
    const timestamp = now();
    slot.crashTimestamps = slot.crashTimestamps.filter((ts) => timestamp - ts <= restartWindowMs);
    slot.crashTimestamps.push(timestamp);
    if (slot.crashTimestamps.length > maxRestarts) {
      const errorMessage = `${slot.name} stopped restarting after ${maxRestarts} crashes (${reason})`;
      log(`[live-reload] ${errorMessage}`);
      appendLog("supervisor", "stderr", `[live-reload] ${errorMessage}`);
      if (slot.name === "vite") {
        updateStatus("fallback", errorMessage);
      } else {
        serverBuildState = "error";
        serverLastBuildError = errorMessage;
        lastError = errorMessage;
        emitState();
      }
      return;
    }
    const delayMs = Math.min(
      maxBackoffMs,
      baseBackoffMs * 2 ** Math.max(0, slot.crashTimestamps.length - 1),
    );
    const msg = `[live-reload] ${slot.name} exited (${reason}); restarting in ${delayMs}ms`;
    log(msg);
    appendLog("supervisor", "info", msg);
    clearSlotTimers(slot);
    slot.restartTimer = setTimeout(() => {
      slot.restartTimer = null;
      restartFn();
    }, delayMs);
    slot.restartTimer.unref();
  };

  const spawnInSlot = (
    slot: ManagedProcessSlot,
    repoRoot: string,
    args: readonly string[],
    envOverrides?: NodeJS.ProcessEnv,
  ): void => {
    if (disposed) return;
    stopSlot(slot, platform);
    slot.stopping = false;
    const bunPath = resolveBun();
    const child = spawnChild(bunPath, args, {
      cwd: repoRoot,
      env: { ...readEnv(), ...envOverrides },
      detached: platform !== "win32",
    });
    slot.child = child;
    attachChildStreamLogs(slot, child.stdout, "stdout");
    attachChildStreamLogs(slot, child.stderr, "stderr");
    slot.healthyTimer = setTimeout(() => {
      slot.healthyTimer = null;
      if (slot.child === child) {
        slot.crashTimestamps = [];
      }
    }, healthyResetMs);
    slot.healthyTimer.unref();

    const handleTermination = (reason: string): void => {
      if (slot.child === child) {
        slot.child = null;
      }
      clearSlotTimers(slot);
      emitState();
      scheduleRestart(slot, reason, () => spawnInSlot(slot, repoRoot, args, envOverrides));
    };

    child.on("error", (error) => handleTermination(`error: ${error.message}`));
    child.on("exit", (code, signal) =>
      handleTermination(`code=${code ?? "null"} signal=${signal ?? "null"}`),
    );
    emitState();
  };

  const waitForViteUntil = async (
    url: string,
    generation: number,
    deadlineMs: number,
  ): Promise<"ready" | "timeout" | "aborted" | "dead"> => {
    while (now() <= deadlineMs) {
      if (disposed || applyGeneration !== generation || hibernated) {
        return "aborted";
      }
      const probe = await probeViteServer(url, {
        timeoutMs: Math.min(600, Math.max(100, deadlineMs - now())),
      });
      if (disposed || applyGeneration !== generation || hibernated) {
        return "aborted";
      }
      if (probe === "synara") {
        return "ready";
      }
      if (viteSlot.child === null && viteSlot.restartTimer === null) {
        return "dead";
      }
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, pollIntervalMs);
        timer.unref();
      });
    }
    return "timeout";
  };

  const ensureServerWatcher = (config: LiveReloadConfig): void => {
    if (!config.autoStart || !config.repoRoot || config.watchMode === "web-only") {
      stopSlot(serverWatcherSlot, platform);
      clearDistWatch();
      serverBuildState = "idle";
      return;
    }
    ensureDistWatcher(config);
    if (serverWatcherSlot.child === null) {
      serverBuildState = "watching";
      const msg = `[live-reload] starting server tsdown --watch in ${config.repoRoot}`;
      log(msg);
      appendLog("supervisor", "info", msg);
      spawnInSlot(serverWatcherSlot, config.repoRoot, LIVE_RELOAD_SERVER_WATCH_ARGS);
    }
  };

  const ensureHibernationTimer = (config: LiveReloadConfig): void => {
    clearHibernationTimer();
    const minutes = config.hibernationMinutes ?? DEFAULT_LIVE_RELOAD_HIBERNATION_MINUTES;
    if (!config.enabled || !config.autoStart || minutes <= 0) {
      return;
    }
    hibernationTimer = setInterval(() => {
      if (disposed || hibernated || !currentConfig?.enabled) return;
      const limitMs = minutes * 60_000;
      const effectiveLimitMs = onBattery ? Math.max(60_000, Math.floor(limitMs / 2)) : limitMs;
      if (now() - lastActivityAtMs >= effectiveLimitMs) {
        hibernateWatchers(
          onBattery
            ? `Paused watchers after ${Math.round(effectiveLimitMs / 60_000)}m idle on battery.`
            : `Paused watchers after ${minutes}m idle.`,
        );
      }
    }, hibernationCheckIntervalMs);
    hibernationTimer.unref();
  };

  const hibernateWatchers = (reason?: string): DesktopLiveReloadState => {
    if (!currentConfig?.enabled || hibernated) {
      return snapshot();
    }
    hibernated = true;
    clearDistWatch();
    stopSlot(viteSlot, platform);
    stopSlot(serverWatcherSlot, platform);
    serverBuildState = "idle";
    const msg = reason ?? "Watchers hibernated to save CPU and battery.";
    log(`[live-reload] ${msg}`);
    appendLog("supervisor", "info", `[live-reload] ${msg}`);
    emitState();
    return snapshot();
  };

  const resetForConfigChange = (
    previous: LiveReloadConfig | null,
    next: LiveReloadConfig,
  ): void => {
    const rootChanged = Boolean(
      previous?.repoRoot && next.repoRoot && previous.repoRoot !== next.repoRoot,
    );
    const urlChanged = Boolean(
      previous?.webDevUrl && next.webDevUrl && previous.webDevUrl !== next.webDevUrl,
    );
    if (rootChanged || urlChanged) {
      stopAll();
      return;
    }
    if (previous?.watchMode !== next.watchMode && next.watchMode === "web-only") {
      stopSlot(serverWatcherSlot, platform);
      clearDistWatch();
      serverBuildState = "idle";
    }
  };

  const resolveSpawnUrlForForeignPort = async (configuredUrl: string): Promise<string | null> => {
    try {
      const freePort = await findAvailablePort();
      const nextUrl = replaceUrlPort(configuredUrl, freePort);
      effectiveWebDevUrl = nextUrl;
      portAutoPicked = true;
      const portWarning = `Port ${parsePortFromUrl(configuredUrl)} was occupied by another service; started Synara Vite on ${nextUrl}.`;
      setWarning("port-auto-picked", portWarning);
      log(`[live-reload] ${portWarning}`);
      appendLog("supervisor", "info", `[live-reload] ${portWarning}`);
      emitState();
      return nextUrl;
    } catch (error) {
      const reason = `Port in ${configuredUrl} is occupied by another service and no free loopback port could be allocated (${
        error instanceof Error ? error.message : String(error)
      }).`;
      log(`[live-reload] ${reason}`);
      appendLog("supervisor", "stderr", `[live-reload] ${reason}`);
      updateStatus("fallback", reason);
      return null;
    }
  };

  const launchAndAwaitVite = async (
    repoRoot: string,
    spawnUrl: string,
    generation: number,
  ): Promise<LiveReloadApplyResult> => {
    const port = parsePortFromUrl(spawnUrl);
    const spawnMsg = `[live-reload] spawning Vite HMR on port ${port} in ${repoRoot}`;
    log(spawnMsg);
    appendLog("supervisor", "info", spawnMsg);
    spawnInSlot(viteSlot, repoRoot, ["run", "--cwd", "apps/web", "dev"], { PORT: port });

    const fastDeadline = now() + startupTimeoutMs;
    const hardDeadline = now() + Math.max(startupTimeoutMs, coldStartTimeoutMs);
    const fastOutcome = await waitForViteUntil(spawnUrl, generation, fastDeadline);
    if (disposed || applyGeneration !== generation || hibernated) {
      return { connectedUrl: null, pendingViteUpgrade: false, state: snapshot() };
    }
    if (fastOutcome === "ready") {
      const msg = `[live-reload] Vite HMR ready at ${spawnUrl}`;
      log(msg);
      appendLog("supervisor", "info", msg);
      updateStatus("active", null);
      return { connectedUrl: spawnUrl, pendingViteUpgrade: false, state: snapshot() };
    }
    if (fastOutcome === "dead" || hardDeadline <= fastDeadline) {
      stopSlot(viteSlot, platform);
      const failReason = `Vite HMR did not respond at ${spawnUrl} within ${startupTimeoutMs}ms; falling back to bundled UI.`;
      log(`[live-reload] ${failReason}`);
      appendLog("supervisor", "stderr", `[live-reload] ${failReason}`);
      updateStatus("fallback", failReason);
      return { connectedUrl: null, pendingViteUpgrade: false, state: snapshot() };
    }

    const slowMsg = `[live-reload] Vite HMR still starting after ${startupTimeoutMs}ms; painting bundled UI and upgrading when ready.`;
    log(slowMsg);
    appendLog("supervisor", "info", slowMsg);
    emitState();

    void waitForViteUntil(spawnUrl, generation, hardDeadline).then((bgOutcome) => {
      if (disposed || applyGeneration !== generation || hibernated) return;
      if (bgOutcome === "ready") {
        const msg = `[live-reload] Vite HMR became ready asynchronously at ${spawnUrl}; upgrading window.`;
        log(msg);
        appendLog("supervisor", "info", msg);
        updateStatus("active", null);
        options.onViteReady?.(spawnUrl);
        return;
      }
      stopSlot(viteSlot, platform);
      const timeoutReason = `Vite HMR did not respond at ${spawnUrl} within ${coldStartTimeoutMs}ms; stopped Vite and kept bundled UI.`;
      log(`[live-reload] ${timeoutReason}`);
      appendLog("supervisor", "stderr", `[live-reload] ${timeoutReason}`);
      updateStatus("fallback", timeoutReason);
    });

    return { connectedUrl: null, pendingViteUpgrade: true, state: snapshot() };
  };

  const readValidStaticWebManifest = (repoRoot: string): LiveWebBuildManifest | null => {
    const resolved = resolveValidLiveWebDirSync(repoRoot);
    if (!resolved) {
      return null;
    }
    try {
      const raw = FS.readFileSync(resolveLiveWebManifestPath(repoRoot), "utf8");
      return parseLiveWebBuildManifest(JSON.parse(raw));
    } catch {
      return null;
    }
  };

  const syncStaticWebManifest = (repoRoot: string): void => {
    const previousBuildId = staticWebManifest?.buildId ?? null;
    const nextManifest = readValidStaticWebManifest(repoRoot);
    staticWebManifest = nextManifest;
    if (nextManifest) {
      const changed = nextManifest.buildId !== previousBuildId;
      mode = "active";
      webTierStatus = "active";
      webLastError = null;
      lastError = null;
      if (changed) {
        const msg = `[live-reload] static web build ready: ${nextManifest.buildId}`;
        log(msg);
        appendLog("supervisor", "info", msg);
        options.onStaticWebBuildChanged?.(nextManifest);
      }
      emitState();
      return;
    }
    const fallbackMessage =
      "No valid .synara-live/web build found; using bundled UI. Run `bun run hot-swap:web`.";
    const changed =
      previousBuildId !== null || webTierStatus !== "fallback" || webLastError !== fallbackMessage;
    mode = "fallback";
    webTierStatus = "fallback";
    webLastError = fallbackMessage;
    lastError = fallbackMessage;
    if (changed) {
      emitState();
    }
  };

  const ensureStaticWebWatch = (repoRoot: string): void => {
    staticWebWatcher?.close();
    staticWebWatcher = null;
    syncStaticWebManifest(repoRoot);

    const webRoot = resolveLiveWebRoot(repoRoot);
    if (FS.existsSync(webRoot)) {
      staticWebWatcher = watchDir(webRoot, (_eventType, filename) => {
        if (!filename || filename === LIVE_MANIFEST_FILENAME || filename === LIVE_CURRENT_LINK) {
          syncStaticWebManifest(repoRoot);
        }
      });
      return;
    }

    const liveRoot = resolveLiveRoot(repoRoot);
    if (FS.existsSync(liveRoot)) {
      staticWebWatcher = watchDir(liveRoot, (_eventType, filename) => {
        if (!filename || filename === LIVE_WEB_SUBDIR) {
          ensureStaticWebWatch(repoRoot);
        }
      });
      return;
    }

    staticWebWatcher = watchDir(repoRoot, (_eventType, filename) => {
      if (!filename || filename === LIVE_HOT_SWAP_DIR) {
        ensureStaticWebWatch(repoRoot);
      }
    });
  };

  const ensureStaticServerWatch = (config: LiveReloadConfig): void => {
    staticServerManifestWatcher?.close();
    staticServerManifestWatcher = null;
    stopSlot(serverWatcherSlot, platform);
    if (!config.repoRoot || config.watchMode === "web-only") {
      clearDistWatch();
      serverBuildState = "idle";
      return;
    }
    ensureDistWatcher(config);
    const targetDistDir = config.serverEntry
      ? Path.dirname(config.serverEntry)
      : Path.join(config.repoRoot, "apps/server/dist");
    const resolvedDist = Path.resolve(targetDistDir);
    const serverLiveRoot = resolveLiveServerRoot(config.repoRoot);
    if (FS.existsSync(serverLiveRoot)) {
      staticServerManifestWatcher = watchDir(serverLiveRoot, (_eventType, filename) => {
        if (!filename || filename === LIVE_MANIFEST_FILENAME || filename === LIVE_CURRENT_LINK) {
          scheduleDistSnapshot(resolvedDist);
        }
      });
      return;
    }
    const liveRoot = resolveLiveRoot(config.repoRoot);
    if (FS.existsSync(liveRoot)) {
      staticServerManifestWatcher = watchDir(liveRoot, (_eventType, filename) => {
        if (!filename || filename === LIVE_SERVER_SUBDIR) {
          ensureStaticServerWatch(config);
        }
      });
    }
  };

  const applyConfig = async (config: LiveReloadConfig | null): Promise<LiveReloadApplyResult> => {
    const generation = ++applyGeneration;
    const previousConfig = currentConfig;
    currentConfig = config;
    hibernated = false;
    lastActivityAtMs = now();
    promptOverridesCache = listDevPromptOverrides(config?.repoRoot);

    if (disposed || !config?.enabled) {
      serverFallbackReason = null;
      serverFallbackIsMigrationMismatch = false;
      portAutoPicked = false;
      staticWebManifest = null;
      effectiveWebDevUrl = config?.webDevUrl ?? DEFAULT_LIVE_RELOAD_WEB_URL;
      setWarning("port-auto-picked", null);
      setWarning("lockfile-changed", null);
      setWarning("repo-layout-invalid", null);
      stopAll();
      updateStatus("off", null);
      return { connectedUrl: null, pendingViteUpgrade: false, state: snapshot() };
    }

    const effectiveWebMode = config.webMode ?? DEFAULT_LIVE_RELOAD_WEB_MODE;
    if (effectiveWebMode === "static-hot-swap") {
      stopSlot(viteSlot, platform);
      stopSlot(serverWatcherSlot, platform);
      clearHibernationTimer();
      portAutoPicked = false;
      setWarning("port-auto-picked", null);
      pruneOrphansForConfig(config);
      ensureRepoMetaWatchers(config);
      if (!config.repoRoot) {
        clearStaticWatchers();
        clearDistWatch();
        staticWebManifest = null;
        updateStatus("fallback", "Repository path is not configured; using bundled UI.");
        return { connectedUrl: null, pendingViteUpgrade: false, state: snapshot() };
      }
      ensureStaticWebWatch(config.repoRoot);
      ensureStaticServerWatch(config);
      return { connectedUrl: null, pendingViteUpgrade: false, state: snapshot() };
    }

    clearStaticWatchers();
    staticWebManifest = null;
    resetForConfigChange(previousConfig, config);
    pruneOrphansForConfig(config);
    ensureRepoMetaWatchers(config);
    ensureHibernationTimer(config);

    const configuredUrl = config.webDevUrl ?? DEFAULT_LIVE_RELOAD_WEB_URL;
    effectiveWebDevUrl = configuredUrl;
    portAutoPicked = false;
    setWarning("port-auto-picked", null);
    updateStatus("starting", null);
    ensureServerWatcher(config);

    const initialProbe = await probeViteServer(configuredUrl);
    if (disposed || applyGeneration !== generation) {
      return { connectedUrl: null, pendingViteUpgrade: false, state: snapshot() };
    }
    if (initialProbe === "synara") {
      const msg = `[live-reload] attached to verified Synara Vite server at ${configuredUrl}`;
      log(msg);
      appendLog("supervisor", "info", msg);
      updateStatus("active", null);
      return { connectedUrl: configuredUrl, pendingViteUpgrade: false, state: snapshot() };
    }
    if (!config.autoStart || !config.repoRoot) {
      const reason = resolveUnreachableFallbackReason(config, configuredUrl, initialProbe);
      log(`[live-reload] ${reason}`);
      appendLog("supervisor", "info", `[live-reload] ${reason}`);
      updateStatus("fallback", reason);
      return { connectedUrl: null, pendingViteUpgrade: false, state: snapshot() };
    }

    const spawnUrl =
      initialProbe === "foreign"
        ? await resolveSpawnUrlForForeignPort(configuredUrl)
        : configuredUrl;
    if (!spawnUrl) {
      return { connectedUrl: null, pendingViteUpgrade: false, state: snapshot() };
    }
    return launchAndAwaitVite(config.repoRoot, spawnUrl, generation);
  };

  return {
    getState: snapshot,
    applyConfig,
    setMode: (nextMode, nextError = null) => updateStatus(nextMode, nextError),
    setWebTierFallback: (reason) => {
      webTierStatus = "fallback";
      webLastError = reason;
      mode = "fallback";
      lastError = reason;
      appendLog("supervisor", "stderr", `[live-reload] ${reason}`);
      emitState();
    },
    setServerFallback: (reason, opts) => {
      const nextIsMigration = reason !== null ? (opts?.isMigrationMismatch ?? false) : false;
      if (
        serverFallbackReason === reason &&
        serverFallbackIsMigrationMismatch === nextIsMigration
      ) {
        return;
      }
      serverFallbackReason = reason;
      serverFallbackIsMigrationMismatch = nextIsMigration;
      emitState();
    },
    setServerActivity: (activity) => {
      if (
        serverActivity.activeTurnCount === activity.activeTurnCount &&
        serverActivity.backgroundTaskCount === activity.backgroundTaskCount &&
        serverActivity.autoReloadEligibleAt === activity.autoReloadEligibleAt
      ) {
        return;
      }
      serverActivity = activity;
      emitState();
    },
    recordServedStaticWebBuild: (buildId) => {
      lastServedStaticWebBuildId = buildId;
    },
    markStaticWebBuildLoaded: (explicitBuildId) => {
      const nextLoaded =
        explicitBuildId !== undefined ? explicitBuildId : lastServedStaticWebBuildId;
      const changed = !hasLoadedStaticWebPage || loadedStaticWebBuildId !== nextLoaded;
      hasLoadedStaticWebPage = true;
      loadedStaticWebBuildId = nextLoaded;
      if (changed) {
        emitState();
      }
    },
    refreshStaticWebManifest: () => {
      if (
        currentConfig?.enabled &&
        currentConfig.repoRoot &&
        (currentConfig.webMode ?? DEFAULT_LIVE_RELOAD_WEB_MODE) === "static-hot-swap"
      ) {
        ensureStaticWebWatch(currentConfig.repoRoot);
      }
      return snapshot();
    },
    resolveStagedServerEntry,
    pinActiveServerEntry,
    getStagedServerSnapshot: () => latestSnapshot,
    clearLogs: () => {
      recentLogs = [];
      emitState();
      return snapshot();
    },
    refreshPromptOverrides: () => {
      promptOverridesCache = listDevPromptOverrides(currentConfig?.repoRoot);
      emitState();
      return snapshot();
    },
    recordActivity: () => {
      lastActivityAtMs = now();
    },
    setPowerState: (input) => {
      if (typeof input.onBattery === "boolean") {
        onBattery = input.onBattery;
      }
      if (typeof input.suspended === "boolean") {
        systemSuspended = input.suspended;
        if (systemSuspended && currentConfig?.enabled && currentConfig.autoStart) {
          hibernateWatchers("Paused watchers while system is asleep.");
        } else if (!systemSuspended && hibernated && currentConfig?.enabled) {
          void applyConfig(currentConfig);
        }
      }
    },
    hibernateWatchers,
    wakeWatchers: async () => {
      if (!currentConfig?.enabled) {
        return { connectedUrl: null, pendingViteUpgrade: false, state: snapshot() };
      }
      return applyConfig(currentConfig);
    },
    stopAll,
    dispose: () => {
      disposed = true;
      applyGeneration += 1;
      activeSnapshotDir = null;
      latestSnapshot = null;
      stopAll();
      pruneManagedSnapshotsSync(false);
    },
  };
}
