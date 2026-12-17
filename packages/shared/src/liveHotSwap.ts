import { randomBytes } from "node:crypto";
import * as fs from "node:fs/promises";
import * as path from "node:path";

export const LIVE_HOT_SWAP_DIR = ".synara-live";
export const LIVE_WEB_SUBDIR = "web";
export const LIVE_SERVER_SUBDIR = "server";
export const LIVE_CURRENT_LINK = "current";
export const LIVE_MANIFEST_FILENAME = "manifest.json";
export const LIVE_STAGE_PREFIX = ".stage-";
export const DEFAULT_LIVE_WEB_KEEP_BUILDS = 3;

const BUILD_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u;
const RESERVED_BUILD_DIR_NAMES: ReadonlySet<string> = new Set([
  LIVE_CURRENT_LINK,
  LIVE_MANIFEST_FILENAME,
]);
const STALE_STAGE_MAX_AGE_MS = 10 * 60_000;

export interface LiveWebBuildManifest {
  readonly buildId: string;
  readonly gitSha: string | null;
  readonly builtAt: string;
}

export interface LiveServerBuildManifest {
  readonly buildId: string;
  readonly gitSha: string | null;
  readonly builtAt: string;
  readonly entry: string;
}

export interface ResolvedLiveWebDir {
  readonly dir: string;
  readonly webRoot: string;
  readonly manifest: LiveWebBuildManifest;
}

export function isValidLiveBuildId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    BUILD_ID_PATTERN.test(value) &&
    !RESERVED_BUILD_DIR_NAMES.has(value)
  );
}

export function generateLiveBuildId(
  gitSha?: string | null,
  now: Date = new Date(),
  randomHex: string = randomBytes(2).toString("hex"),
): string {
  const iso = now.toISOString();
  const compactTimestamp = iso.slice(0, 19).replaceAll("-", "").replaceAll(":", "") + "Z";
  const normalizedSha =
    typeof gitSha === "string" && /^[A-Za-z0-9._-]+$/u.test(gitSha.trim())
      ? gitSha.trim().slice(0, 12)
      : "local";
  return `${compactTimestamp}-${normalizedSha}-${randomHex}`;
}

export function resolveLiveRoot(repoRoot: string): string {
  return path.join(path.resolve(repoRoot), LIVE_HOT_SWAP_DIR);
}

export function resolveLiveWebRoot(repoRoot: string): string {
  return path.join(resolveLiveRoot(repoRoot), LIVE_WEB_SUBDIR);
}

export function resolveLiveWebCurrentDir(repoRoot: string): string {
  return path.join(resolveLiveWebRoot(repoRoot), LIVE_CURRENT_LINK);
}

export function resolveLiveWebManifestPath(repoRoot: string): string {
  return path.join(resolveLiveWebRoot(repoRoot), LIVE_MANIFEST_FILENAME);
}

export function resolveLiveServerRoot(repoRoot: string): string {
  return path.join(resolveLiveRoot(repoRoot), LIVE_SERVER_SUBDIR);
}

export function resolveLiveServerCurrentDir(repoRoot: string): string {
  return path.join(resolveLiveServerRoot(repoRoot), LIVE_CURRENT_LINK);
}

export function resolveLiveServerManifestPath(repoRoot: string): string {
  return path.join(resolveLiveServerRoot(repoRoot), LIVE_MANIFEST_FILENAME);
}

export function parseLiveWebBuildManifest(raw: unknown): LiveWebBuildManifest | null {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return null;
  }
  const record = raw as Record<string, unknown>;
  if (!isValidLiveBuildId(record.buildId)) {
    return null;
  }
  if (typeof record.builtAt !== "string" || record.builtAt.trim().length === 0) {
    return null;
  }
  const gitSha =
    record.gitSha === undefined || record.gitSha === null
      ? null
      : typeof record.gitSha === "string" && record.gitSha.trim().length > 0
        ? record.gitSha.trim()
        : null;
  return {
    buildId: record.buildId,
    gitSha,
    builtAt: record.builtAt.trim(),
  };
}

export function parseLiveServerBuildManifest(raw: unknown): LiveServerBuildManifest | null {
  const base = parseLiveWebBuildManifest(raw);
  if (!base) {
    return null;
  }
  const record = raw as Record<string, unknown>;
  if (typeof record.entry !== "string" || record.entry.trim().length === 0) {
    return null;
  }
  return {
    ...base,
    entry: record.entry.trim(),
  };
}

export async function readLiveWebBuildManifest(
  repoRoot: string,
): Promise<LiveWebBuildManifest | null> {
  try {
    const text = await fs.readFile(resolveLiveWebManifestPath(repoRoot), "utf8");
    return parseLiveWebBuildManifest(JSON.parse(text));
  } catch {
    return null;
  }
}

export async function readLiveServerBuildManifest(
  repoRoot: string,
): Promise<LiveServerBuildManifest | null> {
  try {
    const text = await fs.readFile(resolveLiveServerManifestPath(repoRoot), "utf8");
    return parseLiveServerBuildManifest(JSON.parse(text));
  } catch {
    return null;
  }
}

export async function writeJsonAtomically(targetPath: string, payload: unknown): Promise<void> {
  const parentDir = path.dirname(targetPath);
  await fs.mkdir(parentDir, { recursive: true });
  const tempPath = `${targetPath}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
  try {
    await fs.writeFile(tempPath, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
    await fs.rename(tempPath, targetPath);
  } catch (error) {
    await fs.rm(tempPath, { force: true }).catch(() => undefined);
    throw error;
  }
}

export async function flipSymlinkAtomically(
  target: string,
  linkPath: string,
  platform: NodeJS.Platform = process.platform,
): Promise<void> {
  const parentDir = path.dirname(linkPath);
  await fs.mkdir(parentDir, { recursive: true });
  const tempLink = `${linkPath}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
  try {
    if (platform === "win32") {
      const resolvedTarget = path.resolve(parentDir, target);
      await fs.symlink(resolvedTarget, tempLink, "junction");
      await fs.rm(linkPath, { recursive: true, force: true }).catch(() => undefined);
      await fs.rename(tempLink, linkPath);
      return;
    }
    await fs.symlink(target, tempLink);
    await fs.rename(tempLink, linkPath);
  } catch (error) {
    await fs.rm(tempLink, { recursive: true, force: true }).catch(() => undefined);
    throw error;
  }
}

function isStrictChildPath(candidate: string, parent: string): boolean {
  const prefix = parent.endsWith(path.sep) ? parent : `${parent}${path.sep}`;
  return candidate.startsWith(prefix);
}

export async function resolveValidLiveWebDir(repoRoot: string): Promise<ResolvedLiveWebDir | null> {
  const manifest = await readLiveWebBuildManifest(repoRoot);
  if (!manifest) {
    return null;
  }
  const webRoot = resolveLiveWebRoot(repoRoot);
  const currentLink = resolveLiveWebCurrentDir(repoRoot);
  try {
    const [realWebRoot, realCurrent] = await Promise.all([
      fs.realpath(webRoot),
      fs.realpath(currentLink),
    ]);
    if (!isStrictChildPath(realCurrent, realWebRoot)) {
      return null;
    }
    const indexStat = await fs.stat(path.join(realCurrent, "index.html"));
    if (!indexStat.isFile() || indexStat.size <= 0) {
      return null;
    }
    return {
      dir: realCurrent,
      webRoot: realWebRoot,
      manifest,
    };
  } catch {
    return null;
  }
}

export async function resolveLiveWebRetainedAsset(
  repoRoot: string,
  relativeAssetPath: string,
): Promise<string | null> {
  const normalized = path.posix
    .normalize(relativeAssetPath.replaceAll("\\", "/"))
    .replace(/^\/+/, "");
  if (!normalized.startsWith("assets/") || normalized.includes("..") || normalized.includes("\0")) {
    return null;
  }
  const webRoot = resolveLiveWebRoot(repoRoot);
  let realWebRoot: string;
  let entries: Array<{ readonly name: string; readonly isDir: boolean }>;
  try {
    realWebRoot = await fs.realpath(webRoot);
    const dirents = await fs.readdir(realWebRoot, { withFileTypes: true });
    entries = dirents
      .filter((entry) => entry.isDirectory() && isValidLiveBuildId(entry.name))
      .map((entry) => ({ name: entry.name, isDir: true }))
      .toSorted((a, b) => b.name.localeCompare(a.name));
  } catch {
    return null;
  }
  for (const entry of entries) {
    const candidate = path.join(realWebRoot, entry.name, normalized);
    try {
      const realCandidate = await fs.realpath(candidate);
      if (!isStrictChildPath(realCandidate, realWebRoot)) {
        continue;
      }
      const stat = await fs.stat(realCandidate);
      if (stat.isFile()) {
        return realCandidate;
      }
    } catch {
      continue;
    }
  }
  return null;
}

async function collectPinnedBuildIds(
  rootDir: string,
  initialPinned?: ReadonlySet<string>,
): Promise<Set<string>> {
  const pinned = new Set<string>(initialPinned ?? []);
  try {
    const manifestText = await fs.readFile(path.join(rootDir, LIVE_MANIFEST_FILENAME), "utf8");
    const parsed = parseLiveWebBuildManifest(JSON.parse(manifestText));
    if (parsed) pinned.add(parsed.buildId);
  } catch {
    undefined;
  }
  try {
    const realCurrent = await fs.realpath(path.join(rootDir, LIVE_CURRENT_LINK));
    const currentName = path.basename(realCurrent);
    if (isValidLiveBuildId(currentName)) pinned.add(currentName);
  } catch {
    undefined;
  }
  return pinned;
}

async function pruneStaleStageDir(stagePath: string, nowMs: number): Promise<void> {
  try {
    const stat = await fs.stat(stagePath);
    if (nowMs - stat.mtimeMs > STALE_STAGE_MAX_AGE_MS) {
      await fs.rm(stagePath, { recursive: true, force: true });
    }
  } catch {
    undefined;
  }
}

async function listLiveBuildDirs(
  rootDir: string,
  nowMs: number,
): Promise<Array<{ readonly name: string; readonly mtimeMs: number }>> {
  let dirents;
  try {
    dirents = await fs.readdir(rootDir, { withFileTypes: true });
  } catch {
    return [];
  }
  const builds: Array<{ readonly name: string; readonly mtimeMs: number }> = [];
  for (const entry of dirents) {
    if (entry.name.startsWith(LIVE_STAGE_PREFIX)) {
      await pruneStaleStageDir(path.join(rootDir, entry.name), nowMs);
      continue;
    }
    if (!entry.isDirectory() || !isValidLiveBuildId(entry.name)) {
      continue;
    }
    const stat = await fs.stat(path.join(rootDir, entry.name)).catch(() => null);
    if (stat) {
      builds.push({ name: entry.name, mtimeMs: stat.mtimeMs });
    }
  }
  return builds.toSorted((a, b) => b.mtimeMs - a.mtimeMs || b.name.localeCompare(a.name));
}

export async function pruneLiveBuilds(input: {
  readonly rootDir: string;
  readonly keepCount?: number;
  readonly pinnedBuildIds?: ReadonlySet<string>;
  readonly nowMs?: number;
}): Promise<string[]> {
  const keepCount = Math.max(1, input.keepCount ?? DEFAULT_LIVE_WEB_KEEP_BUILDS);
  const nowMs = input.nowMs ?? Date.now();
  const [pinned, builds] = await Promise.all([
    collectPinnedBuildIds(input.rootDir, input.pinnedBuildIds),
    listLiveBuildDirs(input.rootDir, nowMs),
  ]);
  const kept = new Set<string>([
    ...builds.slice(0, keepCount).map((entry) => entry.name),
    ...pinned,
  ]);
  const removed: string[] = [];
  for (const build of builds) {
    if (kept.has(build.name)) continue;
    const ok = await fs
      .rm(path.join(input.rootDir, build.name), { recursive: true, force: true })
      .then(() => true)
      .catch(() => false);
    if (ok) removed.push(build.name);
  }
  return removed;
}

export interface CommitLiveWebBuildResult {
  readonly buildDir: string;
  readonly currentLink: string;
  readonly manifestPath: string;
  readonly manifest: LiveWebBuildManifest;
  readonly pruned: readonly string[];
}

export async function commitLiveWebBuild(input: {
  readonly repoRoot: string;
  readonly stagedDir: string;
  readonly buildId: string;
  readonly gitSha: string | null;
  readonly builtAt?: string;
  readonly keepBuilds?: number;
}): Promise<CommitLiveWebBuildResult> {
  if (!isValidLiveBuildId(input.buildId)) {
    throw new Error(`Invalid live web buildId: ${input.buildId}`);
  }
  const stagedIndex = path.join(input.stagedDir, "index.html");
  const indexStat = await fs.stat(stagedIndex).catch(() => null);
  if (!indexStat || !indexStat.isFile() || indexStat.size <= 0) {
    throw new Error(`Staged web build is missing a non-empty index.html: ${input.stagedDir}`);
  }

  const webRoot = resolveLiveWebRoot(input.repoRoot);
  const buildDir = path.join(webRoot, input.buildId);
  const currentLink = resolveLiveWebCurrentDir(input.repoRoot);
  const manifestPath = resolveLiveWebManifestPath(input.repoRoot);
  const manifest: LiveWebBuildManifest = {
    buildId: input.buildId,
    gitSha: input.gitSha,
    builtAt: input.builtAt ?? new Date().toISOString(),
  };

  await fs.mkdir(webRoot, { recursive: true });
  await fs.rm(buildDir, { recursive: true, force: true });
  await fs.rename(input.stagedDir, buildDir);
  await flipSymlinkAtomically(input.buildId, currentLink);
  await writeJsonAtomically(manifestPath, manifest);
  const pruned = await pruneLiveBuilds({
    rootDir: webRoot,
    keepCount: input.keepBuilds ?? DEFAULT_LIVE_WEB_KEEP_BUILDS,
    pinnedBuildIds: new Set([input.buildId]),
  });

  return {
    buildDir,
    currentLink,
    manifestPath,
    manifest,
    pruned,
  };
}

export async function syncDirectoryFilesAtomically(
  sourceDir: string,
  targetDir: string,
): Promise<void> {
  await fs.mkdir(targetDir, { recursive: true });
  const entries = await fs.readdir(sourceDir, { withFileTypes: true });
  for (const entry of entries) {
    const srcPath = path.join(sourceDir, entry.name);
    const destPath = path.join(targetDir, entry.name);
    if (entry.isDirectory()) {
      await syncDirectoryFilesAtomically(srcPath, destPath);
      continue;
    }
    if (!entry.isFile()) {
      continue;
    }
    const stat = await fs.stat(srcPath);
    const tempPath = `${destPath}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
    try {
      await fs.copyFile(srcPath, tempPath);
      if (process.platform !== "win32") {
        await fs.chmod(tempPath, stat.mode & 0o777);
      }
      await fs.rename(tempPath, destPath);
    } catch (error) {
      await fs.rm(tempPath, { force: true }).catch(() => undefined);
      throw error;
    }
  }
}

export interface CommitLiveServerBuildResult {
  readonly buildDir: string;
  readonly currentLink: string;
  readonly manifestPath: string;
  readonly manifest: LiveServerBuildManifest;
  readonly pruned: readonly string[];
}

export async function commitLiveServerBuild(input: {
  readonly repoRoot: string;
  readonly stagedDir: string;
  readonly buildId: string;
  readonly gitSha: string | null;
  readonly builtAt?: string;
  readonly keepBuilds?: number;
  readonly syncToServerDist?: boolean;
}): Promise<CommitLiveServerBuildResult> {
  if (!isValidLiveBuildId(input.buildId)) {
    throw new Error(`Invalid live server buildId: ${input.buildId}`);
  }
  const stagedEntry = path.join(input.stagedDir, "index.mjs");
  const entryStat = await fs.stat(stagedEntry).catch(() => null);
  if (!entryStat || !entryStat.isFile() || entryStat.size <= 0) {
    throw new Error(`Staged server build is missing a non-empty index.mjs: ${input.stagedDir}`);
  }

  const serverRoot = resolveLiveServerRoot(input.repoRoot);
  const buildDir = path.join(serverRoot, input.buildId);
  const currentLink = resolveLiveServerCurrentDir(input.repoRoot);
  const manifestPath = resolveLiveServerManifestPath(input.repoRoot);
  const targetDistDir = path.join(path.resolve(input.repoRoot), "apps/server/dist");

  if (input.syncToServerDist !== false) {
    await syncDirectoryFilesAtomically(input.stagedDir, targetDistDir);
  }

  await fs.mkdir(serverRoot, { recursive: true });
  await fs.rm(buildDir, { recursive: true, force: true });
  await fs.rename(input.stagedDir, buildDir);
  await flipSymlinkAtomically(input.buildId, currentLink);

  const manifest: LiveServerBuildManifest = {
    buildId: input.buildId,
    gitSha: input.gitSha,
    builtAt: input.builtAt ?? new Date().toISOString(),
    entry: path.join(targetDistDir, "index.mjs"),
  };
  await writeJsonAtomically(manifestPath, manifest);
  const pruned = await pruneLiveBuilds({
    rootDir: serverRoot,
    keepCount: input.keepBuilds ?? DEFAULT_LIVE_WEB_KEEP_BUILDS,
    pinnedBuildIds: new Set([input.buildId]),
  });

  return {
    buildDir,
    currentLink,
    manifestPath,
    manifest,
    pruned,
  };
}
