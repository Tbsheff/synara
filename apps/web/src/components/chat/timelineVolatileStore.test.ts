import { MessageId } from "@synara/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createTimelineVolatileStore,
  type TimelineVolatileSnapshot,
} from "./timelineVolatileStore";

function makeSnapshot(overrides: Partial<TimelineVolatileSnapshot> = {}): TimelineVolatileSnapshot {
  return {
    isWorking: false,
    isRevertingCheckpoint: false,
    activeTurnInProgress: false,
    workingLabel: "Thinking",
    workingIsThinking: true,
    workingIsWaitingOnUser: false,
    latestEditableUserMessageId: null,
    tailContentRowId: null,
    turnRecoveryDisabled: false,
    nowIso: undefined,
    liveToolCallClaim: null,
    ...overrides,
  };
}

describe("createTimelineVolatileStore", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("skips listener notification when primed with an equal snapshot", () => {
    const store = createTimelineVolatileStore(makeSnapshot());
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);

    store.prime(makeSnapshot());
    store.notifyIfDirty();
    expect(listener).not.toHaveBeenCalled();

    store.prime(
      makeSnapshot({
        isWorking: true,
        latestEditableUserMessageId: MessageId.makeUnsafe("msg-1"),
      }),
    );
    store.notifyIfDirty();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.get().isWorking).toBe(true);

    store.notifyIfDirty();
    expect(listener).toHaveBeenCalledTimes(1);

    unsubscribe();
    store.prime(makeSnapshot({ isWorking: false }));
    store.notifyIfDirty();
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("compares liveToolCallClaim by value rather than reference", () => {
    const store = createTimelineVolatileStore(
      makeSnapshot({
        liveToolCallClaim: { groupId: "g-1", chunkId: "c-1", entryOnly: true },
      }),
    );
    const listener = vi.fn();
    store.subscribe(listener);

    store.prime(
      makeSnapshot({
        liveToolCallClaim: { groupId: "g-1", chunkId: "c-1", entryOnly: true },
      }),
    );
    store.notifyIfDirty();
    expect(listener).not.toHaveBeenCalled();

    store.prime(
      makeSnapshot({
        liveToolCallClaim: { groupId: "g-1", chunkId: "c-2", entryOnly: undefined },
      }),
    );
    store.notifyIfDirty();
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
