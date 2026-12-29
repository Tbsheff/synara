import { type HubWorkItem, type ProjectAgentSummary, ProjectId, ThreadId } from "@synara/contracts";
import { describe, expect, it } from "vitest";

import type { SidebarThreadSummary } from "~/types";
import {
  clampHubWorkerPaneWidth,
  HUB_WORKER_FULL_WIDTH_PX,
  HUB_WORKER_ORCHESTRATOR_MIN_WIDTH_PX,
  HUB_WORKER_PANE_MIN_WIDTH_PX,
  HUB_WORKER_SIDE_BY_SIDE_MIN_WIDTH_PX,
  isHubWorkerThread,
  isHubWorkerThreadErrored,
  nextHubRightPaneTabRequest,
  resolveAdjacentHubThreadIds,
  resolveHubCoordinatorContext,
  resolveHubRightPaneNavAction,
  resolveHubWorkerComposerPlaceholderKey,
  resolveHubWorkerEscapeAction,
  resolveHubWorkerFit,
  resolveHubWorkerHeaderStatus,
  resolveHubWorkerLinkedThreadAction,
  resolveHubWorkerSwitchGroups,
  shouldCloseHubWorkerOnEscape,
} from "./hubWorkerPane.logic";

const HUB_PROJECT_ID = ProjectId.makeUnsafe("project-hub-1");
const LINKED_REPO_ID = ProjectId.makeUnsafe("project-repo-1");
const OTHER_PROJECT_ID = ProjectId.makeUnsafe("project-other-1");
const COORDINATOR_ID = ThreadId.makeUnsafe("thread-coordinator");
const WORKER_A = ThreadId.makeUnsafe("thread-worker-a");
const WORKER_B = ThreadId.makeUnsafe("thread-worker-b");
const WORKER_REPO = ThreadId.makeUnsafe("thread-worker-repo");
const EXTERNAL_THREAD = ThreadId.makeUnsafe("thread-external");

function makeSummary(overrides: Partial<ProjectAgentSummary> = {}): ProjectAgentSummary {
  return {
    projectId: HUB_PROJECT_ID,
    configured: true,
    coordinatorName: "Release Hub",
    coordinatorThreadId: COORDINATOR_ID,
    coordinatorIcon: null,
    coordinatorColor: null,
    coordinatorStatus: "idle",
    revision: 1,
    pausedAt: null,
    archivedAt: null,
    memberThreadIds: [WORKER_A],
    needsYouThreadIds: [],
    linkedProjectIds: [LINKED_REPO_ID],
    hasGoal: false,
    ...overrides,
  };
}

function makeSidebarThread(
  overrides: Partial<SidebarThreadSummary> & { id: ThreadId },
): SidebarThreadSummary {
  const { id, ...rest } = overrides;
  return {
    id,
    projectId: HUB_PROJECT_ID,
    title: `Thread ${id}`,
    modelSelection: { provider: "codex", model: "gpt-5-codex" },
    interactionMode: "default",
    branch: null,
    worktreePath: null,
    session: {
      provider: "codex",
      status: "ready",
      orchestrationStatus: "ready",
      createdAt: "2026-12-14T10:00:00.000Z",
      updatedAt: "2026-12-14T10:00:00.000Z",
    },
    createdAt: "2026-12-14T10:00:00.000Z",
    updatedAt: "2026-12-14T10:00:00.000Z",
    latestTurn: null,
    latestUserMessageAt: null,
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    hasActionableProposedPlan: false,
    hasLiveTailWork: false,
    pendingBackgroundWorkCount: 0,
    ...rest,
  };
}

describe("resolveHubCoordinatorContext", () => {
  it("resolves a configured non-mate Hub coordinator and merges active work item threads", () => {
    const summaries = new Map<ProjectId, ProjectAgentSummary>([[HUB_PROJECT_ID, makeSummary()]]);
    const workItems = [
      { workerThreadId: WORKER_B },
      { workerThreadId: COORDINATOR_ID },
      { workerThreadId: null },
    ] as unknown as HubWorkItem[];

    const context = resolveHubCoordinatorContext({
      routeThreadId: COORDINATOR_ID,
      projectId: HUB_PROJECT_ID,
      summariesByProjectId: summaries,
      hubWorkItems: workItems,
    });

    expect(context).not.toBeNull();
    expect(context?.projectId).toBe(HUB_PROJECT_ID);
    expect(context?.coordinatorThreadId).toBe(COORDINATOR_ID);
    expect(context?.memberThreadIds.has(WORKER_A)).toBe(true);
    expect(context?.memberThreadIds.has(WORKER_B)).toBe(true);
    expect(context?.memberThreadIds.has(COORDINATOR_ID)).toBe(false);
  });

  it("returns null for non-coordinator threads, unconfigured hubs, and mate hubs", () => {
    const summaries = new Map<ProjectId, ProjectAgentSummary>([[HUB_PROJECT_ID, makeSummary()]]);
    expect(
      resolveHubCoordinatorContext({
        routeThreadId: WORKER_A,
        projectId: HUB_PROJECT_ID,
        summariesByProjectId: summaries,
      }),
    ).toBeNull();

    expect(
      resolveHubCoordinatorContext({
        routeThreadId: COORDINATOR_ID,
        projectId: HUB_PROJECT_ID,
        summariesByProjectId: summaries,
        mateProjectIds: new Set([HUB_PROJECT_ID]),
      }),
    ).toBeNull();

    const unconfigured = new Map<ProjectId, ProjectAgentSummary>([
      [HUB_PROJECT_ID, makeSummary({ configured: false })],
    ]);
    expect(
      resolveHubCoordinatorContext({
        routeThreadId: COORDINATOR_ID,
        projectId: HUB_PROJECT_ID,
        summariesByProjectId: unconfigured,
      }),
    ).toBeNull();
  });
});

describe("isHubWorkerThread", () => {
  const memberThreadIds = new Set<ThreadId>([WORKER_A]);

  it("matches explicit members, same-hub threads, and threads spawned by the coordinator", () => {
    expect(
      isHubWorkerThread({
        targetThreadId: WORKER_A,
        coordinatorThreadId: COORDINATOR_ID,
        hubProjectId: HUB_PROJECT_ID,
        memberThreadIds,
      }),
    ).toBe(true);

    expect(
      isHubWorkerThread({
        targetThreadId: WORKER_B,
        coordinatorThreadId: COORDINATOR_ID,
        hubProjectId: HUB_PROJECT_ID,
        memberThreadIds,
        targetThread: { projectId: HUB_PROJECT_ID },
      }),
    ).toBe(true);

    expect(
      isHubWorkerThread({
        targetThreadId: WORKER_REPO,
        coordinatorThreadId: COORDINATOR_ID,
        hubProjectId: HUB_PROJECT_ID,
        memberThreadIds,
        targetThread: { projectId: LINKED_REPO_ID, sourceThreadId: COORDINATOR_ID },
      }),
    ).toBe(true);
  });

  it("previews a linked repository child of a member before the index updates", () => {
    expect(
      isHubWorkerThread({
        targetThreadId: WORKER_REPO,
        coordinatorThreadId: COORDINATOR_ID,
        hubProjectId: HUB_PROJECT_ID,
        memberThreadIds,
        targetThread: { projectId: LINKED_REPO_ID, parentThreadId: WORKER_A },
      }),
    ).toBe(true);
  });

  it("rejects the coordinator itself, sidechats, and unrelated threads", () => {
    expect(
      isHubWorkerThread({
        targetThreadId: COORDINATOR_ID,
        coordinatorThreadId: COORDINATOR_ID,
        hubProjectId: HUB_PROJECT_ID,
        memberThreadIds: new Set([COORDINATOR_ID]),
      }),
    ).toBe(false);

    expect(
      isHubWorkerThread({
        targetThreadId: WORKER_B,
        coordinatorThreadId: COORDINATOR_ID,
        hubProjectId: HUB_PROJECT_ID,
        memberThreadIds: new Set([WORKER_B]),
        targetThread: { projectId: HUB_PROJECT_ID, sidechatSourceThreadId: COORDINATOR_ID },
      }),
    ).toBe(false);

    expect(
      isHubWorkerThread({
        targetThreadId: EXTERNAL_THREAD,
        coordinatorThreadId: COORDINATOR_ID,
        hubProjectId: HUB_PROJECT_ID,
        memberThreadIds,
        targetThread: { projectId: OTHER_PROJECT_ID },
      }),
    ).toBe(false);
  });
});

describe("resolveHubWorkerFit", () => {
  it("switches cleanly across side-by-side, overlay, and full-width breakpoints", () => {
    expect(resolveHubWorkerFit(0)).toBe("overlay");
    expect(resolveHubWorkerFit(HUB_WORKER_SIDE_BY_SIDE_MIN_WIDTH_PX)).toBe("side-by-side");
    expect(resolveHubWorkerFit(HUB_WORKER_SIDE_BY_SIDE_MIN_WIDTH_PX - 1)).toBe("overlay");
    expect(resolveHubWorkerFit(HUB_WORKER_FULL_WIDTH_PX)).toBe("overlay");
    expect(resolveHubWorkerFit(HUB_WORKER_FULL_WIDTH_PX - 1)).toBe("full");
  });
});

describe("clampHubWorkerPaneWidth", () => {
  it("clamps requested widths between the worker minimum and remaining orchestrator space", () => {
    expect(
      clampHubWorkerPaneWidth({
        requestedWidthPx: 200,
        containerWidthPx: 1200,
      }),
    ).toBe(HUB_WORKER_PANE_MIN_WIDTH_PX);

    expect(
      clampHubWorkerPaneWidth({
        requestedWidthPx: 1000,
        containerWidthPx: 1200,
      }),
    ).toBe(1200 - HUB_WORKER_ORCHESTRATOR_MIN_WIDTH_PX);

    expect(
      clampHubWorkerPaneWidth({
        requestedWidthPx: 520,
        containerWidthPx: 1200,
      }),
    ).toBe(520);
  });
});

describe("resolveHubWorkerLinkedThreadAction", () => {
  const memberThreadIds = new Set<ThreadId>([WORKER_A, WORKER_B]);

  it("closes for coordinator links, switches for sibling Hub workers, and navigates for external threads", () => {
    expect(
      resolveHubWorkerLinkedThreadAction({
        targetThreadId: COORDINATOR_ID,
        coordinatorThreadId: COORDINATOR_ID,
        hubProjectId: HUB_PROJECT_ID,
        memberThreadIds,
      }),
    ).toEqual({ kind: "close" });

    expect(
      resolveHubWorkerLinkedThreadAction({
        targetThreadId: WORKER_B,
        coordinatorThreadId: COORDINATOR_ID,
        hubProjectId: HUB_PROJECT_ID,
        memberThreadIds,
      }),
    ).toEqual({ kind: "switch", threadId: WORKER_B });

    expect(
      resolveHubWorkerLinkedThreadAction({
        targetThreadId: EXTERNAL_THREAD,
        coordinatorThreadId: COORDINATOR_ID,
        hubProjectId: HUB_PROJECT_ID,
        memberThreadIds,
        targetThread: { projectId: OTHER_PROJECT_ID },
      }),
    ).toEqual({ kind: "navigate", threadId: EXTERNAL_THREAD });
  });
});

describe("resolveHubWorkerSwitchGroups", () => {
  it("groups Hub worker threads by live state, excludes the coordinator, and labels linked repos", () => {
    const groups = resolveHubWorkerSwitchGroups({
      threads: [
        makeSidebarThread({ id: COORDINATOR_ID, title: "Coordinator" }),
        makeSidebarThread({
          id: WORKER_A,
          title: "Needs approval",
          hasPendingApprovals: true,
          updatedAt: "2026-12-14T11:00:00.000Z",
        }),
        makeSidebarThread({
          id: WORKER_REPO,
          projectId: LINKED_REPO_ID,
          title: "Backend worker",
          session: {
            provider: "codex",
            status: "running",
            orchestrationStatus: "running",
            createdAt: "2026-12-14T10:00:00.000Z",
            updatedAt: "2026-12-14T11:30:00.000Z",
          },
          updatedAt: "2026-12-14T11:30:00.000Z",
        }),
        makeSidebarThread({
          id: WORKER_B,
          title: "Finished notes",
          archivedAt: "2026-12-14T12:00:00.000Z",
          updatedAt: "2026-12-14T12:00:00.000Z",
        }),
        makeSidebarThread({
          id: EXTERNAL_THREAD,
          projectId: OTHER_PROJECT_ID,
          title: "Unrelated chat",
        }),
      ],
      groupProjectId: HUB_PROJECT_ID,
      groupProjectName: "Release Hub",
      coordinatorThreadId: COORDINATOR_ID,
      memberThreadIds: new Set([WORKER_A, WORKER_REPO, WORKER_B]),
      projectNameById: new Map([
        [HUB_PROJECT_ID, "Release Hub"],
        [LINKED_REPO_ID, "synara"],
        [OTHER_PROJECT_ID, "other"],
      ]),
    });

    expect(groups.map((group) => group.section.id)).toEqual(["waiting", "working", "resolved"]);
    expect(groups[0]?.rows.map((row) => row.thread.id)).toEqual([WORKER_A]);
    expect(groups[1]?.rows.map((row) => [row.thread.id, row.projectName])).toEqual([
      [WORKER_REPO, "synara"],
    ]);
    expect(groups[2]?.rows.map((row) => row.thread.id)).toEqual([WORKER_B]);
  });
});

describe("shouldCloseHubWorkerOnEscape", () => {
  const baseEscape = {
    key: "Escape",
    defaultPrevented: false,
    isComposing: false,
    repeat: false,
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    hasDismissibleOverlay: false,
    terminalFocused: false,
  } as const;

  it("returns true for an unmodified Escape with no active overlay or terminal focus", () => {
    expect(shouldCloseHubWorkerOnEscape(baseEscape)).toBe(true);
  });

  it("returns false when Escape belongs to an overlay, terminal, composition, or modifier chord", () => {
    expect(shouldCloseHubWorkerOnEscape({ ...baseEscape, key: "Enter" })).toBe(false);
    expect(shouldCloseHubWorkerOnEscape({ ...baseEscape, defaultPrevented: true })).toBe(false);
    expect(shouldCloseHubWorkerOnEscape({ ...baseEscape, isComposing: true })).toBe(false);
    expect(shouldCloseHubWorkerOnEscape({ ...baseEscape, repeat: true })).toBe(false);
    expect(shouldCloseHubWorkerOnEscape({ ...baseEscape, metaKey: true })).toBe(false);
    expect(shouldCloseHubWorkerOnEscape({ ...baseEscape, hasDismissibleOverlay: true })).toBe(
      false,
    );
    expect(shouldCloseHubWorkerOnEscape({ ...baseEscape, terminalFocused: true })).toBe(false);
    expect(shouldCloseHubWorkerOnEscape({ ...baseEscape, fit: "side-by-side" })).toBe(false);
    expect(
      resolveHubWorkerEscapeAction({ ...baseEscape, fit: "side-by-side", zoomed: false }),
    ).toBe("none");
    expect(
      resolveHubWorkerEscapeAction({ ...baseEscape, fit: "side-by-side", focused: true }),
    ).toBe("back");
    expect(resolveHubWorkerEscapeAction({ ...baseEscape, fit: "full", zoomed: true })).toBe(
      "unzoom",
    );
    expect(resolveHubWorkerEscapeAction({ ...baseEscape, fit: "overlay", zoomed: false })).toBe(
      "close",
    );
  });
});

describe("resolveAdjacentHubThreadIds", () => {
  it("stops at both ends and returns nothing for a thread outside the list", () => {
    const orderedThreadIds = [WORKER_A, WORKER_B, WORKER_REPO];
    expect(resolveAdjacentHubThreadIds({ orderedThreadIds, threadId: WORKER_A })).toEqual({
      previousThreadId: null,
      nextThreadId: WORKER_B,
    });
    expect(resolveAdjacentHubThreadIds({ orderedThreadIds, threadId: WORKER_REPO })).toEqual({
      previousThreadId: WORKER_B,
      nextThreadId: null,
    });
    expect(resolveAdjacentHubThreadIds({ orderedThreadIds, threadId: EXTERNAL_THREAD })).toEqual({
      previousThreadId: null,
      nextThreadId: null,
    });
  });
});

describe("unified Hub right-pane tab navigation", () => {
  it("increments sequence numbers for repeated tab requests", () => {
    const first = nextHubRightPaneTabRequest(null, "context");
    expect(first).toEqual({ tab: "context", seq: 1 });

    const second = nextHubRightPaneTabRequest(first, "activity");
    expect(second).toEqual({ tab: "activity", seq: 2 });

    const third = nextHubRightPaneTabRequest(second, "activity");
    expect(third).toEqual({ tab: "activity", seq: 3 });

    const scoped = nextHubRightPaneTabRequest(third, "context", COORDINATOR_ID);
    expect(scoped).toEqual({ tab: "context", seq: 4, threadId: COORDINATOR_ID });
  });

  it("switches tabs inside ProjectPanel and closes back to the requested tab from HubWorkerPane", () => {
    expect(resolveHubRightPaneNavAction({ mode: "panel", trigger: "threads" })).toEqual({
      kind: "switch-tab",
      tab: "activity",
    });
    expect(resolveHubRightPaneNavAction({ mode: "panel", trigger: "context" })).toEqual({
      kind: "switch-tab",
      tab: "context",
    });
    expect(resolveHubRightPaneNavAction({ mode: "panel", trigger: "new-thread" })).toEqual({
      kind: "focus-coordinator",
    });

    expect(resolveHubRightPaneNavAction({ mode: "worker", trigger: "threads" })).toEqual({
      kind: "close-worker-to-tab",
      tab: "activity",
    });
    expect(resolveHubRightPaneNavAction({ mode: "worker", trigger: "back" })).toEqual({
      kind: "close-worker-to-tab",
      tab: "activity",
    });
    expect(resolveHubRightPaneNavAction({ mode: "worker", trigger: "context" })).toEqual({
      kind: "close-worker-to-tab",
      tab: "context",
    });
    expect(resolveHubRightPaneNavAction({ mode: "worker", trigger: "new-thread" })).toEqual({
      kind: "close-worker-and-focus-coordinator",
    });
  });
});

describe("worker pane header status and composer placeholder", () => {
  it("reports failed state with lastError when a worker session errors and loading before hydration", () => {
    const errored = makeSidebarThread({
      id: WORKER_A,
      session: {
        provider: "codex",
        status: "error",
        orchestrationStatus: "error",
        lastError: "OAuth token expired",
        createdAt: "2026-12-14T10:00:00.000Z",
        updatedAt: "2026-12-14T11:00:00.000Z",
      },
    });
    expect(isHubWorkerThreadErrored(errored)).toBe(true);
    expect(
      resolveHubWorkerHeaderStatus({
        activeState: "waiting",
        thread: errored,
        hasShellTitle: false,
        hasDraftWorker: false,
      }),
    ).toEqual({
      kind: "failed",
      labelKey: "chat:runStatus_failed",
      toneClassName: "text-status-failure",
      detail: "OAuth token expired",
    });

    expect(
      resolveHubWorkerHeaderStatus({
        activeState: "idle",
        thread: null,
        hasShellTitle: false,
        hasDraftWorker: false,
      }),
    ).toEqual({
      kind: "loading",
      labelKey: "chat:spinner_loading",
      toneClassName: "text-muted-foreground",
      detail: null,
    });

    expect(resolveHubWorkerComposerPlaceholderKey("working")).toBe("workspace:hubReplyInThread");
    expect(resolveHubWorkerComposerPlaceholderKey("resolved")).toBe(
      "workspace:hubReplyToReopenThread",
    );
    expect(resolveHubWorkerComposerPlaceholderKey("failed")).toBe("workspace:hubReplyInThread");
  });
});
