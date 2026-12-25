import type { ProjectTask, ThreadId } from "@synara/contracts";

import { toastManager } from "~/components/ui/toast";
import {
  archiveThreadFromClient,
  isThreadAlreadyUnarchivedError,
  unarchiveThreadFromClient,
} from "~/lib/threadArchive";
import { randomUUID } from "~/lib/utils";
import { readNativeApi } from "~/nativeApi";
import { useStore } from "~/store";

const HUB_RESOLVE_UNDO_TOAST_DURATION_MS = 5_000;

interface OptimisticArchiveSnapshot {
  readonly hadSidebar: boolean;
  readonly previousSidebarArchivedAt: string | null | undefined;
  readonly hadShell: boolean;
  readonly previousShellArchivedAt: string | null | undefined;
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
    return {
      ...(nextSidebar !== undefined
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
      ...(nextShell !== undefined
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

export async function reopenHubThread(input: {
  readonly threadId: ThreadId;
  readonly task?: ProjectTask | null | undefined;
  readonly updateTaskStatus?: HubThreadResolveTaskUpdater | undefined;
  readonly errorTitle: string;
}): Promise<boolean> {
  const snapshot = applyOptimisticArchivedAt(input.threadId, null);
  try {
    if (input.task && input.updateTaskStatus) {
      const ok = await input.updateTaskStatus(input.task, { status: "ready", archived: false });
      if (!ok) {
        rollbackOptimisticArchivedAt(input.threadId, snapshot);
        toastManager.add({ type: "error", title: input.errorTitle });
        return false;
      }
      if (!snapshot.previousSidebarArchivedAt && !snapshot.previousShellArchivedAt) return true;
    }
    const api = readNativeApi();
    if (!api) {
      rollbackOptimisticArchivedAt(input.threadId, snapshot);
      return false;
    }
    await unarchiveThreadFromClient(api.orchestration, input.threadId).catch((cause: unknown) => {
      if (!isThreadAlreadyUnarchivedError(cause, input.threadId)) throw cause;
    });
    return true;
  } catch (cause: unknown) {
    rollbackOptimisticArchivedAt(input.threadId, snapshot);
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
  readonly resolvedMessage: string;
  readonly resolveErrorTitle: string;
  readonly reopenErrorTitle: string;
}): Promise<boolean> {
  const snapshot = applyOptimisticArchivedAt(input.threadId, new Date().toISOString());
  try {
    if (input.task && input.updateTaskStatus) {
      const ok = await input.updateTaskStatus(input.task, { status: "done" });
      if (!ok) {
        rollbackOptimisticArchivedAt(input.threadId, snapshot);
        toastManager.add({ type: "error", title: input.resolveErrorTitle });
        return false;
      }
    } else {
      const api = readNativeApi();
      if (!api) {
        rollbackOptimisticArchivedAt(input.threadId, snapshot);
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
          message: input.resolvedMessage,
          onUndo: () =>
            reopenHubThread({
              threadId: input.threadId,
              task: input.task && { ...input.task, revision: input.task.revision + 1 },
              updateTaskStatus: input.updateTaskStatus,
              errorTitle: input.reopenErrorTitle,
            }),
        },
      },
    });
    return true;
  } catch (cause: unknown) {
    rollbackOptimisticArchivedAt(input.threadId, snapshot);
    toastManager.add({
      type: "error",
      title: input.resolveErrorTitle,
      description: cause instanceof Error ? cause.message : undefined,
    });
    return false;
  }
}
