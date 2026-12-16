// FILE: liveReloadConfig.ts
// Purpose: Loads, validates, and writes ~/.synara/userdata/live-reload.json (mode 0600)
//          for daily-driver packaged Synara.app Live Reload.
// Layer: Desktop main-process security/configuration helper
// Exports: LIVE_RELOAD_CONFIG_FILENAME, DEFAULT_LIVE_RELOAD_WEB_URL,
//          normalizeLoopbackDevOrigin, readLiveReloadConfig, writeLiveReloadConfig,
//          resolveBackendEntryPath, probeLoopbackWebDevUrl, resolveBunExecutable

import * as FS from "node:fs";
import * as Http from "node:http";
import * as OS from "node:os";
import * as Path from "node:path";

import {
  MIGRATION_RUNTIME_SOURCE_RELATIVE_PATH,
  migrationRuntimeSourceDigest,
} from "@synara/shared/migrationRecovery";

export const LIVE_RELOAD_CONFIG_FILENAME = "live-reload.json";
export const DEFAULT_LIVE_RELOAD_WEB_URL = "http://localhost:5733";
const DEFAULT_PROBE_TIMEOUT_MS = 800;
const DEFAULT_SERVER_ENTRY_RELATIVE_PATH = "apps/server/dist/index.mjs";

const LOOPBACK_HOSTNAMES: ReadonlySet<string> = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

export interface LiveReloadConfig {
  readonly enabled: boolean;
  readonly autoStart: boolean;
  readonly repoRoot: string | undefined;
  readonly webDevUrl: string | undefined;
  readonly serverEntry: string | undefined;
}

export type LiveReloadConfigReadResult =
  | { readonly status: "absent" }
  | { readonly status: "rejected"; readonly reason: string }
  | { readonly status: "loaded"; readonly config: LiveReloadConfig };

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

function parseLiveReloadRecord(parsed: unknown): LiveReloadConfigReadResult {
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    return {
      status: "rejected",
      reason: `${LIVE_RELOAD_CONFIG_FILENAME} must contain a JSON object`,
    };
  }

  const record = parsed as Record<string, unknown>;
  if (record.enabled !== undefined && typeof record.enabled !== "boolean") {
    return {
      status: "rejected",
      reason: `"enabled" in ${LIVE_RELOAD_CONFIG_FILENAME} must be a boolean`,
    };
  }
  if (record.autoStart !== undefined && typeof record.autoStart !== "boolean") {
    return {
      status: "rejected",
      reason: `"autoStart" in ${LIVE_RELOAD_CONFIG_FILENAME} must be a boolean`,
    };
  }

  const webDevUrl =
    record.webDevUrl === undefined ? undefined : normalizeLoopbackDevOrigin(record.webDevUrl);
  if (record.webDevUrl !== undefined && !webDevUrl) {
    return {
      status: "rejected",
      reason: `"webDevUrl" must be a loopback HTTP origin (http://localhost:*, http://127.0.0.1:*, or http://[::1]:*)`,
    };
  }

  const repoRoot = parseRepoRootField(record);
  if (!repoRoot.ok) {
    return { status: "rejected", reason: repoRoot.reason };
  }

  const enabled = record.enabled ?? false;
  const autoStart = record.autoStart ?? (enabled && repoRoot.value !== undefined);
  const serverEntry = resolveServerEntryField(record.serverEntry, repoRoot.value, autoStart);
  if (!serverEntry.ok) {
    return { status: "rejected", reason: serverEntry.reason };
  }

  return {
    status: "loaded",
    config: {
      enabled,
      autoStart,
      repoRoot: repoRoot.value,
      webDevUrl,
      serverEntry: serverEntry.value,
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

export function probeLoopbackWebDevUrl(
  rawUrl: string,
  options?: {
    readonly timeoutMs?: number;
  },
): Promise<boolean> {
  const normalized = normalizeLoopbackDevOrigin(rawUrl);
  if (!normalized) {
    return Promise.resolve(false);
  }
  const timeoutMs = options?.timeoutMs ?? DEFAULT_PROBE_TIMEOUT_MS;
  return new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (reachable: boolean): void => {
      if (settled) return;
      settled = true;
      resolve(reachable);
    };

    const request = Http.request(
      normalized,
      {
        method: "GET",
        headers: { Connection: "close" },
        timeout: timeoutMs,
      },
      (response) => {
        const status = response.statusCode ?? 0;
        response.destroy();
        finish(status >= 200 && status < 500);
      },
    );

    request.on("timeout", () => {
      request.destroy();
      finish(false);
    });
    request.on("error", () => {
      finish(false);
    });
    request.end();
  });
}
