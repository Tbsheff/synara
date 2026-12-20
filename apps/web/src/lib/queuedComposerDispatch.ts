import type { AssistantDeliveryMode, MessageId, ThreadId } from "@synara/contracts";

import {
  persistModelSelectionBeforeRuntimeMode,
  resolveQueuedTurnDispatchSettings,
  retargetQueuedTurnToThreadProvider,
  turnStartDispatchFields,
} from "../components/ChatView.logic";
import { resolveComputerControlMode } from "../computerControlMode";
import { useComputerStateStore } from "../computerStateStore";
import { useComposerDraftStore, type QueuedComposerTurn } from "../composerDraftStore";
import { readNativeApi } from "../nativeApi";
import { clearPendingTurnDispatch, markPendingTurnDispatch } from "../pendingTurnDispatch";
import {
  buildSourceProposedPlanReference,
  findLatestProposedPlan,
  hasActionableProposedPlan,
} from "../session-logic";
import { useStore } from "../store";
import { getThreadFromState } from "../threadDerivation";
import { appendAssistantSelectionsToPrompt } from "./assistantSelections";
import { appendBrowserAnnotationsToPrompt } from "./browserAnnotations";
import {
  filterPromptProviderMentionReferences,
  filterPromptSkillReferences,
} from "./composerMentions";
import { appendPastedTextsToPrompt, filterPastedTextsWithText } from "./composerPastedText";
import { appendPullRequestContextsToPrompt } from "./pullRequestContext";
import { formatOutgoingComposerPrompt, stageUploadComposerAttachments } from "./composerSend";
import { appendFileCommentsToPrompt } from "./fileComments";
import {
  appendTerminalContextsToPrompt,
  filterTerminalContextsWithText,
  IMAGE_ONLY_BOOTSTRAP_PROMPT,
} from "./terminalContext";
import { runComposerSendOnce } from "./composerSendOwnership";
import {
  dispatchOwnedComposerTurn,
  ownsUnsettledComposerTurn,
  settlePendingComposerTurn,
} from "./composerTurnSettlement";
import { waitForDraftThreadDispatchToSettle } from "./draftThreadDispatch";
import { newCommandId, newMessageId } from "./utils";

function hasQueuedTurnInDraftStore(threadId: ThreadId, queuedTurnId: string): boolean {
  return (
    useComposerDraftStore
      .getState()
      .draftsByThreadId[threadId]?.queuedTurns.some((entry) => entry.id === queuedTurnId) ?? false
  );
}

function buildHeadlessQueuedTurnDispatchFields(
  threadId: ThreadId,
  queuedTurn: QueuedComposerTurn,
  dispatchMode: "queue" | "steer",
  assistantDeliveryMode: AssistantDeliveryMode,
) {
  const draft = useComposerDraftStore.getState().draftsByThreadId[threadId];
  const queuedComputerMode = resolveComputerControlMode(
    queuedTurn.computerControlMode,
    queuedTurn.enableComputerControl,
  );
  const hasExplicitDraftComputerMode =
    draft?.computerControlMode !== undefined || draft?.enableComputerControl !== undefined;
  const liveComputerMode = hasExplicitDraftComputerMode
    ? resolveComputerControlMode(draft?.computerControlMode, draft?.enableComputerControl)
    : queuedComputerMode;
  const liveComputerGeneration =
    useComputerStateStore.getState().threadStatesByThreadId[threadId]?.controlGeneration ??
    draft?.computerControlGeneration;
  const dispatchSettings = resolveQueuedTurnDispatchSettings(
    {
      modelSelection: queuedTurn.modelSelection,
      providerOptions: queuedTurn.providerOptionsForDispatch,
      enableComputerControl: liveComputerMode !== "off",
      computerControlMode: liveComputerMode,
      computerControlGeneration: liveComputerGeneration,
      assistantDeliveryMode,
      runtimeMode: queuedTurn.runtimeMode,
      interactionMode: queuedTurn.interactionMode,
      envMode: queuedTurn.kind === "chat" ? queuedTurn.envMode : "local",
    },
    queuedTurn,
  );
  return turnStartDispatchFields(dispatchSettings, dispatchMode);
}

export async function dispatchQueuedComposerTurnHeadless(input: {
  threadId: ThreadId;
  queuedTurn: QueuedComposerTurn;
  dispatchMode: "queue" | "steer";
  assistantDeliveryMode: AssistantDeliveryMode;
  messageId?: MessageId;
  onReconciledMessage?: (messageId: MessageId) => void;
}): Promise<boolean> {
  const wasQueuedAtStart = hasQueuedTurnInDraftStore(input.threadId, input.queuedTurn.id);
  return runComposerSendOnce(input.threadId, async () => {
    await waitForDraftThreadDispatchToSettle(input.threadId);
    return dispatchQueuedComposerTurnOnce(input, wasQueuedAtStart);
  });
}

async function dispatchQueuedComposerTurnOnce(
  input: Parameters<typeof dispatchQueuedComposerTurnHeadless>[0],
  wasQueuedAtStart: boolean,
): Promise<boolean> {
  const isQueuedTurnStillPresent = () =>
    !wasQueuedAtStart || hasQueuedTurnInDraftStore(input.threadId, input.queuedTurn.id);
  const api = readNativeApi();
  if (!api) {
    return false;
  }

  const previous = await settlePendingComposerTurn(api, input.threadId, input.queuedTurn.id);
  if (previous.status === "unknown") return false;
  if (previous.status === "accepted") {
    if (previous.queuedTurnId !== input.queuedTurn.id) return false;
    input.onReconciledMessage?.(previous.messageId);
    return true;
  }

  if (!isQueuedTurnStillPresent()) {
    return false;
  }

  const thread = getThreadFromState(useStore.getState(), input.threadId);
  if (!thread || thread.claudeCacheReview != null || thread.usageLimitRecovery != null) {
    return false;
  }

  const createdAt = new Date().toISOString();
  const messageId = input.messageId ?? newMessageId();
  const queuedTurn = retargetQueuedTurnToThreadProvider(input.queuedTurn, thread);
  const dispatchFields = buildHeadlessQueuedTurnDispatchFields(
    input.threadId,
    queuedTurn,
    input.dispatchMode,
    input.assistantDeliveryMode,
  );

  if (queuedTurn.kind === "plan-follow-up") {
    const trimmed = queuedTurn.text.trim();
    if (!trimmed) {
      return false;
    }
    const outgoingMessageText = formatOutgoingComposerPrompt({
      provider: queuedTurn.selectedProvider,
      model: queuedTurn.selectedModel,
      effort: queuedTurn.selectedPromptEffort,
      text: trimmed,
    });
    const latestProposedPlan = findLatestProposedPlan(
      thread.proposedPlans,
      thread.latestTurn?.turnId,
    );
    const sourceProposedPlan =
      queuedTurn.interactionMode === "default"
        ? buildSourceProposedPlanReference({
            threadId: input.threadId,
            proposedPlan: hasActionableProposedPlan(latestProposedPlan) ? latestProposedPlan : null,
          })
        : undefined;

    markPendingTurnDispatch(input.threadId);
    try {
      await persistQueuedTurnThreadSettings({
        api,
        thread,
        queuedTurn,
        createdAt,
      });
      if (
        !isQueuedTurnStillPresent() ||
        getThreadFromState(useStore.getState(), input.threadId)?.usageLimitRecovery
      ) {
        clearPendingTurnDispatch(input.threadId);
        return false;
      }
      useComposerDraftStore
        .getState()
        .setInteractionMode(input.threadId, queuedTurn.interactionMode);
      await dispatchOwnedComposerTurn(
        api,
        {
          type: "thread.turn.start",
          commandId: newCommandId(),
          threadId: input.threadId,
          message: {
            messageId,
            role: "user",
            text: outgoingMessageText,
            attachments: [],
          },
          ...dispatchFields,
          ...(sourceProposedPlan ? { sourceProposedPlan } : {}),
          createdAt,
        },
        queuedTurn.id,
      );
      return true;
    } catch {
      if (
        getThreadFromState(useStore.getState(), input.threadId)?.claudeCacheReview?.messageId ===
        messageId
      ) {
        return true;
      }
      if (!ownsUnsettledComposerTurn(input.threadId, messageId)) {
        clearPendingTurnDispatch(input.threadId);
      }
      return false;
    }
  }

  const sendableTerminalContexts = filterTerminalContextsWithText(queuedTurn.terminalContexts);
  const sendablePastedTexts = filterPastedTextsWithText(queuedTurn.pastedTexts);
  const messageText = appendBrowserAnnotationsToPrompt(
    appendPullRequestContextsToPrompt(
      appendPastedTextsToPrompt(
        appendFileCommentsToPrompt(
          appendTerminalContextsToPrompt(
            appendAssistantSelectionsToPrompt(queuedTurn.prompt, queuedTurn.assistantSelections),
            sendableTerminalContexts,
          ),
          queuedTurn.fileComments,
        ),
        sendablePastedTexts,
      ),
      queuedTurn.pullRequestContexts,
    ),
    queuedTurn.browserAnnotations,
    messageId,
  );
  const outgoingTextSeed =
    messageText || (queuedTurn.images.length > 0 ? IMAGE_ONLY_BOOTSTRAP_PROMPT : "");
  if (!outgoingTextSeed.trim() && queuedTurn.images.length === 0 && queuedTurn.files.length === 0) {
    return false;
  }
  const outgoingMessageText = formatOutgoingComposerPrompt({
    provider: queuedTurn.selectedProvider,
    model: queuedTurn.selectedModel,
    effort: queuedTurn.selectedPromptEffort,
    text: outgoingTextSeed,
  });
  const mentionedSkills = filterPromptSkillReferences(
    outgoingMessageText,
    queuedTurn.skills,
    queuedTurn.selectedProvider,
  );
  const mentionedMentions = filterPromptProviderMentionReferences(
    outgoingMessageText,
    queuedTurn.mentions,
  );
  const turnAttachmentsPromise = stageUploadComposerAttachments({
    threadId: input.threadId,
    images: queuedTurn.images,
    files: queuedTurn.files,
    assistantSelections: queuedTurn.assistantSelections,
  });
  // Preparation may outlast a failed upload; the original promise still drives rollback.
  void turnAttachmentsPromise.catch(() => undefined);

  markPendingTurnDispatch(input.threadId);
  try {
    await persistQueuedTurnThreadSettings({
      api,
      thread,
      queuedTurn,
      createdAt,
    });
    const stagedTurnAttachments = await turnAttachmentsPromise;
    if (
      !isQueuedTurnStillPresent() ||
      getThreadFromState(useStore.getState(), input.threadId)?.usageLimitRecovery
    ) {
      await stagedTurnAttachments.cleanup();
      clearPendingTurnDispatch(input.threadId);
      return false;
    }
    await stagedTurnAttachments.runWithDispatch((turnAttachments) =>
      dispatchOwnedComposerTurn(
        api,
        {
          type: "thread.turn.start",
          commandId: newCommandId(),
          threadId: input.threadId,
          message: {
            messageId,
            role: "user",
            text: outgoingMessageText,
            attachments: turnAttachments,
            ...(mentionedSkills.length > 0 ? { skills: mentionedSkills } : {}),
            ...(mentionedMentions.length > 0 ? { mentions: mentionedMentions } : {}),
          },
          ...dispatchFields,
          ...(queuedTurn.sourceProposedPlan
            ? { sourceProposedPlan: queuedTurn.sourceProposedPlan }
            : {}),
          createdAt,
        },
        queuedTurn.id,
      ),
    );
    return true;
  } catch {
    await turnAttachmentsPromise.then(
      (staged) => staged.cleanup(),
      () => undefined,
    );
    if (!ownsUnsettledComposerTurn(input.threadId, messageId)) {
      clearPendingTurnDispatch(input.threadId);
    }
    return false;
  }
}

async function persistQueuedTurnThreadSettings(input: {
  api: NonNullable<ReturnType<typeof readNativeApi>>;
  thread: NonNullable<ReturnType<typeof getThreadFromState>>;
  queuedTurn: QueuedComposerTurn;
  createdAt: string;
}): Promise<void> {
  await persistModelSelectionBeforeRuntimeMode({
    currentModelSelection: input.thread.modelSelection,
    nextModelSelection: input.queuedTurn.modelSelection,
    currentRuntimeMode: input.thread.runtimeMode,
    nextRuntimeMode: input.queuedTurn.runtimeMode,
    persistModelSelection: (modelSelection) =>
      input.api.orchestration.dispatchCommand({
        type: "thread.meta.update",
        commandId: newCommandId(),
        threadId: input.thread.id,
        modelSelection,
      }),
    persistRuntimeMode: (runtimeMode) =>
      input.api.orchestration.dispatchCommand({
        type: "thread.runtime-mode.set",
        commandId: newCommandId(),
        threadId: input.thread.id,
        runtimeMode,
        createdAt: input.createdAt,
      }),
  });

  if (input.queuedTurn.interactionMode !== input.thread.interactionMode) {
    await input.api.orchestration.dispatchCommand({
      type: "thread.interaction-mode.set",
      commandId: newCommandId(),
      threadId: input.thread.id,
      interactionMode: input.queuedTurn.interactionMode,
      createdAt: input.createdAt,
    });
  }
}
