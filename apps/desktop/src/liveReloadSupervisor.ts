// FILE: liveReloadSupervisor.ts
// Purpose: Self-managed supervisor for Live Reload child processes (Vite HMR on localhost:5733
//          and server tsdown --watch) inside packaged Synara.app. Handles attach-if-running,
//          bounded crash backoff, timeout fallback, and zero-orphan teardown on quit.
// Layer: Desktop main-process lifecycle manager
// Exports: createLiveReloadSupervisor, LiveReloadSupervisor

import * as ChildProcess from "node:child_process";
import * as FS from "node:fs";
import * as Path from "node:path";
import type { DesktopLiveReloadMode, DesktopLiveReloadState } from "@synara/contracts";

import {
  DEFAULT_LIVE_RELOAD_WEB_URL,
  probeLoopbackWebDevUrl,
  resolveBunExecutable,
  type LiveReloadConfig,
} from "./liveReloadConfig";
import {
  computeServerDistFingerprint,
  isServerDistSnapshotDir,
  LIVE_RELOAD_SERVER_SNAPSHOT_PREFIX,
  LIVE_RELOAD_SERVER_STAGE_PREFIX,
  pruneServerDistSnapshots,
  stageServerDistSnapshot,
  type StagedServerSnapshot,
} from "./liveReloadServerSnapshots";

export {
  LIVE_RELOAD_SERVER_SNAPSHOT_PREFIX,
  LIVE_RELOAD_SERVER_STAGE_PREFIX,
  type StagedServerSnapshot,
};

export const LIVE_RELOAD_SERVER_WATCH_ARGS = [
  "run",
  "--cwd",
  "apps/server",
  "watch",
  "--no-clean",
] as const;

const DEFAULT_STARTUP_TIMEOUT_MS = 6_000;
const DEFAULT_POLL_INTERVAL_MS = 150;
const DEFAULT_DIST_SETTLE_DEBOUNCE_MS = 350;
const DEFAULT_MAX_RESTARTS = 5;
const DEFAULT_RESTART_WINDOW_MS = 60_000;
const DEFAULT_BASE_BACKOFF_MS = 500;
const DEFAULT_MAX_BACKOFF_MS = 8_000;
const DEFAULT_HEALTHY_RESET_MS = 30_000;
const DEFAULT_KILL_ESCALATION_MS = 2_000;

export interface SupervisedChildLike {
  readonly pid?: number | undefined;
  readonly exitCode: number | null;
  readonly signalCode: NodeJS.Signals | null;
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
  readonly state: DesktopLiveReloadState;
}

export interface LiveReloadSupervisor {
  readonly getState: () => DesktopLiveReloadState;
  readonly applyConfig: (config: LiveReloadConfig | null) => Promise<LiveReloadApplyResult>;
  readonly setMode: (mode: DesktopLiveReloadMode, lastError?: string | null) => void;
  readonly setServerFallback: (reason: string | null) => void;
  readonly resolveStagedServerEntry: (sourceEntry: string) => string;
  readonly pinActiveServerEntry: (entryPath: string | null) => void;
  readonly getStagedServerSnapshot: () => StagedServerSnapshot | null;
  readonly stopAll: () => void;
  readonly dispose: () => void;
}

export interface LiveReloadSupervisorOptions {
  readonly initialConfig: LiveReloadConfig | null;
  readonly onStateChange?: (state: DesktopLiveReloadState) => void;
  readonly onLog?: (message: string) => void;
  readonly probeUrl?: (url: string, options?: { readonly timeoutMs?: number }) => Promise<boolean>;
  readonly spawnChild?: SpawnSupervisedChild;
  readonly resolveBun?: () => string;
  readonly env?: () => NodeJS.ProcessEnv;
  readonly platform?: NodeJS.Platform;
  readonly startupTimeoutMs?: number;
  readonly pollIntervalMs?: number;
  readonly distSettleDebounceMs?: number;
  readonly watchDir?: (
    dirPath: string,
    listener: () => void,
  ) => { readonly close: () => void } | null;
  readonly maxRestarts?: number;
  readonly restartWindowMs?: number;
  readonly baseBackoffMs?: number;
  readonly maxBackoffMs?: number;
  readonly healthyResetMs?: number;
  readonly now?: () => number;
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
    stdio: "ignore",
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
  listener: () => void,
): { readonly close: () => void } | null {
  try {
    if (!FS.existsSync(dirPath)) return null;
    const watcher = FS.watch(dirPath, () => listener());
    watcher.on("error", () => undefined);
    return watcher;
  } catch {
    return null;
  }
}

export function createLiveReloadSupervisor(
  options: LiveReloadSupervisorOptions,
): LiveReloadSupervisor {
  const probeUrl = options.probeUrl ?? probeLoopbackWebDevUrl;
  const spawnChild = options.spawnChild ?? defaultSpawnChild;
  const resolveBun = options.resolveBun ?? resolveBunExecutable;
  const readEnv = options.env ?? (() => process.env);
  const platform = options.platform ?? process.platform;
  const startupTimeoutMs = options.startupTimeoutMs ?? DEFAULT_STARTUP_TIMEOUT_MS;
  const pollIntervalMs = options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
  const distSettleDebounceMs = options.distSettleDebounceMs ?? DEFAULT_DIST_SETTLE_DEBOUNCE_MS;
  const watchDir = options.watchDir ?? defaultWatchDir;
  const maxRestarts = options.maxRestarts ?? DEFAULT_MAX_RESTARTS;
  const restartWindowMs = options.restartWindowMs ?? DEFAULT_RESTART_WINDOW_MS;
  const baseBackoffMs = options.baseBackoffMs ?? DEFAULT_BASE_BACKOFF_MS;
  const maxBackoffMs = options.maxBackoffMs ?? DEFAULT_MAX_BACKOFF_MS;
  const healthyResetMs = options.healthyResetMs ?? DEFAULT_HEALTHY_RESET_MS;
  const now = options.now ?? Date.now;
  const log = options.onLog ?? (() => undefined);

  let currentConfig: LiveReloadConfig | null = options.initialConfig;
  let mode: DesktopLiveReloadMode = currentConfig?.enabled ? "starting" : "off";
  let lastError: string | null = null;
  let serverFallbackReason: string | null = null;
  let disposed = false;
  let applyGeneration = 0;

  let snapshotGeneration = 0;
  let latestSnapshot: StagedServerSnapshot | null = null;
  let activeSnapshotDir: string | null = null;
  let watchedDistDir: string | null = null;
  let distWatcher: { readonly close: () => void } | null = null;
  let distSettleTimer: ReturnType<typeof setTimeout> | null = null;
  const managedSnapshotParents = new Set<string>();

  const viteSlot = createSlot("vite");
  const serverWatcherSlot = createSlot("serverWatcher");

  const snapshot = (): DesktopLiveReloadState => {
    const enabled = currentConfig?.enabled ?? false;
    const effectiveMode: DesktopLiveReloadMode =
      enabled && serverFallbackReason !== null ? "fallback" : mode;
    const effectiveError =
      enabled && serverFallbackReason !== null
        ? lastError && lastError !== serverFallbackReason
          ? `${lastError} ${serverFallbackReason}`
          : serverFallbackReason
        : lastError;
    return {
      enabled,
      autoStart: currentConfig?.autoStart ?? false,
      repoRoot: currentConfig?.repoRoot ?? null,
      webDevUrl: currentConfig?.webDevUrl ?? DEFAULT_LIVE_RELOAD_WEB_URL,
      serverEntry: currentConfig?.serverEntry ?? null,
      mode: effectiveMode,
      viteManaged: viteSlot.child !== null,
      serverWatcherManaged: serverWatcherSlot.child !== null,
      lastError: effectiveError,
    };
  };

  const emitState = (): void => {
    options.onStateChange?.(snapshot());
  };

  const updateStatus = (nextMode: DesktopLiveReloadMode, nextError: string | null = null): void => {
    mode = nextMode;
    lastError = nextError;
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

  const pruneManagedSnapshots = (keepAllActiveAndLatest: boolean): void => {
    const keepDirs = new Set<string>();
    if (keepAllActiveAndLatest) {
      if (activeSnapshotDir) keepDirs.add(activeSnapshotDir);
      if (latestSnapshot) keepDirs.add(latestSnapshot.dir);
    }
    for (const parentDir of managedSnapshotParents) {
      pruneServerDistSnapshots({ parentDir, keepDirs });
    }
  };

  const stageFromDistDir = (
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
    latestSnapshot = staged;
    pruneManagedSnapshots(true);
    log(`[live-reload] staged immutable server dist snapshot at ${Path.basename(staged.dir)}`);
    return staged;
  };

  const scheduleDistSnapshot = (sourceDistDir: string): void => {
    if (disposed) return;
    if (distSettleTimer !== null) {
      clearTimeout(distSettleTimer);
    }
    distSettleTimer = setTimeout(() => {
      distSettleTimer = null;
      if (disposed) return;
      const staged = stageFromDistDir(sourceDistDir);
      if (!staged && FS.existsSync(Path.join(sourceDistDir, "index.mjs"))) {
        // tsdown was still writing chunks; retry once after another settle interval.
        distSettleTimer = setTimeout(() => {
          distSettleTimer = null;
          if (!disposed) {
            stageFromDistDir(sourceDistDir);
          }
        }, distSettleDebounceMs);
        distSettleTimer.unref();
      }
    }, distSettleDebounceMs);
    distSettleTimer.unref();
  };

  const ensureDistWatcher = (config: LiveReloadConfig): void => {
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
    distWatcher = watchDir(resolvedDist, () => scheduleDistSnapshot(resolvedDist));
    stageFromDistDir(resolvedDist);
  };

  const resolveStagedServerEntry = (sourceEntry: string): string => {
    const resolvedEntry = Path.resolve(sourceEntry);
    const sourceDistDir = Path.dirname(resolvedEntry);
    const entryFileName = Path.basename(resolvedEntry);
    if (distWatcher === null && watchedDistDir === sourceDistDir) {
      distWatcher = watchDir(sourceDistDir, () => scheduleDistSnapshot(sourceDistDir));
    }
    const staged = stageFromDistDir(sourceDistDir, entryFileName);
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
      pruneManagedSnapshots(true);
      return;
    }
    const dir = Path.dirname(Path.resolve(entryPath));
    if (isServerDistSnapshotDir(dir)) {
      managedSnapshotParents.add(Path.dirname(dir));
      activeSnapshotDir = dir;
    } else {
      activeSnapshotDir = null;
    }
    pruneManagedSnapshots(true);
  };

  const stopAll = (): void => {
    clearDistWatch();
    stopSlot(viteSlot, platform);
    stopSlot(serverWatcherSlot, platform);
    emitState();
  };

  const scheduleRestart = (
    slot: ManagedProcessSlot,
    reason: string,
    restartFn: () => void,
  ): void => {
    if (disposed || slot.stopping || !currentConfig?.enabled || !currentConfig.autoStart) {
      return;
    }
    const timestamp = now();
    slot.crashTimestamps = slot.crashTimestamps.filter((ts) => timestamp - ts <= restartWindowMs);
    slot.crashTimestamps.push(timestamp);
    if (slot.crashTimestamps.length > maxRestarts) {
      const errorMessage = `${slot.name} stopped restarting after ${maxRestarts} crashes (${reason})`;
      log(`[live-reload] ${errorMessage}`);
      if (slot.name === "vite") {
        updateStatus("fallback", errorMessage);
      } else {
        lastError = errorMessage;
        emitState();
      }
      return;
    }
    const delayMs = Math.min(
      maxBackoffMs,
      baseBackoffMs * 2 ** Math.max(0, slot.crashTimestamps.length - 1),
    );
    log(`[live-reload] ${slot.name} exited (${reason}); restarting in ${delayMs}ms`);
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

  const waitForViteReachable = async (url: string, generation: number): Promise<boolean> => {
    const deadline = now() + startupTimeoutMs;
    while (now() <= deadline) {
      if (disposed || applyGeneration !== generation) {
        return false;
      }
      if (await probeUrl(url, { timeoutMs: Math.min(600, startupTimeoutMs) })) {
        return true;
      }
      if (viteSlot.child === null && viteSlot.restartTimer === null) {
        return false;
      }
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, pollIntervalMs);
        timer.unref();
      });
    }
    return false;
  };

  const ensureServerWatcher = (config: LiveReloadConfig): void => {
    if (!config.autoStart || !config.repoRoot) {
      stopSlot(serverWatcherSlot, platform);
      clearDistWatch();
      return;
    }
    ensureDistWatcher(config);
    if (serverWatcherSlot.child === null) {
      log(`[live-reload] starting server tsdown --watch --no-clean in ${config.repoRoot}`);
      spawnInSlot(serverWatcherSlot, config.repoRoot, LIVE_RELOAD_SERVER_WATCH_ARGS);
    }
  };

  const applyConfig = async (config: LiveReloadConfig | null): Promise<LiveReloadApplyResult> => {
    const generation = ++applyGeneration;
    const previousRepoRoot = currentConfig?.repoRoot;
    currentConfig = config;

    if (disposed || !config?.enabled) {
      serverFallbackReason = null;
      stopAll();
      updateStatus("off", null);
      return { connectedUrl: null, state: snapshot() };
    }

    if (previousRepoRoot && config.repoRoot && previousRepoRoot !== config.repoRoot) {
      stopAll();
    }

    const webDevUrl = config.webDevUrl ?? DEFAULT_LIVE_RELOAD_WEB_URL;
    updateStatus("starting", null);
    ensureServerWatcher(config);

    // Attach to an already-running Vite server without double-spawning.
    if (await probeUrl(webDevUrl)) {
      if (disposed || applyGeneration !== generation) {
        return { connectedUrl: null, state: snapshot() };
      }
      log(`[live-reload] attached to running Vite server at ${webDevUrl}`);
      updateStatus("active", null);
      return { connectedUrl: webDevUrl, state: snapshot() };
    }

    if (!config.autoStart || !config.repoRoot) {
      const reason = !config.repoRoot
        ? "Repository path is not configured; using bundled UI."
        : `Vite dev server not reachable at ${webDevUrl}; using bundled UI.`;
      log(`[live-reload] ${reason}`);
      updateStatus("fallback", reason);
      return { connectedUrl: null, state: snapshot() };
    }

    const port = parsePortFromUrl(webDevUrl);
    log(`[live-reload] spawning Vite HMR on port ${port} in ${config.repoRoot}`);
    spawnInSlot(viteSlot, config.repoRoot, ["run", "--cwd", "apps/web", "dev"], { PORT: port });

    const ready = await waitForViteReachable(webDevUrl, generation);
    if (disposed || applyGeneration !== generation) {
      return { connectedUrl: null, state: snapshot() };
    }
    if (ready) {
      log(`[live-reload] Vite HMR ready at ${webDevUrl}`);
      updateStatus("active", null);
      return { connectedUrl: webDevUrl, state: snapshot() };
    }

    const timeoutReason = `Vite HMR did not respond at ${webDevUrl} within ${startupTimeoutMs}ms; falling back to bundled UI.`;
    log(`[live-reload] ${timeoutReason}`);
    updateStatus("fallback", timeoutReason);
    return { connectedUrl: null, state: snapshot() };
  };

  return {
    getState: snapshot,
    applyConfig,
    setMode: (nextMode, nextError = null) => updateStatus(nextMode, nextError),
    setServerFallback: (reason) => {
      if (serverFallbackReason === reason) return;
      serverFallbackReason = reason;
      emitState();
    },
    resolveStagedServerEntry,
    pinActiveServerEntry,
    getStagedServerSnapshot: () => latestSnapshot,
    stopAll,
    dispose: () => {
      disposed = true;
      applyGeneration += 1;
      activeSnapshotDir = null;
      latestSnapshot = null;
      stopAll();
      pruneManagedSnapshots(false);
    },
  };
}
