// FILE: liveReloadServerSnapshots.ts
// Purpose: Atomic per-generation staging and cleanup of apps/server/dist snapshots
//          so tsdown --watch rebuilds never remove or mutate chunks beneath a running Node backend.
// Layer: Desktop Live Reload filesystem helper
// Exports: LIVE_RELOAD_SERVER_SNAPSHOT_PREFIX, LIVE_RELOAD_SERVER_STAGE_PREFIX,
//          StagedServerSnapshot, computeServerDistFingerprint,
//          stageServerDistSnapshot, pruneServerDistSnapshots, isServerDistSnapshotDir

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

function listRuntimeFiles(distDir: string): string[] | null {
  let entries: FS.Dirent[];
  try {
    entries = FS.readdirSync(distDir, { withFileTypes: true });
  } catch {
    return null;
  }
  const files: string[] = [];
  for (const entry of entries) {
    if (entry.isFile() && isSnapshotRuntimeFile(entry.name)) {
      files.push(entry.name);
    }
  }
  files.sort();
  return files;
}

export function computeServerDistFingerprint(
  distDir: string,
  entryFileName = "index.mjs",
): string | null {
  const files = listRuntimeFiles(distDir);
  if (!files || !files.includes(entryFileName)) {
    return null;
  }
  const parts: string[] = [];
  for (const fileName of files) {
    let stats: FS.Stats;
    try {
      stats = FS.statSync(Path.join(distDir, fileName));
    } catch {
      return null;
    }
    if (fileName === entryFileName && stats.size === 0) {
      return null;
    }
    parts.push(`${fileName}:${stats.size}:${Math.trunc(stats.mtimeMs)}`);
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

  const files = listRuntimeFiles(resolvedSource);
  if (!files) {
    return null;
  }

  const parentDir = Path.dirname(resolvedSource);
  const suffix = `${input.generation}-${input.nowMs}`;
  const stageDir = Path.join(parentDir, `${LIVE_RELOAD_SERVER_STAGE_PREFIX}${suffix}`);
  const finalDir = Path.join(parentDir, `${LIVE_RELOAD_SERVER_SNAPSHOT_PREFIX}${suffix}`);

  try {
    FS.rmSync(stageDir, { recursive: true, force: true });
    FS.mkdirSync(stageDir, { recursive: true });
    for (const fileName of files) {
      copyFileFastSync(Path.join(resolvedSource, fileName), Path.join(stageDir, fileName));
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
