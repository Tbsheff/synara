import * as FS from "node:fs";
import * as OS from "node:os";
import * as Path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import {
  computeServerDistFingerprint,
  computeServerDistFingerprintAsync,
  LIVE_RELOAD_SERVER_SNAPSHOT_PREFIX,
  LIVE_RELOAD_SERVER_STAGE_PREFIX,
  pruneServerDistSnapshotsAsync,
  stageServerDistSnapshotAsync,
} from "./liveReloadServerSnapshots";

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = FS.mkdtempSync(Path.join(OS.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      FS.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("liveReloadServerSnapshots async staging & subdirectories", () => {
  it("stages runtime files AND dist subdirectories (like device-helper) asynchronously while skipping dist/client", async () => {
    const repoRoot = makeTempDir("synara-snapshot-subdirs-");
    const serverDir = Path.join(repoRoot, "apps/server");
    const distDir = Path.join(serverDir, "dist");
    FS.mkdirSync(Path.join(distDir, "device-helper", "Sources"), { recursive: true });
    FS.mkdirSync(Path.join(distDir, "client", "assets"), { recursive: true });

    FS.writeFileSync(Path.join(distDir, "index.mjs"), "export const ok = true;\n");
    FS.writeFileSync(Path.join(distDir, "chunk-abc.mjs"), "export const v = 1;\n");
    FS.writeFileSync(Path.join(distDir, "device-helper", "Sources", "main.swift"), 'print("hi")\n');
    FS.writeFileSync(Path.join(distDir, "device-helper", "build.sh"), "#!/bin/sh\necho ok\n");
    FS.writeFileSync(Path.join(distDir, "client", "index.html"), "<html></html>\n");
    FS.writeFileSync(Path.join(distDir, "client", "assets", "big.js"), "console.log(1);\n");

    const fp = await computeServerDistFingerprintAsync(distDir);
    expect(fp).toContain("index.mjs:");
    expect(fp).toContain("device-helper");
    expect(fp).not.toContain("client");

    const staged = await stageServerDistSnapshotAsync({
      sourceDistDir: distDir,
      generation: 1,
      nowMs: 55555,
    });

    expect(staged).not.toBeNull();
    expect(FS.existsSync(Path.join(staged!.dir, "index.mjs"))).toBe(true);
    expect(FS.existsSync(Path.join(staged!.dir, "chunk-abc.mjs"))).toBe(true);
    expect(FS.existsSync(Path.join(staged!.dir, "device-helper", "Sources", "main.swift"))).toBe(
      true,
    );
    expect(FS.existsSync(Path.join(staged!.dir, "device-helper", "build.sh"))).toBe(true);
    expect(FS.existsSync(Path.join(staged!.dir, "client"))).toBe(false);
  });

  it("rejects partial writes mid-copy asynchronously and prunes stale snapshot/stage dirs", async () => {
    const repoRoot = makeTempDir("synara-snapshot-async-prune-");
    const serverDir = Path.join(repoRoot, "apps/server");
    const distDir = Path.join(serverDir, "dist");
    FS.mkdirSync(distDir, { recursive: true });
    FS.writeFileSync(Path.join(distDir, "index.mjs"), "export const v = 1;\n");

    const rejected = await stageServerDistSnapshotAsync({
      sourceDistDir: distDir,
      generation: 1,
      nowMs: 1000,
      onBeforeVerify: async () => {
        await FS.promises.writeFile(
          Path.join(distDir, "index.mjs"),
          "export const v = 2; // changed mid-copy\n",
        );
      },
    });
    expect(rejected).toBeNull();

    // Create stale orphan dirs from a simulated SIGKILL crash.
    const orphanDist = Path.join(serverDir, `${LIVE_RELOAD_SERVER_SNAPSHOT_PREFIX}99-111`);
    const orphanStage = Path.join(serverDir, `${LIVE_RELOAD_SERVER_STAGE_PREFIX}98-111`);
    const keepDist = Path.join(serverDir, `${LIVE_RELOAD_SERVER_SNAPSHOT_PREFIX}100-222`);
    FS.mkdirSync(orphanDist, { recursive: true });
    FS.mkdirSync(orphanStage, { recursive: true });
    FS.mkdirSync(keepDist, { recursive: true });

    const removed = await pruneServerDistSnapshotsAsync({
      parentDir: serverDir,
      keepDirs: new Set([keepDist]),
    });
    expect(removed).toBe(2);
    expect(FS.existsSync(orphanDist)).toBe(false);
    expect(FS.existsSync(orphanStage)).toBe(false);
    expect(FS.existsSync(keepDist)).toBe(true);
  });

  it("keeps the same fingerprint when tsdown rewrites identical bytes with a newer mtime", async () => {
    const repoRoot = makeTempDir("synara-snapshot-content-hash-");
    const distDir = Path.join(repoRoot, "apps/server/dist");
    FS.mkdirSync(distDir, { recursive: true });
    const entryPath = Path.join(distDir, "index.mjs");
    FS.writeFileSync(entryPath, "export const version = 1;\n");

    const syncBefore = computeServerDistFingerprint(distDir);
    const asyncBefore = await computeServerDistFingerprintAsync(distDir);
    expect(syncBefore).toBe(asyncBefore);

    const futureDate = new Date(Date.now() + 60_000);
    FS.utimesSync(entryPath, futureDate, futureDate);
    expect(computeServerDistFingerprint(distDir)).toBe(syncBefore);
    expect(await computeServerDistFingerprintAsync(distDir)).toBe(asyncBefore);

    FS.writeFileSync(entryPath, "export const version = 2;\n");
    expect(await computeServerDistFingerprintAsync(distDir)).not.toBe(asyncBefore);
  });
});
