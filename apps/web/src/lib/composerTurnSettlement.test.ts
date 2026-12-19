import { CommandId, MessageId, ThreadId, type NativeApi } from "@synara/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  resetComposerDraftStore,
  stubComposerDraftBrowserStorage,
} from "../composerDraftStoreTestFixtures";
import { useStore } from "../store";
import { initialState } from "../storeState";
import { makeState, makeThread } from "../storeTestFixtures";

const THREAD_ID = ThreadId.makeUnsafe("thread-settlement");
const MESSAGE_ID = MessageId.makeUnsafe("message-settlement");

function makeCommand(threadId = THREAD_ID) {
  return {
    type: "thread.turn.start" as const,
    threadId,
    commandId: CommandId.makeUnsafe("cmd-settlement"),
    message: {
      role: "user" as const,
      text: "hello",
      attachments: [],
      messageId: MESSAGE_ID,
    },
    runtimeMode: "full-access" as const,
    interactionMode: "default" as const,
    dispatchMode: "queue" as const,
    createdAt: "2026-03-13T12:00:00.000Z",
  };
}

describe("composerTurnSettlement", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    stubComposerDraftBrowserStorage();
    resetComposerDraftStore();
    useStore.setState(makeState(makeThread({ id: THREAD_ID })));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    resetComposerDraftStore();
    useStore.setState(initialState);
  });

  it("recovers an orphaned queued send on reload without Web Locks, while protecting a live other tab until lease expiry", async () => {
    vi.stubGlobal("navigator", {});
    const settleTurnDispatch = vi.fn(async () => ({
      status: "rejected" as const,
      message: "no record",
    }));
    const api = {
      orchestration: {
        dispatchCommand: () => new Promise(() => {}),
        settleTurnDispatch,
      },
    } as unknown as NativeApi;

    const firstInstance = await import("./composerTurnSettlement");
    void firstInstance.dispatchOwnedComposerTurn(api, makeCommand(), "queued-1");

    vi.resetModules();
    const reloadedInstance = await import("./composerTurnSettlement");
    expect(reloadedInstance.ownsUnsettledComposerTurn(THREAD_ID, MESSAGE_ID)).toBe(true);
    await expect(
      reloadedInstance.settlePendingComposerTurn(api, THREAD_ID, "queued-1"),
    ).resolves.toEqual({ status: "rejected" });
    await expect(reloadedInstance.settlePendingComposerTurn(api, THREAD_ID)).resolves.toEqual({
      status: "none",
    });
    expect(settleTurnDispatch).toHaveBeenCalledTimes(1);
    expect(reloadedInstance.needsPendingComposerTurnSettlement(THREAD_ID)).toBe(false);

    settleTurnDispatch.mockClear();
    const otherTabSessionStorage = new Map<string, string>();
    const originalSessionStorage = globalThis.sessionStorage;
    void reloadedInstance.dispatchOwnedComposerTurn(api, makeCommand(), "queued-2");

    vi.stubGlobal("sessionStorage", {
      getItem: (key: string) => otherTabSessionStorage.get(key) ?? null,
      setItem: (key: string, value: string) => {
        otherTabSessionStorage.set(key, value);
      },
      removeItem: (key: string) => {
        otherTabSessionStorage.delete(key);
      },
      clear: () => {
        otherTabSessionStorage.clear();
      },
      key: (index: number) => [...otherTabSessionStorage.keys()][index] ?? null,
      get length() {
        return otherTabSessionStorage.size;
      },
    });
    vi.resetModules();
    const secondTabInstance = await import("./composerTurnSettlement");
    await expect(
      secondTabInstance.settlePendingComposerTurn(api, THREAD_ID, "queued-2"),
    ).resolves.toEqual({ status: "unknown" });
    expect(settleTurnDispatch).not.toHaveBeenCalled();

    const storageKey = `synara:composer-turn-settlement:${encodeURIComponent(THREAD_ID)}`;
    const storedRaw = globalThis.localStorage.getItem(storageKey);
    expect(storedRaw).not.toBeNull();
    const parsed = JSON.parse(storedRaw!) as Record<string, unknown>;
    globalThis.localStorage.setItem(
      storageKey,
      JSON.stringify({ ...parsed, dispatchLeaseExpiresAt: Date.now() - 1 }),
    );
    await expect(
      secondTabInstance.settlePendingComposerTurn(api, THREAD_ID, "queued-2"),
    ).resolves.toEqual({ status: "rejected" });
    expect(settleTurnDispatch).toHaveBeenCalledTimes(1);
    vi.stubGlobal("sessionStorage", originalSessionStorage);
  });
});
