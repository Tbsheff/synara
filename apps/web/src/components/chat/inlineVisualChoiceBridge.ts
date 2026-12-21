import type { ThreadId } from "@synara/contracts";
import { composerDraftHasUnsentContent } from "../../composerDraftDomain";
import { useComposerDraftStore } from "../../composerDraftStore";

export interface InlineVisualComposerChoiceBridge {
  readonly readDraft: () => string;
  readonly setPrompt: (nextPrompt: string) => void;
}

const composerBridges = new Map<ThreadId, InlineVisualComposerChoiceBridge>();
const sendHandlers = new Map<ThreadId, () => void>();

export function registerInlineVisualComposerBridge(
  threadId: ThreadId,
  bridge: InlineVisualComposerChoiceBridge,
): () => void {
  composerBridges.set(threadId, bridge);
  return () => {
    if (composerBridges.get(threadId) === bridge) {
      composerBridges.delete(threadId);
    }
  };
}

export function registerInlineVisualSendHandler(threadId: ThreadId, send: () => void): () => void {
  sendHandlers.set(threadId, send);
  return () => {
    if (sendHandlers.get(threadId) === send) {
      sendHandlers.delete(threadId);
    }
  };
}

function threadHasStagedComposerContext(threadId: ThreadId): boolean {
  const stagedDraft = useComposerDraftStore.getState().draftsByThreadId[threadId];
  if (stagedDraft === undefined) return false;
  return (
    composerDraftHasUnsentContent({ ...stagedDraft, prompt: "" }) ||
    stagedDraft.skills.length > 0 ||
    stagedDraft.mentions.length > 0
  );
}

export function dispatchInlineVisualChoice(threadId: ThreadId, message: string): void {
  const bridge = composerBridges.get(threadId);
  const send = sendHandlers.get(threadId);
  if (!bridge) {
    useComposerDraftStore.getState().setPrompt(threadId, message);
    return;
  }
  const draft = bridge.readDraft().trimEnd();
  if (draft.length > 0 || threadHasStagedComposerContext(threadId)) {
    bridge.setPrompt(draft.length > 0 ? `${draft}\n\n${message}` : message);
    return;
  }
  bridge.setPrompt(message);
  if (!send) return;
  window.requestAnimationFrame(() => {
    send();
  });
}
