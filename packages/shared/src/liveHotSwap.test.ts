import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import {
  commitLiveServerBuild,
  commitLiveWebBuild,
  generateLiveBuildId,
  parseLiveWebBuildManifest,
  readLiveServerBuildManifest,
  readLiveWebBuildManifest,
  resolveLiveWebCurrentDir,
  resolveLiveWebManifestPath,
  resolveLiveWebRetainedAsset,
  resolveLiveWebRoot,
  resolveValidLiveWebDir,
} from "./liveHotSwap";

const tempDirs: string[] = [];

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

async function makeStagedWebBuild(
  repoRoot: string,
  name: string,
  indexHtml: string,
  assets: Record<string, string> = {},
): Promise<string> {
  const stageDir = path.join(resolveLiveWebRoot(repoRoot), `.stage-${name}`);
  await fs.mkdir(path.join(stageDir, "assets"), { recursive: true });
  await fs.writeFile(path.join(stageDir, "index.html"), indexHtml, "utf8");
  for (const [filename, content] of Object.entries(assets)) {
    await fs.writeFile(path.join(stageDir, "assets", filename), content, "utf8");
  }
  return stageDir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      await fs.rm(dir, { recursive: true, force: true });
    }
  }
});

describe("liveHotSwap", () => {
  it("commits web builds atomically, flips current symlink, keeps latest 3 builds, and serves retained lazy chunks", async () => {
    const repoRoot = await makeTempDir("synara-hotswap-web-");
    const buildIds = [
      "20261217T010000Z-aaa1111-0001",
      "20261217T020000Z-bbb2222-0002",
      "20261217T030000Z-ccc3333-0003",
      "20261217T040000Z-ddd4444-0004",
      "20261217T050000Z-eee5555-0005",
    ] as const;

    for (let i = 0; i < buildIds.length; i += 1) {
      const buildId = buildIds[i]!;
      const stageDir = await makeStagedWebBuild(repoRoot, buildId, `<main>build-${i + 1}</main>`, {
        [`chunk-${i + 1}.js`]: `export const v = ${i + 1};`,
      });
      const committed = await commitLiveWebBuild({
        repoRoot,
        stagedDir: stageDir,
        buildId,
        gitSha: `sha-${i + 1}`,
        builtAt: `2026-12-17T0${i + 1}:00:00.000Z`,
        keepBuilds: 3,
      });
      const mtime = new Date(1_700_000_000_000 + i * 10_000);
      await fs.utimes(committed.buildDir, mtime, mtime);
    }

    const manifest = await readLiveWebBuildManifest(repoRoot);
    expect(manifest).toEqual({
      buildId: buildIds[4],
      gitSha: "sha-5",
      builtAt: "2026-12-17T05:00:00.000Z",
    });

    const resolved = await resolveValidLiveWebDir(repoRoot);
    expect(resolved).not.toBeNull();
    expect(resolved!.manifest.buildId).toBe(buildIds[4]);
    expect(await fs.readFile(path.join(resolved!.dir, "index.html"), "utf8")).toBe(
      "<main>build-5</main>",
    );

    const entries = await fs.readdir(resolveLiveWebRoot(repoRoot));
    expect(entries).toContain(buildIds[4]);
    expect(entries).toContain(buildIds[3]);
    expect(entries).toContain(buildIds[2]);
    expect(entries).not.toContain(buildIds[1]);
    expect(entries).not.toContain(buildIds[0]);

    const retainedChunk = await resolveLiveWebRetainedAsset(repoRoot, "assets/chunk-3.js");
    expect(retainedChunk).not.toBeNull();
    expect(await fs.readFile(retainedChunk!, "utf8")).toBe("export const v = 3;");
    expect(await resolveLiveWebRetainedAsset(repoRoot, "assets/chunk-1.js")).toBeNull();
    expect(await resolveLiveWebRetainedAsset(repoRoot, "../manifest.json")).toBeNull();
  });

  it("returns null from resolveValidLiveWebDir when manifest or current symlink is missing, corrupt, or escapes .synara-live/web", async () => {
    const repoRoot = await makeTempDir("synara-hotswap-corrupt-");
    expect(await resolveValidLiveWebDir(repoRoot)).toBeNull();

    const stageDir = await makeStagedWebBuild(repoRoot, "valid", "<main>ok</main>");
    await commitLiveWebBuild({
      repoRoot,
      stagedDir: stageDir,
      buildId: "20261217T060000Z-abc1234-9999",
      gitSha: "abc1234",
    });
    expect(await resolveValidLiveWebDir(repoRoot)).not.toBeNull();

    await fs.writeFile(resolveLiveWebManifestPath(repoRoot), "{not json", "utf8");
    expect(await resolveValidLiveWebDir(repoRoot)).toBeNull();

    await fs.writeFile(
      resolveLiveWebManifestPath(repoRoot),
      JSON.stringify({
        buildId: "20261217T060000Z-abc1234-9999",
        gitSha: null,
        builtAt: "2026-12-17T06:00:00.000Z",
      }),
      "utf8",
    );
    const outsideDir = await makeTempDir("synara-outside-");
    await fs.writeFile(path.join(outsideDir, "index.html"), "<main>evil</main>", "utf8");
    await fs.rm(resolveLiveWebCurrentDir(repoRoot), { force: true });
    await fs.symlink(outsideDir, resolveLiveWebCurrentDir(repoRoot));
    expect(await resolveValidLiveWebDir(repoRoot)).toBeNull();

    expect(parseLiveWebBuildManifest({ buildId: "../escape", builtAt: "now" })).toBeNull();
    expect(generateLiveBuildId("2ae53176a", new Date("2026-12-17T06:34:00.000Z"), "cafe")).toBe(
      "20261217T063400Z-2ae53176a-cafe",
    );
  });

  it("commits server builds atomically without wiping existing apps/server/dist/client files", async () => {
    const repoRoot = await makeTempDir("synara-hotswap-server-");
    const existingClient = path.join(repoRoot, "apps/server/dist/client/index.html");
    await fs.mkdir(path.dirname(existingClient), { recursive: true });
    await fs.writeFile(existingClient, "<main>keep-me</main>", "utf8");

    const stageDir = path.join(repoRoot, ".synara-live/server/.stage-s1");
    await fs.mkdir(stageDir, { recursive: true });
    await fs.writeFile(path.join(stageDir, "index.mjs"), "export const server = 1;\n", "utf8");
    await fs.writeFile(path.join(stageDir, "chunk-a.mjs"), "export const a = 1;\n", "utf8");

    const committed = await commitLiveServerBuild({
      repoRoot,
      stagedDir: stageDir,
      buildId: "20261217T060000Z-srv1-0001",
      gitSha: "srv1",
      builtAt: "2026-12-17T06:00:00.000Z",
    });

    expect(await fs.readFile(existingClient, "utf8")).toBe("<main>keep-me</main>");
    expect(await fs.readFile(path.join(repoRoot, "apps/server/dist/index.mjs"), "utf8")).toBe(
      "export const server = 1;\n",
    );
    expect(await readLiveServerBuildManifest(repoRoot)).toEqual({
      buildId: "20261217T060000Z-srv1-0001",
      gitSha: "srv1",
      builtAt: "2026-12-17T06:00:00.000Z",
      entry: committed.manifest.entry,
    });
  });
});
