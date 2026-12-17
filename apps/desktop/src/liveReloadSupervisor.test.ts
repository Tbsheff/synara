import { EventEmitter } from "node:events";
import * as FS from "node:fs";
import * as OS from "node:os";
import * as Path from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  commitLiveWebBuild,
  resolveLiveWebManifestPath,
  resolveLiveWebRoot,
} from "@synara/shared/liveHotSwap";
import { migrationRuntimeSourceDigest } from "@synara/shared/migrationRecovery";

import {
  LIVE_RELOAD_SERVER_SNAPSHOT_PREFIX,
  LIVE_RELOAD_SERVER_STAGE_PREFIX,
  stageServerDistSnapshot,
} from "./liveReloadServerSnapshots";
import {
  createLiveReloadSupervisor,
  LIVE_RELOAD_SERVER_WATCH_ARGS,
  parseWatcherOutputLine,
  resolveGitHeadPath,
  type SpawnSupervisedChild,
  type SupervisedChildLike,
} from "./liveReloadSupervisor";

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = FS.mkdtempSync(Path.join(OS.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

class FakeChild extends EventEmitter implements SupervisedChildLike {
  readonly pid: number;
  exitCode: number | null = null;
  signalCode: NodeJS.Signals | null = null;
  readonly stdout = new PassThrough();
  readonly stderr = new PassThrough();
  readonly killedSignals: Array<NodeJS.Signals | number | undefined> = [];

  constructor(pid: number) {
    super();
    this.pid = pid;
  }

  kill(signal?: NodeJS.Signals | number): boolean {
    this.killedSignals.push(signal);
    if (this.exitCode === null && this.signalCode === null) {
      this.signalCode = typeof signal === "string" ? signal : "SIGTERM";
      this.emit("exit", null, this.signalCode);
    }
    return true;
  }

  crash(code = 1): void {
    this.exitCode = code;
    this.emit("exit", code, null);
  }
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      FS.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("parseWatcherOutputLine and resolveGitHeadPath", () => {
  it("parses server tsdown build states/errors and vite errors with ANSI stripping", () => {
    expect(
      parseWatcherOutputLine("server", "stdout", "\u001b[32m✔ Build complete in 412ms\u001b[0m"),
    ).toEqual({
      kind: "server-ready",
    });
    expect(parseWatcherOutputLine("server", "stdout", "Change detected, rebuilding...")).toEqual({
      kind: "server-building",
    });
    expect(
      parseWatcherOutputLine("server", "stderr", "ERROR Rollup error: missing import"),
    ).toEqual({
      kind: "server-error",
      message: "ERROR Rollup error: missing import",
    });
    expect(parseWatcherOutputLine("vite", "stderr", "Error: EADDRINUSE port 5733")).toEqual({
      kind: "vite-error",
      message: "Error: EADDRINUSE port 5733",
    });
    expect(parseWatcherOutputLine("vite", "stdout", "VITE v6 ready in 340 ms")).toEqual({
      kind: "vite-ready",
    });
  });

  it("resolves .git/HEAD for both standard repositories and linked git worktrees", () => {
    const standardRepo = makeTempDir("synara-git-std-");
    FS.mkdirSync(Path.join(standardRepo, ".git"), { recursive: true });
    FS.writeFileSync(Path.join(standardRepo, ".git", "HEAD"), "ref: refs/heads/main\n");
    expect(resolveGitHeadPath(standardRepo)).toBe(Path.join(standardRepo, ".git", "HEAD"));

    const worktreeRoot = makeTempDir("synara-git-wt-");
    const externalGitDir = makeTempDir("synara-git-common-");
    FS.writeFileSync(Path.join(externalGitDir, "HEAD"), "ref: refs/heads/feature\n");
    FS.writeFileSync(Path.join(worktreeRoot, ".git"), `gitdir: ${externalGitDir}\n`);
    expect(resolveGitHeadPath(worktreeRoot)).toBe(Path.join(externalGitDir, "HEAD"));
  });
});

describe("createLiveReloadSupervisor", () => {
  it("attaches to an already-running Synara Vite server without double-spawning Vite or duplicating --no-clean", async () => {
    const spawned: Array<{ args: readonly string[]; child: FakeChild }> = [];
    const spawnChild: SpawnSupervisedChild = (_cmd, args) => {
      const child = new FakeChild(2000 + spawned.length);
      spawned.push({ args, child });
      return child;
    };

    const supervisor = createLiveReloadSupervisor({
      initialConfig: null,
      platform: "win32",
      probeUrl: vi.fn(async () => true),
      spawnChild,
      resolveBun: () => "/usr/local/bin/bun",
    });

    const result = await supervisor.applyConfig({
      enabled: true,
      autoStart: true,
      repoRoot: "/tmp/synara",
      webDevUrl: "http://localhost:5733",
      serverEntry: undefined,
      webMode: "vite-hmr",
    });

    expect(result.connectedUrl).toBe("http://localhost:5733");
    expect(result.pendingViteUpgrade).toBe(false);
    expect(result.state.mode).toBe("active");
    expect(result.state.tiers.web.status).toBe("active");
    expect(result.state.viteManaged).toBe(false);
    expect(result.state.serverWatcherManaged).toBe(true);
    expect(spawned).toHaveLength(1);
    expect(spawned[0]!.args).toEqual(LIVE_RELOAD_SERVER_WATCH_ARGS);
    expect(spawned[0]!.args).not.toContain("--no-clean");

    supervisor.dispose();
    expect(spawned[0]!.child.killedSignals).toContain("SIGTERM");
  });

  it("auto-picks a free loopback port when port 5733 is occupied by a foreign server", async () => {
    const spawned: Array<{ args: readonly string[]; env: NodeJS.ProcessEnv; child: FakeChild }> =
      [];
    const probeViteServer = vi.fn(async (url: string) => {
      if (url === "http://localhost:5733") return "foreign" as const;
      if (url === "http://localhost:5912") return "synara" as const;
      return "unreachable" as const;
    });

    const supervisor = createLiveReloadSupervisor({
      initialConfig: null,
      platform: "win32",
      probeViteServer,
      findAvailablePort: async () => 5912,
      spawnChild: (_cmd, args, opts) => {
        const child = new FakeChild(2500 + spawned.length);
        spawned.push({ args, env: opts.env, child });
        return child;
      },
      resolveBun: () => "/usr/local/bin/bun",
      pollIntervalMs: 5,
      startupTimeoutMs: 500,
    });

    const result = await supervisor.applyConfig({
      enabled: true,
      autoStart: true,
      repoRoot: "/tmp/synara",
      webDevUrl: "http://localhost:5733",
      serverEntry: undefined,
      webMode: "vite-hmr",
    });

    expect(result.connectedUrl).toBe("http://localhost:5912");
    expect(result.state.webDevUrl).toBe("http://localhost:5912");
    expect(result.state.configuredWebDevUrl).toBe("http://localhost:5733");
    expect(result.state.tiers.web.portAutoPicked).toBe(true);
    expect(result.state.warnings.some((w) => w.code === "port-auto-picked")).toBe(true);
    const viteSpawn = spawned.find((s) => s.args.includes("apps/web"));
    expect(viteSpawn?.env.PORT).toBe("5912");

    supervisor.dispose();
  });

  it("decouples Vite cold start from window paint and hot-upgrades when Vite becomes ready asynchronously", async () => {
    vi.useFakeTimers();
    let viteReady = false;
    const onViteReady = vi.fn();
    const spawned: FakeChild[] = [];

    const supervisor = createLiveReloadSupervisor({
      initialConfig: null,
      platform: "win32",
      probeViteServer: vi.fn(async () =>
        viteReady ? ("synara" as const) : ("unreachable" as const),
      ),
      spawnChild: () => {
        const child = new FakeChild(3500 + spawned.length);
        spawned.push(child);
        return child;
      },
      resolveBun: () => "/usr/local/bin/bun",
      onViteReady,
      pollIntervalMs: 20,
      startupTimeoutMs: 50,
      coldStartTimeoutMs: 500,
    });

    const applyPromise = supervisor.applyConfig({
      enabled: true,
      autoStart: true,
      repoRoot: "/tmp/synara",
      webDevUrl: "http://localhost:5733",
      serverEntry: undefined,
      webMode: "vite-hmr",
    });

    // Fast startup budget elapses -> returns immediately with pendingViteUpgrade=true
    // without killing Vite!
    await vi.advanceTimersByTimeAsync(70);
    const result = await applyPromise;
    expect(result.connectedUrl).toBeNull();
    expect(result.pendingViteUpgrade).toBe(true);
    expect(result.state.mode).toBe("starting");
    expect(spawned[1]!.killedSignals).toHaveLength(0);

    // Vite finishes cold start asynchronously -> hot-upgrades via onViteReady!
    viteReady = true;
    await vi.advanceTimersByTimeAsync(40);
    expect(onViteReady).toHaveBeenCalledWith("http://localhost:5733");
    expect(supervisor.getState().mode).toBe("active");
    expect(supervisor.getState().tiers.web.status).toBe("active");

    supervisor.dispose();
  });

  it("terminates Vite cleanly (no orphan child) when cold start exceeds coldStartTimeoutMs", async () => {
    vi.useFakeTimers();
    const spawned: FakeChild[] = [];
    const supervisor = createLiveReloadSupervisor({
      initialConfig: null,
      platform: "win32",
      probeViteServer: vi.fn(async () => "unreachable" as const),
      spawnChild: () => {
        const child = new FakeChild(4000 + spawned.length);
        spawned.push(child);
        return child;
      },
      resolveBun: () => "/usr/local/bin/bun",
      pollIntervalMs: 10,
      startupTimeoutMs: 25,
      coldStartTimeoutMs: 80,
    });

    const applyPromise = supervisor.applyConfig({
      enabled: true,
      autoStart: true,
      repoRoot: "/tmp/synara",
      webDevUrl: "http://localhost:5733",
      serverEntry: undefined,
      webMode: "vite-hmr",
    });

    await vi.advanceTimersByTimeAsync(40);
    const result = await applyPromise;
    expect(result.connectedUrl).toBeNull();
    expect(result.pendingViteUpgrade).toBe(true);

    // Advance past hard cold-start deadline -> Vite is stopped cleanly and falls back.
    await vi.advanceTimersByTimeAsync(100);
    const viteChild = spawned[1]!;
    expect(viteChild.killedSignals).toContain("SIGTERM");
    expect(supervisor.getState().mode).toBe("fallback");
    expect(supervisor.getState().lastError).toContain("stopped Vite");

    supervisor.dispose();
  });

  it("captures watcher stdout/stderr into a bounded ring buffer, parses server build state, and supports clearLogs", async () => {
    const watcherLogs: Array<{ source: string; stream: string; line: string }> = [];
    let serverChild: FakeChild | null = null;

    const supervisor = createLiveReloadSupervisor({
      initialConfig: null,
      platform: "win32",
      probeUrl: vi.fn(async () => true),
      spawnChild: (_cmd, args) => {
        const child = new FakeChild(4200);
        if (args.includes("apps/server")) {
          serverChild = child;
        }
        return child;
      },
      resolveBun: () => "/usr/local/bin/bun",
      maxLogEntries: 4,
      onWatcherLog: (entry) => watcherLogs.push(entry),
    });

    await supervisor.applyConfig({
      enabled: true,
      autoStart: true,
      repoRoot: "/tmp/synara",
      webDevUrl: "http://localhost:5733",
      serverEntry: undefined,
      webMode: "vite-hmr",
    });

    expect(serverChild).not.toBeNull();
    serverChild!.stdout.write("Change detected, rebuilding...\n");
    expect(supervisor.getState().tiers.server.status).toBe("building");

    serverChild!.stderr.write("ERROR Build failed: syntax error\n");
    expect(supervisor.getState().tiers.server.status).toBe("error");
    expect(supervisor.getState().tiers.server.lastError).toContain("Build failed");

    serverChild!.stdout.write("✔ Build complete in 220ms\n");
    expect(supervisor.getState().tiers.server.status).toBe("ready");
    expect(supervisor.getState().tiers.server.lastError).toBeNull();

    // Verify ring buffer stays bounded to maxLogEntries (4).
    serverChild!.stdout.write("line 1\nline 2\nline 3\nline 4\nline 5\n");
    expect(supervisor.getState().recentLogs.length).toBeLessThanOrEqual(4);
    expect(watcherLogs.length).toBeGreaterThanOrEqual(5);

    const cleared = supervisor.clearLogs();
    expect(cleared.recentLogs).toEqual([]);

    supervisor.dispose();
  });

  it("restarts crashed children with bounded backoff and stops after maxRestarts", async () => {
    vi.useFakeTimers();
    const viteChildren: FakeChild[] = [];
    const supervisor = createLiveReloadSupervisor({
      initialConfig: null,
      platform: "win32",
      probeUrl: vi.fn(async () => viteChildren.length > 0),
      spawnChild: (_cmd, args) => {
        const child = new FakeChild(5000 + viteChildren.length);
        if (args.includes("apps/web")) {
          viteChildren.push(child);
        }
        return child;
      },
      resolveBun: () => "/usr/local/bin/bun",
      pollIntervalMs: 10,
      startupTimeoutMs: 500,
      maxRestarts: 2,
      baseBackoffMs: 100,
      maxBackoffMs: 400,
    });

    const applyPromise = supervisor.applyConfig({
      enabled: true,
      autoStart: true,
      repoRoot: "/tmp/synara",
      webDevUrl: "http://localhost:5733",
      serverEntry: undefined,
      webMode: "vite-hmr",
    });
    await vi.advanceTimersByTimeAsync(20);
    const applied = await applyPromise;
    expect(applied.state.mode).toBe("active");
    expect(viteChildren).toHaveLength(1);

    viteChildren[0]!.crash(1);
    await vi.advanceTimersByTimeAsync(100);
    expect(viteChildren).toHaveLength(2);

    viteChildren[1]!.crash(1);
    await vi.advanceTimersByTimeAsync(200);
    expect(viteChildren).toHaveLength(3);

    viteChildren[2]!.crash(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(viteChildren).toHaveLength(3);
    expect(supervisor.getState().mode).toBe("fallback");
    expect(supervisor.getState().lastError).toContain("stopped restarting after 2 crashes");

    supervisor.dispose();
  });

  it("watches .git/HEAD to auto-clear migration fallback on compatible branch switch and warns on bun.lock drift", async () => {
    const repoRoot = makeTempDir("synara-git-lock-");
    FS.mkdirSync(Path.join(repoRoot, ".git"), { recursive: true });
    FS.mkdirSync(Path.join(repoRoot, "apps/server/src/persistence"), { recursive: true });
    FS.mkdirSync(Path.join(repoRoot, "apps/web"), { recursive: true });
    FS.writeFileSync(Path.join(repoRoot, "package.json"), "{}");
    FS.writeFileSync(Path.join(repoRoot, "apps/web/package.json"), "{}");
    FS.writeFileSync(Path.join(repoRoot, "apps/server/package.json"), "{}");

    const expectedSource = "export const MIGRATIONS = [1, 2, 3];\n";
    const expectedDigest = migrationRuntimeSourceDigest(expectedSource);
    const migrationsPath = Path.join(repoRoot, "apps/server/src/persistence/Migrations.ts");
    FS.writeFileSync(migrationsPath, "export const MIGRATIONS = [1];\n");
    FS.writeFileSync(Path.join(repoRoot, ".git/HEAD"), "ref: refs/heads/old-branch\n");
    FS.writeFileSync(Path.join(repoRoot, "bun.lock"), "lockfile v1\n");

    const listenersByDir = new Map<
      string,
      (eventType?: string, filename?: string | null) => void
    >();
    const onGitHeadChanged = vi.fn();

    const supervisor = createLiveReloadSupervisor({
      initialConfig: null,
      expectedMigrationDigest: expectedDigest,
      onGitHeadChanged,
      platform: "win32",
      probeUrl: vi.fn(async () => true),
      spawnChild: () => new FakeChild(6500),
      resolveBun: () => "/usr/local/bin/bun",
      watchDir: (dirPath, listener) => {
        listenersByDir.set(Path.resolve(dirPath), listener);
        return { close: vi.fn() };
      },
    });

    await supervisor.applyConfig({
      enabled: true,
      autoStart: true,
      repoRoot,
      webDevUrl: "http://localhost:5733",
      serverEntry: undefined,
      webMode: "vite-hmr",
    });

    // Latch migration mismatch fallback.
    supervisor.setServerFallback("Migrations.ts differs", { isMigrationMismatch: true });
    expect(supervisor.getState().tiers.server.status).toBe("fallback");

    // Simulate switching back to a compatible branch.
    FS.writeFileSync(migrationsPath, expectedSource);
    FS.writeFileSync(Path.join(repoRoot, ".git/HEAD"), "ref: refs/heads/daily-driver\n");
    listenersByDir.get(Path.resolve(Path.join(repoRoot, ".git")))?.("change", "HEAD");

    expect(onGitHeadChanged).toHaveBeenCalledWith({ migrationCompatible: true });
    expect(supervisor.getState().tiers.server.status).not.toBe("fallback");

    // Simulate bun.lock change -> non-blocking lockfile-changed warning!
    FS.writeFileSync(Path.join(repoRoot, "bun.lock"), "lockfile v2 with new dep\n");
    listenersByDir.get(Path.resolve(repoRoot))?.("change", "bun.lock");

    expect(supervisor.getState().warnings.some((w) => w.code === "lockfile-changed")).toBe(true);

    supervisor.dispose();
  });

  it("eagerly prunes orphaned snapshot/stage directories at startup", async () => {
    const repoRoot = makeTempDir("synara-orphan-startup-");
    const serverDir = Path.join(repoRoot, "apps/server");
    const distDir = Path.join(serverDir, "dist");
    FS.mkdirSync(distDir, { recursive: true });
    const orphanDist = Path.join(serverDir, `${LIVE_RELOAD_SERVER_SNAPSHOT_PREFIX}7-999`);
    const orphanStage = Path.join(serverDir, `${LIVE_RELOAD_SERVER_STAGE_PREFIX}8-999`);
    FS.mkdirSync(orphanDist, { recursive: true });
    FS.mkdirSync(orphanStage, { recursive: true });

    const supervisor = createLiveReloadSupervisor({
      initialConfig: {
        enabled: true,
        autoStart: true,
        repoRoot,
        webDevUrl: "http://localhost:5733",
        serverEntry: undefined,
        webMode: "vite-hmr",
      },
      platform: "win32",
      probeUrl: vi.fn(async () => true),
      spawnChild: () => new FakeChild(7100),
      resolveBun: () => "/usr/local/bin/bun",
    });

    // Wait briefly for async startup orphan prune to finish.
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(FS.existsSync(orphanDist)).toBe(false);
    expect(FS.existsSync(orphanStage)).toBe(false);

    supervisor.dispose();
  });

  it("supports web-only watchMode and idle/battery/suspend watch hibernation with wakeWatchers", async () => {
    vi.useFakeTimers();
    const spawned: Array<{ args: readonly string[]; child: FakeChild }> = [];
    let currentNow = 10_000;

    const supervisor = createLiveReloadSupervisor({
      initialConfig: null,
      platform: "win32",
      probeUrl: vi.fn(async () => true),
      spawnChild: (_cmd, args) => {
        const child = new FakeChild(7500 + spawned.length);
        spawned.push({ args, child });
        return child;
      },
      resolveBun: () => "/usr/local/bin/bun",
      hibernationCheckIntervalMs: 1_000,
      now: () => currentNow,
    });

    // 1. web-only skips spawning serverWatcher.
    await supervisor.applyConfig({
      enabled: true,
      autoStart: true,
      repoRoot: "/tmp/synara",
      webDevUrl: "http://localhost:5733",
      serverEntry: undefined,
      webMode: "vite-hmr",
      watchMode: "web-only",
      hibernationMinutes: 2,
    });
    expect(spawned).toHaveLength(0);
    expect(supervisor.getState().tiers.server.status).toBe("off");

    // 2. Switch to web-and-server with 2-minute hibernation; on battery halves limit to 1 minute.
    await supervisor.applyConfig({
      enabled: true,
      autoStart: true,
      repoRoot: "/tmp/synara",
      webDevUrl: "http://localhost:5733",
      serverEntry: undefined,
      webMode: "vite-hmr",
      watchMode: "web-and-server",
      hibernationMinutes: 2,
    });
    expect(spawned).toHaveLength(1);
    supervisor.setPowerState({ onBattery: true });

    // Advance virtual clock by 65s -> triggers battery-accelerated hibernation!
    currentNow += 65_000;
    await vi.advanceTimersByTimeAsync(1_100);
    expect(supervisor.getState().hibernated).toBe(true);
    expect(supervisor.getState().tiers.web.status).toBe("hibernated");
    expect(supervisor.getState().tiers.server.status).toBe("hibernated");
    expect(spawned[0]!.child.killedSignals).toContain("SIGTERM");

    // Wake watchers restores active state and restarts serverWatcher.
    await supervisor.wakeWatchers();
    expect(supervisor.getState().hibernated).toBe(false);
    expect(supervisor.getState().tiers.web.status).toBe("active");
    expect(spawned).toHaveLength(2);

    supervisor.dispose();
  });

  it("stages immutable sibling dist snapshots asynchronously, notifies onNewServerSnapshot, protects active gen, and prunes unused ones", async () => {
    const repoRoot = makeTempDir("synara-live-reload-snapshots-");
    const serverDir = Path.join(repoRoot, "apps/server");
    const distDir = Path.join(serverDir, "dist");
    FS.mkdirSync(distDir, { recursive: true });
    FS.writeFileSync(Path.join(distDir, "index.mjs"), 'export { x } from "./acp-v1.mjs";\n');
    FS.writeFileSync(Path.join(distDir, "acp-v1.mjs"), "export const x = 1;\n");

    const distListeners: Array<() => void> = [];
    const onNewServerSnapshot = vi.fn();
    let fakeClock = 1_000;
    const supervisor = createLiveReloadSupervisor({
      initialConfig: null,
      platform: "win32",
      probeUrl: vi.fn(async () => true),
      spawnChild: () => new FakeChild(8000),
      resolveBun: () => "/usr/local/bin/bun",
      onNewServerSnapshot,
      distSettleDebounceMs: 25,
      now: () => (fakeClock += 100),
      watchDir: (dirPath, listener) => {
        if (Path.resolve(dirPath) === Path.resolve(distDir)) {
          distListeners.push(() => listener());
        }
        return { close: vi.fn() };
      },
    });

    await supervisor.applyConfig({
      enabled: true,
      autoStart: true,
      repoRoot,
      webDevUrl: "http://localhost:5733",
      serverEntry: undefined,
      webMode: "vite-hmr",
    });

    const gen1Entry = supervisor.resolveStagedServerEntry(Path.join(distDir, "index.mjs"));
    const gen1Dir = Path.dirname(gen1Entry);
    expect(Path.dirname(gen1Dir)).toBe(serverDir);
    expect(Path.basename(gen1Dir).startsWith(LIVE_RELOAD_SERVER_SNAPSHOT_PREFIX)).toBe(true);
    expect(FS.existsSync(Path.join(gen1Dir, "acp-v1.mjs"))).toBe(true);

    supervisor.pinActiveServerEntry(gen1Entry);

    // Rebuild 2: async staging runs after debounce and triggers onNewServerSnapshot + pendingReload!
    FS.unlinkSync(Path.join(distDir, "acp-v1.mjs"));
    FS.writeFileSync(Path.join(distDir, "index.mjs"), 'export { x } from "./acp-v2.mjs";\n');
    FS.writeFileSync(Path.join(distDir, "acp-v2.mjs"), "export const x = 2;\n");
    distListeners.at(-1)?.();
    await vi.waitFor(() => {
      expect(onNewServerSnapshot).toHaveBeenCalledTimes(1);
    });

    const gen2Snapshot = supervisor.getStagedServerSnapshot();
    expect(gen2Snapshot).not.toBeNull();
    expect(gen2Snapshot!.dir).not.toBe(gen1Dir);
    expect(supervisor.getState().tiers.server.pendingReload).toBe(true);
    expect(supervisor.getState().tiers.server.status).toBe("pending-reload");
    expect(FS.existsSync(Path.join(gen1Dir, "acp-v1.mjs"))).toBe(true);

    // Reload: switch pin to gen2 -> gen1 is pruned and pendingReload clears!
    const nextEntry = supervisor.resolveStagedServerEntry(Path.join(distDir, "index.mjs"));
    expect(nextEntry).toBe(gen2Snapshot!.entry);
    supervisor.pinActiveServerEntry(nextEntry);
    expect(FS.existsSync(gen1Dir)).toBe(false);
    expect(supervisor.getState().tiers.server.pendingReload).toBe(false);

    supervisor.dispose();
    const remaining = FS.readdirSync(serverDir).filter(
      (name) =>
        name.startsWith(LIVE_RELOAD_SERVER_SNAPSHOT_PREFIX) ||
        name.startsWith(LIVE_RELOAD_SERVER_STAGE_PREFIX),
    );
    expect(remaining).toEqual([]);
  });

  it("rejects partial writes if dist changes mid-copy and removes the temporary stage directory", () => {
    const repoRoot = makeTempDir("synara-live-reload-partial-");
    const serverDir = Path.join(repoRoot, "apps/server");
    const distDir = Path.join(serverDir, "dist");
    FS.mkdirSync(distDir, { recursive: true });
    FS.writeFileSync(Path.join(distDir, "index.mjs"), "export const version = 1;\n");

    const staged = stageServerDistSnapshot({
      sourceDistDir: distDir,
      generation: 1,
      nowMs: 12345,
      onBeforeVerify: () => {
        FS.writeFileSync(
          Path.join(distDir, "index.mjs"),
          "export const version = 2; // changed mid-copy\n",
        );
      },
    });

    expect(staged).toBeNull();
    const leftover = FS.readdirSync(serverDir).filter(
      (name) =>
        name.startsWith(LIVE_RELOAD_SERVER_SNAPSHOT_PREFIX) ||
        name.startsWith(LIVE_RELOAD_SERVER_STAGE_PREFIX),
    );
    expect(leftover).toEqual([]);
  });

  it("defaults to static-hot-swap with zero spawned watchers, detects manifest.json buildId changes, and clears pendingReload after reload", async () => {
    const repoRoot = makeTempDir("synara-static-hotswap-sup-");
    FS.mkdirSync(Path.join(repoRoot, "apps/web"), { recursive: true });
    FS.mkdirSync(Path.join(repoRoot, "apps/server"), { recursive: true });
    FS.writeFileSync(Path.join(repoRoot, "package.json"), "{}");
    FS.writeFileSync(Path.join(repoRoot, "apps/web/package.json"), "{}");
    FS.writeFileSync(Path.join(repoRoot, "apps/server/package.json"), "{}");

    const watchersByDir = new Map<
      string,
      Array<(eventType?: string, filename?: string | null) => void>
    >();
    const spawnChild = vi.fn(() => new FakeChild(9100));
    const onStaticWebBuildChanged = vi.fn();

    const supervisor = createLiveReloadSupervisor({
      initialConfig: null,
      platform: "win32",
      spawnChild,
      onStaticWebBuildChanged,
      watchDir: (dirPath, listener) => {
        const key = Path.resolve(dirPath);
        const list = watchersByDir.get(key) ?? [];
        list.push(listener);
        watchersByDir.set(key, list);
        return { close: vi.fn() };
      },
    });

    const initial = await supervisor.applyConfig({
      enabled: true,
      autoStart: true,
      repoRoot,
      webDevUrl: "http://localhost:5733",
      serverEntry: undefined,
    });

    expect(spawnChild).not.toHaveBeenCalled();
    expect(initial.connectedUrl).toBeNull();
    expect(initial.state.webMode).toBe("static-hot-swap");
    expect(initial.state.tiers.web.status).toBe("fallback");
    expect(initial.state.tiers.web.pendingReload).toBe(false);

    supervisor.recordServedStaticWebBuild(null);
    supervisor.markStaticWebBuildLoaded();

    const stage1 = Path.join(resolveLiveWebRoot(repoRoot), ".stage-1");
    FS.mkdirSync(stage1, { recursive: true });
    FS.writeFileSync(Path.join(stage1, "index.html"), "<main>v1</main>");
    await commitLiveWebBuild({
      repoRoot,
      stagedDir: stage1,
      buildId: "20261217T060000Z-aaa1111-0001",
      gitSha: "aaa1111",
    });

    for (const listener of watchersByDir.get(Path.resolve(repoRoot)) ?? []) {
      listener("rename", ".synara-live");
    }

    expect(onStaticWebBuildChanged).toHaveBeenCalledTimes(1);
    expect(supervisor.getState().tiers.web.status).toBe("active");
    expect(supervisor.getState().tiers.web.staticBuildId).toBe("20261217T060000Z-aaa1111-0001");
    expect(supervisor.getState().tiers.web.pendingReload).toBe(true);

    supervisor.recordServedStaticWebBuild("20261217T060000Z-aaa1111-0001");
    supervisor.markStaticWebBuildLoaded();
    expect(supervisor.getState().tiers.web.pendingReload).toBe(false);

    const stage2 = Path.join(resolveLiveWebRoot(repoRoot), ".stage-2");
    FS.mkdirSync(stage2, { recursive: true });
    FS.writeFileSync(Path.join(stage2, "index.html"), "<main>v2</main>");
    await commitLiveWebBuild({
      repoRoot,
      stagedDir: stage2,
      buildId: "20261217T070000Z-bbb2222-0002",
      gitSha: "bbb2222",
    });

    for (const listener of watchersByDir.get(Path.resolve(resolveLiveWebRoot(repoRoot))) ?? []) {
      listener("rename", "manifest.json");
    }

    expect(onStaticWebBuildChanged).toHaveBeenCalledTimes(2);
    expect(supervisor.getState().tiers.web.staticBuildId).toBe("20261217T070000Z-bbb2222-0002");
    expect(supervisor.getState().tiers.web.pendingReload).toBe(true);

    FS.writeFileSync(resolveLiveWebManifestPath(repoRoot), "corrupt", "utf8");
    for (const listener of watchersByDir.get(Path.resolve(resolveLiveWebRoot(repoRoot))) ?? []) {
      listener("change", "manifest.json");
    }
    expect(supervisor.getState().tiers.web.status).toBe("fallback");
    expect(supervisor.getState().tiers.web.pendingReload).toBe(false);

    supervisor.dispose();
  });
});
