import type { ThreadId } from "@synara/contracts";
import { useSyncExternalStore } from "react";
import {
  getActiveComposerSendThreadIds,
  subscribeComposerSends,
} from "../lib/composerSendOwnership";
import { useStore } from "../store";

const EMPTY_WORKTREE_SEND_THREAD_IDS: ReadonlySet<ThreadId> = new Set();

let cachedSourceIds: ReadonlySet<ThreadId> | null = null;
let cachedSummaries: ReturnType<typeof useStore.getState>["sidebarThreadSummaryById"] | null = null;
let cachedResult: ReadonlySet<ThreadId> = EMPTY_WORKTREE_SEND_THREAD_IDS;

function setsHaveSameThreadIds(a: ReadonlySet<ThreadId>, b: ReadonlySet<ThreadId>): boolean {
  if (a === b) return true;
  if (a.size !== b.size) return false;
  for (const id of a) {
    if (!b.has(id)) return false;
  }
  return true;
}

export function getActiveWorktreeComposerSendThreadIds(): ReadonlySet<ThreadId> {
  const sourceIds = getActiveComposerSendThreadIds();
  const summaries = useStore.getState().sidebarThreadSummaryById;
  if (sourceIds === cachedSourceIds && summaries === cachedSummaries) {
    return cachedResult;
  }
  cachedSourceIds = sourceIds;
  cachedSummaries = summaries;

  if (sourceIds.size === 0) {
    cachedResult = EMPTY_WORKTREE_SEND_THREAD_IDS;
    return cachedResult;
  }

  let next: Set<ThreadId> | null = null;
  for (const threadId of sourceIds) {
    const summary = summaries[threadId];
    if (
      summary === undefined ||
      (summary.envMode === "worktree" && summary.latestTurn === null && summary.session === null)
    ) {
      if (next === null) next = new Set();
      next.add(threadId);
    }
  }

  const candidate = next ?? EMPTY_WORKTREE_SEND_THREAD_IDS;
  if (!setsHaveSameThreadIds(cachedResult, candidate)) {
    cachedResult = candidate;
  }
  return cachedResult;
}

export function useWorktreeComposerSendThreadIds(): ReadonlySet<ThreadId> {
  return useSyncExternalStore(
    subscribeComposerSends,
    getActiveWorktreeComposerSendThreadIds,
    getActiveWorktreeComposerSendThreadIds,
  );
}
