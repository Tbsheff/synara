import { ProjectGoalId, ProjectId, ProjectTask, ProjectTaskId, ThreadId } from "@synara/contracts";
import { resolveGroupThreadState } from "@synara/shared/groupThreadState";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useStore } from "~/store";
import type { SidebarThreadSummary } from "~/types";

const harness = vi.hoisted(() => ({
  dispatchCommand: vi.fn(),
  toasts: [] as Array<Record<string, unknown>>,
}));

vi.mock("~/nativeApi", () => ({
  readNativeApi: () => ({
    orchestration: { dispatchCommand: harness.dispatchCommand },
  }),
}));

vi.mock("~/components/ui/toast", () => ({
  toastManager: {
    add: (toast: Record<string, unknown>) => {
      harness.toasts.push(toast);
    },
  },
}));

import { reopenHubThread, resolveHubThread, resolveHubThreadMenuAction } from "./hubThreadResolve";

const PROJECT_ID = ProjectId.makeUnsafe("project-hub-resolve");
const THREAD_ID = ThreadId.makeUnsafe("thread-hub-resolve");

function makeSidebarThread(overrides: Partial<SidebarThreadSummary> = {}): SidebarThreadSummary {
  return {
    id: THREAD_ID,
    projectId: PROJECT_ID,
    title: "Worker",
    modelSelection: { provider: "codex", model: "gpt-5.4" },
    interactionMode: "default",
    branch: null,
    worktreePath: null,
    session: null,
    archivedAt: null,
    createdAt: "2026-12-01T10:00:00.000Z",
    updatedAt: "2026-12-01T10:00:00.000Z",
    latestTurn: null,
    latestUserMessageAt: null,
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    hasActionableProposedPlan: false,
    hasLiveTailWork: false,
    pendingBackgroundWorkCount: 0,
    ...overrides,
  };
}

function makeTask(overrides: Partial<ProjectTask> = {}): ProjectTask {
  return ProjectTask.makeUnsafe({
    id: ProjectTaskId.makeUnsafe("task-1"),
    projectId: PROJECT_ID,
    goalId: ProjectGoalId.makeUnsafe("goal-1"),
    title: "Implement fix",
    description: null,
    acceptanceCriteria: null,
    status: "ready",
    dependsOnTaskIds: [],
    assignedThreadId: THREAD_ID,
    repairCount: 0,
    archivedAt: null,
    revision: 1,
    createdAt: "2026-12-01T10:00:00.000Z",
    updatedAt: "2026-12-01T10:00:00.000Z",
    ...overrides,
  });
}

describe("hubThreadResolve", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    harness.toasts.length = 0;
    harness.dispatchCommand.mockResolvedValue({ sequence: 1 });
    useStore.setState(useStore.getInitialState(), true);
    useStore.setState({
      sidebarThreadSummaryById: {
        [THREAD_ID]: makeSidebarThread(),
      },
    });
  });

  afterEach(() => {
    useStore.setState(useStore.getInitialState(), true);
  });

  it("advances the task revision captured by the undo toast after completing a task", async () => {
    let serverTask = makeTask({ status: "ready", revision: 1 });
    const requests: Array<{ status: string; expectedRevision: number }> = [];
    const updateTaskStatus = vi.fn(
      async (task: ProjectTask, patch: { status: "done" | "ready"; archived?: boolean }) => {
        requests.push({ status: patch.status, expectedRevision: task.revision });
        if (task.revision !== serverTask.revision) return false;
        serverTask = {
          ...serverTask,
          status: patch.status,
          revision: (serverTask.revision + 1) as ProjectTask["revision"],
        };
        return true;
      },
    );

    const resolved = await resolveHubThread({
      threadId: THREAD_ID,
      task: serverTask,
      updateTaskStatus,
      resolveErrorTitle: "Could not complete",
      reopenErrorTitle: "Could not reopen",
    });

    expect(resolved).toBe(true);
    const undoToast = harness.toasts.at(-1) as {
      data?: { archiveUndo?: { onUndo: () => Promise<boolean> } };
    };
    const undone = await undoToast.data?.archiveUndo?.onUndo();

    expect(undone).toBe(true);
    expect(requests).toEqual([
      { status: "done", expectedRevision: 1 },
      { status: "ready", expectedRevision: 2 },
    ]);
    expect(serverTask.status).toBe("ready");
    expect(serverTask.revision).toBe(3);
  });

  it("does not optimistically archive the thread during a task-only completion so live questions stay waiting", async () => {
    useStore.setState({
      sidebarThreadSummaryById: {
        [THREAD_ID]: makeSidebarThread({
          hasPendingUserInput: true,
          session: {
            provider: "codex",
            status: "running",
            orchestrationStatus: "running",
            createdAt: "2026-12-01T10:00:00.000Z",
            updatedAt: "2026-12-01T10:00:00.000Z",
          },
        }),
      },
    });
    const task = makeTask({ status: "running", revision: 1 });
    const updateTaskStatus = vi.fn(async () => true);

    await resolveHubThread({
      threadId: THREAD_ID,
      task,
      updateTaskStatus,
      resolveErrorTitle: "Could not complete",
      reopenErrorTitle: "Could not reopen",
    });

    const thread = useStore.getState().sidebarThreadSummaryById[THREAD_ID]!;
    expect(thread.archivedAt).toBeNull();
    expect(
      resolveGroupThreadState({
        thread,
        task: { ...task, status: "done" },
        indexArchived: false,
        pullRequest: null,
      }),
    ).toBe("waiting");
  });

  it("unarchives an archived assigned worker when reopening from the list", async () => {
    const task = makeTask({ status: "ready", revision: 1 });
    const updateTaskStatus = vi.fn(async () => true);

    const archived = await resolveHubThread({
      threadId: THREAD_ID,
      resolveErrorTitle: "Could not archive",
      reopenErrorTitle: "Could not reopen",
    });
    expect(archived).toBe(true);
    expect(useStore.getState().sidebarThreadSummaryById[THREAD_ID]?.archivedAt).not.toBeNull();

    const reopened = await reopenHubThread({
      threadId: THREAD_ID,
      task,
      threadArchived: true,
      updateTaskStatus,
      errorTitle: "Could not reopen",
    });

    expect(reopened).toBe(true);
    expect(harness.dispatchCommand).toHaveBeenCalledWith(
      expect.objectContaining({ type: "thread.unarchive", threadId: THREAD_ID }),
    );
    expect(useStore.getState().sidebarThreadSummaryById[THREAD_ID]?.archivedAt).toBeNull();
  });

  it("omits completion for blocked tasks and refuses to send done", async () => {
    const blockedTask = makeTask({ status: "blocked" });
    const updateTaskStatus = vi.fn(async () => true);

    expect(
      resolveHubThreadMenuAction({
        state: "idle",
        threadArchived: false,
        task: blockedTask,
      }),
    ).toBeNull();

    const ok = await resolveHubThread({
      threadId: THREAD_ID,
      task: blockedTask,
      updateTaskStatus,
      resolveErrorTitle: "Could not complete",
      reopenErrorTitle: "Could not reopen",
    });

    expect(ok).toBe(false);
    expect(updateTaskStatus).not.toHaveBeenCalled();
  });

  it("omits reopen for an unarchived merged-PR thread without a task and avoids invalid thread.unarchive", async () => {
    expect(
      resolveHubThreadMenuAction({
        state: "resolved",
        threadArchived: false,
        task: null,
      }),
    ).toBeNull();

    const reopened = await reopenHubThread({
      threadId: THREAD_ID,
      task: null,
      threadArchived: false,
      errorTitle: "Could not reopen",
    });

    expect(reopened).toBe(false);
    expect(harness.dispatchCommand).not.toHaveBeenCalled();
  });

  it("preserves a concurrent remote archive when task completion or thread archive fails", async () => {
    const remoteArchivedAt = "2027-03-04T14:00:00.000Z";
    const task = makeTask({ status: "ready" });

    let finishTask!: (value: boolean) => void;
    const taskAction = resolveHubThread({
      threadId: THREAD_ID,
      task,
      updateTaskStatus: () =>
        new Promise<boolean>((resolve) => {
          finishTask = resolve;
        }),
      resolveErrorTitle: "Could not complete",
      reopenErrorTitle: "Could not reopen",
    });

    useStore.setState((state) => ({
      sidebarThreadSummaryById: {
        ...state.sidebarThreadSummaryById,
        [THREAD_ID]: {
          ...state.sidebarThreadSummaryById[THREAD_ID]!,
          archivedAt: remoteArchivedAt,
        },
      },
    }));
    finishTask(false);
    await taskAction;
    expect(useStore.getState().sidebarThreadSummaryById[THREAD_ID]?.archivedAt).toBe(
      remoteArchivedAt,
    );

    useStore.setState({
      sidebarThreadSummaryById: {
        [THREAD_ID]: makeSidebarThread({ archivedAt: null }),
      },
    });
    let rejectArchive!: (error: Error) => void;
    harness.dispatchCommand.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectArchive = reject;
        }),
    );
    const archiveAction = resolveHubThread({
      threadId: THREAD_ID,
      resolveErrorTitle: "Could not archive",
      reopenErrorTitle: "Could not reopen",
    });
    useStore.setState((state) => ({
      sidebarThreadSummaryById: {
        ...state.sidebarThreadSummaryById,
        [THREAD_ID]: {
          ...state.sidebarThreadSummaryById[THREAD_ID]!,
          archivedAt: remoteArchivedAt,
        },
      },
    }));
    rejectArchive(new Error("network failed"));
    await archiveAction;
    expect(useStore.getState().sidebarThreadSummaryById[THREAD_ID]?.archivedAt).toBe(
      remoteArchivedAt,
    );
  });
});
