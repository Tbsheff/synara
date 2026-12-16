import type { DesktopLiveReloadState } from "@synara/contracts";
import { describe, expect, it } from "vitest";

import {
  formatByteSize,
  overallStatusPresentation,
  promptTierPresentation,
  serverTierPresentation,
  validateLoopbackUrlDraft,
  webTierPresentation,
} from "./LiveReloadSettingsSection.logic";

describe("LiveReloadSettingsSection.logic", () => {
  it("maps overall, web, server, and prompt tier statuses accurately", () => {
    expect(overallStatusPresentation("active", false).label).toBe("Active");
    expect(overallStatusPresentation("active", true).label).toBe("Hibernated");
    expect(webTierPresentation("active").label).toBe("Live HMR");
    expect(webTierPresentation("hibernated").label).toBe("Paused");
    expect(serverTierPresentation("building").label).toBe("Building");
    expect(serverTierPresentation("pending-reload").label).toBe("Reload ready");
    expect(serverTierPresentation("error").label).toBe("Build error");

    const promptTier = promptTierPresentation({
      enabled: true,
      autoStart: true,
      repoRoot: "/repo",
      webDevUrl: "http://localhost:5733",
      configuredWebDevUrl: "http://localhost:5733",
      serverEntry: null,
      watchMode: "web-and-server",
      hibernationMinutes: 0,
      hibernated: false,
      mode: "active",
      viteManaged: true,
      serverWatcherManaged: true,
      lastError: null,
      tiers: {
        web: {
          status: "active",
          url: "http://localhost:5733",
          managed: true,
          portAutoPicked: false,
          lastError: null,
        },
        prompts: {
          status: "active",
          dirPath: "/repo/.synara-dev/prompts",
          activeOverrides: [
            {
              key: "mate-chat-style",
              filePath: "/repo/.synara-dev/prompts/mate-chat-style.md",
              exists: true,
              sizeBytes: 512,
              updatedAt: "2026-12-16T00:00:00.000Z",
            },
            {
              key: "mate-hub-intro",
              filePath: "/repo/.synara-dev/prompts/mate-hub-intro.md",
              exists: false,
              sizeBytes: null,
              updatedAt: null,
            },
          ],
        },
        server: {
          status: "ready",
          managed: true,
          activeSnapshotDir: null,
          latestSnapshotDir: null,
          pendingReload: false,
          autoReloadEligibleAt: null,
          activeTurnCount: 0,
          backgroundTaskCount: 0,
          lastBuildAt: null,
          lastError: null,
        },
      },
      warnings: [],
      recentLogs: [],
    } satisfies DesktopLiveReloadState);

    expect(promptTier.label).toBe("1 active");
    expect(promptTier.activeCount).toBe(1);
    expect(promptTier.totalCount).toBe(2);
  });

  it("validates loopback HTTP webDevUrl drafts and formats byte sizes", () => {
    expect(validateLoopbackUrlDraft("http://localhost:5733")).toEqual({
      ok: true,
      origin: "http://localhost:5733",
    });
    expect(validateLoopbackUrlDraft("http://127.0.0.1:5740/")).toEqual({
      ok: true,
      origin: "http://127.0.0.1:5740",
    });
    expect(validateLoopbackUrlDraft("https://localhost:5733").ok).toBe(false);
    expect(validateLoopbackUrlDraft("http://evil.example:5733").ok).toBe(false);
    expect(validateLoopbackUrlDraft("http://localhost:5733/app").ok).toBe(false);
    expect(validateLoopbackUrlDraft("   ").ok).toBe(false);

    expect(formatByteSize(null)).toBe("—");
    expect(formatByteSize(420)).toBe("420 B");
    expect(formatByteSize(2048)).toBe("2.0 KB");
  });
});
