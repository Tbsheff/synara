import { MessageId, ThreadId } from "@synara/contracts";
import {
  startTransition,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type SetStateAction,
} from "react";
import { useStore } from "../../store";
import { getThreadFromState } from "../../threadDerivation";
import type { Thread } from "../../types";
import { type ChatMessage } from "../../types";
import {
  collectUserMessageBlobPreviewUrls,
  filterSidechatTranscriptMessages,
  revokeBlobPreviewUrl,
  revokeUserMessagePreviewUrls,
} from "../ChatView.logic";
import type { PendingAutomationConversation } from "./useChatAutomationSetup";
type OptimisticUserMessage = ChatMessage & { queuedTurnId?: string };
type ScopedOptimisticUserMessage = {
  readonly threadId: ThreadId;
  readonly message: OptimisticUserMessage;
};
const EMPTY_OPTIMISTIC_USER_MESSAGES: OptimisticUserMessage[] = [];
const OPTIMISTIC_PRUNE_IDLE_DELAY_MS = 450;
const ATTACHMENT_PREVIEW_HANDOFF_TTL_MS = 5000;
function revokeBlobPreviewUrlsAfterPaint(previewUrls: readonly string[]): void {
  if (previewUrls.length === 0 || typeof window === "undefined") {
    return;
  }
  window.requestAnimationFrame(() => {
    window.setTimeout(() => {
      for (const previewUrl of previewUrls) {
        revokeBlobPreviewUrl(previewUrl);
      }
    }, 0);
  });
}
interface ChatTimelineMessagesInput {
  threadId: ThreadId;
  activeThread: Thread | undefined;
  pendingAutomationConversation: PendingAutomationConversation | null;
}

function hasServerMessageId(
  messages: readonly ChatMessage[] | undefined,
  messageId: string,
): boolean {
  if (!messages || messages.length === 0) {
    return false;
  }
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (messages[index]?.id === messageId) {
      return true;
    }
  }
  return false;
}

export function useChatTimelineMessages({
  threadId,
  activeThread,
  pendingAutomationConversation,
}: ChatTimelineMessagesInput) {
  const [scopedOptimisticMessages, setScopedOptimisticMessages] = useState<
    ScopedOptimisticUserMessage[]
  >([]);
  const optimisticUserMessages = useMemo(() => {
    if (scopedOptimisticMessages.length === 0) {
      return EMPTY_OPTIMISTIC_USER_MESSAGES;
    }
    const matching: OptimisticUserMessage[] = [];
    for (const entry of scopedOptimisticMessages) {
      if (entry.threadId === threadId) {
        matching.push(entry.message);
      }
    }
    return matching.length === 0 ? EMPTY_OPTIMISTIC_USER_MESSAGES : matching;
  }, [scopedOptimisticMessages, threadId]);
  const setOptimisticUserMessages = useCallback(
    (next: SetStateAction<OptimisticUserMessage[]>) => {
      setScopedOptimisticMessages((existing) => {
        const liveServerMessages = getThreadFromState(useStore.getState(), threadId)?.messages;
        const currentForThread: OptimisticUserMessage[] = [];
        for (const entry of existing) {
          if (entry.threadId === threadId) {
            if (hasServerMessageId(liveServerMessages, entry.message.id)) {
              revokeUserMessagePreviewUrls(entry.message);
            } else {
              currentForThread.push(entry.message);
            }
          } else {
            revokeUserMessagePreviewUrls(entry.message);
          }
        }
        const resolved = typeof next === "function" ? next(currentForThread) : next;
        if (resolved.length === 0 && existing.length === 0) {
          return existing;
        }
        return resolved.map((message) => ({ threadId, message }));
      });
    },
    [threadId],
  );
  const optimisticUserMessagesRef = useRef(optimisticUserMessages);
  useLayoutEffect(() => {
    optimisticUserMessagesRef.current = optimisticUserMessages;
  }, [optimisticUserMessages]);

  const [attachmentPreviewHandoffByMessageId, setAttachmentPreviewHandoffByMessageId] = useState<
    Record<string, string[]>
  >({});

  const attachmentPreviewHandoffByMessageIdRef = useRef<Record<string, string[]>>({});
  const attachmentPreviewHandoffTimeoutByMessageIdRef = useRef<Record<string, number>>({});

  useLayoutEffect(() => {
    attachmentPreviewHandoffByMessageIdRef.current = attachmentPreviewHandoffByMessageId;
  }, [attachmentPreviewHandoffByMessageId]);
  const clearAttachmentPreviewHandoffs = useCallback(() => {
    for (const timeoutId of Object.values(attachmentPreviewHandoffTimeoutByMessageIdRef.current)) {
      window.clearTimeout(timeoutId);
    }
    attachmentPreviewHandoffTimeoutByMessageIdRef.current = {};
    for (const previewUrls of Object.values(attachmentPreviewHandoffByMessageIdRef.current)) {
      for (const previewUrl of previewUrls) {
        revokeBlobPreviewUrl(previewUrl);
      }
    }
    attachmentPreviewHandoffByMessageIdRef.current = {};
    setAttachmentPreviewHandoffByMessageId({});
  }, []);
  useEffect(() => {
    return () => {
      clearAttachmentPreviewHandoffs();
      for (const message of optimisticUserMessagesRef.current) {
        revokeUserMessagePreviewUrls(message);
      }
    };
  }, [clearAttachmentPreviewHandoffs]);
  const handoffAttachmentPreviews = useCallback((messageId: MessageId, previewUrls: string[]) => {
    if (previewUrls.length === 0) return;

    const previousPreviewUrls = attachmentPreviewHandoffByMessageIdRef.current[messageId] ?? [];
    const nextPreviewUrls = new Set(previewUrls);
    const replacedPreviewUrls = previousPreviewUrls.filter(
      (previewUrl) => !nextPreviewUrls.has(previewUrl),
    );
    revokeBlobPreviewUrlsAfterPaint(replacedPreviewUrls);
    const nextHandoffs = {
      ...attachmentPreviewHandoffByMessageIdRef.current,
      [messageId]: previewUrls,
    };
    attachmentPreviewHandoffByMessageIdRef.current = nextHandoffs;
    setAttachmentPreviewHandoffByMessageId(nextHandoffs);

    const existingTimeout = attachmentPreviewHandoffTimeoutByMessageIdRef.current[messageId];
    if (typeof existingTimeout === "number") {
      window.clearTimeout(existingTimeout);
    }
    // react-doctor-disable-next-line react-doctor/effect-needs-cleanup
    attachmentPreviewHandoffTimeoutByMessageIdRef.current[messageId] = window.setTimeout(() => {
      const existingHandoffs = attachmentPreviewHandoffByMessageIdRef.current;
      const currentPreviewUrls = existingHandoffs[messageId];
      if (messageId in existingHandoffs) {
        const remainingHandoffs = { ...existingHandoffs };
        delete remainingHandoffs[messageId];
        attachmentPreviewHandoffByMessageIdRef.current = remainingHandoffs;
        setAttachmentPreviewHandoffByMessageId(remainingHandoffs);
      }
      delete attachmentPreviewHandoffTimeoutByMessageIdRef.current[messageId];
      // Let React swap back to persisted /attachments URLs before revoking blob previews still mounted in the old row.
      if (currentPreviewUrls) {
        revokeBlobPreviewUrlsAfterPaint(currentPreviewUrls);
      }
    }, ATTACHMENT_PREVIEW_HANDOFF_TTL_MS);
  }, []);
  const serverMessages = activeThread?.messages;
  const pendingOptimisticUserMessages = useMemo(() => {
    if (optimisticUserMessages.length === 0) {
      return EMPTY_OPTIMISTIC_USER_MESSAGES;
    }
    const pending = optimisticUserMessages.filter(
      (message) => !hasServerMessageId(serverMessages, message.id),
    );
    return pending.length === optimisticUserMessages.length
      ? optimisticUserMessages
      : pending.length === 0
        ? EMPTY_OPTIMISTIC_USER_MESSAGES
        : pending;
  }, [optimisticUserMessages, serverMessages]);
  const timelineMessages = useMemo(() => {
    const messages = filterSidechatTranscriptMessages(
      serverMessages ?? [],
      Boolean(activeThread?.sidechatSourceThreadId),
    );
    const serverMessagesWithPreviewHandoff =
      Object.keys(attachmentPreviewHandoffByMessageId).length === 0
        ? messages
        : // oxlint-disable-next-line no-map-spread
          messages.map((message) => {
            if (
              message.role !== "user" ||
              !message.attachments ||
              message.attachments.length === 0
            ) {
              return message;
            }
            const handoffPreviewUrls = attachmentPreviewHandoffByMessageId[message.id];
            if (!handoffPreviewUrls || handoffPreviewUrls.length === 0) {
              return message;
            }

            let changed = false;
            let imageIndex = 0;
            const attachments = message.attachments.map((attachment) => {
              if (attachment.type !== "image") {
                return attachment;
              }
              const handoffPreviewUrl = handoffPreviewUrls[imageIndex];
              imageIndex += 1;
              if (!handoffPreviewUrl || attachment.previewUrl === handoffPreviewUrl) {
                return attachment;
              }
              changed = true;
              const { thumbnailUrl: _hostThumbnail, ...rest } = attachment;
              return {
                ...rest,
                previewUrl: handoffPreviewUrl,
              };
            });

            return changed ? { ...message, attachments } : message;
          });

    const setupBubbles =
      pendingAutomationConversation && pendingAutomationConversation.threadId === threadId
        ? pendingAutomationConversation.bubbles
        : [];
    const withPending =
      pendingOptimisticUserMessages.length === 0
        ? serverMessagesWithPreviewHandoff
        : [...serverMessagesWithPreviewHandoff, ...pendingOptimisticUserMessages];
    return setupBubbles.length === 0 ? withPending : [...withPending, ...setupBubbles];
  }, [
    activeThread?.sidechatSourceThreadId,
    serverMessages,
    attachmentPreviewHandoffByMessageId,
    pendingOptimisticUserMessages,
    pendingAutomationConversation,
    threadId,
  ]);

  useEffect(() => {
    if (!activeThread?.id) return;
    if (activeThread.messages.length === 0) {
      return;
    }
    if (optimisticUserMessages.length === 0) {
      return;
    }
    const removedMessages = optimisticUserMessages.filter((message) =>
      hasServerMessageId(activeThread.messages, message.id),
    );
    if (removedMessages.length === 0) {
      return;
    }
    let hasBlobPreview = false;
    for (const removedMessage of removedMessages) {
      const previewUrls = collectUserMessageBlobPreviewUrls(removedMessage);
      if (previewUrls.length > 0) {
        hasBlobPreview = true;
        handoffAttachmentPreviews(removedMessage.id, previewUrls);
        continue;
      }
      revokeUserMessagePreviewUrls(removedMessage);
    }
    if (!hasBlobPreview) {
      return;
    }
    const removedIds = new Set(removedMessages.map((message) => message.id));
    const timer = window.setTimeout(() => {
      startTransition(() => {
        setOptimisticUserMessages((existing) => {
          const remaining = existing.filter((message) => !removedIds.has(message.id));
          return remaining.length === existing.length ? existing : remaining;
        });
      });
    }, OPTIMISTIC_PRUNE_IDLE_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [
    activeThread?.id,
    activeThread?.messages,
    handoffAttachmentPreviews,
    optimisticUserMessages,
    setOptimisticUserMessages,
  ]);
  return {
    timelineMessages,
    optimisticUserMessages: pendingOptimisticUserMessages,
    setOptimisticUserMessages,
  };
}
