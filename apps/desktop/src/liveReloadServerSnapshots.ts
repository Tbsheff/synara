// FILE: liveReloadServerSnapshots.ts
// Purpose: Atomic per-generation staging and cleanup of apps/server/dist snapshots
//          (including dist subdirectories like device-helper) using async fs.promises
//          with COPYFILE_FICLONE so tsdown --watch rebuilds never block Electron's
//          main thread or mutate chunks beneath a running Node backend.
// Layer: Desktop Live Reload filesystem helper
// Exports: LIVE_RELOAD_SERVER_SNAPSHOT_PREFIX, LIVE_RELOAD_SERVER_STAGE_PREFIX,
//          StagedServerSnapshot, computeServerDistFingerprint,
//          computeServerDistFingerprintAsync, stageServerDistSnapshot,
//          stageServerDistSnapshotAsync, pruneServerDistSnapshots,
//          pruneServerDistSnapshotsAsync, isServerDistSnapshotDir

import { createHash } from "node:crypto";
import * as FS from "node:fs";
import * as Path from "node:path";

export const LIVE_RELOAD_SERVER_SNAPSHOT_PREFIX = ".synara-live-reload-dist-";
export const LIVE_RELOAD_SERVER_STAGE_PREFIX = ".synara-live-reload-stage-";

const SNAPSHOT_FILE_EXTENSIONS: ReadonlySet<string> = new Set([
  ".mjs",
  ".js",
  ".cjs",
  ".json",
  ".map",
]);

// `dist/client` contains the full static web bundle (only used by CLI mode);
// Live Reload serves web from Vite or app.asar, so skipping it keeps snapshots tiny.
const EXCLUDED_SUBDIRECTORIES: ReadonlySet<string> = new Set(["client"]);

export interface StagedServerSnapshot {
  readonly sourceDistDir: string;
  readonly dir: string;
  readonly entry: string;
  readonly fingerprint: string;
}

export function isServerDistSnapshotDir(dirPath: string): boolean {
  return Path.basename(dirPath).startsWith(LIVE_RELOAD_SERVER_SNAPSHOT_PREFIX);
}

function isSnapshotRuntimeFile(name: string): boolean {
  const ext = Path.extname(name).toLowerCase();
  return SNAPSHOT_FILE_EXTENSIONS.has(ext);
}

interface SnapshotEntry {
  readonly relativePath: string;
  readonly isSubdirFile: boolean;
}

function shouldSkipSubdirectory(relativeDir: string, entryName: string): boolean {
  return !relativeDir && EXCLUDED_SUBDIRECTORIES.has(entryName);
}

function shouldIncludeFile(relativeDir: string, entryName: string): boolean {
  return relativeDir.length > 0 || isSnapshotRuntimeFile(entryName);
}

function joinRelative(relativeDir: string, entryName: string): string {
  return relativeDir ? Path.join(relativeDir, entryName) : entryName;
}

function sortRootEntries(relativeDir: string, out: SnapshotEntry[]): SnapshotEntry[] {
  if (!relativeDir) {
    out.sort((a, b) => a.relativePath.localeCompare(b.relativePath));
  }
  return out;
}

function collectSnapshotEntriesSync(
  rootDir: string,
  relativeDir = "",
  out: SnapshotEntry[] = [],
): SnapshotEntry[] | null {
  const currentDir = relativeDir ? Path.join(rootDir, relativeDir) : rootDir;
  let entries: FS.Dirent[];
  try {
    entries = FS.readdirSync(currentDir, { withFileTypes: true });
  } catch {
    return null;
  }
  for (const entry of entries) {
    const relPath = joinRelative(relativeDir, entry.name);
    if (entry.isDirectory()) {
      if (shouldSkipSubdirectory(relativeDir, entry.name)) continue;
      if (collectSnapshotEntriesSync(rootDir, relPath, out) === null) return null;
      continue;
    }
    if (entry.isFile() && shouldIncludeFile(relativeDir, entry.name)) {
      out.push({ relativePath: relPath, isSubdirFile: relativeDir.length > 0 });
    }
  }
  return sortRootEntries(relativeDir, out);
}

async function collectSnapshotEntriesAsync(
  rootDir: string,
  relativeDir = "",
  out: SnapshotEntry[] = [],
): Promise<SnapshotEntry[] | null> {
  const currentDir = relativeDir ? Path.join(rootDir, relativeDir) : rootDir;
  let entries: FS.Dirent[];
  try {
    entries = await FS.promises.readdir(currentDir, { withFileTypes: true });
  } catch {
    return null;
  }
  for (const entry of entries) {
    const relPath = joinRelative(relativeDir, entry.name);
    if (entry.isDirectory()) {
      if (shouldSkipSubdirectory(relativeDir, entry.name)) continue;
      if ((await collectSnapshotEntriesAsync(rootDir, relPath, out)) === null) return null;
      continue;
    }
    if (entry.isFile() && shouldIncludeFile(relativeDir, entry.name)) {
      out.push({ relativePath: relPath, isSubdirFile: relativeDir.length > 0 });
    }
  }
  return sortRootEntries(relativeDir, out);
}

export function computeServerDistFingerprint(
  distDir: string,
  entryFileName = "index.mjs",
): string | null {
  const entries = collectSnapshotEntriesSync(distDir);
  if (!entries || !entries.some((entry) => entry.relativePath === entryFileName)) {
    return null;
  }
  const parts: string[] = [];
  for (const entry of entries) {
    let bytes: Buffer;
    try {
      bytes = FS.readFileSync(Path.join(distDir, entry.relativePath));
    } catch {
      return null;
    }
    if (entry.relativePath === entryFileName && bytes.length === 0) {
      return null;
    }
    const digest = createHash("sha256").update(bytes).digest("hex");
    parts.push(`${entry.relativePath}:${bytes.length}:${digest}`);
  }
  return parts.join("\n");
}

export async function computeServerDistFingerprintAsync(
  distDir: string,
  entryFileName = "index.mjs",
): Promise<string | null> {
  const entries = await collectSnapshotEntriesAsync(distDir);
  if (!entries || !entries.some((entry) => entry.relativePath === entryFileName)) {
    return null;
  }
  const parts: string[] = [];
  for (const entry of entries) {
    let bytes: Buffer;
    try {
      bytes = await FS.promises.readFile(Path.join(distDir, entry.relativePath));
    } catch {
      return null;
    }
    if (entry.relativePath === entryFileName && bytes.length === 0) {
      return null;
    }
    const digest = createHash("sha256").update(bytes).digest("hex");
    parts.push(`${entry.relativePath}:${bytes.length}:${digest}`);
  }
  return parts.join("\n");
}

function copyFileFastSync(src: string, dest: string): void {
  try {
    FS.copyFileSync(src, dest, FS.constants.COPYFILE_FICLONE);
  } catch {
    FS.copyFileSync(src, dest);
  }
}

async function copyFileFastAsync(src: string, dest: string): Promise<void> {
  try {
    await FS.promises.copyFile(src, dest, FS.constants.COPYFILE_FICLONE);
  } catch {
    await FS.promises.copyFile(src, dest);
  }
}

export function stageServerDistSnapshot(input: {
  readonly sourceDistDir: string;
  readonly entryFileName?: string;
  readonly generation: number;
  readonly nowMs: number;
  readonly onBeforeVerify?: () => void;
}): StagedServerSnapshot | null {
  const entryFileName = input.entryFileName ?? "index.mjs";
  const resolvedSource = Path.resolve(input.sourceDistDir);
  const beforeFingerprint = computeServerDistFingerprint(resolvedSource, entryFileName);
  if (!beforeFingerprint) {
    return null;
  }

  const entries = collectSnapshotEntriesSync(resolvedSource);
  if (!entries) {
    return null;
  }

  const parentDir = Path.dirname(resolvedSource);
  const suffix = `${input.generation}-${input.nowMs}`;
  const stageDir = Path.join(parentDir, `${LIVE_RELOAD_SERVER_STAGE_PREFIX}${suffix}`);
  const finalDir = Path.join(parentDir, `${LIVE_RELOAD_SERVER_SNAPSHOT_PREFIX}${suffix}`);

  try {
    FS.rmSync(stageDir, { recursive: true, force: true });
    FS.mkdirSync(stageDir, { recursive: true });
    for (const entry of entries) {
      const srcPath = Path.join(resolvedSource, entry.relativePath);
      const destPath = Path.join(stageDir, entry.relativePath);
      if (entry.isSubdirFile) {
        FS.mkdirSync(Path.dirname(destPath), { recursive: true });
      }
      copyFileFastSync(srcPath, destPath);
    }
    input.onBeforeVerify?.();
    const afterFingerprint = computeServerDistFingerprint(resolvedSource, entryFileName);
    if (!afterFingerprint || afterFingerprint !== beforeFingerprint) {
      FS.rmSync(stageDir, { recursive: true, force: true });
      return null;
    }
    FS.rmSync(finalDir, { recursive: true, force: true });
    FS.renameSync(stageDir, finalDir);
    return {
      sourceDistDir: resolvedSource,
      dir: finalDir,
      entry: Path.join(finalDir, entryFileName),
      fingerprint: afterFingerprint,
    };
  } catch {
    try {
      FS.rmSync(stageDir, { recursive: true, force: true });
    } catch {
      // Best-effort cleanup of interrupted stage directory.
    }
    return null;
  }
}

export async function stageServerDistSnapshotAsync(input: {
  readonly sourceDistDir: string;
  readonly entryFileName?: string;
  readonly generation: number;
  readonly nowMs: number;
  readonly onBeforeVerify?: () => Promise<void> | void;
}): Promise<StagedServerSnapshot | null> {
  const entryFileName = input.entryFileName ?? "index.mjs";
  const resolvedSource = Path.resolve(input.sourceDistDir);
  const beforeFingerprint = await computeServerDistFingerprintAsync(resolvedSource, entryFileName);
  if (!beforeFingerprint) {
    return null;
  }

  const entries = await collectSnapshotEntriesAsync(resolvedSource);
  if (!entries) {
    return null;
  }

  const parentDir = Path.dirname(resolvedSource);
  const suffix = `${input.generation}-${input.nowMs}`;
  const stageDir = Path.join(parentDir, `${LIVE_RELOAD_SERVER_STAGE_PREFIX}${suffix}`);
  const finalDir = Path.join(parentDir, `${LIVE_RELOAD_SERVER_SNAPSHOT_PREFIX}${suffix}`);

  try {
    await FS.promises.rm(stageDir, { recursive: true, force: true });
    await FS.promises.mkdir(stageDir, { recursive: true });
    const createdDirs = new Set<string>([stageDir]);
    for (const entry of entries) {
      const srcPath = Path.join(resolvedSource, entry.relativePath);
      const destPath = Path.join(stageDir, entry.relativePath);
      if (entry.isSubdirFile) {
        const destDir = Path.dirname(destPath);
        if (!createdDirs.has(destDir)) {
          await FS.promises.mkdir(destDir, { recursive: true });
          createdDirs.add(destDir);
        }
      }
      await copyFileFastAsync(srcPath, destPath);
    }
    await input.onBeforeVerify?.();
    const afterFingerprint = await computeServerDistFingerprintAsync(resolvedSource, entryFileName);
    if (!afterFingerprint || afterFingerprint !== beforeFingerprint) {
      await FS.promises.rm(stageDir, { recursive: true, force: true });
      return null;
    }
    await FS.promises.rm(finalDir, { recursive: true, force: true });
    await FS.promises.rename(stageDir, finalDir);
    return {
      sourceDistDir: resolvedSource,
      dir: finalDir,
      entry: Path.join(finalDir, entryFileName),
      fingerprint: afterFingerprint,
    };
  } catch {
    await FS.promises.rm(stageDir, { recursive: true, force: true }).catch(() => undefined);
    return null;
  }
}

export function pruneServerDistSnapshots(input: {
  readonly parentDir: string;
  readonly keepDirs: ReadonlySet<string>;
}): number {
  let entries: FS.Dirent[];
  try {
    entries = FS.readdirSync(input.parentDir, { withFileTypes: true });
  } catch {
    return 0;
  }
  const normalizedKeep = new Set(Array.from(input.keepDirs, (dir) => Path.resolve(dir)));
  let removed = 0;
  for (const entry of entries) {
    const isManaged =
      entry.name.startsWith(LIVE_RELOAD_SERVER_SNAPSHOT_PREFIX) ||
      entry.name.startsWith(LIVE_RELOAD_SERVER_STAGE_PREFIX);
    if (!isManaged) continue;
    const fullPath = Path.resolve(input.parentDir, entry.name);
    if (normalizedKeep.has(fullPath)) continue;
    try {
      FS.rmSync(fullPath, { recursive: true, force: true });
      removed += 1;
    } catch {
      // Skip directories still held open by an external process.
    }
  }
  return removed;
}

export async function pruneServerDistSnapshotsAsync(input: {
  readonly parentDir: string;
  readonly keepDirs: ReadonlySet<string>;
}): Promise<number> {
  let entries: FS.Dirent[];
  try {
    entries = await FS.promises.readdir(input.parentDir, { withFileTypes: true });
  } catch {
    return 0;
  }
  const normalizedKeep = new Set(Array.from(input.keepDirs, (dir) => Path.resolve(dir)));
  let removed = 0;
  for (const entry of entries) {
    const isManaged =
      entry.name.startsWith(LIVE_RELOAD_SERVER_SNAPSHOT_PREFIX) ||
      entry.name.startsWith(LIVE_RELOAD_SERVER_STAGE_PREFIX);
    if (!isManaged) continue;
    const fullPath = Path.resolve(input.parentDir, entry.name);
    if (normalizedKeep.has(fullPath)) continue;
    try {
      await FS.promises.rm(fullPath, { recursive: true, force: true });
      removed += 1;
    } catch {
      // Skip directories still held open by an external process.
    }
  }
  return removed;
}
