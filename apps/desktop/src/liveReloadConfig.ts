// FILE: liveReloadConfig.ts
// Purpose: Loads, validates, and writes ~/.synara/userdata/live-reload.json (mode 0600)
//          for daily-driver packaged Synara.app Live Reload, plus Vite identity probing,
//          repo layout validation, prompt override discovery, and backend launch helpers.
// Layer: Desktop main-process security/configuration helper
// Exports: LIVE_RELOAD_CONFIG_FILENAME, DEFAULT_LIVE_RELOAD_WEB_URL,
//          DEV_PROMPT_OVERRIDE_KEYS, normalizeLoopbackDevOrigin, readLiveReloadConfig,
//          writeLiveReloadConfig, validateSynaraRepoLayout, listDevPromptOverrides,
//          resolveDevPromptOverrideFilePath, resolveBackendEntryPath,
//          probeSynaraViteServer, probeLoopbackWebDevUrl, findAvailableLoopbackPort,
//          resolveTrustedDevOriginForBackend, shouldFallbackToBundledUiOnLoadFailure,
//          resolvePackagedNodeModulesDir, resolveBunExecutable

import * as FS from "node:fs";
import * as Http from "node:http";
import * as Net from "node:net";
import * as OS from "node:os";
import * as Path from "node:path";
import type {
  DesktopLiveReloadPromptOverride,
  DesktopLiveReloadWatchMode,
  DesktopLiveReloadWebMode,
} from "@synara/contracts";

import {
  MIGRATION_RUNTIME_SOURCE_RELATIVE_PATH,
  migrationRuntimeSourceDigest,
} from "@synara/shared/migrationRecovery";

export const LIVE_RELOAD_CONFIG_FILENAME = "live-reload.json";
export const DEFAULT_LIVE_RELOAD_WEB_URL = "http://localhost:5733";
export const DEFAULT_LIVE_RELOAD_WEB_MODE: DesktopLiveReloadWebMode = "static-hot-swap";
export const DEFAULT_LIVE_RELOAD_WATCH_MODE: DesktopLiveReloadWatchMode = "web-and-server";
export const DEFAULT_LIVE_RELOAD_HIBERNATION_MINUTES = 0;
export const DEV_PROMPTS_RELATIVE_DIR = ".synara-dev/prompts";

export const DEV_PROMPT_OVERRIDE_KEYS = [
  "mate-chat-style",
  "mate-hub-intro",
  "mate-wake-prompt",
  "streaming-synara-ui",
  "project-bot-playbook",
  "project-bot-heartbeat",
  "project-bot-watch-rules",
] as const;

const VALID_PROMPT_KEY_SET: ReadonlySet<string> = new Set(DEV_PROMPT_OVERRIDE_KEYS);
const DEFAULT_PROBE_TIMEOUT_MS = 800;
const MAX_PROBE_BODY_BYTES = 8 * 1024;
const DEFAULT_SERVER_ENTRY_RELATIVE_PATH = "apps/server/dist/index.mjs";
const ERR_ABORTED = -3;

const LOOPBACK_HOSTNAMES: ReadonlySet<string> = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

export interface LiveReloadConfig {
  readonly enabled: boolean;
  readonly autoStart: boolean;
  readonly repoRoot: string | undefined;
  readonly webDevUrl: string | undefined;
  readonly serverEntry: string | undefined;
  readonly webMode?: DesktopLiveReloadWebMode;
  readonly watchMode?: DesktopLiveReloadWatchMode;
  readonly hibernationMinutes?: number;
}

export type LiveReloadConfigReadResult =
  | { readonly status: "absent" }
  | { readonly status: "rejected"; readonly reason: string }
  | { readonly status: "loaded"; readonly config: LiveReloadConfig };

export type SynaraViteProbeResult = "synara" | "foreign" | "unreachable";

/**
 * Validates that a Live Reload UI URL is strictly an HTTP loopback root origin
 * (`http://localhost:*`, `http://127.0.0.1:*`, or `http://[::1]:*`) without
 * credentials, non-root pathname, query string, or fragment.
 */
export function normalizeLoopbackDevOrigin(raw: unknown): string | undefined {
  if (typeof raw !== "string") {
    return undefined;
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return undefined;
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return undefined;
  }
  if (
    parsed.protocol !== "http:" ||
    parsed.username !== "" ||
    parsed.password !== "" ||
    parsed.pathname !== "/" ||
    parsed.search !== "" ||
    parsed.hash !== "" ||
    !LOOPBACK_HOSTNAMES.has(parsed.hostname.toLowerCase())
  ) {
    return undefined;
  }
  return parsed.origin;
}

function isPathInsideDirectory(candidate: string, directory: string): boolean {
  const relative = Path.relative(directory, candidate);
  return relative !== "" && !relative.startsWith("..") && !Path.isAbsolute(relative);
}

function resolveExistingLocalPath(
  raw: unknown,
  kind: "directory" | "file",
): { readonly ok: true; readonly path: string } | { readonly ok: false; readonly reason: string } {
  if (typeof raw !== "string" || raw.trim().length === 0) {
    return { ok: false, reason: `must be a non-empty local ${kind} path` };
  }
  const trimmed = raw.trim();
  if (!Path.isAbsolute(trimmed)) {
    return { ok: false, reason: `must be an absolute local ${kind} path` };
  }
  try {
    const stats = FS.statSync(trimmed);
    const matchesKind = kind === "directory" ? stats.isDirectory() : stats.isFile();
    if (!matchesKind) {
      return { ok: false, reason: `does not point to an existing ${kind}: ${trimmed}` };
    }
    return { ok: true, path: FS.realpathSync(trimmed) };
  } catch {
    return { ok: false, reason: `does not exist on disk: ${trimmed}` };
  }
}

export function validateSynaraRepoLayout(
  repoRoot: string,
  existsSync: (targetPath: string) => boolean = FS.existsSync,
): { readonly ok: true } | { readonly ok: false; readonly reason: string } {
  const requiredFiles = [
    "package.json",
    "apps/web/package.json",
    "apps/server/package.json",
  ] as const;
  const missing = requiredFiles.filter((rel) => !existsSync(Path.join(repoRoot, rel)));
  if (missing.length > 0) {
    return {
      ok: false,
      reason: `Selected folder is not a Synara monorepo root (missing ${missing.join(", ")}).`,
    };
  }
  return { ok: true };
}

export function resolveDevPromptOverrideFilePath(repoRoot: string, key: string): string | null {
  const trimmedRoot = repoRoot.trim();
  const trimmedKey = key.trim();
  if (!trimmedRoot || !VALID_PROMPT_KEY_SET.has(trimmedKey)) {
    return null;
  }
  return Path.join(Path.resolve(trimmedRoot), DEV_PROMPTS_RELATIVE_DIR, `${trimmedKey}.md`);
}

export function listDevPromptOverrides(
  repoRoot: string | null | undefined,
): ReadonlyArray<DesktopLiveReloadPromptOverride> {
  if (!repoRoot?.trim()) {
    return [];
  }
  const resolvedRoot = Path.resolve(repoRoot.trim());
  const overrides: DesktopLiveReloadPromptOverride[] = [];
  for (const key of DEV_PROMPT_OVERRIDE_KEYS) {
    const filePath = Path.join(resolvedRoot, DEV_PROMPTS_RELATIVE_DIR, `${key}.md`);
    try {
      const stats = FS.statSync(filePath);
      if (stats.isFile()) {
        overrides.push({
          key,
          filePath,
          exists: true,
          sizeBytes: stats.size,
          updatedAt: new Date(stats.mtimeMs).toISOString(),
        });
        continue;
      }
    } catch {
      // File absent.
    }
    overrides.push({
      key,
      filePath,
      exists: false,
      sizeBytes: null,
      updatedAt: null,
    });
  }
  return overrides;
}

function resolveServerEntryField(
  raw: unknown,
  repoRoot: string | undefined,
  allowPendingInRepo: boolean,
):
  | { readonly ok: true; readonly value: string | undefined }
  | { readonly ok: false; readonly reason: string } {
  if (raw === undefined) {
    return { ok: true, value: undefined };
  }
  const existing = resolveExistingLocalPath(raw, "file");
  if (existing.ok) {
    return { ok: true, value: existing.path };
  }
  if (allowPendingInRepo && repoRoot && typeof raw === "string" && Path.isAbsolute(raw.trim())) {
    const resolved = Path.resolve(raw.trim());
    if (isPathInsideDirectory(resolved, repoRoot)) {
      return { ok: true, value: resolved };
    }
  }
  return { ok: false, reason: `"serverEntry" ${existing.reason}` };
}

function validateLiveReloadFileAccess(
  configPath: string,
  options?: {
    readonly platform?: NodeJS.Platform;
    readonly currentUid?: number | undefined;
  },
):
  | { readonly status: "ok" }
  | { readonly status: "absent" }
  | { readonly status: "rejected"; readonly reason: string } {
  let stats: FS.Stats;
  try {
    stats = FS.lstatSync(configPath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return { status: "absent" };
    }
    return {
      status: "rejected",
      reason: `unable to inspect ${LIVE_RELOAD_CONFIG_FILENAME}: ${
        error instanceof Error ? error.message : String(error)
      }`,
    };
  }

  if (!stats.isFile()) {
    return {
      status: "rejected",
      reason: `${LIVE_RELOAD_CONFIG_FILENAME} must be a regular file (not a symlink or directory)`,
    };
  }

  const platform = options?.platform ?? process.platform;
  if (platform === "win32") {
    return { status: "ok" };
  }

  const expectedUid =
    options && "currentUid" in options
      ? options.currentUid
      : typeof process.getuid === "function"
        ? process.getuid()
        : undefined;
  if (expectedUid !== undefined && stats.uid !== expectedUid) {
    return {
      status: "rejected",
      reason: `${LIVE_RELOAD_CONFIG_FILENAME} must be owned by the current user`,
    };
  }
  if ((stats.mode & 0o022) !== 0) {
    return {
      status: "rejected",
      reason: `${LIVE_RELOAD_CONFIG_FILENAME} must not be group- or world-writable (run chmod 600)`,
    };
  }
  return { status: "ok" };
}

function parseRepoRootField(
  record: Record<string, unknown>,
):
  | { readonly ok: true; readonly value: string | undefined }
  | { readonly ok: false; readonly reason: string } {
  if (record.repoRoot === undefined) {
    return { ok: true, value: undefined };
  }
  const resolved = resolveExistingLocalPath(record.repoRoot, "directory");
  if (!resolved.ok) {
    return { ok: false, reason: `"repoRoot" ${resolved.reason}` };
  }
  return { ok: true, value: resolved.path };
}

function parseWebModeField(
  raw: unknown,
):
  | { readonly ok: true; readonly value: DesktopLiveReloadWebMode | undefined }
  | { readonly ok: false; readonly reason: string } {
  if (raw === undefined) {
    return { ok: true, value: undefined };
  }
  if (raw === "static-hot-swap" || raw === "vite-hmr") {
    return { ok: true, value: raw };
  }
  return {
    ok: false,
    reason: `"webMode" in ${LIVE_RELOAD_CONFIG_FILENAME} must be "static-hot-swap" or "vite-hmr"`,
  };
}

function parseWatchModeField(
  raw: unknown,
):
  | { readonly ok: true; readonly value: DesktopLiveReloadWatchMode | undefined }
  | { readonly ok: false; readonly reason: string } {
  if (raw === undefined) {
    return { ok: true, value: undefined };
  }
  if (raw === "web-and-server" || raw === "web-only") {
    return { ok: true, value: raw };
  }
  return {
    ok: false,
    reason: `"watchMode" in ${LIVE_RELOAD_CONFIG_FILENAME} must be "web-and-server" or "web-only"`,
  };
}

function parseHibernationMinutesField(
  raw: unknown,
):
  | { readonly ok: true; readonly value: number | undefined }
  | { readonly ok: false; readonly reason: string } {
  if (raw === undefined) {
    return { ok: true, value: undefined };
  }
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw < 0 || raw > 24 * 60) {
    return {
      ok: false,
      reason: `"hibernationMinutes" in ${LIVE_RELOAD_CONFIG_FILENAME} must be a number between 0 and 1440`,
    };
  }
  return { ok: true, value: Math.round(raw) };
}

function parseOptionalBooleanField(
  raw: unknown,
  fieldName: string,
):
  | { readonly ok: true; readonly value: boolean | undefined }
  | { readonly ok: false; readonly reason: string } {
  if (raw === undefined || typeof raw === "boolean") {
    return { ok: true, value: raw };
  }
  return {
    ok: false,
    reason: `"${fieldName}" in ${LIVE_RELOAD_CONFIG_FILENAME} must be a boolean`,
  };
}

function parseWebDevUrlField(
  raw: unknown,
):
  | { readonly ok: true; readonly value: string | undefined }
  | { readonly ok: false; readonly reason: string } {
  if (raw === undefined) {
    return { ok: true, value: undefined };
  }
  const normalized = normalizeLoopbackDevOrigin(raw);
  if (!normalized) {
    return {
      ok: false,
      reason: `"webDevUrl" must be a loopback HTTP origin (http://localhost:*, http://127.0.0.1:*, or http://[::1]:*)`,
    };
  }
  return { ok: true, value: normalized };
}

function parseLiveReloadRecord(parsed: unknown): LiveReloadConfigReadResult {
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    return {
      status: "rejected",
      reason: `${LIVE_RELOAD_CONFIG_FILENAME} must contain a JSON object`,
    };
  }

  const record = parsed as Record<string, unknown>;
  const enabledField = parseOptionalBooleanField(record.enabled, "enabled");
  if (!enabledField.ok) return { status: "rejected", reason: enabledField.reason };
  const autoStartField = parseOptionalBooleanField(record.autoStart, "autoStart");
  if (!autoStartField.ok) return { status: "rejected", reason: autoStartField.reason };
  const webDevUrl = parseWebDevUrlField(record.webDevUrl);
  if (!webDevUrl.ok) return { status: "rejected", reason: webDevUrl.reason };
  const repoRoot = parseRepoRootField(record);
  if (!repoRoot.ok) return { status: "rejected", reason: repoRoot.reason };
  const webMode = parseWebModeField(record.webMode);
  if (!webMode.ok) return { status: "rejected", reason: webMode.reason };
  const watchMode = parseWatchModeField(record.watchMode);
  if (!watchMode.ok) return { status: "rejected", reason: watchMode.reason };
  const hibernationMinutes = parseHibernationMinutesField(record.hibernationMinutes);
  if (!hibernationMinutes.ok) return { status: "rejected", reason: hibernationMinutes.reason };

  const enabled = enabledField.value ?? false;
  const autoStart = autoStartField.value ?? (enabled && repoRoot.value !== undefined);
  const serverEntry = resolveServerEntryField(record.serverEntry, repoRoot.value, autoStart);
  if (!serverEntry.ok) return { status: "rejected", reason: serverEntry.reason };

  return {
    status: "loaded",
    config: {
      enabled,
      autoStart,
      repoRoot: repoRoot.value,
      webDevUrl: webDevUrl.value,
      serverEntry: serverEntry.value,
      ...(webMode.value !== undefined ? { webMode: webMode.value } : {}),
      ...(watchMode.value !== undefined ? { watchMode: watchMode.value } : {}),
      ...(hibernationMinutes.value !== undefined
        ? { hibernationMinutes: hibernationMinutes.value }
        : {}),
    },
  };
}

export function readLiveReloadConfig(
  configPath: string,
  options?: {
    readonly platform?: NodeJS.Platform;
    readonly currentUid?: number | undefined;
  },
): LiveReloadConfigReadResult {
  const access = validateLiveReloadFileAccess(configPath, options);
  if (access.status !== "ok") {
    return access;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(FS.readFileSync(configPath, "utf8"));
  } catch (error) {
    return {
      status: "rejected",
      reason: `failed to parse ${LIVE_RELOAD_CONFIG_FILENAME} as JSON: ${
        error instanceof Error ? error.message : String(error)
      }`,
    };
  }

  return parseLiveReloadRecord(parsed);
}

export function writeLiveReloadConfig(
  configPath: string,
  config: LiveReloadConfig,
  options?: { readonly platform?: NodeJS.Platform },
): LiveReloadConfig {
  const validated = parseLiveReloadRecord({
    enabled: config.enabled,
    autoStart: config.autoStart,
    ...(config.repoRoot ? { repoRoot: config.repoRoot } : {}),
    ...(config.webDevUrl ? { webDevUrl: config.webDevUrl } : {}),
    ...(config.serverEntry ? { serverEntry: config.serverEntry } : {}),
    ...(config.webMode !== undefined ? { webMode: config.webMode } : {}),
    ...(config.watchMode !== undefined ? { watchMode: config.watchMode } : {}),
    ...(config.hibernationMinutes !== undefined
      ? { hibernationMinutes: config.hibernationMinutes }
      : {}),
  });
  if (validated.status !== "loaded") {
    throw new Error(
      validated.status === "rejected" ? validated.reason : `Invalid ${LIVE_RELOAD_CONFIG_FILENAME}`,
    );
  }

  const dir = Path.dirname(configPath);
  FS.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const payload = {
    enabled: validated.config.enabled,
    autoStart: validated.config.autoStart,
    ...(validated.config.repoRoot ? { repoRoot: validated.config.repoRoot } : {}),
    webDevUrl: validated.config.webDevUrl ?? DEFAULT_LIVE_RELOAD_WEB_URL,
    ...(validated.config.serverEntry ? { serverEntry: validated.config.serverEntry } : {}),
    ...(validated.config.webMode !== undefined ? { webMode: validated.config.webMode } : {}),
    ...(validated.config.watchMode !== undefined ? { watchMode: validated.config.watchMode } : {}),
    ...(validated.config.hibernationMinutes !== undefined
      ? { hibernationMinutes: validated.config.hibernationMinutes }
      : {}),
  };
  FS.writeFileSync(configPath, `${JSON.stringify(payload, null, 2)}\n`, {
    encoding: "utf8",
    mode: 0o600,
  });
  if ((options?.platform ?? process.platform) !== "win32") {
    FS.chmodSync(configPath, 0o600);
  }
  return validated.config;
}

export interface BackendEntryResolution {
  readonly entry: string;
  readonly overridden: boolean;
  readonly fallbackReason: string | null;
}

export function inspectLiveReloadServerMigrationCompatibility(input: {
  readonly serverEntry: string;
  readonly repoRoot?: string | undefined;
  readonly expectedDigest: string | null | undefined;
  readonly readFileSync?: (filePath: string, encoding: BufferEncoding) => string;
}): string | null {
  if (!input.expectedDigest) {
    return null;
  }
  const read = input.readFileSync ?? FS.readFileSync;
  if (input.repoRoot) {
    const migrationsPath = Path.join(input.repoRoot, MIGRATION_RUNTIME_SOURCE_RELATIVE_PATH);
    try {
      const actualDigest = migrationRuntimeSourceDigest(read(migrationsPath, "utf8"));
      if (actualDigest !== input.expectedDigest) {
        return "Live Reload server skipped: checkout Migrations.ts differs from this Synara.app build. Using bundled server while Web UI HMR and prompt overrides stay active.";
      }
    } catch {
      // Fall through to inspecting the built bundle itself when Migrations.ts is absent.
    }
  }
  try {
    const bundleText = read(input.serverEntry, "utf8");
    if (!bundleText.includes(input.expectedDigest)) {
      return "Live Reload server skipped: built apps/server/dist/index.mjs has a different migration digest than this Synara.app build. Using bundled server while Web UI HMR and prompt overrides stay active.";
    }
  } catch (error) {
    return `Live Reload server skipped: unable to read ${input.serverEntry} (${
      error instanceof Error ? error.message : String(error)
    }). Using bundled server.`;
  }
  return null;
}

export function resolveBackendEntryPath(input: {
  readonly defaultEntry: string;
  readonly liveReloadConfig: LiveReloadConfig | null;
  readonly expectedMigrationDigest?: string | null;
  readonly disableOverrideReason?: string | null;
  readonly existsSync?: (targetPath: string) => boolean;
  readonly readFileSync?: (filePath: string, encoding: BufferEncoding) => string;
}): BackendEntryResolution {
  const exists = input.existsSync ?? FS.existsSync;
  const config = input.liveReloadConfig;
  if (!config?.enabled) {
    return { entry: input.defaultEntry, overridden: false, fallbackReason: null };
  }
  if (config.watchMode === "web-only") {
    return { entry: input.defaultEntry, overridden: false, fallbackReason: null };
  }
  if (input.disableOverrideReason) {
    return {
      entry: input.defaultEntry,
      overridden: false,
      fallbackReason: input.disableOverrideReason,
    };
  }
  const candidate =
    config.serverEntry ??
    (config.repoRoot ? Path.join(config.repoRoot, DEFAULT_SERVER_ENTRY_RELATIVE_PATH) : undefined);
  if (!candidate || !exists(candidate)) {
    return { entry: input.defaultEntry, overridden: false, fallbackReason: null };
  }
  const incompatibility = inspectLiveReloadServerMigrationCompatibility({
    serverEntry: candidate,
    repoRoot: config.repoRoot,
    expectedDigest: input.expectedMigrationDigest,
    ...(input.readFileSync ? { readFileSync: input.readFileSync } : {}),
  });
  if (incompatibility) {
    return {
      entry: input.defaultEntry,
      overridden: false,
      fallbackReason: incompatibility,
    };
  }
  return { entry: candidate, overridden: true, fallbackReason: null };
}

/**
 * Strictly gates `SYNARA_TRUSTED_DEV_ORIGIN` on `liveReloadConfig.enabled === true`.
 * Even if a persisted `webDevUrl` remains in `live-reload.json`, disabling Live Reload
 * prevents the backend from trusting that loopback origin.
 */
export function resolveTrustedDevOriginForBackend(input: {
  readonly isDevelopment: boolean;
  readonly liveReloadConfig: LiveReloadConfig | null;
  readonly activeLiveReloadUrl: string | null;
}): string | null {
  if (input.isDevelopment || !input.liveReloadConfig?.enabled) {
    return null;
  }
  if (input.activeLiveReloadUrl) {
    return input.activeLiveReloadUrl;
  }
  if ((input.liveReloadConfig.webMode ?? DEFAULT_LIVE_RELOAD_WEB_MODE) === "static-hot-swap") {
    return null;
  }
  return input.liveReloadConfig.webDevUrl ?? DEFAULT_LIVE_RELOAD_WEB_URL;
}

/**
 * Decides whether a Chromium `did-fail-load` event indicates the Live Reload Vite
 * dev server died or became unreachable mid-session and should fall back to the
 * bundled `app.asar` UI.
 */
export function shouldFallbackToBundledUiOnLoadFailure(input: {
  readonly isMainFrame: boolean;
  readonly errorCode: number;
  readonly validatedURL: string;
  readonly activeLiveReloadUrl: string | null;
}): boolean {
  if (!input.isMainFrame || input.errorCode === ERR_ABORTED || !input.activeLiveReloadUrl) {
    return false;
  }
  return input.validatedURL.startsWith(input.activeLiveReloadUrl);
}

/**
 * Resolves the packaged `node_modules` directory containing Electron-ABI native
 * addons (such as `node-pty`) so a Live Reload staged server running under
 * `ELECTRON_RUN_AS_NODE=1` can load compatible native binaries instead of the
 * repo checkout's host-Node/Bun build.
 */
export function resolvePackagedNodeModulesDir(input: {
  readonly isPackaged: boolean;
  readonly resourcesPath: string;
  readonly appRoot: string;
  readonly existsSync?: (targetPath: string) => boolean;
}): string | null {
  if (!input.isPackaged) {
    return null;
  }
  const exists = input.existsSync ?? FS.existsSync;
  const unpackedNodeModules = Path.join(input.resourcesPath, "app.asar.unpacked", "node_modules");
  if (exists(unpackedNodeModules)) {
    return unpackedNodeModules;
  }
  const appRootNodeModules = Path.join(input.appRoot, "node_modules");
  if (exists(appRootNodeModules)) {
    return appRootNodeModules;
  }
  return null;
}

export function resolveBunExecutable(options?: {
  readonly env?: NodeJS.ProcessEnv;
  readonly homeDir?: string;
  readonly platform?: NodeJS.Platform;
  readonly existsSync?: (targetPath: string) => boolean;
}): string {
  const platform = options?.platform ?? process.platform;
  const exists = options?.existsSync ?? FS.existsSync;
  const env = options?.env ?? process.env;
  const homeDir = options?.homeDir ?? OS.homedir();
  const binaryName = platform === "win32" ? "bun.exe" : "bun";

  const pathDirs = (env.PATH ?? "").split(Path.delimiter).filter(Boolean);
  const candidates = [
    ...pathDirs.map((dir) => Path.join(dir, binaryName)),
    Path.join(homeDir, ".bun", "bin", binaryName),
    ...(platform === "darwin" ? ["/opt/homebrew/bin/bun", "/usr/local/bin/bun"] : []),
  ];

  for (const candidate of candidates) {
    if (exists(candidate)) {
      return candidate;
    }
  }
  return binaryName;
}

function isSynaraViteResponse(
  statusCode: number,
  headers: Http.IncomingHttpHeaders,
  bodySample: string,
): boolean {
  const markerHeader = headers["x-synara-vite"];
  if (typeof markerHeader === "string" && markerHeader.trim().length > 0) {
    return statusCode >= 200 && statusCode < 400;
  }
  if (statusCode !== 200) {
    return false;
  }
  const hasViteClient = bodySample.includes("/@vite/client");
  const hasSynaraApp =
    bodySample.includes("src/bootstrap.ts") ||
    bodySample.includes("Synara") ||
    bodySample.includes("synara-boot-preload");
  return hasViteClient && hasSynaraApp;
}

/**
 * Probes a loopback HTTP URL and verifies whether it is actually serving
 * Synara's Vite dev server (`"synara"`), an unrelated HTTP server (`"foreign"`),
 * or not listening at all (`"unreachable"`).
 */
export function probeSynaraViteServer(
  rawUrl: string,
  options?: {
    readonly timeoutMs?: number;
  },
): Promise<SynaraViteProbeResult> {
  const normalized = normalizeLoopbackDevOrigin(rawUrl);
  if (!normalized) {
    return Promise.resolve("unreachable");
  }
  const timeoutMs = options?.timeoutMs ?? DEFAULT_PROBE_TIMEOUT_MS;
  return new Promise<SynaraViteProbeResult>((resolve) => {
    let settled = false;
    const finish = (result: SynaraViteProbeResult): void => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    const request = Http.request(
      normalized,
      {
        method: "GET",
        headers: { Connection: "close", Accept: "text/html,application/json" },
        timeout: timeoutMs,
      },
      (response) => {
        const status = response.statusCode ?? 0;
        const headers = response.headers;
        if (typeof headers["x-synara-vite"] === "string" && headers["x-synara-vite"].trim()) {
          response.destroy();
          finish(status >= 200 && status < 400 ? "synara" : "foreign");
          return;
        }
        let body = "";
        response.setEncoding("utf8");
        response.on("data", (chunk: string) => {
          if (body.length < MAX_PROBE_BODY_BYTES) {
            body += chunk.slice(0, MAX_PROBE_BODY_BYTES - body.length);
          }
          if (body.length >= MAX_PROBE_BODY_BYTES) {
            response.destroy();
            finish(isSynaraViteResponse(status, headers, body) ? "synara" : "foreign");
          }
        });
        response.on("end", () => {
          finish(isSynaraViteResponse(status, headers, body) ? "synara" : "foreign");
        });
        response.on("error", () => {
          finish("unreachable");
        });
      },
    );

    request.on("timeout", () => {
      request.destroy();
      finish("unreachable");
    });
    request.on("error", () => {
      finish("unreachable");
    });
    request.end();
  });
}

export async function probeLoopbackWebDevUrl(
  rawUrl: string,
  options?: {
    readonly timeoutMs?: number;
  },
): Promise<boolean> {
  return (await probeSynaraViteServer(rawUrl, options)) === "synara";
}

export function findAvailableLoopbackPort(options?: { readonly host?: string }): Promise<number> {
  const host = options?.host ?? "127.0.0.1";
  return new Promise<number>((resolve, reject) => {
    const server = Net.createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, host, () => {
      const address = server.address();
      const port = address && typeof address !== "string" ? address.port : 0;
      server.close((closeError) => {
        if (closeError) {
          reject(closeError);
          return;
        }
        if (port <= 0) {
          reject(new Error("Could not allocate an ephemeral loopback port."));
          return;
        }
        resolve(port);
      });
    });
  });
}
