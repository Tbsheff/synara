import type { DesktopLiveReloadState } from "@synara/contracts";
import { describe, expect, it } from "vitest";

import {
  describePendingReloadPill,
  describePendingWebUpdatePill,
  describeReloadConfirmationCopy,
} from "./LiveReloadCoordinator.logic";

function makeState(overrides?: Partial<DesktopLiveReloadState>): DesktopLiveReloadState {
  return {
    enabled: true,
    autoStart: true,
    repoRoot: "/repo/synara",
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
        dirPath: "/repo/synara/.synara-dev/prompts",
        activeOverrides: [],
      },
      server: {
        status: "pending-reload",
        managed: true,
        activeSnapshotDir: "/repo/synara/apps/server/.synara-live-reload-dist-1-100",
        latestSnapshotDir: "/repo/synara/apps/server/.synara-live-reload-dist-2-200",
        pendingReload: true,
        autoReloadEligibleAt: null,
        activeTurnCount: 2,
        backgroundTaskCount: 1,
        lastBuildAt: "2026-12-16T06:00:00.000Z",
        lastError: null,
      },
    },
    warnings: [],
    recentLogs: [],
    ...overrides,
  };
}

describe("LiveReloadCoordinator.logic", () => {
  it("shows the pending reload pill with busy turn and background task counts and honors per-snapshot dismissal", () => {
    const state = makeState();
    const pill = describePendingReloadPill(state, null);
    expect(pill.visible).toBe(true);
    expect(pill.busy).toBe(true);
    expect(pill.headline).toBe("Server update ready");
    expect(pill.detail).toContain("2 active turns");
    expect(pill.detail).toContain("1 background task");

    // Dismissing this snapshot hides the pill until a newer snapshot arrives.
    expect(describePendingReloadPill(state, pill.snapshotKey).visible).toBe(false);
    const newerState = makeState({
      tiers: {
        ...state.tiers,
        server: {
          ...state.tiers.server,
          latestSnapshotDir: "/repo/synara/apps/server/.synara-live-reload-dist-3-300",
        },
      },
    });
    expect(describePendingReloadPill(newerState, pill.snapshotKey).visible).toBe(true);
  });

  it("hides the pill when Live Reload is disabled or no reload is pending", () => {
    const state = makeState();
    expect(describePendingReloadPill(null, null).visible).toBe(false);
    expect(describePendingReloadPill(makeState({ enabled: false }), null).visible).toBe(false);
    expect(
      describePendingReloadPill(
        makeState({
          tiers: {
            ...state.tiers,
            server: { ...state.tiers.server, pendingReload: false },
          },
        }),
        null,
      ).visible,
    ).toBe(false);
    const legacyState = {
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
    expect(describePendingReloadPill(legacyState, null).visible).toBe(false);

    const partialServerTierState = makeState({
      tiers: {
        ...state.tiers,
        server: {
          ...state.tiers.server,
          pendingReload: true,
          activeTurnCount: undefined as unknown as number,
          backgroundTaskCount: undefined as unknown as number,
        },
      },
    });
    const partialPill = describePendingReloadPill(partialServerTierState, null);
    expect(partialPill.visible).toBe(true);
    expect(partialPill.busy).toBe(false);
    expect(partialPill.detail).toContain("Threads idle");
  });

  it("formats dedicated reload confirmation copy without mentioning Quit", () => {
    const copy = describeReloadConfirmationCopy({
      requestId: "req-1",
      activeTurnCount: 1,
      backgroundTaskCount: 2,
      activeThreads: [{ id: "t1", title: "Task", backgroundOnly: false }],
    });
    expect(copy.title).toBe("Reload backend server now?");
    expect(copy.description).toContain("1 active turn");
    expect(copy.description).toContain("2 background tasks");
    expect(copy.title.toLowerCase()).not.toContain("quit");

    const missingCountsCopy = describeReloadConfirmationCopy({
      requestId: "req-2",
    } as unknown as Parameters<typeof describeReloadConfirmationCopy>[0]);
    expect(missingCountsCopy.title).toBe("Reload backend server now?");
  });

  it("shows the web UI update pill when a newer static buildId arrives and honors per-build dismissal", () => {
    const idleState = makeState({
      webMode: "static-hot-swap",
      tiers: {
        ...makeState().tiers,
        web: {
          status: "active",
          url: "/repo/synara/.synara-live/web",
          managed: false,
          portAutoPicked: false,
          lastError: null,
          mode: "static-hot-swap",
          staticBuildId: "20261217T060000Z-abc1234-0001",
          staticGitSha: "abc123456789",
          loadedBuildId: "20261217T050000Z-old0000-0000",
          pendingReload: true,
        },
      },
    });
    const pill = describePendingWebUpdatePill(idleState, null);
    expect(pill).toEqual({
      visible: true,
      buildId: "20261217T060000Z-abc1234-0001",
      headline: "UI update ready",
      detail: "abc1234",
    });
    expect(describePendingWebUpdatePill(idleState, pill.buildId).visible).toBe(false);

    const newerState = makeState({
      webMode: "static-hot-swap",
      tiers: {
        ...idleState.tiers,
        web: {
          ...idleState.tiers.web,
          staticBuildId: "20261217T070000Z-def5678-0002",
          staticGitSha: "def567890123",
          pendingReload: true,
        },
      },
    });
    expect(describePendingWebUpdatePill(newerState, pill.buildId).visible).toBe(true);
    expect(
      describePendingWebUpdatePill(
        makeState({
          tiers: {
            ...idleState.tiers,
            web: { ...idleState.tiers.web, pendingReload: false },
          },
        }),
        null,
      ).visible,
    ).toBe(false);
  });
});
