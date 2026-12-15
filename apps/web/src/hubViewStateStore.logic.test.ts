import { ProjectId, ThreadId } from "@synara/contracts";
import { describe, expect, it } from "vitest";

import {
  buildHubWorkerStripThreadIds,
  DEFAULT_HUB_VIEW_STATE,
  pushRecentCoordinatorThreadId,
  resolveEffectiveHubWorkerThreadId,
  resolveNextWaitingHubWorkerId,
  resolvePreviousCoordinatorThreadId,
  resolvePreviousRecentHubWorkerId,
  sanitizeHubViewStateByProjectId,
  selectHubViewStateFromRecord,
  setHubActiveTabInState,
  setHubBucketExpandedInState,
  setHubOpenFooterSectionInState,
  setHubOpenWorkerInState,
  setHubRightPaneZoomedInState,
  setHubThreadsGroupByInState,
  setHubThreadsSearchQueryInState,
  setHubThreadsSortByInState,
  setHubWorkerPinnedInState,
} from "./hubViewStateStore.logic";

const PROJECT_A = ProjectId.makeUnsafe("project-hub-a");
const PROJECT_B = ProjectId.makeUnsafe("project-hub-b");
const COORD_A = ThreadId.makeUnsafe("thread-coord-a");
const COORD_B = ThreadId.makeUnsafe("thread-coord-b");
const WORKER_1 = ThreadId.makeUnsafe("thread-worker-1");
const WORKER_2 = ThreadId.makeUnsafe("thread-worker-2");
const WORKER_3 = ThreadId.makeUnsafe("thread-worker-3");
const WORKER_4 = ThreadId.makeUnsafe("thread-worker-4");
const WORKER_5 = ThreadId.makeUnsafe("thread-worker-5");
const ARCHIVED_WORKER = ThreadId.makeUnsafe("thread-worker-archived");
const DELETED_WORKER = ThreadId.makeUnsafe("thread-worker-deleted");

describe("resolveEffectiveHubWorkerThreadId", () => {
  const existingThreadIds = new Set<ThreadId>([
    COORD_A,
    WORKER_1,
    WORKER_2,
    WORKER_3,
    ARCHIVED_WORKER,
  ]);
  const archivedThreadIds = new Set<ThreadId>([ARCHIVED_WORKER]);

  it("restores the remembered worker synchronously on a bare coordinator route", () => {
    expect(
      resolveEffectiveHubWorkerThreadId({
        hasHubCoordinator: true,
        isEditorView: false,
        coordinatorThreadId: COORD_A,
        urlHubWorkerId: null,
        rememberedWorkerThreadId: WORKER_1,
        hubPanelClosed: false,
        rightDockOpen: false,
        existingThreadIds,
        archivedThreadIds,
        threadsHydrated: true,
      }),
    ).toEqual({
      activeWorkerThreadId: WORKER_1,
      source: "remembered",
      shouldClearRemembered: false,
    });
  });

  it("honors an explicit URL hubWorker param over remembered state", () => {
    expect(
      resolveEffectiveHubWorkerThreadId({
        hasHubCoordinator: true,
        isEditorView: false,
        coordinatorThreadId: COORD_A,
        urlHubWorkerId: WORKER_2,
        rememberedWorkerThreadId: WORKER_1,
        hubPanelClosed: true,
        rightDockOpen: false,
        existingThreadIds,
        archivedThreadIds,
        threadsHydrated: true,
      }),
    ).toEqual({
      activeWorkerThreadId: WORKER_2,
      source: "url",
      shouldClearRemembered: false,
    });
  });

  it("falls back safely and prunes remembered state when the worker was deleted or archived", () => {
    expect(
      resolveEffectiveHubWorkerThreadId({
        hasHubCoordinator: true,
        isEditorView: false,
        coordinatorThreadId: COORD_A,
        urlHubWorkerId: null,
        rememberedWorkerThreadId: DELETED_WORKER,
        hubPanelClosed: false,
        rightDockOpen: false,
        existingThreadIds,
        archivedThreadIds,
        threadsHydrated: false,
      }),
    ).toEqual({
      activeWorkerThreadId: null,
      source: "none",
      shouldClearRemembered: false,
    });

    expect(
      resolveEffectiveHubWorkerThreadId({
        hasHubCoordinator: true,
        isEditorView: false,
        coordinatorThreadId: COORD_A,
        urlHubWorkerId: null,
        rememberedWorkerThreadId: DELETED_WORKER,
        hubPanelClosed: false,
        rightDockOpen: false,
        existingThreadIds,
        archivedThreadIds,
        threadsHydrated: true,
      }),
    ).toEqual({
      activeWorkerThreadId: null,
      source: "none",
      shouldClearRemembered: true,
    });

    expect(
      resolveEffectiveHubWorkerThreadId({
        hasHubCoordinator: true,
        isEditorView: false,
        coordinatorThreadId: COORD_A,
        urlHubWorkerId: null,
        rememberedWorkerThreadId: ARCHIVED_WORKER,
        hubPanelClosed: false,
        rightDockOpen: false,
        existingThreadIds,
        archivedThreadIds,
        threadsHydrated: true,
      }),
    ).toEqual({
      activeWorkerThreadId: null,
      source: "none",
      shouldClearRemembered: true,
    });
  });

  it("keeps remembered worker intact underneath non-destructive scratchpad and RightDock overlays", () => {
    expect(
      resolveEffectiveHubWorkerThreadId({
        hasHubCoordinator: true,
        isEditorView: false,
        coordinatorThreadId: COORD_A,
        urlHubWorkerId: null,
        rememberedWorkerThreadId: WORKER_1,
        hubPanelClosed: false,
        rightDockOpen: true,
        existingThreadIds,
        archivedThreadIds,
        threadsHydrated: true,
      }),
    ).toEqual({
      activeWorkerThreadId: null,
      source: "none",
      shouldClearRemembered: false,
    });

    expect(
      resolveEffectiveHubWorkerThreadId({
        hasHubCoordinator: true,
        isEditorView: false,
        coordinatorThreadId: COORD_A,
        urlHubWorkerId: null,
        rememberedWorkerThreadId: WORKER_1,
        hubPanelClosed: false,
        rightDockOpen: false,
        scratchpadOpen: true,
        existingThreadIds,
        archivedThreadIds,
        threadsHydrated: true,
      }),
    ).toEqual({
      activeWorkerThreadId: null,
      source: "none",
      shouldClearRemembered: false,
    });

    expect(
      resolveEffectiveHubWorkerThreadId({
        hasHubCoordinator: true,
        isEditorView: false,
        coordinatorThreadId: COORD_A,
        urlHubWorkerId: null,
        rememberedWorkerThreadId: WORKER_1,
        hubPanelClosed: true,
        rightDockOpen: false,
        existingThreadIds,
        archivedThreadIds,
        threadsHydrated: true,
      }),
    ).toEqual({
      activeWorkerThreadId: null,
      source: "none",
      shouldClearRemembered: false,
    });

    expect(
      resolveEffectiveHubWorkerThreadId({
        hasHubCoordinator: true,
        isEditorView: false,
        coordinatorThreadId: COORD_A,
        urlHubWorkerId: null,
        rememberedWorkerThreadId: WORKER_1,
        hubPanelClosed: false,
        rightDockOpen: false,
        existingThreadIds,
        archivedThreadIds,
        threadsHydrated: true,
        suppressRememberedRestore: true,
      }),
    ).toEqual({
      activeWorkerThreadId: null,
      source: "none",
      shouldClearRemembered: true,
    });
  });
});

describe("hubViewStateStore state transitions, MRU back-and-forth, waiting jump, and strip", () => {
  const existingThreadIds = new Set<ThreadId>([
    WORKER_1,
    WORKER_2,
    WORKER_3,
    WORKER_4,
    WORKER_5,
    ARCHIVED_WORKER,
  ]);
  const archivedThreadIds = new Set<ThreadId>([ARCHIVED_WORKER]);

  it("isolates view state per orchestrator project and sanitizes persisted records", () => {
    let stateA = setHubOpenWorkerInState(DEFAULT_HUB_VIEW_STATE, WORKER_1);
    stateA = setHubOpenWorkerInState(stateA, WORKER_2);
    stateA = setHubWorkerPinnedInState(stateA, WORKER_1, true);
    stateA = setHubRightPaneZoomedInState(stateA, true);
    stateA = setHubActiveTabInState(stateA, "context");
    stateA = setHubThreadsGroupByInState(stateA, "date");
    stateA = setHubThreadsSortByInState(stateA, "name");
    stateA = setHubThreadsSearchQueryInState(stateA, "oauth");
    stateA = setHubBucketExpandedInState(stateA, "resolved", true);
    stateA = setHubOpenFooterSectionInState(stateA, "automations");

    const record = sanitizeHubViewStateByProjectId({
      [PROJECT_A]: stateA,
      [PROJECT_B]: {
        activeTab: "invalid",
        threadsGroupBy: "status",
        threadsSortBy: "last_activity",
        threadsSearchQuery: "",
        expandedBuckets: [],
      },
    });

    expect(selectHubViewStateFromRecord(record, PROJECT_A)).toEqual({
      openWorkerThreadId: WORKER_2,
      recentWorkerThreadIds: [WORKER_2, WORKER_1],
      pinnedWorkerThreadIds: [WORKER_1],
      rightPaneZoomed: true,
      activeTab: "context",
      threadsGroupBy: "date",
      threadsSortBy: "name",
      threadsSearchQuery: "oauth",
      expandedBuckets: ["resolved"],
      openFooterSection: "automations",
    });
    expect(selectHubViewStateFromRecord(record, PROJECT_B)).toBe(DEFAULT_HUB_VIEW_STATE);
    expect(PROJECT_B in record).toBe(false);
  });

  it("supports MRU worker and orchestrator back-and-forth skipping archived or deleted targets", () => {
    expect(
      resolvePreviousRecentHubWorkerId({
        recentWorkerThreadIds: [WORKER_2, ARCHIVED_WORKER, DELETED_WORKER, WORKER_1],
        activeWorkerThreadId: WORKER_2,
        existingThreadIds,
        archivedThreadIds,
      }),
    ).toBe(WORKER_1);

    const recentCoordinators = pushRecentCoordinatorThreadId(
      pushRecentCoordinatorThreadId([], COORD_A),
      COORD_B,
    );
    expect(
      resolvePreviousCoordinatorThreadId({
        recentCoordinatorThreadIds: recentCoordinators,
        activeThreadId: COORD_B,
        availableCoordinatorThreadIds: new Set([COORD_A, COORD_B]),
      }),
    ).toBe(COORD_A);
  });

  it("cycles through blocked waiting workers with one-click/hotkey jump", () => {
    expect(
      resolveNextWaitingHubWorkerId({
        waitingThreadIds: [WORKER_1, WORKER_2],
        activeWorkerThreadId: null,
      }),
    ).toBe(WORKER_1);
    expect(
      resolveNextWaitingHubWorkerId({
        waitingThreadIds: [WORKER_1, WORKER_2],
        activeWorkerThreadId: WORKER_1,
      }),
    ).toBe(WORKER_2);
    expect(
      resolveNextWaitingHubWorkerId({
        waitingThreadIds: [WORKER_1, WORKER_2],
        activeWorkerThreadId: WORKER_2,
      }),
    ).toBe(WORKER_1);
  });

  it("builds a bounded 4-item worker strip prioritizing pinned, active, and recent workers", () => {
    expect(
      buildHubWorkerStripThreadIds({
        activeWorkerThreadId: WORKER_3,
        pinnedWorkerThreadIds: [WORKER_1, ARCHIVED_WORKER],
        recentWorkerThreadIds: [WORKER_3, WORKER_2, WORKER_4, WORKER_5],
        existingThreadIds,
        archivedThreadIds,
        limit: 4,
      }),
    ).toEqual([WORKER_1, WORKER_3, WORKER_2, WORKER_4]);
  });
});
