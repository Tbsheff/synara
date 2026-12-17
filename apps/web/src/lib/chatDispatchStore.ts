import type { ThreadId } from "@synara/contracts";
import { create } from "zustand";
import type { LocalDispatchSnapshot } from "../components/ChatView.logic";
import type { WorktreeSetupResolutionAction } from "../types";

interface ThreadDispatchState {
  localDispatch: LocalDispatchSnapshot | null;
  pendingAction: WorktreeSetupResolutionAction | null;
  serverAcknowledged?: boolean;
}

export const useThreadDispatchStore = create<{
  threads: Partial<Record<ThreadId, ThreadDispatchState>>;
}>(() => ({ threads: {} }));

export function updateThreadDispatch(
  threadId: ThreadId,
  patch: (current: ThreadDispatchState) => ThreadDispatchState,
): void {
  useThreadDispatchStore.setState((state) => {
    const existing = state.threads[threadId];
    const current = existing ?? { localDispatch: null, pendingAction: null };
    const next = patch(current);
    const nextEmpty = next.localDispatch === null && next.pendingAction === null;
    if (nextEmpty) {
      if (existing === undefined) {
        return state;
      }
      const threads = { ...state.threads };
      delete threads[threadId];
      return { threads };
    }
    if (
      existing !== undefined &&
      next.localDispatch === existing.localDispatch &&
      next.pendingAction === existing.pendingAction &&
      next.serverAcknowledged === existing.serverAcknowledged
    ) {
      return state;
    }
    return {
      threads: {
        ...state.threads,
        [threadId]: next,
      },
    };
  });
}
