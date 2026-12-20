import type { ProjectTask, ThreadId } from "@synara/contracts";
import type { GroupThreadSectionId } from "@synara/shared/groupThreadState";

import { toastManager } from "~/components/ui/toast";
import { archiveThreadFromClient, unarchiveThreadFromClient } from "~/lib/threadArchive";
import { randomUUID } from "~/lib/utils";
import { readNativeApi } from "~/nativeApi";
import { useStore } from "~/store";

const HUB_RESOLVE_UNDO_TOAST_DURATION_MS = 5_000;

interface OptimisticArchiveSnapshot {
  readonly hadSidebar: boolean;
  readonly previousSidebarArchivedAt: string | null | undefined;
  readonly hadShell: boolean;
  readonly previousShellArchivedAt: string | null | undefined;
  readonly appliedArchivedAt: string | null;
}

export function isHubTaskCompletable(
  task: Pick<ProjectTask, "status" | "archivedAt"> | null | undefined,
): boolean {
  if (!task || task.archivedAt != null) return false;
  return task.status === "ready" || task.status === "running" || task.status === "review";
}

export function isHubTaskFinished(
  task: Pick<ProjectTask, "status" | "archivedAt"> | null | undefined,
): boolean {
  if (!task) return false;
  return task.archivedAt != null || task.status === "done" || task.status === "cancelled";
}

export type HubThreadResolutionAction = "resolve" | "reopen" | null;

export function resolveHubThreadMenuAction(input: {
  readonly state: GroupThreadSectionId;
  readonly threadArchived: boolean;
  readonly task: Pick<ProjectTask, "status" | "archivedAt"> | null | undefined;
}): HubThreadResolutionAction {
  const { state, threadArchived, task } = input;
  if (state === "resolved") {
    return threadArchived || isHubTaskFinished(task) ? "reopen" : null;
  }
  if (task) {
    return isHubTaskCompletable(task) ? "resolve" : null;
  }
  return "resolve";
}

function readArchivedAtState(threadId: ThreadId): {
  readonly hasClientEntry: boolean;
  readonly isArchived: boolean;
} {
  const state = useStore.getState();
  const sidebarEntry = state.sidebarThreadSummaryById[threadId];
  const shellEntry = state.threadShellById?.[threadId];
  return {
    hasClientEntry: sidebarEntry !== undefined || shellEntry !== undefined,
    isArchived: sidebarEntry?.archivedAt != null || shellEntry?.archivedAt != null,
  };
}

function applyOptimisticArchivedAt(
  threadId: ThreadId,
  archivedAt: string | null,
): OptimisticArchiveSnapshot {
  const state = useStore.getState();
  const sidebarEntry = state.sidebarThreadSummaryById[threadId];
  const shellEntry = state.threadShellById?.[threadId];
  const snapshot: OptimisticArchiveSnapshot = {
    hadSidebar: sidebarEntry !== undefined,
    previousSidebarArchivedAt: sidebarEntry?.archivedAt,
    hadShell: shellEntry !== undefined,
    previousShellArchivedAt: shellEntry?.archivedAt,
    appliedArchivedAt: archivedAt,
  };
  if (sidebarEntry !== undefined || shellEntry !== undefined) {
    useStore.setState((current) => {
      const nextSidebar = current.sidebarThreadSummaryById[threadId];
      const nextShell = current.threadShellById?.[threadId];
      return {
        ...(nextSidebar !== undefined
          ? {
              sidebarThreadSummaryById: {
                ...current.sidebarThreadSummaryById,
                [threadId]: { ...nextSidebar, archivedAt },
              },
            }
          : {}),
        ...(nextShell !== undefined
          ? {
              threadShellById: {
                ...current.threadShellById,
                [threadId]: { ...nextShell, archivedAt },
              },
            }
          : {}),
      };
    });
  }
  return snapshot;
}

function rollbackOptimisticArchivedAt(
  threadId: ThreadId,
  snapshot: OptimisticArchiveSnapshot,
): void {
  if (!snapshot.hadSidebar && !snapshot.hadShell) return;
  useStore.setState((current) => {
    const nextSidebar = snapshot.hadSidebar
      ? current.sidebarThreadSummaryById[threadId]
      : undefined;
    const nextShell = snapshot.hadShell ? current.threadShellById?.[threadId] : undefined;
    const rollbackSidebar =
      nextSidebar !== undefined && (nextSidebar.archivedAt ?? null) === snapshot.appliedArchivedAt;
    const rollbackShell =
      nextShell !== undefined && (nextShell.archivedAt ?? null) === snapshot.appliedArchivedAt;
    if (!rollbackSidebar && !rollbackShell) return current;
    return {
      ...(rollbackSidebar
        ? {
            sidebarThreadSummaryById: {
              ...current.sidebarThreadSummaryById,
              [threadId]: {
                ...nextSidebar,
                archivedAt: snapshot.previousSidebarArchivedAt ?? null,
              },
            },
          }
        : {}),
      ...(rollbackShell
        ? {
            threadShellById: {
              ...current.threadShellById,
              [threadId]: {
                ...nextShell,
                archivedAt: snapshot.previousShellArchivedAt ?? null,
              },
            },
          }
        : {}),
    };
  });
}

export interface HubThreadResolveTaskUpdater {
  (task: ProjectTask, patch: { status: "done" | "ready"; archived?: boolean }): Promise<boolean>;
}

function shouldUnarchiveOnReopen(input: {
  readonly threadId: ThreadId;
  readonly task?: ProjectTask | null | undefined;
  readonly threadArchived?: boolean | undefined;
}): boolean {
  if (input.threadArchived === true) return true;
  const archivedState = readArchivedAtState(input.threadId);
  if (archivedState.isArchived) return true;
  return !archivedState.hasClientEntry && input.threadArchived === undefined && !input.task;
}

export async function reopenHubThread(input: {
  readonly threadId: ThreadId;
  readonly task?: ProjectTask | null | undefined;
  readonly threadArchived?: boolean | undefined;
  readonly updateTaskStatus?: HubThreadResolveTaskUpdater | undefined;
  readonly errorTitle: string;
}): Promise<boolean> {
  const shouldUnarchiveThread = shouldUnarchiveOnReopen(input);
  const shouldReopenTask = Boolean(
    input.task && input.updateTaskStatus && isHubTaskFinished(input.task),
  );
  if (!shouldReopenTask && !shouldUnarchiveThread) return false;

  const snapshot = shouldUnarchiveThread ? applyOptimisticArchivedAt(input.threadId, null) : null;
  const rollback = () => {
    if (snapshot) rollbackOptimisticArchivedAt(input.threadId, snapshot);
  };
  try {
    if (shouldReopenTask && input.task && input.updateTaskStatus) {
      const ok = await input.updateTaskStatus(input.task, { status: "ready", archived: false });
      if (!ok) {
        rollback();
        toastManager.add({ type: "error", title: input.errorTitle });
        return false;
      }
    }
    if (shouldUnarchiveThread) {
      const api = readNativeApi();
      if (!api) {
        rollback();
        return false;
      }
      await unarchiveThreadFromClient(api.orchestration, input.threadId);
    }
    return true;
  } catch (cause: unknown) {
    rollback();
    toastManager.add({
      type: "error",
      title: input.errorTitle,
      description: cause instanceof Error ? cause.message : undefined,
    });
    return false;
  }
}

export async function resolveHubThread(input: {
  readonly threadId: ThreadId;
  readonly task?: ProjectTask | null | undefined;
  readonly updateTaskStatus?: HubThreadResolveTaskUpdater | undefined;
  readonly resolveErrorTitle: string;
  readonly reopenErrorTitle: string;
}): Promise<boolean> {
  const isTaskUpdate = Boolean(input.task && input.updateTaskStatus);
  if (isTaskUpdate && !isHubTaskCompletable(input.task)) {
    return false;
  }

  const snapshot = isTaskUpdate
    ? null
    : applyOptimisticArchivedAt(input.threadId, new Date().toISOString());
  try {
    let undoTask = input.task;
    if (isTaskUpdate && input.task && input.updateTaskStatus) {
      const ok = await input.updateTaskStatus(input.task, { status: "done" });
      if (!ok) {
        toastManager.add({ type: "error", title: input.resolveErrorTitle });
        return false;
      }
      undoTask = {
        ...input.task,
        status: "done",
        revision: (input.task.revision + 1) as ProjectTask["revision"],
      };
    } else {
      const api = readNativeApi();
      if (!api) {
        if (snapshot) rollbackOptimisticArchivedAt(input.threadId, snapshot);
        return false;
      }
      await archiveThreadFromClient(api.orchestration, input.threadId);
    }

    toastManager.add({
      id: `hub-resolve-undo:${input.threadId}:${randomUUID()}`,
      timeout: 0,
      data: {
        allowCrossThreadVisibility: true,
        dismissAfterVisibleMs: HUB_RESOLVE_UNDO_TOAST_DURATION_MS,
        archiveUndo: {
          message: "Marked as resolved",
          onUndo: () =>
            reopenHubThread({
              threadId: input.threadId,
              task: undoTask,
              threadArchived: !isTaskUpdate,
              updateTaskStatus: input.updateTaskStatus,
              errorTitle: input.reopenErrorTitle,
            }),
        },
      },
    });
    return true;
  } catch (cause: unknown) {
    if (snapshot) rollbackOptimisticArchivedAt(input.threadId, snapshot);
    toastManager.add({
      type: "error",
      title: input.resolveErrorTitle,
      description: cause instanceof Error ? cause.message : undefined,
    });
    return false;
  }
}
