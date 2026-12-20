import { ThreadId } from "@synara/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useComposerDraftStore } from "../../composerDraftStore";
import {
  dispatchInlineVisualChoice,
  registerInlineVisualComposerBridge,
  registerInlineVisualSendHandler,
} from "./inlineVisualChoiceBridge";

const THREAD_ID = ThreadId.makeUnsafe("thread-choice-bridge");

describe("inlineVisualChoiceBridge", () => {
  afterEach(() => {
    useComposerDraftStore.setState(useComposerDraftStore.getInitialState(), true);
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("sets prompt and auto-sends on the next frame when the composer is empty", () => {
    const setPrompt = vi.fn();
    const send = vi.fn();
    let frameCallback: FrameRequestCallback | null = null;
    vi.stubGlobal("window", {
      requestAnimationFrame: (callback: FrameRequestCallback) => {
        frameCallback = callback;
        return 1;
      },
    });
    const unregisterComposer = registerInlineVisualComposerBridge(THREAD_ID, {
      readDraft: () => "   ",
      setPrompt,
    });
    const unregisterSend = registerInlineVisualSendHandler(THREAD_ID, send);

    try {
      dispatchInlineVisualChoice(THREAD_ID, "Ship phase 1");
      expect(setPrompt).toHaveBeenCalledExactlyOnceWith("Ship phase 1");
      expect(send).not.toHaveBeenCalled();
      expect(frameCallback).not.toBeNull();
      frameCallback!(0);
      expect(send).toHaveBeenCalledOnce();
    } finally {
      unregisterComposer();
      unregisterSend();
    }
  });

  it("appends to an existing composer draft without auto-sending", () => {
    const setPrompt = vi.fn();
    const send = vi.fn();
    const unregisterComposer = registerInlineVisualComposerBridge(THREAD_ID, {
      readDraft: () => "Existing note",
      setPrompt,
    });
    const unregisterSend = registerInlineVisualSendHandler(THREAD_ID, send);

    try {
      dispatchInlineVisualChoice(THREAD_ID, "Ship phase 1");
      expect(setPrompt).toHaveBeenCalledExactlyOnceWith("Existing note\n\nShip phase 1");
      expect(send).not.toHaveBeenCalled();
    } finally {
      unregisterComposer();
      unregisterSend();
    }
  });
});
