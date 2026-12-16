import * as FS from "node:fs";
import * as Http from "node:http";
import * as OS from "node:os";
import * as Path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { migrationRuntimeSourceDigest } from "@synara/shared/migrationRecovery";

import {
  inspectLiveReloadServerMigrationCompatibility,
  normalizeLoopbackDevOrigin,
  probeLoopbackWebDevUrl,
  readLiveReloadConfig,
  resolveBackendEntryPath,
  resolveBunExecutable,
  writeLiveReloadConfig,
} from "./liveReloadConfig";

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

describe("normalizeLoopbackDevOrigin", () => {
  it("accepts HTTP loopback root origins", () => {
    expect(normalizeLoopbackDevOrigin("http://localhost:5733")).toBe("http://localhost:5733");
    expect(normalizeLoopbackDevOrigin("http://localhost:5733/")).toBe("http://localhost:5733");
    expect(normalizeLoopbackDevOrigin("http://127.0.0.1:5733")).toBe("http://127.0.0.1:5733");
    expect(normalizeLoopbackDevOrigin("http://[::1]:5733")).toBe("http://[::1]:5733");
  });

  it("rejects non-loopback, HTTPS, path/query/credential, and malformed URLs", () => {
    for (const value of [
      "",
      "   ",
      123,
      "https://localhost:5733",
      "http://evil.test:5733",
      "http://192.168.1.5:5733",
      "http://0.0.0.0:5733",
      "http://127.0.0.2:5733",
      "http://localhost:5733/app",
      "http://localhost:5733/?a=1",
      "http://localhost:5733/#hash",
      "http://user:pass@localhost:5733",
      "file:///tmp/index.html",
      "not-a-url",
    ]) {
      expect(normalizeLoopbackDevOrigin(value)).toBeUndefined();
    }
  });
});

describe("readLiveReloadConfig and writeLiveReloadConfig", () => {
  it("returns absent when live-reload.json does not exist", () => {
    const dir = makeTempDir("synara-live-reload-absent-");
    expect(readLiveReloadConfig(Path.join(dir, "live-reload.json"))).toEqual({ status: "absent" });
  });

  it("loads a valid 0600 live-reload.json and defaults autoStart=true when enabled with repoRoot", () => {
    const dir = makeTempDir("synara-live-reload-valid-");
    const repoRoot = Path.join(dir, "repo");
    const serverEntry = Path.join(repoRoot, "apps/server/dist/index.mjs");
    FS.mkdirSync(Path.dirname(serverEntry), { recursive: true });
    FS.writeFileSync(serverEntry, "export {};\n", "utf8");

    const configPath = Path.join(dir, "live-reload.json");
    FS.writeFileSync(
      configPath,
      JSON.stringify({
        enabled: true,
        repoRoot,
        webDevUrl: "http://localhost:5733/",
        serverEntry,
      }),
      { mode: 0o600 },
    );
    if (process.platform !== "win32") {
      FS.chmodSync(configPath, 0o600);
    }

    expect(readLiveReloadConfig(configPath)).toEqual({
      status: "loaded",
      config: {
        enabled: true,
        autoStart: true,
        repoRoot: FS.realpathSync(repoRoot),
        webDevUrl: "http://localhost:5733",
        serverEntry: FS.realpathSync(serverEntry),
      },
    });
  });

  it("writes a 0600 live-reload.json that round-trips cleanly", () => {
    const dir = makeTempDir("synara-live-reload-write-");
    const repoRoot = Path.join(dir, "repo");
    FS.mkdirSync(repoRoot, { recursive: true });
    const configPath = Path.join(dir, "userdata", "live-reload.json");

    const saved = writeLiveReloadConfig(configPath, {
      enabled: true,
      autoStart: true,
      repoRoot,
      webDevUrl: "http://localhost:5733",
      serverEntry: undefined,
    });
    expect(saved.repoRoot).toBe(FS.realpathSync(repoRoot));
    if (process.platform !== "win32") {
      expect(FS.statSync(configPath).mode & 0o777).toBe(0o600);
    }
    expect(readLiveReloadConfig(configPath)).toEqual({
      status: "loaded",
      config: {
        enabled: true,
        autoStart: true,
        repoRoot: FS.realpathSync(repoRoot),
        webDevUrl: "http://localhost:5733",
        serverEntry: undefined,
      },
    });
  });

  it("rejects group- or world-writable files on POSIX", () => {
    if (process.platform === "win32") return;
    const dir = makeTempDir("synara-live-reload-perms-");
    const configPath = Path.join(dir, "live-reload.json");
    FS.writeFileSync(configPath, JSON.stringify({ enabled: true }), "utf8");

    FS.chmodSync(configPath, 0o620);
    expect(readLiveReloadConfig(configPath, { platform: "darwin" })).toMatchObject({
      status: "rejected",
      reason: expect.stringContaining("group- or world-writable"),
    });

    FS.chmodSync(configPath, 0o602);
    expect(readLiveReloadConfig(configPath, { platform: "darwin" })).toMatchObject({
      status: "rejected",
      reason: expect.stringContaining("group- or world-writable"),
    });
  });

  it("rejects files not owned by the current user on POSIX", () => {
    if (process.platform === "win32") return;
    const dir = makeTempDir("synara-live-reload-uid-");
    const configPath = Path.join(dir, "live-reload.json");
    FS.writeFileSync(configPath, JSON.stringify({ enabled: true }), { mode: 0o600 });
    FS.chmodSync(configPath, 0o600);

    const realUid = typeof process.getuid === "function" ? process.getuid() : 1000;
    expect(
      readLiveReloadConfig(configPath, { platform: "darwin", currentUid: realUid + 1 }),
    ).toMatchObject({
      status: "rejected",
      reason: expect.stringContaining("owned by the current user"),
    });
  });

  it("rejects symlinks", () => {
    const dir = makeTempDir("synara-live-reload-symlink-");
    const targetPath = Path.join(dir, "target.json");
    const linkPath = Path.join(dir, "live-reload.json");
    FS.writeFileSync(targetPath, JSON.stringify({ enabled: true }), { mode: 0o600 });
    FS.symlinkSync(targetPath, linkPath);

    expect(readLiveReloadConfig(linkPath)).toMatchObject({
      status: "rejected",
      reason: expect.stringContaining("regular file"),
    });
  });

  it("rejects non-loopback webDevUrl and missing local paths", () => {
    const dir = makeTempDir("synara-live-reload-invalid-");
    const configPath = Path.join(dir, "live-reload.json");

    FS.writeFileSync(
      configPath,
      JSON.stringify({ enabled: true, webDevUrl: "http://evil.test:5733" }),
    );
    if (process.platform !== "win32") FS.chmodSync(configPath, 0o600);
    expect(readLiveReloadConfig(configPath)).toMatchObject({
      status: "rejected",
      reason: expect.stringContaining("loopback"),
    });

    FS.writeFileSync(
      configPath,
      JSON.stringify({ enabled: true, repoRoot: Path.join(dir, "does-not-exist") }),
    );
    expect(readLiveReloadConfig(configPath)).toMatchObject({
      status: "rejected",
      reason: expect.stringContaining('"repoRoot"'),
    });

    FS.writeFileSync(
      configPath,
      JSON.stringify({ enabled: true, serverEntry: Path.join(dir, "missing.mjs") }),
    );
    expect(readLiveReloadConfig(configPath)).toMatchObject({
      status: "rejected",
      reason: expect.stringContaining('"serverEntry"'),
    });
  });
});

describe("resolveBackendEntryPath", () => {
  it("uses serverEntry or repoRoot dist/index.mjs when enabled and present, otherwise falls back", () => {
    const dir = makeTempDir("synara-live-reload-entry-");
    const repoDistEntry = Path.join(dir, "apps/server/dist/index.mjs");
    FS.mkdirSync(Path.dirname(repoDistEntry), { recursive: true });
    FS.writeFileSync(repoDistEntry, "export {};\n", "utf8");
    const defaultEntry =
      "/Applications/Synara.app/Contents/Resources/app.asar/apps/server/dist/index.mjs";

    expect(
      resolveBackendEntryPath({
        defaultEntry,
        liveReloadConfig: {
          enabled: true,
          autoStart: true,
          repoRoot: dir,
          webDevUrl: "http://localhost:5733",
          serverEntry: undefined,
        },
      }),
    ).toEqual({ entry: repoDistEntry, overridden: true, fallbackReason: null });

    expect(
      resolveBackendEntryPath({
        defaultEntry,
        liveReloadConfig: {
          enabled: false,
          autoStart: false,
          repoRoot: dir,
          webDevUrl: "http://localhost:5733",
          serverEntry: repoDistEntry,
        },
      }),
    ).toEqual({ entry: defaultEntry, overridden: false, fallbackReason: null });

    expect(
      resolveBackendEntryPath({
        defaultEntry,
        liveReloadConfig: {
          enabled: true,
          autoStart: true,
          repoRoot: dir,
          webDevUrl: undefined,
          serverEntry: Path.join(dir, "gone.mjs"),
        },
      }),
    ).toEqual({ entry: defaultEntry, overridden: false, fallbackReason: null });

    expect(resolveBackendEntryPath({ defaultEntry, liveReloadConfig: null })).toEqual({
      entry: defaultEntry,
      overridden: false,
      fallbackReason: null,
    });
  });

  it("falls back cleanly to bundled server on migration digest mismatch or runtime disableOverrideReason", () => {
    const dir = makeTempDir("synara-live-reload-migration-");
    const migrationsPath = Path.join(dir, "apps/server/src/persistence/Migrations.ts");
    const repoDistEntry = Path.join(dir, "apps/server/dist/index.mjs");
    FS.mkdirSync(Path.dirname(migrationsPath), { recursive: true });
    FS.mkdirSync(Path.dirname(repoDistEntry), { recursive: true });

    const matchingSource = "export const MIGRATIONS = [1, 2, 3];\n";
    const expectedDigest = migrationRuntimeSourceDigest(matchingSource);
    const defaultEntry =
      "/Applications/Synara.app/Contents/Resources/app.asar/apps/server/dist/index.mjs";
    const liveReloadConfig = {
      enabled: true,
      autoStart: true,
      repoRoot: dir,
      webDevUrl: "http://localhost:5733",
      serverEntry: undefined,
    } as const;

    // 1. Both Migrations.ts and dist/index.mjs match expected digest -> uses override.
    FS.writeFileSync(migrationsPath, matchingSource, "utf8");
    FS.writeFileSync(repoDistEntry, `const DIGEST = "${expectedDigest}";\n`, "utf8");
    expect(
      resolveBackendEntryPath({
        defaultEntry,
        liveReloadConfig,
        expectedMigrationDigest: expectedDigest,
      }),
    ).toEqual({ entry: repoDistEntry, overridden: true, fallbackReason: null });

    // 2. Stale dist/index.mjs with older digest -> falls back to bundled server.
    FS.writeFileSync(repoDistEntry, `const DIGEST = "0000000000000000";\n`, "utf8");
    expect(
      resolveBackendEntryPath({
        defaultEntry,
        liveReloadConfig,
        expectedMigrationDigest: expectedDigest,
      }),
    ).toEqual({
      entry: defaultEntry,
      overridden: false,
      fallbackReason: expect.stringContaining("different migration digest"),
    });

    // 3. Checkout Migrations.ts differs (e.g., older branch) -> falls back before spawning.
    FS.writeFileSync(migrationsPath, "export const MIGRATIONS = [1];\n", "utf8");
    expect(
      inspectLiveReloadServerMigrationCompatibility({
        serverEntry: repoDistEntry,
        repoRoot: dir,
        expectedDigest,
      }),
    ).toContain("checkout Migrations.ts differs");

    // 4. Runtime fallback latch forces bundled server even if files match.
    FS.writeFileSync(migrationsPath, matchingSource, "utf8");
    FS.writeFileSync(repoDistEntry, `const DIGEST = "${expectedDigest}";\n`, "utf8");
    expect(
      resolveBackendEntryPath({
        defaultEntry,
        liveReloadConfig,
        expectedMigrationDigest: expectedDigest,
        disableOverrideReason: "Live Reload server exited before readiness",
      }),
    ).toEqual({
      entry: defaultEntry,
      overridden: false,
      fallbackReason: "Live Reload server exited before readiness",
    });
  });
});

describe("resolveBunExecutable", () => {
  it("resolves bun from PATH or standard macOS/user install locations", () => {
    expect(
      resolveBunExecutable({
        platform: "darwin",
        homeDir: "/Users/dev",
        env: { PATH: "/usr/bin:/bin" },
        existsSync: (p) => p === "/Users/dev/.bun/bin/bun",
      }),
    ).toBe("/Users/dev/.bun/bin/bun");

    expect(
      resolveBunExecutable({
        platform: "darwin",
        homeDir: "/Users/dev",
        env: { PATH: "/usr/bin:/bin" },
        existsSync: (p) => p === "/opt/homebrew/bin/bun",
      }),
    ).toBe("/opt/homebrew/bin/bun");
  });
});

describe("probeLoopbackWebDevUrl", () => {
  it("returns true for a reachable loopback HTTP server and false otherwise", async () => {
    const server = Http.createServer((_req, res) => {
      res.writeHead(200, { "content-type": "text/html" });
      res.end("<html></html>");
    });

    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => resolve());
    });

    const address = server.address();
    if (!address || typeof address === "string") {
      server.close();
      throw new Error("Expected ephemeral TCP port");
    }
    const url = `http://127.0.0.1:${address.port}`;

    try {
      expect(await probeLoopbackWebDevUrl(url)).toBe(true);
      expect(await probeLoopbackWebDevUrl("https://evil.test")).toBe(false);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }

    expect(await probeLoopbackWebDevUrl(url, { timeoutMs: 300 })).toBe(false);
  });
});
