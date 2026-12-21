import type { ThreadId } from "@synara/contracts";
import { describe, expect, it } from "vitest";

import {
  HUB_PINNED_CONTEXT_TAB_KEY,
  HUB_PINNED_THREADS_TAB_KEY,
  RIGHT_DOCK_MIN_CHAT_COLUMN_WIDTH_PX,
  resolveActiveSingleChatRightSurface,
  resolveEffectiveChatAuxiliarySurface,
  resolveResponsiveSidebarWidthPx,
  resolveRightDockWidthPx,
  resolveUnifiedRightSidebarState,
} from "./rightSurfaceCoordination.logic";
import type { RightDockPane } from "~/rightDockStore.logic";

const WORKER_THREAD_ID = "thread-worker-1" as ThreadId;

describe("resolveActiveSingleChatRightSurface", () => {
  it("gives right-dock strict exclusivity over Hub panel, Hub worker, environment, and library", () => {
    expect(
      resolveActiveSingleChatRightSurface({
        rightDockOpen: true,
        hasHubCoordinator: true,
        activeHubWorkerThreadId: WORKER_THREAD_ID,
        hubPanelClosed: false,
        chatAuxiliarySurface: "environment",
      }),
    ).toBe("right-dock");

    expect(
      resolveActiveSingleChatRightSurface({
        rightDockOpen: true,
        hasHubCoordinator: true,
        activeHubWorkerThreadId: null,
        hubPanelClosed: false,
        chatAuxiliarySurface: "library",
      }),
    ).toBe("right-dock");
  });

  it("lets explicit environment or library overlays take exclusivity over Hub panes when right-dock is closed", () => {
    expect(
      resolveActiveSingleChatRightSurface({
        rightDockOpen: false,
        hasHubCoordinator: true,
        activeHubWorkerThreadId: WORKER_THREAD_ID,
        hubPanelClosed: false,
        chatAuxiliarySurface: "environment",
      }),
    ).toBe("environment");

    expect(
      resolveActiveSingleChatRightSurface({
        rightDockOpen: false,
        hasHubCoordinator: true,
        activeHubWorkerThreadId: null,
        hubPanelClosed: false,
        chatAuxiliarySurface: "library",
      }),
    ).toBe("library");
  });

  it("selects hub-worker over hub-panel when a worker is active and no sibling surface is open", () => {
    expect(
      resolveActiveSingleChatRightSurface({
        rightDockOpen: false,
        hasHubCoordinator: true,
        activeHubWorkerThreadId: WORKER_THREAD_ID,
        hubPanelClosed: false,
        chatAuxiliarySurface: null,
      }),
    ).toBe("hub-worker");
  });

  it("keeps the dock hidden while the worker stays selected in the URL", () => {
    expect(
      resolveActiveSingleChatRightSurface({
        rightDockOpen: false,
        hasHubCoordinator: true,
        activeHubWorkerThreadId: WORKER_THREAD_ID,
        hubPanelClosed: true,
      }),
    ).toBeNull();
  });

  it("selects hub-panel when open and null when closed or non-Hub", () => {
    expect(
      resolveActiveSingleChatRightSurface({
        rightDockOpen: false,
        hasHubCoordinator: true,
        activeHubWorkerThreadId: null,
        hubPanelClosed: false,
      }),
    ).toBe("hub-panel");

    expect(
      resolveActiveSingleChatRightSurface({
        rightDockOpen: false,
        hasHubCoordinator: true,
        activeHubWorkerThreadId: null,
        hubPanelClosed: true,
      }),
    ).toBeNull();

    expect(
      resolveActiveSingleChatRightSurface({
        rightDockOpen: false,
        hasHubCoordinator: false,
        activeHubWorkerThreadId: WORKER_THREAD_ID,
        hubPanelClosed: false,
      }),
    ).toBeNull();
  });
});

describe("resolveEffectiveChatAuxiliarySurface", () => {
  it("suppresses environment, library, and project overlays while right-dock is open", () => {
    expect(
      resolveEffectiveChatAuxiliarySurface({
        rightDockOpen: true,
        externalProjectPanelManaged: true,
        externalProjectPanelOpen: false,
        projectPanelEnabled: true,
        environmentPanelVisible: true,
        auxiliarySurface: "environment",
      }),
    ).toBeNull();

    expect(
      resolveEffectiveChatAuxiliarySurface({
        rightDockOpen: true,
        externalProjectPanelManaged: true,
        externalProjectPanelOpen: false,
        projectPanelEnabled: true,
        environmentPanelVisible: false,
        auxiliarySurface: "library",
      }),
    ).toBeNull();
  });

  it("suppresses environment and library overlays while the external Hub right pane is open", () => {
    expect(
      resolveEffectiveChatAuxiliarySurface({
        rightDockOpen: false,
        externalProjectPanelManaged: true,
        externalProjectPanelOpen: true,
        projectPanelEnabled: true,
        environmentPanelVisible: true,
        auxiliarySurface: "environment",
      }),
    ).toBeNull();

    expect(
      resolveEffectiveChatAuxiliarySurface({
        rightDockOpen: false,
        externalProjectPanelManaged: true,
        externalProjectPanelOpen: true,
        projectPanelEnabled: true,
        environmentPanelVisible: false,
        auxiliarySurface: "library",
      }),
    ).toBeNull();
  });

  it("returns the single active overlay when neither right-dock nor external Hub pane is open", () => {
    expect(
      resolveEffectiveChatAuxiliarySurface({
        rightDockOpen: false,
        externalProjectPanelManaged: true,
        externalProjectPanelOpen: false,
        projectPanelEnabled: true,
        environmentPanelVisible: true,
        auxiliarySurface: "environment",
      }),
    ).toBe("environment");

    expect(
      resolveEffectiveChatAuxiliarySurface({
        rightDockOpen: false,
        externalProjectPanelManaged: true,
        externalProjectPanelOpen: false,
        projectPanelEnabled: true,
        environmentPanelVisible: true,
        auxiliarySurface: "library",
      }),
    ).toBe("library");

    expect(
      resolveEffectiveChatAuxiliarySurface({
        rightDockOpen: false,
        externalProjectPanelManaged: true,
        externalProjectPanelOpen: false,
        projectPanelEnabled: true,
        environmentPanelVisible: false,
        auxiliarySurface: "project",
      }),
    ).toBeNull();

    expect(
      resolveEffectiveChatAuxiliarySurface({
        rightDockOpen: false,
        externalProjectPanelManaged: false,
        externalProjectPanelOpen: false,
        projectPanelEnabled: true,
        environmentPanelVisible: false,
        auxiliarySurface: "project",
      }),
    ).toBe("project");
  });
});

describe("resolveRightDockWidthPx", () => {
  it("splits comfortably at 1440px and 1180px while preserving chat column width", () => {
    expect(
      resolveRightDockWidthPx({
        shellWidthPx: 1184,
        minWidthPx: 416,
        openWidthFraction: 0.5,
      }),
    ).toBe(592);

    expect(
      resolveRightDockWidthPx({
        shellWidthPx: 924,
        minWidthPx: 416,
        openWidthFraction: 0.5,
      }),
    ).toBe(462);
  });

  it("clamps below minWidthPx at 900px with sidebar open so chat never gets crushed", () => {
    const shellWidth = 900 - 256;
    const width = resolveRightDockWidthPx({
      shellWidthPx: shellWidth,
      minWidthPx: 416,
      openWidthFraction: 0.5,
    });
    expect(width).toBe(shellWidth - RIGHT_DOCK_MIN_CHAT_COLUMN_WIDTH_PX);
    expect(shellWidth - width).toBeGreaterThanOrEqual(RIGHT_DOCK_MIN_CHAT_COLUMN_WIDTH_PX);
  });

  it("clamps a stored wide width when the window shrinks and restores it when wide again", () => {
    expect(
      resolveRightDockWidthPx({
        shellWidthPx: 644,
        minWidthPx: 416,
        openWidthFraction: 0.5,
        acceptedStoredWidthPx: 700,
      }),
    ).toBe(644 - RIGHT_DOCK_MIN_CHAT_COLUMN_WIDTH_PX);

    expect(
      resolveRightDockWidthPx({
        shellWidthPx: 1184,
        minWidthPx: 416,
        openWidthFraction: 0.5,
        acceptedStoredWidthPx: 700,
      }),
    ).toBe(700);
  });

  it("respects preferredWidthPx when it fits and clamps it when narrow", () => {
    expect(
      resolveRightDockWidthPx({
        shellWidthPx: 1184,
        minWidthPx: 416,
        openWidthFraction: 0.5,
        preferredWidthPx: 608,
      }),
    ).toBe(608);

    expect(
      resolveRightDockWidthPx({
        shellWidthPx: 644,
        minWidthPx: 416,
        openWidthFraction: 0.5,
        preferredWidthPx: 608,
      }),
    ).toBe(644 - RIGHT_DOCK_MIN_CHAT_COLUMN_WIDTH_PX);
  });

  it("handles zero or tiny shells without returning negative or overflowing widths", () => {
    expect(
      resolveRightDockWidthPx({
        shellWidthPx: 0,
        minWidthPx: 416,
        openWidthFraction: 0.5,
      }),
    ).toBe(416);

    expect(
      resolveRightDockWidthPx({
        shellWidthPx: 260,
        minWidthPx: 416,
        openWidthFraction: 0.5,
      }),
    ).toBe(130);
  });
});

describe("resolveResponsiveSidebarWidthPx", () => {
  it("keeps stored width when main content retains its minimum width", () => {
    expect(
      resolveResponsiveSidebarWidthPx({
        targetWidthPx: 420,
        minWidthPx: 208,
        maxWidthPx: Number.POSITIVE_INFINITY,
        acceptsWidth: (candidate) => 1440 - candidate >= 640,
      }),
    ).toBe(420);
  });

  it("clamps resized width down on window shrink to preserve 640px main content", () => {
    expect(
      resolveResponsiveSidebarWidthPx({
        targetWidthPx: 420,
        minWidthPx: 208,
        maxWidthPx: Number.POSITIVE_INFINITY,
        acceptsWidth: (candidate) => 900 - candidate >= 640,
      }),
    ).toBe(260);
  });

  it("falls back to minWidthPx when even minWidthPx cannot fit the full main floor", () => {
    expect(
      resolveResponsiveSidebarWidthPx({
        targetWidthPx: 420,
        minWidthPx: 208,
        maxWidthPx: Number.POSITIVE_INFINITY,
        acceptsWidth: (candidate) => 800 - candidate >= 640,
      }),
    ).toBe(208);
  });
});

const SAMPLE_PR_PANE: RightDockPane = {
  id: "pr-42",
  kind: "pullRequest",
  threadId: null,
  diffTurnId: null,
  diffFilePath: null,
  filePath: null,
  pullRequestProjectId: null,
  pullRequestRepository: "Tbsheff/synara",
  pullRequestNumber: 42,
  pullRequestInitialTab: "summary",
};

describe("resolveUnifiedRightSidebarState", () => {
  it("keeps standalone threads strictly on RightDock or launcher without Hub tabs", () => {
    expect(
      resolveUnifiedRightSidebarState({
        hasHubCoordinator: false,
        activeRightSurface: null,
        hubActiveTab: "activity",
        activeHubWorkerThreadId: null,
        activeDockPane: null,
      }),
    ).toEqual({
      open: false,
      activeView: null,
      activeHubTabKey: null,
      showHubLayer: false,
      showHubWorker: false,
      showDockPane: false,
    });

    expect(
      resolveUnifiedRightSidebarState({
        hasHubCoordinator: false,
        activeRightSurface: "right-dock",
        hubActiveTab: "activity",
        activeHubWorkerThreadId: null,
        activeDockPane: null,
      }),
    ).toEqual({
      open: true,
      activeView: "launcher",
      activeHubTabKey: null,
      showHubLayer: false,
      showHubWorker: false,
      showDockPane: false,
    });

    expect(
      resolveUnifiedRightSidebarState({
        hasHubCoordinator: false,
        activeRightSurface: "right-dock",
        hubActiveTab: "activity",
        activeHubWorkerThreadId: null,
        activeDockPane: SAMPLE_PR_PANE,
      }),
    ).toEqual({
      open: true,
      activeView: "dock-pane",
      activeHubTabKey: null,
      showHubLayer: false,
      showHubWorker: false,
      showDockPane: true,
    });
  });

  it("unifies Hub Threads, Context, Worker, and tool panes into one open sidebar state", () => {
    expect(
      resolveUnifiedRightSidebarState({
        hasHubCoordinator: true,
        activeRightSurface: "hub-panel",
        hubActiveTab: "activity",
        activeHubWorkerThreadId: null,
        activeDockPane: null,
      }),
    ).toEqual({
      open: true,
      activeView: "hub-threads",
      activeHubTabKey: HUB_PINNED_THREADS_TAB_KEY,
      showHubLayer: true,
      showHubWorker: false,
      showDockPane: false,
    });

    expect(
      resolveUnifiedRightSidebarState({
        hasHubCoordinator: true,
        activeRightSurface: "hub-worker",
        hubActiveTab: "activity",
        activeHubWorkerThreadId: WORKER_THREAD_ID,
        activeDockPane: null,
      }),
    ).toEqual({
      open: true,
      activeView: "hub-worker",
      activeHubTabKey: HUB_PINNED_THREADS_TAB_KEY,
      showHubLayer: true,
      showHubWorker: true,
      showDockPane: false,
    });

    expect(
      resolveUnifiedRightSidebarState({
        hasHubCoordinator: true,
        activeRightSurface: "hub-worker",
        hubActiveTab: "context",
        activeHubWorkerThreadId: WORKER_THREAD_ID,
        activeDockPane: null,
      }),
    ).toEqual({
      open: true,
      activeView: "hub-context",
      activeHubTabKey: HUB_PINNED_CONTEXT_TAB_KEY,
      showHubLayer: true,
      showHubWorker: false,
      showDockPane: false,
    });

    expect(
      resolveUnifiedRightSidebarState({
        hasHubCoordinator: true,
        activeRightSurface: "right-dock",
        hubActiveTab: "activity",
        activeHubWorkerThreadId: WORKER_THREAD_ID,
        activeDockPane: SAMPLE_PR_PANE,
      }),
    ).toEqual({
      open: true,
      activeView: "dock-pane",
      activeHubTabKey: null,
      showHubLayer: false,
      showHubWorker: false,
      showDockPane: true,
    });
  });

  it("falls back to Hub tab when right-dock is open with no tool pane and collapses cleanly on scratchpad or closed", () => {
    expect(
      resolveUnifiedRightSidebarState({
        hasHubCoordinator: true,
        activeRightSurface: "right-dock",
        hubActiveTab: "activity",
        activeHubWorkerThreadId: WORKER_THREAD_ID,
        activeDockPane: null,
      }),
    ).toEqual({
      open: true,
      activeView: "hub-worker",
      activeHubTabKey: HUB_PINNED_THREADS_TAB_KEY,
      showHubLayer: true,
      showHubWorker: true,
      showDockPane: false,
    });

    expect(
      resolveUnifiedRightSidebarState({
        hasHubCoordinator: true,
        activeRightSurface: "environment",
        hubActiveTab: "activity",
        activeHubWorkerThreadId: WORKER_THREAD_ID,
        activeDockPane: null,
      }),
    ).toEqual({
      open: false,
      activeView: null,
      activeHubTabKey: null,
      showHubLayer: false,
      showHubWorker: false,
      showDockPane: false,
    });

    expect(
      resolveUnifiedRightSidebarState({
        hasHubCoordinator: true,
        activeRightSurface: null,
        hubActiveTab: "activity",
        activeHubWorkerThreadId: null,
        activeDockPane: null,
      }),
    ).toEqual({
      open: false,
      activeView: null,
      activeHubTabKey: null,
      showHubLayer: false,
      showHubWorker: false,
      showDockPane: false,
    });
  });
});
