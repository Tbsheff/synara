import { EventEmitter } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  createLiveReloadSupervisor,
  type SpawnSupervisedChild,
  type SupervisedChildLike,
} from "./liveReloadSupervisor";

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
    expect(spawned[0]!.args).toEqual(["run", "--cwd", "apps/server", "watch"]);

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
      ["run", "--cwd", "apps/server", "watch"],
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
});
