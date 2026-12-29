import { type MessageId, type ThreadId, type TurnId } from "@synara/contracts";
import { type LegendListRef } from "@legendapp/list/react";
import {
  memo,
  useEffect,
  useMemo,
  useCallback,
  useContext,
  useState,
  useSyncExternalStore,
  type ComponentProps,
  type CSSProperties,
  type MouseEventHandler,
  type PointerEventHandler,
  type ReactNode,
  type RefObject,
  type TouchEventHandler,
  type WheelEventHandler,
} from "react";
import { type MessageTrailAudioSource, type TimestampFormat } from "../../appSettings";
import { type TurnDiffSummary, type WorktreeSetupSnapshot } from "../../types";
import { cn } from "~/lib/utils";
import { getAudioLevelSubscriber, isAudioLevelAvailable } from "~/lib/audioLevel";
import { DISCLOSURE_CONTENT_MOTION_CLASS } from "~/lib/disclosureMotion";
import { type ExpandedImagePreview } from "./ExpandedImagePreview";
import { ChatEmptyStateHero } from "./ChatEmptyStateHero";
import { ScrollToBottomButton } from "./ScrollToBottomButton";
import { MessagesTimeline, type MessagesTimelineController } from "./MessagesTimeline";
import {
  WarmMessagesTimelinePool,
  type WarmMessagesTimelineProps,
} from "./WarmMessagesTimelinePool";
import { composerOverlayAffordanceBottomPx } from "./composerOverlay";
import { MessageTrail } from "./MessageTrail";
import { HubConversationScrollButton } from "../hub/HubConversationScrollButton";
import { HubTranscriptContext } from "../hub/HubConversationSurface";
import { HubThreadFloatingRow } from "../hub/HubThreadFloatingRow";
import { useHubThreadTranscript } from "../hub/HubThreadTranscriptContext";
import { createActiveTrailStore, deriveMessageTrailItems } from "./messageTrail.logic";
import { createThreadFindHighlightStore, type ThreadFindHighlightStore } from "./threadFind.logic";
import { AgentActivityDetailView } from "./AgentActivityDetailView";
import type { AgentActivityDetail } from "./agentActivity.logic";
import { ThreadErrorBanner } from "./ThreadErrorBanner";
import { SubagentRunningChip } from "./SubagentRunningChip";
import { SubagentThreadIntro } from "./SubagentThreadIntro";
import {
  createSubagentRunVisibilityStore,
  SubagentRunContext,
  type SubagentRunContextValue,
} from "./subagentRunContext";
import {
  CHAT_COLUMN_FRAME_CLASS_NAME,
  CHAT_COLUMN_GUTTER_CLASS_NAME,
} from "./composerPickerStyles";
import { ImportedHistoryButton, useImportedHistory } from "~/projectImport/ImportedHistoryButton";

interface ChatTranscriptPaneProps {
  activeThreadId: string;
  activeTurnId?: TurnId | null;
  activeTurnInProgress: boolean;
  liveSubagentRunEntryIds?: ReadonlySet<string>;
  subagentRun?: Omit<SubagentRunContextValue, "visibility"> | null;
  runningSubagentRun?: { entryId: string; runningCount: number } | null;
  subagentThread?: ComponentProps<typeof MessagesTimeline>["subagentThread"];
  collapseFinishedTurns?: boolean;
  activeTurnStartedAt: string | null;
  agentActivityDetail?: AgentActivityDetail | null;
  contentInsetRightPx?: ComponentProps<typeof MessagesTimeline>["contentInsetRightPx"];
  contentInsetBottomPx?: ComponentProps<typeof MessagesTimeline>["contentInsetBottomPx"];
  contentInsetBottomClearancePx?: ComponentProps<
    typeof MessagesTimeline
  >["contentInsetBottomClearancePx"];
  chatFontSizePx: number;
  emptyStateContent?: ReactNode;
  emptyStateProjectName: string | undefined;
  expandedWorkGroups?: Record<string, boolean>;
  hasMessages: boolean;
  hasOlderMessages?: boolean;
  onLoadOlderMessages?: () => void;
  isRevertingCheckpoint: boolean;
  isTemporaryThread?: boolean;
  /** A new chat the server has not created yet. The server refuses history requests for it. */
  isLocalDraft?: boolean;
  isProjectImport?: boolean;
  isWorking: boolean;
  workingLabel?: ComponentProps<typeof MessagesTimeline>["workingLabel"];
  followLiveOutput: boolean;
  animateTailAnchorSlide?: ComponentProps<typeof MessagesTimeline>["animateTailAnchorSlide"];
  listRef: RefObject<LegendListRef | null>;
  timelineControllerRef?: RefObject<MessagesTimelineController | null>;
  pinnedMessageIds?: ReadonlySet<MessageId>;
  canPinMessage?: (messageId: MessageId) => boolean;
  onTogglePinMessage?: (messageId: MessageId) => void;
  onForkFromMessage?: (messageId: MessageId) => void;
  goalAchievements?: ComponentProps<typeof MessagesTimeline>["goalAchievements"];
  enteringUserMessageIds?: ComponentProps<typeof MessagesTimeline>["enteringUserMessageIds"];
  tailAnchorMessageId?: ComponentProps<typeof MessagesTimeline>["tailAnchorMessageId"];
  tailAnchorScrollInFlightRef?: ComponentProps<
    typeof MessagesTimeline
  >["tailAnchorScrollInFlightRef"];
  crossTaskOrigin?: ComponentProps<typeof MessagesTimeline>["crossTaskOrigin"];
  forkSource?: ComponentProps<typeof MessagesTimeline>["forkSource"];
  markdownCwd: string | undefined;
  onExpandTimelineImage: (preview: ExpandedImagePreview) => void;
  onMessagesClickCapture: MouseEventHandler<HTMLDivElement>;
  onMessagesMouseUp: MouseEventHandler<HTMLDivElement>;
  onMessagesPointerCancel: PointerEventHandler<HTMLDivElement>;
  onMessagesPointerDown: PointerEventHandler<HTMLDivElement>;
  onMessagesPointerUp: PointerEventHandler<HTMLDivElement>;
  onMessagesScroll: ComponentProps<typeof MessagesTimeline>["onMessagesScroll"];
  onMessagesTouchEnd: TouchEventHandler<HTMLDivElement>;
  onMessagesTouchMove: TouchEventHandler<HTMLDivElement>;
  onMessagesTouchStart: TouchEventHandler<HTMLDivElement>;
  onMessagesWheel: WheelEventHandler<HTMLDivElement>;
  onEmbeddedScrollIntent?: ((upward: boolean) => void) | undefined;
  onSendVisualChoice?: ComponentProps<typeof MessagesTimeline>["onSendVisualChoice"];
  onIsAtEndChange: (isAtEnd: boolean) => void;
  onNavigate?: () => void;
  onCloseAgentActivityDetail?: () => void;
  onOpenAgentActivity?: ComponentProps<typeof MessagesTimeline>["onOpenAgentActivity"];
  onOpenTurnDiff: (turnId: TurnId, filePath?: string) => void;
  onOpenThread: (threadId: ThreadId) => void;
  onOpenAutomation?: ComponentProps<typeof MessagesTimeline>["onOpenAutomation"];
  computerControlEnabled?: ComponentProps<typeof MessagesTimeline>["computerControlEnabled"];
  onEnableComputerControl?: ComponentProps<typeof MessagesTimeline>["onEnableComputerControl"];
  onRevertUserMessage: (messageId: MessageId) => void;
  onUndoTurnFiles?: ComponentProps<typeof MessagesTimeline>["onUndoTurnFiles"];
  onRespondToAsyncUserInput?: ComponentProps<typeof MessagesTimeline>["onRespondToAsyncUserInput"];
  onEditUserMessage?: (messageId: MessageId, text: string) => boolean | Promise<boolean>;
  editableUserMessageId?: MessageId | null;
  onScrollToBottom: () => void;
  onToggleWorkGroup?: (groupId: string) => void;
  resolvedTheme: "light" | "dark";
  revertTurnCountByUserMessageId: Map<MessageId, number>;
  scrollButtonVisible: boolean;
  terminalWorkspaceTerminalTabActive: boolean;
  timelineEntries: ComponentProps<typeof MessagesTimeline>["timelineEntries"];
  messageChangeSignal?: ComponentProps<typeof MessagesTimeline>["messageChangeSignal"];
  hubWorkItemsByMessageId?: ComponentProps<typeof MessagesTimeline>["hubWorkItemsByMessageId"];
  timestampFormat: TimestampFormat;
  messageTrailAudioSource?: MessageTrailAudioSource;
  /** Core Audio UID of the microphone the trail listens to; "" follows the Mac default. */
  messageTrailMicrophoneId?: string;
  turnDiffSummaryByAssistantMessageId: Map<MessageId, TurnDiffSummary>;
  turnTimingByTurnId?: ComponentProps<typeof MessagesTimeline>["turnTimingByTurnId"];
  conversationOnly?: boolean;
  threadError?: string | null;
  recoverableTurnId?: ComponentProps<typeof MessagesTimeline>["recoverableTurnId"];
  turnRecoveryDisabled?: boolean;
  onContinueFailedTurn?: ComponentProps<typeof MessagesTimeline>["onContinueFailedTurn"];
  onChangeRecoveryModel?: () => void;
  unblockingThread?: boolean;
  onDismissThreadError?: () => void;
  onUnblockThread?: () => void;
  workspaceRoot: string | undefined;
  keybindings?: ComponentProps<typeof MessagesTimeline>["keybindings"];
  availableEditors?: ComponentProps<typeof MessagesTimeline>["availableEditors"];
  worktreeSetup: WorktreeSetupSnapshot | null;
  worktreeSetupPendingAction?: ComponentProps<
    typeof MessagesTimeline
  >["worktreeSetupPendingAction"];
  onResolveWorktreeSetup?: ComponentProps<typeof MessagesTimeline>["onResolveWorktreeSetup"];
  findHighlightStore?: ThreadFindHighlightStore | null;
  isPaneVisible?: boolean | undefined;
  maxWarmTimelineSlots?: number | undefined;
}

export const ChatTranscriptPane = memo(function ChatTranscriptPane({
  activeThreadId,
  activeTurnId,
  activeTurnInProgress,
  liveSubagentRunEntryIds,
  subagentRun,
  runningSubagentRun,
  subagentThread,
  collapseFinishedTurns,
  activeTurnStartedAt,
  agentActivityDetail,
  contentInsetRightPx,
  contentInsetBottomPx,
  contentInsetBottomClearancePx,
  chatFontSizePx,
  emptyStateContent,
  emptyStateProjectName,
  expandedWorkGroups,
  hasMessages,
  hasOlderMessages,
  onLoadOlderMessages,
  isRevertingCheckpoint,
  isTemporaryThread,
  isLocalDraft,
  isProjectImport,
  isWorking,
  workingLabel,
  followLiveOutput,
  animateTailAnchorSlide,
  listRef,
  timelineControllerRef,
  pinnedMessageIds,
  canPinMessage,
  onTogglePinMessage,
  onForkFromMessage,
  goalAchievements,
  enteringUserMessageIds,
  tailAnchorMessageId,
  tailAnchorScrollInFlightRef,
  crossTaskOrigin,
  forkSource,
  markdownCwd,
  onExpandTimelineImage,
  onMessagesClickCapture,
  onMessagesMouseUp,
  onMessagesPointerCancel,
  onMessagesPointerDown,
  onMessagesPointerUp,
  onMessagesScroll,
  onMessagesTouchEnd,
  onMessagesTouchMove,
  onMessagesTouchStart,
  onMessagesWheel,
  onEmbeddedScrollIntent,
  onSendVisualChoice,
  onIsAtEndChange,
  onNavigate,
  onCloseAgentActivityDetail,
  onOpenAgentActivity,
  onOpenTurnDiff,
  onOpenThread,
  onOpenAutomation,
  computerControlEnabled,
  onEnableComputerControl,
  onRevertUserMessage,
  onUndoTurnFiles,
  onEditUserMessage,
  onRespondToAsyncUserInput,
  editableUserMessageId,
  onScrollToBottom,
  onToggleWorkGroup,
  resolvedTheme,
  revertTurnCountByUserMessageId,
  scrollButtonVisible,
  terminalWorkspaceTerminalTabActive,
  timelineEntries,
  messageChangeSignal,
  hubWorkItemsByMessageId,
  timestampFormat,
  messageTrailAudioSource,
  messageTrailMicrophoneId,
  turnDiffSummaryByAssistantMessageId,
  turnTimingByTurnId,
  conversationOnly,
  threadError,
  recoverableTurnId,
  turnRecoveryDisabled,
  onContinueFailedTurn,
  onChangeRecoveryModel,
  unblockingThread,
  onDismissThreadError,
  onUnblockThread,
  workspaceRoot,
  keybindings,
  availableEditors,
  worktreeSetup,
  worktreeSetupPendingAction,
  onResolveWorktreeSetup,
  findHighlightStore: findHighlightStoreProp,
  isPaneVisible: isPaneVisibleProp,
  maxWarmTimelineSlots,
}: ChatTranscriptPaneProps) {
  const scrollButtonFrameStyle: CSSProperties | undefined =
    contentInsetRightPx || contentInsetBottomPx
      ? {
          ...(contentInsetRightPx ? { paddingRight: contentInsetRightPx } : {}),
          ...(contentInsetBottomPx
            ? { bottom: composerOverlayAffordanceBottomPx(contentInsetBottomPx) }
            : {}),
        }
      : undefined;

  const hubTranscript = useContext(HubTranscriptContext);
  const hubThread = useHubThreadTranscript(activeThreadId);
  const [activeTrailStore] = useState(() => createActiveTrailStore());
  const [fallbackFindHighlightStore] = useState(() => createThreadFindHighlightStore());
  const findHighlightStore = findHighlightStoreProp ?? fallbackFindHighlightStore;
  const findHighlight = useSyncExternalStore(
    findHighlightStore.subscribe,
    findHighlightStore.get,
    findHighlightStore.get,
  );
  useEffect(() => {
    activeTrailStore.set(null);
  }, [activeThreadId, activeTrailStore]);
  const importedHistory = useImportedHistory(
    activeThreadId,
    isProjectImport === true && !isTemporaryThread && !isLocalDraft,
  );
  const olderTimelineEntries = useMemo(
    () =>
      importedHistory.messages.map((message) => ({
        id: message.messageId,
        kind: "message" as const,
        createdAt: message.createdAt,
        message: {
          id: message.messageId,
          role: message.role,
          text: message.text,
          createdAt: message.createdAt,
          updatedAt: message.updatedAt,
          turnId: null,
          streaming: false,
          source: "native" as const,
        },
      })),
    [importedHistory.messages],
  );
  const visibleTimelineEntries = useMemo(
    () =>
      olderTimelineEntries.length ? [...olderTimelineEntries, ...timelineEntries] : timelineEntries,
    [olderTimelineEntries, timelineEntries],
  );
  const olderMessageIds = useMemo(
    () => new Set(importedHistory.messages.map((message) => message.messageId)),
    [importedHistory.messages],
  );
  const canActOnMessage = useCallback(
    (messageId: MessageId) =>
      !olderMessageIds.has(messageId) && (canPinMessage?.(messageId) ?? true),
    [olderMessageIds, canPinMessage],
  );
  const trailItems = useMemo(
    () => deriveMessageTrailItems(visibleTimelineEntries),
    [visibleTimelineEntries],
  );
  const handleTrailSelect = useCallback(
    (messageId: MessageId) => {
      timelineControllerRef?.current?.scrollToMessage(messageId);
    },
    [timelineControllerRef],
  );

  const agentDetailOpen = Boolean(agentActivityDetail && onCloseAgentActivityDetail);

  const [subagentRunVisibility] = useState(() => createSubagentRunVisibilityStore());
  const subagentRunContextValue = useMemo<SubagentRunContextValue | null>(
    () => (subagentRun ? { ...subagentRun, visibility: subagentRunVisibility } : null),
    [subagentRun, subagentRunVisibility],
  );
  const subagentCardPlacements = useSyncExternalStore(
    subagentRunVisibility.subscribe,
    subagentRunVisibility.get,
    subagentRunVisibility.get,
  );
  const runningCardPlacement = runningSubagentRun
    ? (subagentCardPlacements.get(runningSubagentRun.entryId) ?? null)
    : null;
  const subagentChipVisible =
    runningSubagentRun !== null &&
    runningSubagentRun !== undefined &&
    runningCardPlacement !== "visible" &&
    !agentActivityDetail;
  const subagentChipEntryId = runningSubagentRun?.entryId ?? null;
  const handleSubagentChipClick = useCallback(() => {
    if (subagentChipEntryId) {
      timelineControllerRef?.current?.scrollToWorkEntry(subagentChipEntryId);
    }
  }, [subagentChipEntryId, timelineControllerRef]);

  const timelineProps: WarmMessagesTimelineProps = {
    heightCacheScope: activeThreadId,
    subagentThread: subagentThread ?? null,
    historyHeader:
      importedHistory.nextCursor || importedHistory.error || importedHistory.loading ? (
        <ImportedHistoryButton history={importedHistory} />
      ) : subagentThread ? (
        <SubagentThreadIntro subagent={subagentThread} onOpenThread={onOpenThread} />
      ) : undefined,
    hasMessages,
    ...(hasOlderMessages !== undefined ? { hasOlderMessages } : {}),
    ...(onLoadOlderMessages ? { onLoadOlderMessages } : {}),
    isWorking,
    ...(workingLabel ? { workingLabel } : {}),
    worktreeSetup,
    worktreeSetupPendingAction: worktreeSetupPendingAction ?? null,
    ...(onResolveWorktreeSetup ? { onResolveWorktreeSetup } : {}),
    activeTurnId: activeTurnId ?? null,
    activeTurnInProgress,
    ...(liveSubagentRunEntryIds ? { liveSubagentRunEntryIds } : {}),
    collapseFinishedTurns: collapseFinishedTurns !== false,
    activeTurnStartedAt,
    ...(pinnedMessageIds ? { pinnedMessageIds } : {}),
    canPinMessage: canActOnMessage,
    ...(onTogglePinMessage ? { onTogglePinMessage } : {}),
    ...(onForkFromMessage ? { onForkFromMessage } : {}),
    ...(goalAchievements ? { goalAchievements } : {}),
    ...(enteringUserMessageIds ? { enteringUserMessageIds } : {}),
    tailAnchorMessageId: tailAnchorMessageId ?? null,
    ...(tailAnchorScrollInFlightRef ? { tailAnchorScrollInFlightRef } : {}),
    ...(crossTaskOrigin ? { crossTaskOrigin } : {}),
    ...(forkSource ? { forkSource } : {}),
    isTemporaryThread: isTemporaryThread ?? false,
    timelineEntries: visibleTimelineEntries,
    ...(recoverableTurnId !== undefined ? { recoverableTurnId } : {}),
    ...(turnRecoveryDisabled !== undefined ? { turnRecoveryDisabled } : {}),
    ...(onContinueFailedTurn ? { onContinueFailedTurn } : {}),
    ...(onChangeRecoveryModel ? { onChangeRecoveryModel } : {}),
    hubWorkItemsByMessageId,
    messageChangeSignal: messageChangeSignal ?? timelineEntries,
    turnDiffSummaryByAssistantMessageId,
    turnTimingByTurnId,
    conversationOnly: conversationOnly === true,
    hubVariant: hubTranscript?.variant ?? null,
    hubThread,
    onOpenTurnDiff,
    onOpenThread,
    ...(onOpenAutomation ? { onOpenAutomation } : {}),
    ...(computerControlEnabled !== undefined ? { computerControlEnabled } : {}),
    ...(onEnableComputerControl ? { onEnableComputerControl } : {}),
    revertTurnCountByUserMessageId,
    onRevertUserMessage,
    ...(onUndoTurnFiles ? { onUndoTurnFiles } : {}),
    ...(onEditUserMessage ? { onEditUserMessage } : {}),
    ...(onRespondToAsyncUserInput ? { onRespondToAsyncUserInput } : {}),
    editableUserMessageId: editableUserMessageId ?? null,
    isRevertingCheckpoint,
    onImageExpand: onExpandTimelineImage,
    followLiveOutput,
    ...(animateTailAnchorSlide !== undefined ? { animateTailAnchorSlide } : {}),
    onIsAtEndChange,
    ...(onNavigate ? { onNavigate } : {}),
    onTrailHighlightsChange: activeTrailStore.set,
    onMessagesScroll,
    onMessagesClickCapture,
    onMessagesMouseUp,
    onMessagesWheel,
    onEmbeddedScrollIntent,
    onSendVisualChoice,
    threadId: activeThreadId,
    onMessagesPointerDown,
    onMessagesPointerUp,
    onMessagesPointerCancel,
    onMessagesTouchStart,
    onMessagesTouchMove,
    onMessagesTouchEnd,
    markdownCwd,
    resolvedTheme,
    chatFontSizePx,
    timestampFormat,
    workspaceRoot,
    ...(keybindings ? { keybindings } : {}),
    ...(availableEditors ? { availableEditors } : {}),
    contentInsetRightPx,
    contentInsetBottomPx,
    contentInsetBottomClearancePx,
    ...(onOpenAgentActivity ? { onOpenAgentActivity } : {}),
    findHighlight,
    emptyStateContent:
      emptyStateContent === undefined ? (
        <ChatEmptyStateHero projectName={emptyStateProjectName} />
      ) : (
        emptyStateContent
      ),
    ...(expandedWorkGroups ? { expandedWorkGroups } : {}),
    ...(onToggleWorkGroup ? { onToggleWorkGroup } : {}),
  };

  return (
    <div
      data-chat-transcript-pane="true"
      data-hub-color={hubTranscript?.colorKey}
      inert={terminalWorkspaceTerminalTabActive}
      className={cn(
        "flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden",
        terminalWorkspaceTerminalTabActive ? "pointer-events-none invisible" : "",
      )}
    >
      {!agentActivityDetail &&
      threadError &&
      !visibleTimelineEntries.some(
        (entry) => entry.kind === "work" && entry.entry.turnFailure?.cause === threadError,
      ) ? (
        <div className="flex shrink-0 justify-center px-3 pt-2">
          <ThreadErrorBanner
            error={threadError}
            unblocking={unblockingThread === true}
            {...(onDismissThreadError ? { onDismiss: onDismissThreadError } : {})}
            {...(onUnblockThread ? { onUnblock: onUnblockThread } : {})}
          />
        </div>
      ) : null}

      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
        {/* The timeline stays mounted so Back keeps rows and scroll; `contents` gives the wrapper no box, so layout is unchanged. */}
        <div
          className={cn("contents", agentDetailOpen && "pointer-events-none invisible")}
          aria-hidden={agentDetailOpen || undefined}
          inert={agentDetailOpen}
        >
          <SubagentRunContext.Provider value={subagentRunContextValue}>
            <WarmMessagesTimelinePool
              activeThreadId={activeThreadId}
              canRetainActive={hasMessages || visibleTimelineEntries.length > 0}
              isPaneVisible={isPaneVisibleProp}
              maxSlots={maxWarmTimelineSlots}
              timelineProps={timelineProps}
              listRef={listRef}
              controllerRef={timelineControllerRef}
            />
          </SubagentRunContext.Provider>
        </div>
        {agentActivityDetail && onCloseAgentActivityDetail ? (
          <div className="absolute inset-0">
            <AgentActivityDetailView
              detail={agentActivityDetail}
              chatFontSizePx={chatFontSizePx}
              contentInsetRightPx={contentInsetRightPx}
              markdownCwd={markdownCwd}
              onBack={onCloseAgentActivityDetail}
              onImageExpand={onExpandTimelineImage}
              timestampFormat={timestampFormat}
            />
          </div>
        ) : null}

        {agentActivityDetail ? null : hubThread ? (
          <HubThreadFloatingRow
            visible={scrollButtonVisible}
            onScrollToBottom={onScrollToBottom}
            frameStyle={scrollButtonFrameStyle}
          />
        ) : hubTranscript ? (
          <HubConversationScrollButton
            visible={scrollButtonVisible}
            onClick={onScrollToBottom}
            frameStyle={scrollButtonFrameStyle}
          />
        ) : (
          <ScrollToBottomButton
            visible={scrollButtonVisible}
            onClick={onScrollToBottom}
            frameStyle={scrollButtonFrameStyle}
          />
        )}

        {runningSubagentRun ? (
          <div
            className={cn(
              "pointer-events-none absolute inset-x-0 bottom-6 z-30 py-1",
              DISCLOSURE_CONTENT_MOTION_CLASS,
              subagentChipVisible ? "translate-y-0 opacity-100" : "translate-y-1 opacity-0",
            )}
            style={scrollButtonFrameStyle}
          >
            <div
              className={cn(CHAT_COLUMN_FRAME_CLASS_NAME, CHAT_COLUMN_GUTTER_CLASS_NAME, "flex")}
            >
              <SubagentRunningChip
                runningCount={runningSubagentRun.runningCount}
                direction={runningCardPlacement === "below" ? "below" : "above"}
                visible={subagentChipVisible}
                onClick={handleSubagentChipClick}
              />
            </div>
          </div>
        ) : null}

        {!agentActivityDetail ? (
          <MessageTrail
            items={trailItems}
            contentInsetRightPx={contentInsetRightPx}
            activeStore={activeTrailStore}
            onSelect={handleTrailSelect}
            subscribeAudioLevel={
              messageTrailAudioSource &&
              messageTrailAudioSource !== "off" &&
              isAudioLevelAvailable()
                ? getAudioLevelSubscriber(messageTrailAudioSource, messageTrailMicrophoneId)
                : undefined
            }
          />
        ) : null}
      </div>
    </div>
  );
});
