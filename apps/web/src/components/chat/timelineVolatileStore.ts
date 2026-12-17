import { type MessageId } from "@synara/contracts";
import { useSyncExternalStore } from "react";

export interface TimelineLiveToolCallClaim {
  readonly groupId: string;
  readonly chunkId: string;
  readonly entryOnly: true | undefined;
}

export interface TimelineVolatileSnapshot {
  readonly isWorking: boolean;
  readonly isRevertingCheckpoint: boolean;
  readonly activeTurnInProgress: boolean;
  readonly workingLabel: string;
  readonly workingIsThinking: boolean;
  readonly workingIsWaitingOnUser: boolean;
  readonly latestEditableUserMessageId: MessageId | null;
  readonly tailContentRowId: string | null;
  readonly turnRecoveryDisabled: boolean;
  readonly nowIso: string | undefined;
  readonly liveToolCallClaim: TimelineLiveToolCallClaim | null;
}

export interface TimelineVolatileStore {
  get: () => TimelineVolatileSnapshot;
  subscribe: (listener: () => void) => () => void;
  prime: (next: TimelineVolatileSnapshot) => void;
  notifyIfDirty: () => void;
}

function liveToolCallClaimsEqual(
  a: TimelineLiveToolCallClaim | null,
  b: TimelineLiveToolCallClaim | null,
): boolean {
  if (a === b) return true;
  if (a === null || b === null) return false;
  return a.groupId === b.groupId && a.chunkId === b.chunkId && a.entryOnly === b.entryOnly;
}

function volatileSnapshotsEqual(a: TimelineVolatileSnapshot, b: TimelineVolatileSnapshot): boolean {
  return (
    a.isWorking === b.isWorking &&
    a.isRevertingCheckpoint === b.isRevertingCheckpoint &&
    a.activeTurnInProgress === b.activeTurnInProgress &&
    a.workingLabel === b.workingLabel &&
    a.workingIsThinking === b.workingIsThinking &&
    a.workingIsWaitingOnUser === b.workingIsWaitingOnUser &&
    a.latestEditableUserMessageId === b.latestEditableUserMessageId &&
    a.tailContentRowId === b.tailContentRowId &&
    a.turnRecoveryDisabled === b.turnRecoveryDisabled &&
    a.nowIso === b.nowIso &&
    liveToolCallClaimsEqual(a.liveToolCallClaim, b.liveToolCallClaim)
  );
}

export function createTimelineVolatileStore(
  initial: TimelineVolatileSnapshot,
): TimelineVolatileStore {
  let snapshot = initial;
  let dirty = false;
  const listeners = new Set<() => void>();

  return {
    get: () => snapshot,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    prime: (next) => {
      if (volatileSnapshotsEqual(snapshot, next)) {
        return;
      }
      snapshot = next;
      dirty = true;
    },
    notifyIfDirty: () => {
      if (!dirty) {
        return;
      }
      dirty = false;
      for (const listener of listeners) {
        listener();
      }
    },
  };
}

export function primeTimelineVolatileStore(
  store: TimelineVolatileStore,
  next: TimelineVolatileSnapshot,
): void {
  store.prime(next);
}

const NOOP = () => {};
const NOOP_SUBSCRIBE = () => NOOP;

export function useTimelineVolatileSelector<T>(
  store: TimelineVolatileStore,
  selector: (snapshot: TimelineVolatileSnapshot) => T,
  enabled?: boolean,
): T {
  const active = enabled !== false;
  return useSyncExternalStore(
    active ? store.subscribe : NOOP_SUBSCRIBE,
    () => selector(store.get()),
    () => selector(store.get()),
  );
}

export interface TimelineEnterAnimationController {
  syncEnteringIds: (ids: ReadonlySet<MessageId>) => void;
  markExistingRows: (
    rows: ReadonlyArray<{ readonly id: string; readonly userMessageId: MessageId | null }>,
  ) => void;
  attachRow: (rowId: string, userMessageId: MessageId | null, element: HTMLElement | null) => void;
  dispose: () => void;
}

export function createTimelineEnterAnimationController(
  cleanupDelayMs: number,
): TimelineEnterAnimationController {
  let enteringIds: ReadonlySet<MessageId> = new Set();
  const seenRowIds = new Set<string>();
  const animatedRowIds = new Set<string>();
  const activeTimeouts = new Map<HTMLElement, { timeoutId: number; rowId: string }>();

  const clearElement = (element: HTMLElement) => {
    const active = activeTimeouts.get(element);
    if (active !== undefined) {
      window.clearTimeout(active.timeoutId);
      activeTimeouts.delete(element);
    }
    element.classList.remove("chat-message-send-enter");
  };

  return {
    syncEnteringIds: (ids) => {
      enteringIds = ids;
    },
    markExistingRows: (rows) => {
      for (const row of rows) {
        if (row.userMessageId !== null && enteringIds.has(row.userMessageId)) {
          continue;
        }
        seenRowIds.add(row.id);
      }
    },
    attachRow: (rowId, userMessageId, element) => {
      if (!element) {
        return;
      }
      if (
        userMessageId !== null &&
        enteringIds.has(userMessageId) &&
        !animatedRowIds.has(rowId) &&
        !seenRowIds.has(rowId)
      ) {
        animatedRowIds.add(rowId);
        seenRowIds.add(rowId);
        clearElement(element);
        element.classList.add("chat-message-send-enter");
        const timeoutId = window.setTimeout(() => {
          const current = activeTimeouts.get(element);
          if (current?.timeoutId === timeoutId) {
            activeTimeouts.delete(element);
            element.classList.remove("chat-message-send-enter");
          }
        }, cleanupDelayMs);
        activeTimeouts.set(element, { timeoutId, rowId });
        return;
      }
      const active = activeTimeouts.get(element);
      if (active !== undefined && active.rowId !== rowId) {
        clearElement(element);
      }
    },
    dispose: () => {
      for (const [element, active] of activeTimeouts) {
        window.clearTimeout(active.timeoutId);
        element.classList.remove("chat-message-send-enter");
      }
      activeTimeouts.clear();
    },
  };
}
