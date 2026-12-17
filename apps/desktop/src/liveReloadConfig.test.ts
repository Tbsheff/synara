import * as FS from "node:fs";
import * as Http from "node:http";
import * as OS from "node:os";
import * as Path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { migrationRuntimeSourceDigest } from "@synara/shared/migrationRecovery";

import {
  DEV_PROMPT_OVERRIDE_KEYS,
  findAvailableLoopbackPort,
  inspectLiveReloadServerMigrationCompatibility,
  listDevPromptOverrides,
  normalizeLoopbackDevOrigin,
  probeLoopbackWebDevUrl,
  probeSynaraViteServer,
  readLiveReloadConfig,
  resolveBackendEntryPath,
  resolveBunExecutable,
  resolveDevPromptOverrideFilePath,
  resolvePackagedNodeModulesDir,
  resolveTrustedDevOriginForBackend,
  shouldFallbackToBundledUiOnLoadFailure,
  validateSynaraRepoLayout,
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

describe("probeSynaraViteServer and probeLoopbackWebDevUrl", () => {
  it("distinguishes verified Synara Vite servers from foreign 404/non-Synara servers and unreachable ports", async () => {
    // 1. Verified via X-Synara-Vite header
    const synaraHeaderServer = Http.createServer((_req, res) => {
      res.writeHead(200, { "content-type": "text/html", "x-synara-vite": "synara-web" });
      res.end("<html></html>");
    });
    // 2. Verified via Vite HTML fallback markers (/@vite/client + Synara)
    const synaraHtmlServer = Http.createServer((_req, res) => {
      res.writeHead(200, { "content-type": "text/html" });
      res.end(
        '<html><head><title>Synara</title><script type="module" src="/@vite/client"></script></head></html>',
      );
    });
    // 3. Foreign 404 server on port
    const foreign404Server = Http.createServer((_req, res) => {
      res.writeHead(404, { "content-type": "text/plain" });
      res.end("Not found");
    });
    // 4. Foreign 200 app on port
    const foreignAppServer = Http.createServer((_req, res) => {
      res.writeHead(200, { "content-type": "text/html" });
      res.end("<html><body>Some other local dev app</body></html>");
    });

    const listen = (srv: Http.Server) =>
      new Promise<string>((resolve) => {
        srv.listen(0, "127.0.0.1", () => {
          const addr = srv.address();
          if (!addr || typeof addr === "string") throw new Error("Expected TCP port");
          resolve(`http://127.0.0.1:${addr.port}`);
        });
      });

    const [urlHeader, urlHtml, url404, urlOther] = await Promise.all([
      listen(synaraHeaderServer),
      listen(synaraHtmlServer),
      listen(foreign404Server),
      listen(foreignAppServer),
    ]);

    try {
      expect(await probeSynaraViteServer(urlHeader)).toBe("synara");
      expect(await probeLoopbackWebDevUrl(urlHeader)).toBe(true);
      expect(await probeSynaraViteServer(urlHtml)).toBe("synara");
      expect(await probeLoopbackWebDevUrl(urlHtml)).toBe(true);

      expect(await probeSynaraViteServer(url404)).toBe("foreign");
      expect(await probeLoopbackWebDevUrl(url404)).toBe(false);
      expect(await probeSynaraViteServer(urlOther)).toBe("foreign");
      expect(await probeLoopbackWebDevUrl(urlOther)).toBe(false);

      expect(await probeSynaraViteServer("https://evil.test")).toBe("unreachable");
    } finally {
      await Promise.all([
        new Promise<void>((r) => synaraHeaderServer.close(() => r())),
        new Promise<void>((r) => synaraHtmlServer.close(() => r())),
        new Promise<void>((r) => foreign404Server.close(() => r())),
        new Promise<void>((r) => foreignAppServer.close(() => r())),
      ]);
    }

    expect(await probeSynaraViteServer(urlHeader, { timeoutMs: 300 })).toBe("unreachable");
    expect(await probeLoopbackWebDevUrl(urlHeader, { timeoutMs: 300 })).toBe(false);
  });

  it("allocates a free loopback port via findAvailableLoopbackPort", async () => {
    const port = await findAvailableLoopbackPort();
    expect(port).toBeGreaterThan(0);
    expect(port).toBeLessThan(65536);
  });
});

describe("SYNARA_TRUSTED_DEV_ORIGIN gating, did-fail-load, repo layout, prompt overrides & packaged native addons", () => {
  it("gates SYNARA_TRUSTED_DEV_ORIGIN strictly on liveReloadConfig.enabled", () => {
    // Disabled config with persisted webDevUrl MUST return null!
    expect(
      resolveTrustedDevOriginForBackend({
        isDevelopment: false,
        liveReloadConfig: {
          enabled: false,
          autoStart: false,
          repoRoot: "/repo",
          webDevUrl: "http://localhost:5733",
          serverEntry: undefined,
        },
        activeLiveReloadUrl: null,
      }),
    ).toBeNull();

    // Enabled config returns activeLiveReloadUrl (e.g. auto-picked port) or configured webDevUrl.
    expect(
      resolveTrustedDevOriginForBackend({
        isDevelopment: false,
        liveReloadConfig: {
          enabled: true,
          autoStart: true,
          repoRoot: "/repo",
          webDevUrl: "http://localhost:5733",
          serverEntry: undefined,
        },
        activeLiveReloadUrl: "http://localhost:5999",
      }),
    ).toBe("http://localhost:5999");

    expect(
      resolveTrustedDevOriginForBackend({
        isDevelopment: true,
        liveReloadConfig: {
          enabled: true,
          autoStart: true,
          repoRoot: "/repo",
          webDevUrl: "http://localhost:5733",
          serverEntry: undefined,
        },
        activeLiveReloadUrl: "http://localhost:5733",
      }),
    ).toBeNull();

    expect(
      resolveTrustedDevOriginForBackend({
        isDevelopment: false,
        liveReloadConfig: {
          enabled: true,
          autoStart: false,
          repoRoot: "/repo",
          webDevUrl: "http://localhost:5733",
          serverEntry: undefined,
          webMode: "static-hot-swap",
        },
        activeLiveReloadUrl: null,
      }),
    ).toBeNull();

    expect(
      resolveTrustedDevOriginForBackend({
        isDevelopment: false,
        liveReloadConfig: {
          enabled: true,
          autoStart: true,
          repoRoot: "/repo",
          webDevUrl: "http://localhost:5733",
          serverEntry: undefined,
          webMode: "vite-hmr",
        },
        activeLiveReloadUrl: null,
      }),
    ).toBe("http://localhost:5733");
  });

  it("triggers did-fail-load fallback only for main-frame non-aborted failures on the active Live Reload URL", () => {
    expect(
      shouldFallbackToBundledUiOnLoadFailure({
        isMainFrame: true,
        errorCode: -102,
        validatedURL: "http://localhost:5733/",
        activeLiveReloadUrl: "http://localhost:5733",
      }),
    ).toBe(true);

    // Ignore ERR_ABORTED (-3), subframes, and unrelated URLs.
    expect(
      shouldFallbackToBundledUiOnLoadFailure({
        isMainFrame: true,
        errorCode: -3,
        validatedURL: "http://localhost:5733/",
        activeLiveReloadUrl: "http://localhost:5733",
      }),
    ).toBe(false);
    expect(
      shouldFallbackToBundledUiOnLoadFailure({
        isMainFrame: false,
        errorCode: -102,
        validatedURL: "http://localhost:5733/iframe",
        activeLiveReloadUrl: "http://localhost:5733",
      }),
    ).toBe(false);
    expect(
      shouldFallbackToBundledUiOnLoadFailure({
        isMainFrame: true,
        errorCode: -102,
        validatedURL: "https://example.com/",
        activeLiveReloadUrl: "http://localhost:5733",
      }),
    ).toBe(false);
  });

  it("validates Synara monorepo layout and persists watchMode + hibernationMinutes", () => {
    const dir = makeTempDir("synara-repo-layout-");
    expect(validateSynaraRepoLayout(dir).ok).toBe(false);

    FS.mkdirSync(Path.join(dir, "apps/web"), { recursive: true });
    FS.mkdirSync(Path.join(dir, "apps/server"), { recursive: true });
    FS.writeFileSync(Path.join(dir, "package.json"), "{}");
    FS.writeFileSync(Path.join(dir, "apps/web/package.json"), "{}");
    FS.writeFileSync(Path.join(dir, "apps/server/package.json"), "{}");
    expect(validateSynaraRepoLayout(dir)).toEqual({ ok: true });

    const configPath = Path.join(dir, "live-reload.json");
    const saved = writeLiveReloadConfig(configPath, {
      enabled: true,
      autoStart: true,
      repoRoot: dir,
      webDevUrl: "http://localhost:5733",
      serverEntry: undefined,
      watchMode: "web-only",
      hibernationMinutes: 30,
    });
    expect(saved.watchMode).toBe("web-only");
    expect(saved.hibernationMinutes).toBe(30);
    expect(readLiveReloadConfig(configPath)).toMatchObject({
      status: "loaded",
      config: { watchMode: "web-only", hibernationMinutes: 30 },
    });

    // web-only mode skips server entry override.
    const distEntry = Path.join(dir, "apps/server/dist/index.mjs");
    FS.mkdirSync(Path.dirname(distEntry), { recursive: true });
    FS.writeFileSync(distEntry, "export {};\n");
    expect(
      resolveBackendEntryPath({
        defaultEntry: "/app.asar/apps/server/dist/index.mjs",
        liveReloadConfig: saved,
      }),
    ).toEqual({
      entry: "/app.asar/apps/server/dist/index.mjs",
      overridden: false,
      fallbackReason: null,
    });
  });

  it("lists Tier 2a prompt overrides and resolves packaged node_modules for Electron-ABI addons", () => {
    const dir = makeTempDir("synara-prompts-");
    const promptPath = resolveDevPromptOverrideFilePath(dir, "mate-chat-style");
    expect(promptPath).toBe(Path.join(Path.resolve(dir), ".synara-dev/prompts/mate-chat-style.md"));
    expect(resolveDevPromptOverrideFilePath(dir, "../escape")).toBeNull();

    FS.mkdirSync(Path.dirname(promptPath!), { recursive: true });
    FS.writeFileSync(promptPath!, "Custom mate style\n", "utf8");

    const listed = listDevPromptOverrides(dir);
    expect(listed).toHaveLength(DEV_PROMPT_OVERRIDE_KEYS.length);
    const active = listed.find((item) => item.key === "mate-chat-style");
    expect(active?.exists).toBe(true);
    expect(active?.sizeBytes).toBeGreaterThan(0);

    expect(
      resolvePackagedNodeModulesDir({
        isPackaged: true,
        resourcesPath: "/App/Resources",
        appRoot: "/App/Resources/app.asar",
        existsSync: (p) => p === Path.join("/App/Resources", "app.asar.unpacked", "node_modules"),
      }),
    ).toBe(Path.join("/App/Resources", "app.asar.unpacked", "node_modules"));
    expect(
      resolvePackagedNodeModulesDir({
        isPackaged: false,
        resourcesPath: "/App/Resources",
        appRoot: "/repo",
        existsSync: () => true,
      }),
    ).toBeNull();
  });
});
