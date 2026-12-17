import * as FS from "node:fs";
import * as OS from "node:os";
import * as Path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  commitLiveWebBuild,
  resolveLiveWebManifestPath,
  resolveLiveWebRoot,
} from "@synara/shared/liveHotSwap";

import {
  createDesktopStaticProtocolResolver,
  createHotSwapDesktopStaticProtocolResolver,
  staticProtocolCacheControl,
} from "./desktopStaticProtocol";

const staticRoot = Path.resolve("/virtual/synara-static");
const rootIndex = Path.join(staticRoot, "index.html");

function resolverWithExistingPaths(paths: ReadonlyArray<string>) {
  const existingPaths = new Set(paths.map((entry) => Path.resolve(entry)));
  return createDesktopStaticProtocolResolver(staticRoot, (candidate) =>
    existingPaths.has(Path.resolve(candidate)),
  );
}

describe("createDesktopStaticProtocolResolver", () => {
  it("resolves an existing asset inside the static root", () => {
    const assetPath = Path.join(staticRoot, "assets", "app.js");
    const resolveRequest = resolverWithExistingPaths([rootIndex, assetPath]);

    expect(resolveRequest("synara://app/assets/app.js")).toEqual({ path: assetPath });
  });

  it("keeps HEAD navigation and paths with API-like names in the SPA", () => {
    const resolveRequest = resolverWithExistingPaths([rootIndex]);

    expect(resolveRequest("synara://app/thread/missing", "HEAD")).toEqual({ path: rootIndex });
    expect(resolveRequest("synara://app/api-reference")).toEqual({ path: rootIndex });
  });

  it.each(["POST", "OPTIONS"])(
    "refuses %s instead of serving a successful static response",
    (method) => {
      const assetPath = Path.join(staticRoot, "assets", "app.js");
      const resolveRequest = resolverWithExistingPaths([rootIndex, assetPath]);

      expect(resolveRequest("synara://app/api/attachments/upload?name=photo.png", method)).toEqual({
        error: -6,
      });
      expect(resolveRequest("synara://app/assets/app.js", method)).toEqual({ error: -6 });
    },
  );

  it.each([
    "/api",
    "/api/attachments/upload?name=photo.png",
    "/api/remote/resource/host",
    "/attachments/att_v2_example.png",
    "/ws",
    "/v2/resource",
    "/%61pi/attachments/upload",
    "/api%2Fattachments%2Fupload",
    "/folder%2F..%2Fapi/attachments/upload",
    "/api%5Cattachments%5Cupload",
    "/api/%E0%A4%A",
  ])("refuses backend resource %s before any SPA fallback", (resourcePath) => {
    const resolveRequest = resolverWithExistingPaths([rootIndex]);

    expect(resolveRequest(`synara://app${resourcePath}`)).toEqual({ error: -6 });
  });

  it("returns Electron file-not-found for a missing asset", () => {
    const resolveRequest = resolverWithExistingPaths([rootIndex]);

    expect(resolveRequest("synara://app/assets/missing.js")).toEqual({ error: -6 });
  });

  it("resolves an extensionless route to its existing nested index", () => {
    const nestedIndex = Path.join(staticRoot, "settings", "index.html");
    const resolveRequest = resolverWithExistingPaths([rootIndex, nestedIndex]);

    expect(resolveRequest("synara://app/settings")).toEqual({ path: nestedIndex });
  });

  it("falls back to the root index for a missing navigation route", () => {
    const resolveRequest = resolverWithExistingPaths([rootIndex]);

    expect(resolveRequest("synara://app/thread/missing")).toEqual({ path: rootIndex });
  });

  it("keeps encoded traversal inside the root and safely handles malformed encoding", () => {
    const observedPaths: string[] = [];
    const resolveRequest = createDesktopStaticProtocolResolver(staticRoot, (candidate) => {
      const resolvedCandidate = Path.resolve(candidate);
      observedPaths.push(resolvedCandidate);
      return resolvedCandidate === rootIndex;
    });

    expect(resolveRequest("synara://app/..%2Foutside.js")).toEqual({ error: -6 });
    expect(resolveRequest("synara://app/%E0%A4%A")).toEqual({ path: rootIndex });
    expect(
      observedPaths.every(
        (candidate) => candidate === staticRoot || candidate.startsWith(`${staticRoot}${Path.sep}`),
      ),
    ).toBe(true);
  });
});

describe("createHotSwapDesktopStaticProtocolResolver", () => {
  const tempDirs: string[] = [];

  const makeTempDir = (prefix: string): string => {
    const dir = FS.mkdtempSync(Path.join(OS.tmpdir(), prefix));
    tempDirs.push(dir);
    return dir;
  };

  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir) {
        FS.rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  it("serves .synara-live/web/current with no-cache on index.html, immutable on assets/*, retained lazy chunks, and falls back to packaged assets when missing or corrupt", async () => {
    const repoRoot = makeTempDir("synara-proto-repo-");
    const fallbackRoot = makeTempDir("synara-proto-asar-");
    FS.mkdirSync(Path.join(fallbackRoot, "assets"), { recursive: true });
    FS.writeFileSync(Path.join(fallbackRoot, "index.html"), "<main>asar-ui</main>");
    FS.writeFileSync(Path.join(fallbackRoot, "assets", "asar.js"), "export const asar = true;");

    const onIndexServed = vi.fn();
    const resolveRequest = createHotSwapDesktopStaticProtocolResolver({
      fallbackRoot,
      getLiveRepoRoot: () => repoRoot,
      onIndexServed,
    });

    expect(resolveRequest("synara://app/index.html")).toEqual({
      path: Path.join(fallbackRoot, "index.html"),
      headers: { "Cache-Control": "no-cache" },
    });
    expect(onIndexServed).toHaveBeenLastCalledWith(null);

    const stage1 = Path.join(resolveLiveWebRoot(repoRoot), ".stage-b1");
    FS.mkdirSync(Path.join(stage1, "assets"), { recursive: true });
    FS.writeFileSync(Path.join(stage1, "index.html"), "<main>live-b1</main>");
    FS.writeFileSync(Path.join(stage1, "assets", "lazy-b1.js"), "export const b1 = 1;");
    await commitLiveWebBuild({
      repoRoot,
      stagedDir: stage1,
      buildId: "20261217T060000Z-b1-0001",
      gitSha: "b1",
    });

    const stage2 = Path.join(resolveLiveWebRoot(repoRoot), ".stage-b2");
    FS.mkdirSync(Path.join(stage2, "assets"), { recursive: true });
    FS.writeFileSync(Path.join(stage2, "index.html"), "<main>live-b2</main>");
    FS.writeFileSync(Path.join(stage2, "assets", "app-b2.js"), "export const b2 = 2;");
    await commitLiveWebBuild({
      repoRoot,
      stagedDir: stage2,
      buildId: "20261217T070000Z-b2-0002",
      gitSha: "b2",
    });

    const liveIndex = resolveRequest("synara://app/index.html");
    expect("path" in liveIndex && FS.readFileSync(liveIndex.path, "utf8")).toBe(
      "<main>live-b2</main>",
    );
    expect("headers" in liveIndex && liveIndex.headers?.["Cache-Control"]).toBe("no-cache");
    expect(onIndexServed).toHaveBeenLastCalledWith("20261217T070000Z-b2-0002");

    const liveAsset = resolveRequest("synara://app/assets/app-b2.js");
    expect("path" in liveAsset && FS.readFileSync(liveAsset.path, "utf8")).toBe(
      "export const b2 = 2;",
    );
    expect("headers" in liveAsset && liveAsset.headers?.["Cache-Control"]).toBe(
      "public, max-age=31536000, immutable",
    );

    const retainedLazyAsset = resolveRequest("synara://app/assets/lazy-b1.js");
    expect("path" in retainedLazyAsset && FS.readFileSync(retainedLazyAsset.path, "utf8")).toBe(
      "export const b1 = 1;",
    );
    expect("headers" in retainedLazyAsset && retainedLazyAsset.headers?.["Cache-Control"]).toBe(
      "public, max-age=31536000, immutable",
    );

    FS.writeFileSync(resolveLiveWebManifestPath(repoRoot), "{corrupt", "utf8");
    expect(resolveRequest("synara://app/index.html")).toEqual({
      path: Path.join(fallbackRoot, "index.html"),
      headers: { "Cache-Control": "no-cache" },
    });
    expect(onIndexServed).toHaveBeenLastCalledWith(null);

    expect(staticProtocolCacheControl("assets/app-123.js")).toBe(
      "public, max-age=31536000, immutable",
    );
    expect(staticProtocolCacheControl("index.html")).toBe("no-cache");
  });
});
