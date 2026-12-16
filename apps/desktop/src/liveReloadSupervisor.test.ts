import { EventEmitter } from "node:events";
import * as FS from "node:fs";
import * as OS from "node:os";
import * as Path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  LIVE_RELOAD_SERVER_SNAPSHOT_PREFIX,
  LIVE_RELOAD_SERVER_STAGE_PREFIX,
  stageServerDistSnapshot,
} from "./liveReloadServerSnapshots";
import {
  createLiveReloadSupervisor,
  LIVE_RELOAD_SERVER_WATCH_ARGS,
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

describe("createLiveReloadSupervisor", () => {
  it("attaches to an already-running Vite server without double-spawning Vite", async () => {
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
    });

    expect(result.connectedUrl).toBe("http://localhost:5733");
    expect(result.state.mode).toBe("active");
    expect(result.state.viteManaged).toBe(false);
    expect(result.state.serverWatcherManaged).toBe(true);
    expect(spawned).toHaveLength(1);
    expect(spawned[0]!.args).toEqual(LIVE_RELOAD_SERVER_WATCH_ARGS);
    expect(spawned[0]!.args).toContain("--no-clean");

    supervisor.dispose();
    expect(spawned[0]!.child.killedSignals).toContain("SIGTERM");
  });

  it("auto-starts Vite and server watcher, becomes active when reachable, and cleans up on dispose", async () => {
    const spawned: Array<{ args: readonly string[]; child: FakeChild }> = [];
    let probeCalls = 0;
    const supervisor = createLiveReloadSupervisor({
      initialConfig: null,
      platform: "win32",
      probeUrl: vi.fn(async () => {
        probeCalls += 1;
        return probeCalls >= 2;
      }),
      spawnChild: (_cmd, args) => {
        const child = new FakeChild(3000 + spawned.length);
        spawned.push({ args, child });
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
    });

    expect(result.connectedUrl).toBe("http://localhost:5733");
    expect(result.state.mode).toBe("active");
    expect(result.state.viteManaged).toBe(true);
    expect(result.state.serverWatcherManaged).toBe(true);
    expect(spawned.map((entry) => entry.args)).toEqual([
      LIVE_RELOAD_SERVER_WATCH_ARGS,
      ["run", "--cwd", "apps/web", "dev"],
    ]);

    supervisor.dispose();
    expect(spawned[0]!.child.killedSignals).toContain("SIGTERM");
    expect(spawned[1]!.child.killedSignals).toContain("SIGTERM");
  });

  it("falls back cleanly to bundled UI when Vite does not come up before timeout", async () => {
    const spawned: FakeChild[] = [];
    const supervisor = createLiveReloadSupervisor({
      initialConfig: null,
      platform: "win32",
      probeUrl: vi.fn(async () => false),
      spawnChild: () => {
        const child = new FakeChild(4000 + spawned.length);
        spawned.push(child);
        return child;
      },
      resolveBun: () => "/usr/local/bin/bun",
      pollIntervalMs: 5,
      startupTimeoutMs: 25,
    });

    const result = await supervisor.applyConfig({
      enabled: true,
      autoStart: true,
      repoRoot: "/tmp/synara",
      webDevUrl: "http://localhost:5733",
      serverEntry: undefined,
    });

    expect(result.connectedUrl).toBeNull();
    expect(result.state.mode).toBe("fallback");
    expect(result.state.lastError).toContain("falling back to bundled UI");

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
    });
    await vi.advanceTimersByTimeAsync(20);
    const applied = await applyPromise;
    expect(applied.state.mode).toBe("active");
    expect(viteChildren).toHaveLength(1);

    // Crash 1 -> restarts after 100ms
    viteChildren[0]!.crash(1);
    await vi.advanceTimersByTimeAsync(100);
    expect(viteChildren).toHaveLength(2);

    // Crash 2 -> restarts after 200ms
    viteChildren[1]!.crash(1);
    await vi.advanceTimersByTimeAsync(200);
    expect(viteChildren).toHaveLength(3);

    // Crash 3 exceeds maxRestarts (2) -> stops respawning and falls back
    viteChildren[2]!.crash(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(viteChildren).toHaveLength(3);
    expect(supervisor.getState().mode).toBe("fallback");
    expect(supervisor.getState().lastError).toContain("stopped restarting after 2 crashes");

    supervisor.dispose();
  });

  it("stops managed children and transitions to off when disabled", async () => {
    const children: FakeChild[] = [];
    const supervisor = createLiveReloadSupervisor({
      initialConfig: null,
      platform: "win32",
      probeUrl: vi.fn(async () => true),
      spawnChild: () => {
        const child = new FakeChild(6000 + children.length);
        children.push(child);
        return child;
      },
      resolveBun: () => "/usr/local/bin/bun",
    });

    await supervisor.applyConfig({
      enabled: true,
      autoStart: true,
      repoRoot: "/tmp/synara",
      webDevUrl: "http://localhost:5733",
      serverEntry: undefined,
    });
    expect(supervisor.getState().mode).toBe("active");

    const off = await supervisor.applyConfig({
      enabled: false,
      autoStart: false,
      repoRoot: "/tmp/synara",
      webDevUrl: "http://localhost:5733",
      serverEntry: undefined,
    });
    expect(off.connectedUrl).toBeNull();
    expect(off.state.mode).toBe("off");
    expect(off.state.serverWatcherManaged).toBe(false);
    expect(children[0]!.killedSignals).toContain("SIGTERM");
  });

  it("reports fallback status with reason on server fallback while keeping Vite HMR connected", async () => {
    const supervisor = createLiveReloadSupervisor({
      initialConfig: null,
      platform: "win32",
      probeUrl: vi.fn(async () => true),
      spawnChild: () => new FakeChild(7000),
      resolveBun: () => "/usr/local/bin/bun",
    });

    supervisor.setServerFallback("Live Reload server skipped: checkout Migrations.ts differs.");

    const result = await supervisor.applyConfig({
      enabled: true,
      autoStart: true,
      repoRoot: "/tmp/synara",
      webDevUrl: "http://localhost:5733",
      serverEntry: undefined,
    });

    expect(result.connectedUrl).toBe("http://localhost:5733");
    expect(result.state.mode).toBe("fallback");
    expect(result.state.lastError).toContain("checkout Migrations.ts differs");

    supervisor.setServerFallback(null);
    expect(supervisor.getState().mode).toBe("active");
    expect(supervisor.getState().lastError).toBeNull();

    supervisor.dispose();
  });

  it("stages immutable sibling dist snapshots, protects the active generation, and prunes unused ones on reload and quit", async () => {
    vi.useFakeTimers();
    const repoRoot = makeTempDir("synara-live-reload-snapshots-");
    const serverDir = Path.join(repoRoot, "apps/server");
    const distDir = Path.join(serverDir, "dist");
    FS.mkdirSync(distDir, { recursive: true });
    FS.writeFileSync(Path.join(distDir, "index.mjs"), 'export { x } from "./acp-v1.mjs";\n');
    FS.writeFileSync(Path.join(distDir, "acp-v1.mjs"), "export const x = 1;\n");

    const distListeners: Array<() => void> = [];
    let fakeClock = 1_000;
    const supervisor = createLiveReloadSupervisor({
      initialConfig: null,
      platform: "win32",
      probeUrl: vi.fn(async () => true),
      spawnChild: () => new FakeChild(8000),
      resolveBun: () => "/usr/local/bin/bun",
      distSettleDebounceMs: 50,
      now: () => (fakeClock += 100),
      watchDir: (_dir, listener) => {
        distListeners.push(listener);
        return { close: vi.fn() };
      },
    });

    await supervisor.applyConfig({
      enabled: true,
      autoStart: true,
      repoRoot,
      webDevUrl: "http://localhost:5733",
      serverEntry: undefined,
    });

    const gen1Entry = supervisor.resolveStagedServerEntry(Path.join(distDir, "index.mjs"));
    const gen1Dir = Path.dirname(gen1Entry);
    expect(Path.dirname(gen1Dir)).toBe(serverDir);
    expect(Path.basename(gen1Dir).startsWith(LIVE_RELOAD_SERVER_SNAPSHOT_PREFIX)).toBe(true);
    expect(FS.existsSync(Path.join(gen1Dir, "acp-v1.mjs"))).toBe(true);

    // Pin gen1 as the active running backend PID's snapshot.
    supervisor.pinActiveServerEntry(gen1Entry);

    // Rebuild 2: remove old chunk and write v2 chunk in dist/.
    FS.unlinkSync(Path.join(distDir, "acp-v1.mjs"));
    FS.writeFileSync(Path.join(distDir, "index.mjs"), 'export { x } from "./acp-v2.mjs";\n');
    FS.writeFileSync(Path.join(distDir, "acp-v2.mjs"), "export const x = 2;\n");
    distListeners.at(-1)?.();
    await vi.advanceTimersByTimeAsync(60);

    const gen2Snapshot = supervisor.getStagedServerSnapshot();
    expect(gen2Snapshot).not.toBeNull();
    expect(gen2Snapshot!.dir).not.toBe(gen1Dir);
    expect(FS.existsSync(Path.join(gen2Snapshot!.dir, "acp-v2.mjs"))).toBe(true);
    // Gen1 remains untouched while active PID is pinned!
    expect(FS.existsSync(Path.join(gen1Dir, "acp-v1.mjs"))).toBe(true);

    // Rebuild 3 while gen1 is STILL active -> gen2 (unused intermediate) is pruned; gen1 + gen3 stay.
    FS.unlinkSync(Path.join(distDir, "acp-v2.mjs"));
    FS.writeFileSync(Path.join(distDir, "index.mjs"), 'export { x } from "./acp-v3.mjs";\n');
    FS.writeFileSync(Path.join(distDir, "acp-v3.mjs"), "export const x = 3;\n");
    distListeners.at(-1)?.();
    await vi.advanceTimersByTimeAsync(60);

    const gen3Snapshot = supervisor.getStagedServerSnapshot();
    expect(gen3Snapshot).not.toBeNull();
    expect(FS.existsSync(gen1Dir)).toBe(true);
    expect(FS.existsSync(gen2Snapshot!.dir)).toBe(false);
    expect(FS.existsSync(Path.join(gen3Snapshot!.dir, "acp-v3.mjs"))).toBe(true);

    // Reload: switch pin to gen3 -> gen1 is pruned immediately.
    const nextEntry = supervisor.resolveStagedServerEntry(Path.join(distDir, "index.mjs"));
    expect(nextEntry).toBe(gen3Snapshot!.entry);
    supervisor.pinActiveServerEntry(nextEntry);
    expect(FS.existsSync(gen1Dir)).toBe(false);
    expect(FS.existsSync(gen3Snapshot!.dir)).toBe(true);

    // Quit: dispose cleans up every managed snapshot directory.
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
});
