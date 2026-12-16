import type { DesktopLiveReloadState } from "@synara/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LiveReloadCoordinator } from "./LiveReloadCoordinator";
import { LiveReloadSettingsSection } from "./settings/LiveReloadSettingsSection";

const LEGACY_STATE = {
  enabled: true,
  autoStart: true,
  repoRoot: "/repo/synara",
  webDevUrl: "http://localhost:5733",
  serverEntry: null,
  mode: "active",
  viteManaged: true,
  serverWatcherManaged: true,
  lastError: null,
} as unknown as DesktopLiveReloadState;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("LiveReload legacy desktopBridge compatibility", () => {
  it("renders LiveReloadCoordinator and LiveReloadSettingsSection with a legacy pre-PR #36 bridge", () => {
    vi.stubGlobal("window", {
      desktopBridge: {
        liveReload: {
          getState: () => Promise.resolve(LEGACY_STATE),
          updateConfig: () => Promise.resolve(LEGACY_STATE),
          reloadBackend: () => Promise.resolve(true),
          onState: () => () => undefined,
        },
      },
    });

    expect(() => renderToStaticMarkup(<LiveReloadCoordinator />)).not.toThrow();
    const settingsMarkup = renderToStaticMarkup(<LiveReloadSettingsSection />);
    expect(settingsMarkup).toContain("Live Reload");
    expect(settingsMarkup).toContain("Tier 1");
    expect(settingsMarkup).toContain("Watcher logs");
  });

  it("renders cleanly when desktopBridge.liveReload is empty or missing", () => {
    vi.stubGlobal("window", {
      desktopBridge: {
        liveReload: {},
      },
    });

    expect(() => renderToStaticMarkup(<LiveReloadCoordinator />)).not.toThrow();
    expect(() => renderToStaticMarkup(<LiveReloadSettingsSection />)).not.toThrow();

    vi.stubGlobal("window", {});
    expect(renderToStaticMarkup(<LiveReloadCoordinator />)).toBe("");
    expect(renderToStaticMarkup(<LiveReloadSettingsSection />)).toBe("");
  });
});
