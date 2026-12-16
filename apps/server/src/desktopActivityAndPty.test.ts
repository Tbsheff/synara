import * as FS from "node:fs";
import * as OS from "node:os";
import * as Path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  clearDevPromptOverrideCache,
  DEV_PROMPTS_RELATIVE_DIR,
  readDevPromptOverride,
} from "./devPromptOverrides.ts";
import { summarizeServerDesktopActivity } from "./http.ts";
import {
  loadNodePtyModuleWithElectronFallback,
  resolvePackagedNodePtyPackageDir,
  SYNARA_PACKAGED_NODE_MODULES_DIR_ENV,
} from "./terminal/Layers/NodePTY.ts";

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = FS.mkdtempSync(Path.join(OS.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  clearDevPromptOverrideCache();
  vi.restoreAllMocks();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      FS.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("summarizeServerDesktopActivity", () => {
  it("counts active turns and background tasks accurately while ignoring deleted or stopped threads", () => {
    const summary = summarizeServerDesktopActivity([
      {
        id: "t-turn",
        title: "Active Turn",
        latestTurn: { state: "running" },
        session: { status: "running", activeTurnId: "turn-1" },
        pendingBackgroundTaskCount: 0,
      },
      {
        id: "t-bg",
        title: "Background Only",
        latestTurn: { state: "completed" },
        session: { status: "ready", activeTurnId: null },
        pendingBackgroundTaskCount: 2,
      },
      {
        id: "t-both",
        title: "Both Turn and BG",
        latestTurn: { state: "running" },
        session: { status: "running", activeTurnId: "turn-2" },
        pendingBackgroundTaskCount: 1,
      },
      {
        id: "t-idle",
        title: "Idle Thread",
        latestTurn: { state: "completed" },
        session: { status: "ready", activeTurnId: null },
        pendingBackgroundTaskCount: 0,
      },
      {
        id: "t-stopped",
        title: "Stopped Thread",
        latestTurn: { state: "completed" },
        session: { status: "stopped", activeTurnId: "stale-turn" },
        pendingBackgroundTaskCount: 0,
      },
      {
        id: "t-deleted",
        title: "Deleted Thread",
        deletedAt: "2026-12-16T00:00:00.000Z",
        latestTurn: { state: "running" },
        session: { status: "running", activeTurnId: "turn-del" },
        pendingBackgroundTaskCount: 3,
      },
    ]);

    expect(summary).toEqual({
      activeTurnCount: 2,
      backgroundTaskCount: 3,
      busy: true,
      activeThreads: [
        { id: "t-turn", title: "Active Turn", backgroundOnly: false },
        { id: "t-bg", title: "Background Only", backgroundOnly: true },
        { id: "t-both", title: "Both Turn and BG", backgroundOnly: false },
      ],
    });
  });

  it("reports idle when no turns or background tasks are running", () => {
    expect(
      summarizeServerDesktopActivity([
        {
          id: "t-idle",
          title: "Idle",
          latestTurn: { state: "completed" },
          session: { status: "ready", activeTurnId: null },
          pendingBackgroundTaskCount: 0,
        },
      ]),
    ).toEqual({
      activeTurnCount: 0,
      backgroundTaskCount: 0,
      busy: false,
      activeThreads: [],
    });
  });
});

describe("NodePTY Electron-ABI resolution", () => {
  it("resolves packaged node-pty directory from SYNARA_PACKAGED_NODE_MODULES_DIR", () => {
    expect(
      resolvePackagedNodePtyPackageDir({
        [SYNARA_PACKAGED_NODE_MODULES_DIR_ENV]:
          "/Applications/Synara.app/Contents/Resources/app.asar.unpacked/node_modules",
      }),
    ).toBe(
      Path.join(
        "/Applications/Synara.app/Contents/Resources/app.asar.unpacked/node_modules",
        "node-pty",
      ),
    );
    expect(resolvePackagedNodePtyPackageDir({})).toBeNull();
  });

  it("prefers packaged Electron-ABI node-pty under ELECTRON_RUN_AS_NODE=1 and falls back cleanly", async () => {
    const packagedMod = { spawn: vi.fn(), tag: "packaged" } as unknown as typeof import("node-pty");
    const defaultMod = { spawn: vi.fn(), tag: "default" } as unknown as typeof import("node-pty");
    const importDefault = vi.fn(async () => defaultMod);
    const requireFromDir = vi.fn(() => packagedMod);

    const resolved = await loadNodePtyModuleWithElectronFallback({
      env: {
        ELECTRON_RUN_AS_NODE: "1",
        [SYNARA_PACKAGED_NODE_MODULES_DIR_ENV]: "/app.asar.unpacked/node_modules",
      },
      importDefault,
      requireFromDir,
    });
    expect(resolved).toBe(packagedMod);
    expect(requireFromDir).toHaveBeenCalledWith(
      Path.join("/app.asar.unpacked/node_modules", "node-pty"),
    );
    expect(importDefault).not.toHaveBeenCalled();

    // When default import fails with ABI mismatch outside ELECTRON_RUN_AS_NODE=1, fallback to packaged.
    const abiError = new Error("ERR_DLOPEN_FAILED: NODE_MODULE_VERSION mismatch");
    const fallbackResolved = await loadNodePtyModuleWithElectronFallback({
      env: {
        [SYNARA_PACKAGED_NODE_MODULES_DIR_ENV]: "/app.asar.unpacked/node_modules",
      },
      importDefault: async () => {
        throw abiError;
      },
      requireFromDir: () => packagedMod,
    });
    expect(fallbackResolved).toBe(packagedMod);

    // When packaged fails under ELECTRON_RUN_AS_NODE=1, fall back to default import.
    const defaultFallback = await loadNodePtyModuleWithElectronFallback({
      env: {
        ELECTRON_RUN_AS_NODE: "1",
        [SYNARA_PACKAGED_NODE_MODULES_DIR_ENV]: "/missing/node_modules",
      },
      importDefault: async () => defaultMod,
      requireFromDir: () => {
        throw new Error("cannot find packaged");
      },
    });
    expect(defaultFallback).toBe(defaultMod);
  });
});

describe("clearDevPromptOverrideCache", () => {
  it("drops cached overrides so subsequent reads pick up fresh disk contents", () => {
    const repoRoot = makeTempDir("synara-prompt-cache-");
    const filePath = Path.join(repoRoot, DEV_PROMPTS_RELATIVE_DIR, "mate-chat-style.md");
    FS.mkdirSync(Path.dirname(filePath), { recursive: true });
    FS.writeFileSync(filePath, "Version A", "utf8");

    expect(readDevPromptOverride("mate-chat-style", { repoRoot })).toBe("Version A");
    clearDevPromptOverrideCache();
    FS.writeFileSync(filePath, "Version B", "utf8");
    expect(readDevPromptOverride("mate-chat-style", { repoRoot })).toBe("Version B");
  });
});
