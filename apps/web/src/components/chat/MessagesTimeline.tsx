import {
  MATE_DELEGATION_MESSAGE_PREFIX,
  type EditorId,
  type HubWorkItem,
  type MessageId,
  type ProviderMentionReference,
  type ResolvedKeybindingsConfig,
  ThreadId,
  type ThreadGoalAchievement,
  type TurnId,
} from "@synara/contracts";
import { pluralize } from "~/i18n/pluralize";
import { LegendList, type LegendListRef } from "@legendapp/list/react";
import {
  Suspense,
  lazy,
  memo,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ComponentProps,
  type Dispatch,
  type KeyboardEvent,
  type RefObject,
  type ReactNode,
  type ReactElement,
  type SetStateAction,
} from "react";
import {
  deriveTimelineEntries,
  formatClockDuration,
  formatClockElapsed,
  type WorkLogEntry,
} from "../../session-logic";
import type { WorkLogUserInputExchangeItem } from "../../workLog";
import {
  type TurnDiffSummary,
  type WorktreeSetupResolutionAction,
  type WorktreeSetupSnapshot,
  type WorktreeSetupStep,
} from "../../types";
import { HubWorkItemRows } from "./group/HubWorkItemRows";
import { HubAssistantMarkdown } from "./project/HubAssistantMarkdown";
import { hasHubCardFence } from "./project/hubCards.logic";
import { HubAnsweredQuestions } from "../hub/HubConversationAnswers";
import { HubThreadLink } from "../hub/HubConversationLinks";
import { HubConversationStartActions } from "../hub/HubConversationStart";
import { HubConversationDateDivider } from "../hub/HubConversationDateDivider";
import { HubConversationMessageBar } from "../hub/HubConversationMessageBar";
import {
  describeHubRows,
  HUB_TRANSCRIPT_ROW_DEFAULT,
  type HubRowLayout,
  hubTranscriptLineHeightPx,
  hubTranscriptTextStyle,
} from "../hub/HubConversationRows.logic";
import {
  type HubTranscriptVariant,
  HubTranscriptVariantContext,
} from "../hub/HubConversationSurface";
import {
  type HubThreadCoordinatorMessage,
  HubThreadCoordinatorRow,
} from "../hub/HubThreadCoordinatorRow";
import type { HubThreadCoordinatorGroup } from "../hub/HubThreadTranscript.logic";
import type { HubThreadTranscript } from "../hub/HubThreadTranscriptContext";
import { AsyncUserInputCard } from "./AsyncUserInputCard";
import ChatMarkdown from "../ChatMarkdown";
import {
  SubagentBriefCard,
  SubagentDeliveredNote,
  type SubagentThreadPresentation,
} from "./SubagentThreadIntro";
import { isWaitingOnUserWorkingLabel, type WorkingLabel } from "../ChatView.logic";
import { InlineLinkChip } from "../InlineLinkChip";
import {
  ActivityLoadingIcon,
  BotIcon,
  ChangesIcon,
  CircleAlertIcon,
  CircleCheckIcon,
  ClockIcon,
  GitForkIcon,
  GoalIcon,
  MessageDeliveryCheckIcon,
  type LucideIcon,
  PencilIcon,
  PinIcon,
  SteerIcon,
  Undo2Icon,
  WorktreeIcon,
} from "~/lib/icons";
import { pinActionLabel } from "~/lib/pin";
import { syncAnimationsToTimelineOrigin } from "~/lib/animationTimelineSync";
import { useStableCallback } from "~/hooks/useStableCallback";
import { useExecutionImageSource } from "~/hooks/useExecutionImageSource";
import { mapsEqual, setsEqual, useStableValue } from "~/hooks/useStableValue";
import { MCP_CONNECTORS_ON, SWARMS_ON } from "~/betaFeatures";
import { McpConnectorProposalCard } from "../settings/McpConnectorProposalCard";
import { SwarmCard } from "./SwarmCard";
import { Button } from "../ui/button";
import { LiveStatusSpinner } from "../ui/spinner";
import { composerOverlayScrollFadeVars } from "./composerOverlay";
import { CrossTaskOriginLabel, type CrossTaskOrigin } from "./CrossTaskOriginLabel";
import { ForkSourceDivider, type ForkSourceReference } from "./ForkSourceDivider";
import { ProviderHandoffDivider } from "./ProviderHandoffDivider";
import { UsageLimitPauseDivider } from "./UsageLimitPauseDivider";
import { ClaudeLoginExpiredDivider } from "./ClaudeLoginExpiredDivider";
import { ThreadErrorBanner } from "./ThreadErrorBanner";
import { SynaraThreadCreationCard } from "./SynaraThreadCreationCard";
import { CanvasTurnCard } from "../canvas/CanvasTurnCard";
import { WorkerMonitorNoticePill } from "./WorkerMonitorNoticePill";
import { hubWorkBriefFromPrompt } from "~/mates/mateThread.logic";
import { mateByThreadId } from "~/mates/matesState.logic";
import { useMatesStore } from "~/mates/matesStore";

const LazyMatesNoticeRow = lazy(() =>
  import("../mates/MatesNoticeRow").then((mod) => ({ default: mod.MatesNoticeRow })),
);
const LazyMatesMessageFromRow = lazy(() =>
  import("../mates/MatesNoticeRow").then((mod) => ({ default: mod.MatesMessageFromRow })),
);
const LazyMatesHubBriefRow = lazy(() =>
  import("../mates/MatesNoticeRow").then((mod) => ({ default: mod.MatesHubBriefRow })),
);
import { buildExpandedImagePreview, ExpandedImagePreview } from "./ExpandedImagePreview";
import { ProposedPlanCard } from "./ProposedPlanCard";
import { InlineVisual } from "./InlineVisual";
import { InlineVisualActionsContext, InlineVisualEmbedContext } from "./inlineVisualEmbedContext";
import { DiffStatLabel } from "./DiffStatLabel";
import { ReviewChangesButton } from "./ReviewChangesButton";
import { FileEntryIcon } from "./FileEntryIcon";
import { InlineMentionChip } from "./InlineMentionChip";
import { InlineSkillChip } from "./InlineSkillChip";
import { InlineSlashCommandChip } from "./InlineSlashCommandChip";
import { InlineAgentChip } from "./InlineAgentChip";
import { EditedFileRow } from "./EditedFileRow";
import { MessageActionButton, MESSAGE_ACTION_ICON_CLASS_NAME } from "./MessageActionButton";
import { MessageCopyButton } from "./MessageCopyButton";
import { AssistantSelectionsSummaryChip } from "./AssistantSelectionsSummaryChip";
import { FileAttachmentChip } from "./FileAttachmentChip";
import { FileCommentsSummaryChip } from "./FileCommentsSummaryChip";
import { BrowserAnnotationStrip } from "./BrowserAnnotationStrip";
import { UserMessagePastedTextCard } from "./PastedTextChip";
import { UserMessagePullRequestContextCard } from "./PullRequestContextCard";
import {
  EditedFileRowContent,
  renderWorkEntryIcon,
  TimelineWorkEntryRow,
} from "./TimelineWorkEntryRow";
import {
  hasLeadingUserMedia,
  resolveUserTurnMarker,
  type UserTurnMarkerKind,
} from "./userTurnMarker";
import {
  canSubmitUserMessageEdit,
  type CollapsedTurnItem,
  type CollapsedTurnLine,
  collapsedTurnLines,
  collectAbsoluteFilePathsFromWorkEntries,
  collectInlineVisualEmbedOwners,
  collectInlineVisuals,
  foldedTurnItems,
  formatTurnHeaderLabel,
  hasGenericFileChangeEntry,
  inlineWorkLines,
  isPinnedSubagentRunEntry,
  isWorkRowYieldedToLiveToolCall,
  type MessagesTimelineRow,
  type MessagesTimelineRowsInput,
  resolveAssistantMessageCopyState,
  resolveAssistantMessageDisplayText,
  resolveLiveTailClaim,
  resolveThreadFindJumpTarget,
  resolveWorkEntryJumpTarget,
  standaloneWorkGroupListEntries,
  standaloneWorkLines,
  synaraThreadCreationsOf,
  turnHeaderShowsWithoutWork,
  type TurnTiming,
  withoutLiveToolCallRun,
  type WorkLine,
} from "./MessagesTimeline.logic";
import { useTimelineRows } from "./useTimelineRows";
import {
  createTimelineEnterAnimationController,
  createTimelineVolatileStore,
  primeTimelineVolatileStore,
  useTimelineVolatileSelector,
  type TimelineEnterAnimationController,
  type TimelineVolatileStore,
} from "./timelineVolatileStore";
import { rewriteThreadIdsAsMarkdownLinks } from "./project/projectPanel.logic";
import { LiveToolCallLine, ToolCallGroupSummaryRow } from "./ToolCallGroupSummaryRow";
import { TurnHeaderLine } from "./TurnHeaderLine";
import { readLegendListState } from "./transcriptScroll";
import { TranscriptReadingContext } from "./transcriptReadingContext";
import { getScrollContainer, useTailAnchorScroll } from "./useTailAnchorScroll";
import { useTimelineRowOverlapGuard } from "./useTimelineRowOverlapGuard";
import { useTimelineRowHeightHints } from "./useTimelineRowHeightHints";
import {
  deriveDisplayedUserMessageState,
  type ParsedTerminalContextEntry,
} from "~/lib/terminalContext";
import { cn } from "~/lib/utils";
import { MUTED_LABEL_TEXT_CLASS_NAME, MUTED_LABEL_TEXT_COLOR } from "~/surfaceStyles";
import {
  DEFAULT_CHAT_FONT_SIZE_PX,
  normalizeChatFontSizePx,
  type TimestampFormat,
} from "../../appSettings";
import {
  CHAT_COLUMN_FRAME_CLASS_NAME,
  CHAT_COLUMN_GUTTER_CLASS_NAME,
  ENVIRONMENT_CONTENT_INSET_MOTION_CLASS,
} from "./composerPickerStyles";
import { formatDayAwareTimestamp } from "../../timestampFormat";
import { resolveUserMessageMarkdownText } from "./userMessageTerminalContexts";
import { splitPromptIntoDisplaySegments } from "~/composer-editor-mentions";
import {
  getChatMessageFooterTextStyle,
  getChatTranscriptTextStyle,
  getChatTranscriptUserMessageLineHeightPx,
  getChatTranscriptUserMessageTextStyle,
  USER_MESSAGE_BUBBLE_BACKGROUND_CLASS_NAME,
  USER_MESSAGE_BUBBLE_RADIUS_CLASS_NAME,
  USER_MESSAGE_BUBBLE_SHELL_CHROME_CLASS_NAME,
  USER_INPUT_EXCHANGE_BUBBLE_CLASS_NAME,
  userMessageBubbleBorderClassName,
  WORK_ROW_DISCLOSED_CLASS_NAME,
  WORK_ROW_STACK_CLASS_NAME,
} from "./chatTypography";
import { DisclosureChevron } from "../ui/DisclosureChevron";
import { DisclosureRegion } from "../ui/DisclosureRegion";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../ui/collapsible";
import {
  DISCLOSURE_CLEANUP_BUFFER_MS,
  DISCLOSURE_TRANSITION_MS,
  disclosureContentClassName,
} from "~/lib/disclosureMotion";
import { getAppTypographyScale } from "../../lib/appTypography";
import { UserMessageCollapsibleText } from "./UserMessageCollapsibleText";
import {
  resolveActiveTrailSnapshot,
  type ActiveTrailSnapshot,
  type MessageTrailAnchor,
} from "./messageTrail.logic";
import {
  applyActiveChatFindMatch,
  collectCaseInsensitiveSubstringRanges,
  splitTextWithFindMatches,
  threadFindMarkdownProps,
  type ThreadFindHighlight,
  type ThreadFindMatch,
} from "./threadFind.logic";
import { useTranslation } from "~/i18n";

const EMPTY_EDITOR_KEYBINDINGS: ResolvedKeybindingsConfig = [];
const EMPTY_AVAILABLE_EDITORS: ReadonlyArray<EditorId> = [];
const MAX_VISIBLE_CHANGED_FILES = 3;
const BOTTOM_CONTENT_INSET_PX = 64;
const HUB_THREAD_FLOATING_ROW_INSET_PX = 43;
const MESSAGE_HOVER_REVEAL_CLASS_NAME =
  "opacity-0 transition-opacity pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto group-focus-within:opacity-100 group-focus-within:pointer-events-auto focus-visible:opacity-100 focus-visible:pointer-events-auto";
const JUMP_HIGHLIGHT_DURATION_MS = 1200;
const FIND_FINE_SCROLL_RETRY_TIMEOUT_MS = 900;
const FIND_FINE_SCROLL_MAX_RETRY_FRAMES = 90;
const MESSAGE_SEND_ENTER_ANIMATION_MS = 180;
const MESSAGE_SEND_ENTER_CLEANUP_BUFFER_MS = 60;
const TRAIL_VIEWABILITY_CONFIG = { itemVisiblePercentThreshold: 0 } as const;
const MAINTAIN_VISIBLE_CONTENT_SIZE_ONLY = { data: false, size: true } as const;
const TIMELINE_DRAW_DISTANCE_PX = 750;
const LOAD_OLDER_MESSAGES_SCROLL_THRESHOLD_PX = 1200;
const SCROLLBAR_HIDE_DELAY_MS = 900;
const EMPTY_GOAL_ACHIEVEMENTS: readonly ThreadGoalAchievement[] = [];
const EMPTY_GOAL_ACHIEVEMENTS_BY_TURN_ID = new Map<TurnId, ThreadGoalAchievement>();
const EMPTY_MESSAGE_ID_SET: ReadonlySet<MessageId> = new Set();

// LegendList access goes through module-level helpers: an inline `ref.current` on `listRef ?? fallbackListRef` makes React Compiler bail out.
function scrollLegendListToEnd(listRef: RefObject<LegendListRef | null>): void {
  void listRef.current?.scrollToEnd?.({ animated: false });
}

function scrollLegendListToIndex(
  listRef: RefObject<LegendListRef | null>,
  params: Parameters<LegendListRef["scrollToIndex"]>[0],
): Promise<void> | undefined {
  return listRef.current?.scrollToIndex(params);
}

function readLegendListScrollContainer(
  listRef: RefObject<LegendListRef | null>,
): HTMLElement | null {
  return getScrollContainer(listRef);
}

function extractTimelineRowKey(row: MessagesTimelineRow): string {
  return row.id;
}

interface TimelineRowRenderer {
  set: (renderRow: (row: MessagesTimelineRow) => ReactElement) => void;
  render: (info: { item: MessagesTimelineRow }) => ReactElement;
}

function createTimelineRowRenderer(
  initial: (row: MessagesTimelineRow) => ReactElement,
): TimelineRowRenderer {
  let current = initial;
  return {
    set: (renderRow) => {
      current = renderRow;
    },
    render: ({ item }) => current(item),
  };
}

function primeTimelineRowRenderer(
  renderer: TimelineRowRenderer,
  renderRow: (row: MessagesTimelineRow) => ReactElement,
): void {
  renderer.set(renderRow);
}

export interface MessagesTimelineController {
  scrollToMessage: (
    messageId: MessageId,
    options?: { segmentIndex?: number; fineScrollFind?: boolean },
  ) => void;
  setActiveFindMatch: (match: ThreadFindMatch | null) => void;
  scrollToWorkEntry: (entryId: string) => void;
}

const USER_TURN_MARKER_PRESENTATION: Record<
  UserTurnMarkerKind,
  { readonly Icon: LucideIcon; readonly label: string }
> = {
  automation: { Icon: ClockIcon, label: "Sent via Automation" },
  agent: { Icon: BotIcon, label: "Sent by agent" },
  steer: { Icon: SteerIcon, label: "Steering conversation" },
};

function UserDispatchModeChip({
  dispatchMode,
  dispatchOrigin,
  hasLeadingMedia,
}: {
  dispatchMode: TimelineMessage["dispatchMode"];
  dispatchOrigin: TimelineMessage["dispatchOrigin"];
  hasLeadingMedia: boolean;
}) {
  const markerKind = resolveUserTurnMarker({ dispatchMode, dispatchOrigin });
  if (!markerKind) {
    return null;
  }

  const { Icon, label } = USER_TURN_MARKER_PRESENTATION[markerKind];
  return (
    <div
      className={cn(
        "inline-flex items-center gap-1.5 self-end px-0 text-ui-sm font-normal tracking-[0.01em] text-[var(--color-text-foreground-tertiary)]",
        hasLeadingMedia ? "mb-3" : "mb-1.5",
      )}
    >
      <Icon className="size-3 shrink-0 text-[var(--color-text-foreground-tertiary)]" />
      <span>{label}</span>
    </div>
  );
}

function cssAttributeSelectorValue(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function getMonotonicTimeMs(): number {
  return typeof performance === "undefined" ? Date.now() : performance.now();
}

function WorktreeSetupStepGlyph({ status }: { status: WorktreeSetupStep["status"] }) {
  if (status === "done") {
    return <CircleCheckIcon className="size-2.5 text-[var(--color-text-foreground)]" />;
  }
  if (status === "active") {
    return <LiveStatusSpinner className="size-2.5 text-[var(--color-text-foreground)]" />;
  }
  if (status === "error") {
    return <CircleAlertIcon className="size-2.5 text-destructive" />;
  }
  // Lucide circles render at ~83% of their box, so an 8px ring matches the
  // visible diameter of the size-2.5 spinner/check glyphs.
  return <span className="block size-2 rounded-full border border-[color:var(--color-border)]" />;
}

function WorktreeSetupCard({
  steps,
  pendingAction,
  onResolve,
}: {
  steps: ReadonlyArray<WorktreeSetupStep>;
  pendingAction?: WorktreeSetupResolutionAction | null | undefined;
  onResolve?: ((action: WorktreeSetupResolutionAction) => void) | undefined;
}) {
  const { t } = useTranslation();

  const canResolve =
    onResolve !== undefined &&
    steps.every((step) => step.status !== "error") &&
    !steps.some((step) => step.id === "start-session" && step.status !== "pending");
  return (
    <div className="w-fit max-w-full rounded-xl border border-[color:var(--color-border-light)] bg-[var(--color-background-elevated-primary)] px-3.5 py-3 font-system-ui shadow-xs">
      <div className="flex items-center gap-2">
        <WorktreeIcon className="size-3.5 shrink-0 text-[var(--color-text-foreground-tertiary)]" />
        <span
          ref={syncAnimationsToTimelineOrigin}
          className="shimmer text-ui-lg font-medium text-muted-foreground"
        >
          {t("git:timeline_preparingWorktree")}
        </span>
      </div>
      <ol className="mt-2 flex flex-col">
        {steps.map((step, index) => {
          const isLast = index === steps.length - 1;
          return (
            <li key={step.id} className="relative flex items-center gap-2.5 py-[3px]">
              {isLast ? null : (
                <span
                  aria-hidden="true"
                  className={cn(
                    "absolute left-[6.5px] top-1/2 h-full w-px",
                    step.status === "done"
                      ? "bg-[var(--color-text-foreground)]"
                      : "bg-[color:var(--color-border)]",
                  )}
                />
              )}
              <span className="relative z-10 flex size-3.5 shrink-0 items-center justify-center rounded-full bg-[var(--color-background-elevated-primary)]">
                <WorktreeSetupStepGlyph status={step.status} />
              </span>
              <span
                className={cn(
                  "text-ui-lg leading-5",
                  step.status === "active" || step.status === "done"
                    ? "text-[var(--color-text-foreground)]"
                    : step.status === "error"
                      ? "text-destructive"
                      : "text-[var(--color-text-foreground-tertiary)] opacity-70",
                )}
              >
                {step.label}
                {step.status === "error" ? t("chat:timeline_failed") : ""}
              </span>
            </li>
          );
        })}
      </ol>
      {canResolve ? (
        <div className="mt-2.5 flex items-center gap-1.5">
          <Button
            size="xs"
            variant="outline"
            disabled={pendingAction != null}
            onClick={() => onResolve("work-locally")}
          >
            {pendingAction === "work-locally" ? t("chat:switchingToLocal") : t("chat:workLocally")}
          </Button>
          <Button
            size="xs"
            variant="ghost"
            disabled={pendingAction != null}
            onClick={() => onResolve("cancel")}
          >
            {pendingAction === "cancel" ? t("chat:cancelling") : t("common:form_cancel")}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

interface MessagesTimelineProps {
  hasMessages: boolean;
  hasOlderMessages?: boolean;
  onLoadOlderMessages?: () => void;
  heightCacheScope?: string;
  isWorking: boolean;
  workingLabel?: WorkingLabel | undefined;
  activeTurnInProgress: boolean;
  liveSubagentRunEntryIds?: ReadonlySet<string>;
  collapseFinishedTurns?: boolean;
  activeTurnStartedAt: string | null;
  worktreeSetup?: WorktreeSetupSnapshot | null;
  worktreeSetupPendingAction?: WorktreeSetupResolutionAction | null;
  onResolveWorktreeSetup?: (action: WorktreeSetupResolutionAction) => void;
  followLiveOutput?: boolean;
  animateTailAnchorSlide?: boolean;
  emptyStateContent?: ReactNode;
  historyHeader?: ReactElement | undefined;
  listRef?: RefObject<LegendListRef | null>;
  controllerRef?: RefObject<MessagesTimelineController | null>;
  pinnedMessageIds?: ReadonlySet<MessageId>;
  canPinMessage?: (messageId: MessageId) => boolean;
  onTogglePinMessage?: (messageId: MessageId) => void;
  onForkFromMessage?: (messageId: MessageId) => void;
  goalAchievements?: readonly ThreadGoalAchievement[];
  enteringUserMessageIds?: ReadonlySet<MessageId>;
  tailAnchorMessageId?: MessageId | null;
  tailAnchorScrollInFlightRef?: RefObject<boolean> | undefined;
  crossTaskOrigin?: CrossTaskOrigin | null;
  subagentThread?: SubagentThreadPresentation | null;
  forkSource?: ForkSourceReference | null;
  isTemporaryThread?: boolean;
  timelineEntries: ReturnType<typeof deriveTimelineEntries>;
  messageChangeSignal?: unknown;
  hubWorkItemsByMessageId?: ReadonlyMap<MessageId, readonly HubWorkItem[]> | undefined;
  turnDiffSummaryByAssistantMessageId: Map<MessageId, TurnDiffSummary>;
  turnTimingByTurnId?: ReadonlyMap<TurnId, TurnTiming> | undefined;
  conversationOnly?: boolean;
  hubVariant?: HubTranscriptVariant | null;
  hubThread?: HubThreadTranscript | null;
  recoverableTurnId?: TurnId | null;
  turnRecoveryDisabled?: boolean;
  onContinueFailedTurn?: (turnId: TurnId) => Promise<boolean>;
  onChangeRecoveryModel?: () => void;
  nowIso?: string;
  expandedWorkGroups?: Record<string, boolean>;
  onToggleWorkGroup?: (groupId: string) => void;
  onOpenAgentActivity?: (activityId: string) => void;
  onOpenTurnDiff: (turnId: TurnId, filePath?: string) => void;
  onOpenThread?: (threadId: ThreadId) => void;
  onOpenAutomation?: (automationId: string) => void;
  computerControlEnabled?: boolean;
  onEnableComputerControl?: () => void;
  revertTurnCountByUserMessageId: Map<MessageId, number>;
  onRevertUserMessage: (messageId: MessageId) => void;
  onUndoTurnFiles?: (turnCounts: readonly number[]) => void;
  onRespondToAsyncUserInput?: (messageId: MessageId, answers: readonly string[]) => Promise<void>;
  onEditUserMessage?: (messageId: MessageId, text: string) => boolean | Promise<boolean>;
  /** Do not re-derive this from rows: they are createdAt-sorted and include optimistic entries, so the target could be one the server rejects. */
  editableUserMessageId?: MessageId | null;
  activeTurnId?: TurnId | null;
  isRevertingCheckpoint: boolean;
  onImageExpand: (preview: ExpandedImagePreview) => void;
  onIsAtEndChange?: (isAtEnd: boolean) => void;
  onNavigate?: () => void;
  onTrailHighlightsChange?: (snapshot: ActiveTrailSnapshot) => void;
  onMessagesClickCapture?: ComponentProps<typeof LegendList>["onClickCapture"];
  onMessagesMouseUp?: ComponentProps<typeof LegendList>["onMouseUp"];
  onMessagesPointerCancel?: ComponentProps<typeof LegendList>["onPointerCancel"];
  onMessagesPointerDown?: ComponentProps<typeof LegendList>["onPointerDown"];
  onMessagesPointerUp?: ComponentProps<typeof LegendList>["onPointerUp"];
  onMessagesScroll?: ComponentProps<typeof LegendList>["onScroll"];
  onMessagesTouchEnd?: ComponentProps<typeof LegendList>["onTouchEnd"];
  onMessagesTouchMove?: ComponentProps<typeof LegendList>["onTouchMove"];
  onMessagesTouchStart?: ComponentProps<typeof LegendList>["onTouchStart"];
  onMessagesWheel?: ComponentProps<typeof LegendList>["onWheel"];
  onEmbeddedScrollIntent?: ((upward: boolean) => void) | undefined;
  onSendVisualChoice?: ((message: string) => void) | undefined;
  threadId?: string | null | undefined;
  markdownCwd: string | undefined;
  resolvedTheme: "light" | "dark";
  chatFontSizePx?: number;
  timestampFormat: TimestampFormat;
  workspaceRoot: string | undefined;
  keybindings?: ResolvedKeybindingsConfig;
  availableEditors?: ReadonlyArray<EditorId>;
  contentInsetRightPx?: number | undefined;
  /** Passed via `style`, not a class: LegendList reads style padding, so it counts the inset in its end-space math. */
  contentInsetBottomPx?: number | undefined;
  contentInsetBottomClearancePx?: number | undefined;
  findHighlight?: ThreadFindHighlight | null;
}

const EMPTY_HUB_ROW_LAYOUTS: ReadonlyMap<string, HubRowLayout> = new Map();

function isHubRowHidden(
  row: MessagesTimelineRow,
  conversationOnly: boolean,
  hubThread: HubThreadTranscript | null,
): boolean {
  if (row.kind === "message") {
    const group = hubThread?.coordinatorGroups.get(row.message.id);
    return group !== undefined && group.id !== row.message.id;
  }
  if (!conversationOnly) return false;
  if (row.kind === "working-header") return true;
  return (
    row.kind === "work" &&
    !row.groupedEntries.some(
      (entry) =>
        entry.turnFailure ||
        entry.providerHandoff ||
        entry.synaraThreadCreation ||
        entry.matesNotice ||
        entry.synaraWorkerNotice,
    )
  );
}

const EMPTY_LIVE_SUBAGENT_RUN_ENTRY_IDS: ReadonlySet<string> = new Set();

function resolveHeightCacheScopeKey(
  heightCacheScope: string | undefined,
  crossTaskOrigin: CrossTaskOrigin | null,
  subagentThread: MessagesTimelineProps["subagentThread"],
  hubThread: HubThreadTranscript | null,
  hubVariant: HubTranscriptVariant | null,
): string | undefined {
  if (!heightCacheScope) return undefined;
  return `${heightCacheScope}:${crossTaskOrigin ? "c" : ""}${subagentThread ? "s" : ""}${hubThread ? "h" : ""}${hubVariant ? `:${hubVariant}` : ""}`;
}

function resolveLegendListMaintainVisibleContentPosition(
  tailAnchorMessageId: MessageId | null,
  followLiveOutput: boolean,
) {
  if (tailAnchorMessageId !== null) return false;
  return followLiveOutput ? MAINTAIN_VISIBLE_CONTENT_SIZE_ONLY : true;
}

function resolveOptionalOrNull<T>(value: T | null | undefined): T | null {
  return value === undefined ? null : value;
}

function resolveOptionalOrDefault<T>(value: T | undefined, fallback: T): T {
  return value === undefined ? fallback : value;
}

function resolveTimelineLegendListProps(input: {
  readonly tailAnchorMessageId: MessageId | null;
  readonly hasInheritedTailAnchor: boolean;
  readonly readingTarget:
    | { readonly rowId: string; readonly viewOffset: number }
    | null
    | undefined;
  readonly readingIndex: number;
  readonly anchoredEndSpace:
    | { readonly anchorIndex: number; readonly anchorOffset: number }
    | undefined;
  readonly followLiveOutput: boolean;
  readonly tailAnchorSlideInFlight: boolean;
  readonly listScrollStyle: CSSProperties | undefined;
}) {
  const maintainScrollAtEnd = input.followLiveOutput && !input.tailAnchorSlideInFlight;
  return {
    ...(input.readingTarget && input.readingIndex >= 0
      ? {
          initialScrollIndex: {
            index: input.readingIndex,
            viewOffset: input.readingTarget.viewOffset,
          },
        }
      : { initialScrollAtEnd: input.tailAnchorMessageId === null || input.hasInheritedTailAnchor }),
    ...(input.anchoredEndSpace ? { anchoredEndSpace: input.anchoredEndSpace } : {}),
    maintainScrollAtEnd,
    maintainScrollAtEndThreshold: maintainScrollAtEnd ? Number.POSITIVE_INFINITY : 0.1,
    maintainVisibleContentPosition: resolveLegendListMaintainVisibleContentPosition(
      input.tailAnchorMessageId,
      input.followLiveOutput,
    ),
    ...(input.listScrollStyle ? { style: input.listScrollStyle } : {}),
  };
}

function TimelineUserMessageContent(props: {
  readonly row: AssistantMessageTimelineRow;
  readonly model: ReturnType<typeof deriveUserMessageRowModel>;
  readonly volatileStore: TimelineVolatileStore;
  readonly submittingEditedUserMessageId: MessageId | null;
  readonly userMessageTypographyStyle: CSSProperties;
  readonly userMessageBubbleBorderClass: string;
  readonly isHubTranscript: boolean;
  readonly normalizedChatFontSizePx: number;
  readonly resolvedTheme: "light" | "dark";
  readonly markdownCwd: string | undefined;
  readonly findHighlight: ThreadFindHighlight | null;
  readonly onCancelEdit: () => void;
  readonly onSubmitEdit: (messageId: MessageId, text: string, allowEmpty: boolean) => void;
  readonly onToggleExpanded: (messageId: MessageId) => void;
}) {
  const {
    row,
    model,
    volatileStore,
    submittingEditedUserMessageId,
    userMessageTypographyStyle,
    userMessageBubbleBorderClass,
    isHubTranscript,
    normalizedChatFontSizePx,
    resolvedTheme,
    markdownCwd,
    findHighlight,
    onCancelEdit,
    onSubmitEdit,
    onToggleExpanded,
  } = props;
  if (model.isEditingThisMessage) {
    return (
      <TimelineUserEditFormSlot
        key={row.message.id}
        volatileStore={volatileStore}
        initialValue={model.displayedUserMessage.copyText}
        isSubmitting={submittingEditedUserMessageId === row.message.id}
        allowEmpty={model.renderedBrowserAnnotations.length > 0}
        chatTypographyStyle={userMessageTypographyStyle}
        borderClassName={userMessageBubbleBorderClass}
        onCancel={onCancelEdit}
        onSubmit={(text) =>
          onSubmitEdit(row.message.id, text, model.renderedBrowserAnnotations.length > 0)
        }
      />
    );
  }
  if (!model.showUserText) return null;
  const bubbleText =
    model.hubBrief && !model.userMessageExpanded ? model.hubBrief : model.userMessageText;
  return (
    <UserMessageCollapsibleText
      bubble={{
        className: cn(
          "w-max max-w-full min-w-0 self-end",
          isHubTranscript
            ? "chat-user-message-bubble hub-user-bubble"
            : [
                USER_MESSAGE_BUBBLE_BACKGROUND_CLASS_NAME,
                userMessageBubbleBorderClass,
                USER_MESSAGE_BUBBLE_SHELL_CHROME_CLASS_NAME,
              ],
        ),
        findDocumentId: row.message.id,
      }}
      text={bubbleText}
      hasDetails={model.hubBrief !== null}
      expanded={model.userMessageExpanded}
      lineHeightPx={
        isHubTranscript
          ? hubTranscriptLineHeightPx(normalizedChatFontSizePx)
          : getChatTranscriptUserMessageLineHeightPx(normalizedChatFontSizePx)
      }
      {...(isHubTranscript
        ? { toggleClassName: "hub-user-bubble__toggle" }
        : { toggleStyle: { fontSize: `${normalizedChatFontSizePx}px` } })}
      onToggle={() => onToggleExpanded(row.message.id)}
    >
      <UserMessageBody
        text={bubbleText}
        mentionReferences={row.message.mentions ?? []}
        terminalContexts={model.terminalContexts}
        chatTypographyStyle={userMessageTypographyStyle}
        resolvedTheme={resolvedTheme}
        markdownCwd={markdownCwd}
        {...threadFindMarkdownProps(findHighlight, row.message.id)}
      />
    </UserMessageCollapsibleText>
  );
}

function TimelineEmptyState(props: {
  readonly historyHeader: ReactNode;
  readonly emptyStateContent: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex h-full flex-col">
      {props.historyHeader}
      <div className="flex flex-1 items-center justify-center">
        {props.emptyStateContent ?? (
          <p className="text-ui leading-snug text-[var(--color-text-foreground-tertiary)]">
            {t("chat:timeline_sendMessageToStart")}
          </p>
        )}
      </div>
    </div>
  );
}

function deriveUserMessageRowModel(input: {
  readonly row: AssistantMessageTimelineRow;
  readonly crossTaskOrigin: CrossTaskOrigin | null;
  readonly firstUserMessageId: MessageId | null;
  readonly matesSourceMate: ReturnType<typeof mateByThreadId>;
  readonly expandedUserMessagesById: Record<string, boolean>;
  readonly editingUserMessageId: MessageId | null;
  readonly hasEditUserMessage: boolean;
}) {
  const {
    row,
    crossTaskOrigin,
    firstUserMessageId,
    matesSourceMate,
    expandedUserMessagesById,
    editingUserMessageId,
    hasEditUserMessage,
  } = input;
  const { userImages, assistantSelections, userFiles } = partitionUserMessageAttachments(
    row.message.attachments,
  );
  const displayedUserMessage = deriveDisplayedUserMessageState(row.message.text, {
    hideImageOnlyBootstrapPrompt:
      userImages.length > 0 || userFiles.length > 0 || assistantSelections.length > 0,
    messageId: row.message.id,
  });
  const renderedAssistantSelections =
    assistantSelections.length > 0
      ? assistantSelections
      : displayedUserMessage.assistantSelections.map((selection, index) => ({
          type: "assistant-selection" as const,
          id: `fallback-selection-${row.message.id}-${index}`,
          assistantMessageId: selection.assistantMessageId,
          text: selection.text,
        }));
  const terminalContexts = displayedUserMessage.contexts;
  const renderedBrowserAnnotations = displayedUserMessage.browserAnnotations;
  const userMessageText = displayedUserMessage.visibleText;
  const showUserText = userMessageText.trim().length > 0 || terminalContexts.length > 0;
  const showCrossTaskOrigin = crossTaskOrigin !== null && row.message.id === firstUserMessageId;
  return {
    userImages,
    userFiles,
    displayedUserMessage,
    renderedAssistantSelections,
    terminalContexts,
    renderedBrowserAnnotations,
    userMessageText,
    userMessageExpanded: expandedUserMessagesById[row.message.id] ?? false,
    showUserText,
    isEditingThisMessage: editingUserMessageId === row.message.id,
    canShowEditUserMessage:
      hasEditUserMessage &&
      (displayedUserMessage.copyText.trim().length > 0 || renderedBrowserAnnotations.length > 0),
    hasLeadingMedia: hasLeadingUserMedia({
      imageCount: userImages.length,
      fileCount: userFiles.length,
      assistantSelectionCount: renderedAssistantSelections.length,
      browserAnnotationCount: renderedBrowserAnnotations.length,
      fileCommentCount: displayedUserMessage.fileComments.length,
      pastedTextCount: displayedUserMessage.pastedTexts.length,
      pullRequestContextCount: displayedUserMessage.pullRequestContexts.length,
    }),
    showCrossTaskOrigin,
    hubBrief:
      showCrossTaskOrigin && (matesSourceMate || crossTaskOrigin.coordinatorGroupName)
        ? hubWorkBriefFromPrompt(row.message.text)
        : null,
  };
}

function resolveAssistantMessageFlags(input: {
  readonly row: AssistantMessageTimelineRow;
  readonly pinnedMessageIds: ReadonlySet<MessageId> | undefined;
  readonly canPinMessage: ((messageId: MessageId) => boolean) | undefined;
  readonly hasTogglePinMessage: boolean;
  readonly hasForkFromMessage: boolean;
}) {
  const { row, pinnedMessageIds, canPinMessage, hasTogglePinMessage, hasForkFromMessage } = input;
  const assistantCopyState = resolveAssistantMessageCopyState({
    text: row.assistantReplyCopyText ?? row.message.text ?? null,
    showCopyButton: row.showAssistantCopyButton,
    streaming: row.assistantCopyStreaming,
  });
  const messagePinned = pinnedMessageIds?.has(row.message.id) ?? false;
  const messageCanPin = canPinMessage?.(row.message.id) ?? true;
  return {
    assistantCopyState,
    messagePinned,
    showPinToggle:
      messageCanPin && hasTogglePinMessage && (assistantCopyState.visible || messagePinned),
    showForkAction: messageCanPin && hasForkFromMessage && assistantCopyState.visible,
  };
}

function resolveRenderedAssistantMarkdownText(
  messageText: string | null,
  conversationOnly: boolean,
  synaraThreadCreationRecaps: ReturnType<typeof synaraThreadCreationsOf>,
): string | null {
  if (messageText === null || !conversationOnly) return messageText;
  return rewriteThreadIdsAsMarkdownLinks(
    messageText,
    synaraThreadCreationRecaps.flatMap((creation) =>
      creation.threads.map((thread) => ({
        id: thread.threadId,
        title: thread.title,
      })),
    ),
  );
}

function TimelineAssistantPrimaryContent(props: {
  readonly row: AssistantMessageTimelineRow;
  readonly renderedMarkdownText: string | null;
  readonly showHubCards: boolean;
  readonly resolveInlineVisualEmbed: (messageId: MessageId) => (visualId: string) => ReactNode;
  readonly markdownCwd: string | undefined;
  readonly threadId: string | null | undefined;
  readonly chatTypographyStyle: CSSProperties;
  readonly onImageExpand: MessagesTimelineProps["onImageExpand"];
  readonly knownAbsoluteFilePaths: readonly string[] | undefined;
  readonly onOpenThread: ((threadId: ThreadId) => void) | undefined;
  readonly findHighlight: ThreadFindHighlight | null;
  readonly onRespondToAsyncUserInput: MessagesTimelineProps["onRespondToAsyncUserInput"];
}) {
  const {
    row,
    renderedMarkdownText,
    showHubCards,
    resolveInlineVisualEmbed,
    markdownCwd,
    threadId,
    chatTypographyStyle,
    onImageExpand,
    knownAbsoluteFilePaths,
    onOpenThread,
    findHighlight,
    onRespondToAsyncUserInput,
  } = props;
  if (row.message.asyncUserInput) {
    return (
      <AsyncUserInputCard
        key={row.message.id}
        messageId={row.message.id}
        input={row.message.asyncUserInput}
        onRespond={onRespondToAsyncUserInput}
      />
    );
  }
  if (renderedMarkdownText === null) return null;
  return (
    <div data-assistant-message-id={row.message.id} data-chat-find-document-id={row.message.id}>
      <InlineVisualEmbedContext.Provider value={resolveInlineVisualEmbed(row.message.id)}>
        <HubAssistantMarkdown
          sourceMessageId={row.message.id}
          enabled={showHubCards}
          text={renderedMarkdownText}
          cwd={markdownCwd}
          threadId={threadId}
          messageId={row.message.id}
          imageAttachments={row.message.attachments}
          previewVideoLinks
          directionMode="auto-blocks"
          isStreaming={Boolean(row.message.streaming)}
          shareParse
          style={chatTypographyStyle}
          onImageExpand={onImageExpand}
          knownAbsoluteFilePaths={knownAbsoluteFilePaths}
          {...(onOpenThread ? { onOpenThread } : {})}
          {...threadFindMarkdownProps(findHighlight, row.message.id)}
        />
      </InlineVisualEmbedContext.Provider>
    </div>
  );
}

function resolveTimelineRowPaddingClass(
  row: MessagesTimelineRow,
  yieldedToLiveToolCall: boolean,
  isLiveTailAssistant: boolean,
): string | null {
  if (row.kind === "working") return "pb-1";
  if (row.kind === "message" && row.message.role === "user") return "pb-1";
  if (yieldedToLiveToolCall) return null;
  if (isLiveTailAssistant) return "pb-3";
  if (row.kind === "work" || row.kind === "message-segment") return "pb-3.5";
  if (
    row.kind === "working-header" ||
    (row.kind === "message" && row.message.role === "assistant") ||
    row.kind === "inline-visual"
  ) {
    return "pb-2";
  }
  return "pb-4";
}

function resolveTimelineRowMessageData(row: MessagesTimelineRow): {
  readonly messageId: MessageId | undefined;
  readonly messageRole: TimelineMessage["role"] | undefined;
  readonly userMessageId: MessageId | null;
  readonly isAssistantMessage: boolean;
} {
  if (row.kind === "message-segment") {
    return {
      messageId: row.message.id,
      messageRole: row.message.role,
      userMessageId: null,
      isAssistantMessage: false,
    };
  }
  if (row.kind === "message") {
    return {
      messageId: row.message.id,
      messageRole: row.message.role,
      userMessageId: row.message.role === "user" ? row.message.id : null,
      isAssistantMessage: row.message.role === "assistant",
    };
  }
  return {
    messageId: undefined,
    messageRole: undefined,
    userMessageId: null,
    isAssistantMessage: false,
  };
}

function isTimelineRowHighlighted(
  row: MessagesTimelineRow,
  highlightedMessageId: MessageId | null,
): boolean {
  return (
    (row.kind === "message" || row.kind === "message-segment") &&
    row.message.id === highlightedMessageId
  );
}

function resolveCheckpointTurnCounts(turnSummary: TurnDiffSummary): readonly number[] {
  if (turnSummary.checkpointTurnCounts !== undefined) return turnSummary.checkpointTurnCounts;
  return turnSummary.checkpointTurnCount === undefined ? [] : [turnSummary.checkpointTurnCount];
}

function canUndoTurnSummaryFiles(
  turnSummary: TurnDiffSummary,
  checkpointTurnCounts: readonly number[],
  onUndoTurnFiles: ((turnCounts: readonly number[]) => void) | undefined,
): boolean {
  return (
    turnSummary.status !== "missing" &&
    turnSummary.status !== "error" &&
    turnSummary.checkpointRef !== undefined &&
    !turnSummary.checkpointRef.startsWith("provider-diff:") &&
    checkpointTurnCounts.length > 0 &&
    onUndoTurnFiles !== undefined
  );
}

function TimelineTurnFileChangesCard(props: {
  readonly turnSummary: TurnDiffSummary;
  readonly fileListExpanded: boolean;
  readonly fileListHasMounted: boolean;
  readonly workspaceRoot: string | undefined;
  readonly editorKeybindings: ResolvedKeybindingsConfig;
  readonly installedEditors: ReadonlyArray<EditorId>;
  readonly fontSize: CSSProperties["fontSize"];
  readonly onOpenTurnDiff: (turnId: TurnId, filePath?: string) => void;
  readonly onUndoTurnFiles: ((turnCounts: readonly number[]) => void) | undefined;
  readonly onToggleFileListExpanded: (turnId: TurnId) => void;
}) {
  const { t } = useTranslation();
  const {
    turnSummary,
    fileListExpanded,
    fileListHasMounted,
    workspaceRoot,
    editorKeybindings,
    installedEditors,
    fontSize,
    onOpenTurnDiff,
    onUndoTurnFiles,
    onToggleFileListExpanded,
  } = props;
  const checkpointFiles = turnSummary.files;
  if (checkpointFiles.length === 0) return null;
  const checkpointTurnCounts = resolveCheckpointTurnCounts(turnSummary);
  const canUndo = canUndoTurnSummaryFiles(turnSummary, checkpointTurnCounts, onUndoTurnFiles);
  const totalAdditions = checkpointFiles.reduce((sum, file) => sum + (file.additions ?? 0), 0);
  const totalDeletions = checkpointFiles.reduce((sum, file) => sum + (file.deletions ?? 0), 0);
  const editedFilesLabel = t("chat:edited2", {
    value0: checkpointFiles.length,
    value1: pluralize(checkpointFiles.length, "file"),
  });
  const firstCheckpointFiles = checkpointFiles.slice(0, MAX_VISIBLE_CHANGED_FILES);
  const overflowCheckpointFiles = checkpointFiles.slice(MAX_VISIBLE_CHANGED_FILES);
  const renderCheckpointFileRow = (file: (typeof checkpointFiles)[number]) => {
    const additions = file.additions ?? 0;
    const deletions = file.deletions ?? 0;
    const fileKind = file.kind ?? "modified";
    return (
      <EditedFileRow
        key={file.path}
        filePath={file.path}
        fileKind={fileKind}
        additions={additions}
        deletions={deletions}
        workspaceRoot={workspaceRoot}
        keybindings={editorKeybindings}
        availableEditors={installedEditors}
        fontSize={fontSize}
        onReview={() => onOpenTurnDiff(turnSummary.turnId, file.path)}
      />
    );
  };
  return (
    <div className="my-3 overflow-hidden rounded-xl border border-[color:var(--color-border-light)] dark:border-[color:color-mix(in_srgb,var(--color-border-light)_55%,transparent)]">
      <div className="flex items-center justify-between gap-3 border-b border-[color:var(--color-border-light)] px-2.5 py-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted">
            <ChangesIcon className="size-4 text-muted-foreground" />
          </span>
          <div className="min-w-0">
            <div className="truncate font-medium text-foreground" style={{ fontSize }}>
              {editedFilesLabel}
            </div>
            {totalAdditions + totalDeletions > 0 ? (
              <div className="font-system-ui tabular-nums" style={{ fontSize }}>
                <DiffStatLabel additions={totalAdditions} deletions={totalDeletions} />
              </div>
            ) : null}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          {canUndo && onUndoTurnFiles ? (
            <button
              type="button"
              className="flex items-center gap-1 text-foreground transition-colors hover:text-muted-foreground"
              style={{ fontSize }}
              onClick={() => onUndoTurnFiles(checkpointTurnCounts)}
            >
              {t("workspace:toast_undo")}
              <Undo2Icon className="size-3.5" />
            </button>
          ) : null}
          <ReviewChangesButton
            label={t("chat:viewChanges")}
            className="py-1"
            style={{ fontSize }}
            onClick={() => onOpenTurnDiff(turnSummary.turnId)}
          />
        </div>
      </div>
      {firstCheckpointFiles.map(renderCheckpointFileRow)}
      {overflowCheckpointFiles.length > 0 && fileListHasMounted ? (
        <DisclosureRegion open={fileListExpanded}>
          {overflowCheckpointFiles.map(renderCheckpointFileRow)}
        </DisclosureRegion>
      ) : null}
      {overflowCheckpointFiles.length > 0 ? (
        <button
          type="button"
          className="flex w-full items-center justify-start gap-1.5 bg-transparent px-2.5 py-1.5 font-system-ui font-normal text-foreground transition-colors hover:bg-[var(--color-background-button-secondary-hover)]"
          style={{ fontSize }}
          aria-expanded={fileListExpanded}
          onClick={() => onToggleFileListExpanded(turnSummary.turnId)}
        >
          <span>
            {fileListExpanded
              ? t("workspace:timeline_showLess")
              : t("chat:showMore2", {
                  value0: overflowCheckpointFiles.length,
                  value1: pluralize(overflowCheckpointFiles.length, "file"),
                })}
          </span>
          <DisclosureChevron direction="down" open={fileListExpanded} className="text-foreground" />
        </button>
      ) : null}
    </div>
  );
}

type TimelineUserImageAttachment = Extract<
  NonNullable<TimelineMessage["attachments"]>[number],
  { type: "image" }
>;
type TimelineUserFileAttachment = Extract<
  NonNullable<TimelineMessage["attachments"]>[number],
  { type: "file" }
>;
type TimelineUserSelectionAttachment = Extract<
  NonNullable<TimelineMessage["attachments"]>[number],
  { type: "assistant-selection" }
>;

function partitionUserMessageAttachments(attachments: TimelineMessage["attachments"]) {
  const userImages: TimelineUserImageAttachment[] = [];
  const assistantSelections: TimelineUserSelectionAttachment[] = [];
  const userFiles: TimelineUserFileAttachment[] = [];
  for (const attachment of attachments ?? []) {
    if (attachment.type === "image") userImages.push(attachment);
    else if (attachment.type === "assistant-selection") assistantSelections.push(attachment);
    else if (attachment.type === "file") userFiles.push(attachment);
  }
  return { userImages, assistantSelections, userFiles };
}

function TimelineUserAttachments(props: {
  readonly rowId: string;
  readonly renderedAssistantSelections: readonly TimelineUserSelectionAttachment[];
  readonly renderedBrowserAnnotations: ReturnType<
    typeof deriveDisplayedUserMessageState
  >["browserAnnotations"];
  readonly renderedFileComments: ReturnType<typeof deriveDisplayedUserMessageState>["fileComments"];
  readonly renderedPastedTexts: ReturnType<typeof deriveDisplayedUserMessageState>["pastedTexts"];
  readonly renderedPullRequestContexts: ReturnType<
    typeof deriveDisplayedUserMessageState
  >["pullRequestContexts"];
  readonly userFiles: readonly TimelineUserFileAttachment[];
  readonly userImages: TimelineUserImageAttachment[];
  readonly showUserText: boolean;
  readonly resolvedTheme: "light" | "dark";
  readonly onImageExpand: MessagesTimelineProps["onImageExpand"];
  readonly onUserImageLoad: (rowId: string) => void;
}) {
  const {
    rowId,
    renderedAssistantSelections,
    renderedBrowserAnnotations,
    renderedFileComments,
    renderedPastedTexts,
    renderedPullRequestContexts,
    userFiles,
    userImages,
    showUserText,
    resolvedTheme,
    onImageExpand,
    onUserImageLoad,
  } = props;
  return (
    <>
      {renderedAssistantSelections.length > 0 && (
        <div className="mb-1 flex max-w-[240px] flex-wrap justify-end gap-1.5 self-end">
          <AssistantSelectionsSummaryChip selections={renderedAssistantSelections} />
        </div>
      )}
      {renderedBrowserAnnotations.length > 0 && (
        <div className="mb-1 flex w-full max-w-[28rem] justify-end self-end">
          <BrowserAnnotationStrip
            annotations={renderedBrowserAnnotations}
            className="justify-end"
          />
        </div>
      )}
      {renderedFileComments.length > 0 && (
        <div className="mb-1 flex max-w-[240px] flex-wrap justify-end gap-1.5 self-end">
          <FileCommentsSummaryChip comments={renderedFileComments} />
        </div>
      )}
      {renderedPastedTexts.length > 0 && (
        <div className="mb-1 flex max-w-full flex-col items-end gap-1.5 self-end">
          {renderedPastedTexts.map((pasted) => (
            <UserMessagePastedTextCard
              key={pasted.index}
              text={pasted.text}
              metrics={{ lineCount: pasted.lineCount, charCount: pasted.charCount }}
            />
          ))}
        </div>
      )}
      {renderedPullRequestContexts.length > 0 && (
        <div className="mb-1 flex max-w-full flex-col items-end gap-1.5 self-end">
          {renderedPullRequestContexts.map((context) => (
            <UserMessagePullRequestContextCard
              key={context.index}
              scope={context.scope}
              itemKind={context.itemKind}
              title={context.title}
              subtitle={context.subtitle}
              text={context.text}
            />
          ))}
        </div>
      )}
      {userFiles.length > 0 && (
        <div className="mb-1 flex max-w-[280px] flex-wrap justify-end gap-1.5 self-end">
          {userFiles.map((file) => (
            <FileAttachmentChip key={file.id} file={file} />
          ))}
        </div>
      )}
      {userImages.length > 0 && (
        <div
          className={cn(
            "flex max-w-[240px] flex-wrap justify-end gap-2 self-end",
            showUserText && "mb-1",
          )}
        >
          {userImages.map((image) => (
            <UserImageAttachmentThumbnail
              key={image.id}
              image={image}
              userImages={userImages}
              onImageExpand={onImageExpand}
              onTimelineImageLoad={() => onUserImageLoad(rowId)}
              resolvedTheme={resolvedTheme}
            />
          ))}
        </div>
      )}
    </>
  );
}

function TimelineUserMessageFooter(props: {
  readonly messageId: MessageId;
  readonly createdAt: string;
  readonly copyText: string;
  readonly canShowEditUserMessage: boolean;
  readonly canRevertAgentWork: boolean;
  readonly timestampFormat: TimestampFormat;
  readonly formatLocale: string;
  readonly chatMessageFooterStyle: CSSProperties;
  readonly volatileStore: TimelineVolatileStore;
  readonly showAsHubBar?: boolean;
  readonly onStartEdit: (messageId: MessageId) => void;
  readonly onRevert: (messageId: MessageId) => void;
}) {
  const {
    messageId,
    createdAt,
    copyText,
    canShowEditUserMessage,
    canRevertAgentWork,
    timestampFormat,
    formatLocale,
    chatMessageFooterStyle,
    volatileStore,
    showAsHubBar,
    onStartEdit,
    onRevert,
  } = props;
  const actions = (
    <>
      {copyText && (
        <MessageCopyButton text={copyText} className={MESSAGE_HOVER_REVEAL_CLASS_NAME} />
      )}
      {canShowEditUserMessage && (
        <TimelineUserEditButton
          messageId={messageId}
          volatileStore={volatileStore}
          onStartEdit={onStartEdit}
        />
      )}
      {canRevertAgentWork ? (
        <TimelineUserRevertButton
          messageId={messageId}
          volatileStore={volatileStore}
          onRevert={onRevert}
        />
      ) : null}
    </>
  );
  if (showAsHubBar) {
    return (
      <HubConversationMessageBar createdAt={createdAt} timestampFormat={timestampFormat}>
        {actions}
      </HubConversationMessageBar>
    );
  }
  return (
    <div
      className="flex items-center justify-end gap-2 pr-0.5 font-system-ui font-normal text-[var(--color-text-foreground-tertiary)]"
      style={chatMessageFooterStyle}
    >
      <p className={cn("tabular-nums", MESSAGE_HOVER_REVEAL_CLASS_NAME)}>
        {formatDayAwareTimestamp(createdAt, timestampFormat, undefined, formatLocale)}
      </p>
      <div className="flex items-center gap-0.5">{actions}</div>
    </div>
  );
}

function TimelineAssistantMessageFooter(props: {
  readonly messageId: MessageId;
  readonly showCopy: boolean;
  readonly copyText: string;
  readonly showForkAction: boolean;
  readonly showPinToggle: boolean;
  readonly messagePinned: boolean;
  readonly responseActionClassName: string | undefined;
  readonly assistantMeta: string;
  readonly goalAchievement: ThreadGoalAchievement | null;
  readonly showDeliveredNote: boolean;
  readonly subagentThread: MessagesTimelineProps["subagentThread"];
  readonly chatMessageFooterStyle: CSSProperties;
  readonly hubBar: { readonly createdAt: string; readonly timestampFormat: TimestampFormat } | null;
  readonly onForkFromMessage: ((messageId: MessageId) => void) | undefined;
  readonly onTogglePinMessage: ((messageId: MessageId) => void) | undefined;
}) {
  const { t } = useTranslation();
  const {
    messageId,
    showCopy,
    copyText,
    showForkAction,
    showPinToggle,
    messagePinned,
    responseActionClassName,
    assistantMeta,
    goalAchievement,
    showDeliveredNote,
    subagentThread,
    chatMessageFooterStyle,
    hubBar,
    onForkFromMessage,
    onTogglePinMessage,
  } = props;
  const visible =
    showPinToggle ||
    showForkAction ||
    showCopy ||
    assistantMeta.length > 0 ||
    goalAchievement !== null ||
    showDeliveredNote;
  if (!visible) return null;
  const actions = (
    <>
      {showCopy ? (
        <MessageCopyButton
          text={copyText}
          {...(responseActionClassName ? { className: responseActionClassName } : {})}
        />
      ) : null}
      {showForkAction ? (
        <MessageActionButton
          label={t("chat:forkThreadFromThisTurn")}
          tooltip={t("chat:forkFromHere")}
          className={responseActionClassName}
          onClick={() => onForkFromMessage?.(messageId)}
        >
          <GitForkIcon className={MESSAGE_ACTION_ICON_CLASS_NAME} />
        </MessageActionButton>
      ) : null}
      {showPinToggle ? (
        <MessageActionButton
          label={pinActionLabel("message", messagePinned)}
          tooltip={
            messagePinned ? t("chat:timeline_unpinFromPanel") : t("chat:timeline_pinToPanel")
          }
          aria-pressed={messagePinned}
          className={messagePinned ? "text-foreground" : responseActionClassName}
          onClick={() => onTogglePinMessage?.(messageId)}
        >
          <PinIcon className={MESSAGE_ACTION_ICON_CLASS_NAME} />
        </MessageActionButton>
      ) : null}
    </>
  );
  const notes = (
    <>
      {goalAchievement !== null ? (
        <>
          {hubBar ? null : <div aria-hidden className="h-3 w-px shrink-0 bg-border" />}
          <p
            className="flex min-w-0 items-center gap-1.5 tabular-nums"
            title={goalAchievement.goal}
          >
            <GoalIcon className={MESSAGE_ACTION_ICON_CLASS_NAME} />
            <span className="truncate">
              {goalAchievement.elapsedMs !== null
                ? t("chat:goalAchievedIn", {
                    value0: formatClockDuration(goalAchievement.elapsedMs),
                  })
                : t("chat:goalAchieved")}
            </span>
          </p>
        </>
      ) : null}
      {showDeliveredNote && subagentThread ? (
        <SubagentDeliveredNote parentTitle={subagentThread.parentTitle} />
      ) : null}
    </>
  );
  if (hubBar) {
    return (
      <>
        <HubConversationMessageBar {...hubBar}>{actions}</HubConversationMessageBar>
        {goalAchievement !== null || showDeliveredNote ? (
          <div className="hub-message-note">{notes}</div>
        ) : null}
      </>
    );
  }
  return (
    <div
      className="mt-1.5 flex flex-wrap items-center gap-0.5 font-system-ui font-normal text-muted-foreground [&>button:first-child]:-ml-1.5 [&>p]:ml-1"
      style={chatMessageFooterStyle}
    >
      {actions}
      {assistantMeta.length > 0 ? (
        <p className={cn("tabular-nums", MUTED_LABEL_TEXT_CLASS_NAME)}>{assistantMeta}</p>
      ) : null}
      {notes}
    </div>
  );
}

type AssistantMessageTimelineRow = Extract<MessagesTimelineRow, { kind: "message" }>;

function deriveAssistantRowContext(input: {
  readonly row: AssistantMessageTimelineRow;
  readonly liveSubagentRunEntryIds: ReadonlySet<string>;
  readonly goalAchievementByTurnId: ReadonlyMap<TurnId, ThreadGoalAchievement>;
  readonly subagentDeliveredMessageIds: ReadonlySet<MessageId>;
  readonly timestampFormat: TimestampFormat;
  readonly formatLocale: string;
}) {
  const {
    row,
    liveSubagentRunEntryIds,
    goalAchievementByTurnId,
    subagentDeliveredMessageIds,
    timestampFormat,
    formatLocale,
  } = input;
  const rawLeadingWorkEntries = row.leadingWorkEntries ?? [];
  const rawInlineWorkEntries = row.inlineWorkEntries ?? [];
  const turnSummary = row.assistantTurnDiffSummary;
  const inlineEditedFilesFromTurnSummary =
    (hasGenericFileChangeEntry(rawLeadingWorkEntries) ||
      hasGenericFileChangeEntry(rawInlineWorkEntries)) &&
    (turnSummary?.files.length ?? 0) > 0
      ? turnSummary!.files
      : [];
  const isTerminalAssistantMessage = row.showAssistantCopyButton && !row.assistantTurnInProgress;
  const goalAchievement =
    isTerminalAssistantMessage && row.message.turnId
      ? (goalAchievementByTurnId.get(row.message.turnId) ?? null)
      : null;
  const showDeliveredNote =
    isTerminalAssistantMessage && subagentDeliveredMessageIds.has(row.message.id);
  const responseContinues = row.assistantResponseContinues === true;
  const assistantMeta =
    isTerminalAssistantMessage && !responseContinues
      ? formatDayAwareTimestamp(row.message.createdAt, timestampFormat, undefined, formatLocale)
      : "";
  const collapsedItems = row.collapsedTurnItems ?? [];
  const allTurnWorkEntries = [
    ...rawLeadingWorkEntries,
    ...rawInlineWorkEntries,
    ...collapsedItems.flatMap((item) => (item.kind === "work" ? [item.entry] : [])),
  ];
  const synaraThreadCreationRecaps = synaraThreadCreationsOf(allTurnWorkEntries);
  const canvasTurnRecaps = [
    ...new Map(
      allTurnWorkEntries.flatMap((entry) =>
        entry.canvasTurn ? [[entry.canvasTurn.workId, entry.canvasTurn] as const] : [],
      ),
    ).values(),
  ];
  const pinnedSubagentEntries = collapsedItems.flatMap((item) =>
    item.kind === "work" && isPinnedSubagentRunEntry(item.entry, liveSubagentRunEntryIds)
      ? [item.entry]
      : [],
  );
  const collapsedComputerActionEntries = [
    ...new Map(
      collapsedItems.flatMap((item) =>
        item.kind === "work" &&
        (item.entry.computerSetupRequired || item.entry.computerControlDenied)
          ? [[item.entry.computerSetupRequired ? "setup" : "denied", item.entry] as const]
          : [],
      ),
    ).values(),
  ];
  return {
    rawLeadingWorkEntries,
    rawInlineWorkEntries,
    turnSummary,
    fileDiffStatByPath: fileDiffStatByPathForTurnSummary(turnSummary),
    inlineEditedFilesFromTurnSummary,
    goalAchievement,
    showDeliveredNote,
    responseContinues,
    assistantMeta,
    knownAbsoluteFilePaths: knownAbsoluteFilePathsForRow(row),
    synaraThreadCreationRecaps,
    canvasTurnRecaps,
    pinnedSubagentEntries,
    collapsedComputerActionEntries,
    hasCollapsedWork: foldedTurnItems(row.collapsedTurnItems, liveSubagentRunEntryIds).length > 0,
  };
}

function TimelineAssistantSupplementalBlocks(props: {
  readonly row: AssistantMessageTimelineRow;
  readonly conversationOnly: boolean;
  readonly turnSummary: TurnDiffSummary | undefined;
  readonly inlineEditedFilesFromTurnSummary: ReadonlyArray<TurnDiffSummary["files"][number]>;
  readonly collapsedComputerActionEntries: readonly WorkLogEntry[];
  readonly synaraThreadCreationRecaps: ReturnType<typeof synaraThreadCreationsOf>;
  readonly renderSynaraThreadCreation: (
    creation: ReturnType<typeof synaraThreadCreationsOf>[number],
  ) => ReactNode;
  readonly canvasTurnRecaps: ReadonlyArray<NonNullable<WorkLogEntry["canvasTurn"]>>;
  readonly pinnedSubagentEntries: readonly WorkLogEntry[];
  readonly chatMetaFontSizePx: number;
  readonly normalizedChatFontSizePx: number;
  readonly markdownCwd: string | undefined;
  readonly threadId: string | null | undefined;
  readonly onImageExpand: MessagesTimelineProps["onImageExpand"];
  readonly timestampFormat: TimestampFormat;
  readonly computerControlEnabled: boolean | undefined;
  readonly onEnableComputerControl: (() => void) | undefined;
  readonly onOpenTurnDiff: (turnId: TurnId, filePath?: string) => void;
  readonly fileChangesCard: ReactNode;
}) {
  const {
    row,
    conversationOnly,
    turnSummary,
    inlineEditedFilesFromTurnSummary,
    collapsedComputerActionEntries,
    synaraThreadCreationRecaps,
    renderSynaraThreadCreation,
    canvasTurnRecaps,
    pinnedSubagentEntries,
    chatMetaFontSizePx,
    normalizedChatFontSizePx,
    markdownCwd,
    threadId,
    onImageExpand,
    timestampFormat,
    computerControlEnabled,
    onEnableComputerControl,
    onOpenTurnDiff,
    fileChangesCard,
  } = props;
  return (
    <>
      {!conversationOnly && inlineEditedFilesFromTurnSummary.length > 0 && turnSummary && (
        <div className="mt-2.5 space-y-0.5">
          {inlineEditedFilesFromTurnSummary.map((file) => (
            <button
              key={`inline-summary-edit:${row.message.id}:${file.path}`}
              type="button"
              className="group/file-row flex w-full max-w-full items-center gap-2 px-0 py-1.5 text-left transition-colors duration-150 focus-visible:outline-none"
              title={file.path}
              onClick={() => onOpenTurnDiff(turnSummary.turnId, file.path)}
            >
              <EditedFileRowContent
                filePath={file.path}
                additions={file.additions}
                deletions={file.deletions}
                fontSizePx={normalizedChatFontSizePx}
                compact={false}
              />
            </button>
          ))}
        </div>
      )}
      {collapsedComputerActionEntries.map((workEntry) => (
        <div key={`computer-action:${row.message.id}:${workEntry.id}`} className="mt-2">
          <TimelineWorkEntryRow
            workEntry={workEntry}
            chatMetaFontSizePx={chatMetaFontSizePx}
            textFontSizePx={normalizedChatFontSizePx}
            density="compact"
            markdownCwd={markdownCwd}
            threadId={threadId}
            onImageExpand={onImageExpand}
            timestampFormat={timestampFormat}
            {...(computerControlEnabled !== undefined ? { computerControlEnabled } : {})}
            {...(onEnableComputerControl ? { onEnableComputerControl } : {})}
          />
        </div>
      ))}
      {synaraThreadCreationRecaps.map(renderSynaraThreadCreation)}
      {threadId &&
        canvasTurnRecaps.map((canvas) => (
          <div key={`canvas:${canvas.workId}`} className="mt-2 mb-4">
            <CanvasTurnCard
              threadId={ThreadId.makeUnsafe(threadId)}
              turnId={canvas.turnId}
              workId={canvas.workId}
              workTitle={canvas.workTitle}
              pageId={canvas.pageId}
            />
          </div>
        ))}
      {MCP_CONNECTORS_ON &&
        row.connectorProposalIds?.map((proposalId) => (
          <div key={proposalId} className="mt-2">
            <McpConnectorProposalCard proposalId={proposalId} />
          </div>
        ))}
      {SWARMS_ON &&
        row.swarmIds?.map((swarmId) => (
          <div key={swarmId} className="mt-2">
            <SwarmCard swarmId={swarmId} />
          </div>
        ))}
      {fileChangesCard}
      {pinnedSubagentEntries.length > 0 && !conversationOnly ? (
        <div className={cn(WORK_ROW_STACK_CLASS_NAME, "mt-3.5")} data-pinned-subagent-runs="true">
          {pinnedSubagentEntries.map((workEntry) => (
            <TimelineWorkEntryRow
              key={`pinned-subagent:${row.message.id}:${workEntry.id}`}
              workEntry={workEntry}
              chatMetaFontSizePx={chatMetaFontSizePx}
              textFontSizePx={normalizedChatFontSizePx}
              density="compact"
              markdownCwd={markdownCwd}
              threadId={threadId}
              onImageExpand={onImageExpand}
              timestampFormat={timestampFormat}
            />
          ))}
        </div>
      ) : null}
    </>
  );
}

function TimelineConversationOnlyWorkNotices(props: {
  readonly row: Extract<MessagesTimelineRow, { kind: "work" }>;
  readonly threadId: string | null | undefined;
  readonly onOpenThread: ((threadId: ThreadId) => void) | undefined;
}) {
  const { row, threadId, onOpenThread } = props;
  const matesNotices = row.groupedEntries.flatMap((workEntry) =>
    workEntry.matesNotice ? [{ entry: workEntry, notice: workEntry.matesNotice }] : [],
  );
  const workerNotices = row.groupedEntries.flatMap((workEntry) =>
    workEntry.synaraWorkerNotice
      ? [{ entry: workEntry, notice: workEntry.synaraWorkerNotice }]
      : [],
  );
  return (
    <>
      {matesNotices.length > 0 ? (
        <div className="chat-message-segment flex w-full flex-col items-start gap-1.5 pl-[2px] pr-[2px]">
          <Suspense fallback={null}>
            {matesNotices.map(({ entry, notice }) => (
              <LazyMatesNoticeRow
                key={`mates:${entry.id}`}
                entryId={entry.id}
                notice={notice}
                threadId={threadId ? ThreadId.makeUnsafe(threadId) : null}
              />
            ))}
          </Suspense>
        </div>
      ) : null}
      {workerNotices.length > 0 ? (
        <div className="chat-message-segment flex w-full flex-col items-start gap-1.5">
          {workerNotices.map(({ entry, notice }) => (
            <WorkerMonitorNoticePill
              key={`worker-monitor:${entry.id}`}
              entry={entry}
              notice={notice}
              {...(onOpenThread ? { onOpenThread } : {})}
            />
          ))}
        </div>
      ) : null}
    </>
  );
}

function TimelineTurnEndMarker(props: {
  readonly row: MessagesTimelineRow;
  readonly conversationOnly: boolean;
  readonly fontSize: CSSProperties["fontSize"];
}) {
  const { t } = useTranslation();
  const { row, conversationOnly, fontSize } = props;
  if (conversationOnly) return null;
  if (row.kind !== "work" && row.kind !== "message" && row.kind !== "inline-visual") {
    return null;
  }
  if (row.turnEndMarker === undefined) return null;
  return (
    <div
      className={cn("-ml-0.5 pt-1", MUTED_LABEL_TEXT_CLASS_NAME)}
      style={{ fontSize }}
      data-stopped-turn={row.turnEndMarker.outcome === "stopped" ? "true" : undefined}
      data-interrupted-turn={row.turnEndMarker.outcome === "interrupted" ? "true" : undefined}
    >
      {formatTurnHeaderLabel({ ...row.turnEndMarker, resumedBy: null }, t)}
    </div>
  );
}

export const MessagesTimeline = memo(function MessagesTimeline({
  hasMessages,
  hasOlderMessages: hasOlderMessagesProp,
  onLoadOlderMessages,
  heightCacheScope,
  historyHeader,
  isWorking,
  workingLabel: workingLabelProp,
  activeTurnInProgress,
  liveSubagentRunEntryIds: liveSubagentRunEntryIdsProp,
  collapseFinishedTurns,
  activeTurnStartedAt,
  worktreeSetup: worktreeSetupProp,
  worktreeSetupPendingAction: worktreeSetupPendingActionProp,
  onResolveWorktreeSetup: onResolveWorktreeSetupProp,
  followLiveOutput: followLiveOutputProp,
  animateTailAnchorSlide,
  listRef,
  controllerRef,
  pinnedMessageIds,
  canPinMessage,
  onTogglePinMessage: onTogglePinMessageProp,
  onForkFromMessage: onForkFromMessageProp,
  goalAchievements: goalAchievementsProp,
  enteringUserMessageIds: enteringUserMessageIdsProp,
  tailAnchorMessageId: tailAnchorMessageIdProp,
  tailAnchorScrollInFlightRef,
  crossTaskOrigin: crossTaskOriginProp,
  subagentThread: subagentThreadProp,
  forkSource: forkSourceProp,
  isTemporaryThread: isTemporaryThreadProp,
  timelineEntries,
  messageChangeSignal: messageChangeSignalProp,
  hubWorkItemsByMessageId,
  turnDiffSummaryByAssistantMessageId,
  turnTimingByTurnId,
  conversationOnly: conversationOnlyProp,
  hubVariant: hubVariantProp,
  hubThread: hubThreadProp,
  recoverableTurnId,
  turnRecoveryDisabled,
  onContinueFailedTurn: onContinueFailedTurnProp,
  onChangeRecoveryModel: onChangeRecoveryModelProp,
  nowIso,
  expandedWorkGroups,
  onToggleWorkGroup,
  onOpenAgentActivity: onOpenAgentActivityProp,
  onOpenTurnDiff: onOpenTurnDiffProp,
  onOpenThread: onOpenThreadProp,
  onOpenAutomation: onOpenAutomationProp,
  computerControlEnabled,
  onEnableComputerControl: onEnableComputerControlProp,
  revertTurnCountByUserMessageId,
  onRevertUserMessage: onRevertUserMessageProp,
  onUndoTurnFiles: onUndoTurnFilesProp,
  onEditUserMessage: onEditUserMessageProp,
  onRespondToAsyncUserInput: onRespondToAsyncUserInputProp,
  editableUserMessageId,
  activeTurnId,
  isRevertingCheckpoint,
  onImageExpand: onImageExpandProp,
  onIsAtEndChange,
  onNavigate,
  onTrailHighlightsChange,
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
  onSendVisualChoice: onSendVisualChoiceProp,
  threadId,
  markdownCwd,
  resolvedTheme,
  chatFontSizePx: chatFontSizePxProp,
  timestampFormat,
  workspaceRoot,
  keybindings,
  availableEditors,
  emptyStateContent,
  contentInsetRightPx,
  contentInsetBottomPx,
  contentInsetBottomClearancePx,
  findHighlight: findHighlightProp,
}: MessagesTimelineProps) {
  const { t, formatLocale } = useTranslation();

  // Defaults resolved in the body: an AssignmentPattern in the parameter list silently makes React Compiler bail out on the whole component.
  const workingLabel = resolveOptionalOrDefault(workingLabelProp, t("chat:timeline_thinking"));
  const workingIsThinking = workingLabelProp === undefined || workingLabelProp === "Thinking";
  const workingIsWaitingOnUser = isWaitingOnUserWorkingLabel(workingLabelProp);
  const hasOlderMessages = hasOlderMessagesProp === true;
  const worktreeSetup = resolveOptionalOrNull(worktreeSetupProp);
  const worktreeSetupPendingAction = resolveOptionalOrNull(worktreeSetupPendingActionProp);
  const followLiveOutput = Boolean(followLiveOutputProp);
  const enteringUserMessageIds = resolveOptionalOrDefault(
    enteringUserMessageIdsProp,
    EMPTY_MESSAGE_ID_SET,
  );
  const tailAnchorMessageId = resolveOptionalOrNull(tailAnchorMessageIdProp);
  const forkSource = resolveOptionalOrNull(forkSourceProp);
  const isTemporaryThread = Boolean(isTemporaryThreadProp);
  const findHighlight = resolveOptionalOrNull(findHighlightProp);
  // Event-only callbacks keep one identity; the owner rebuilds them every flush, which would re-render every cached row.
  const onForkFromMessage = useOptionalEventCallback(onForkFromMessageProp);
  const onChangeRecoveryModel = useOptionalEventCallback(onChangeRecoveryModelProp);
  const onRevertUserMessage = useStableCallback(onRevertUserMessageProp);
  const onUndoTurnFiles = useOptionalEventCallback(onUndoTurnFilesProp);
  const onEditUserMessage = useOptionalEventCallback(onEditUserMessageProp);
  const onTogglePinMessage = useOptionalEventCallback(onTogglePinMessageProp);
  const onOpenTurnDiff = useStableCallback(onOpenTurnDiffProp);
  const onOpenThread = useOptionalEventCallback(onOpenThreadProp);
  const onOpenAutomation = useOptionalEventCallback(onOpenAutomationProp);
  const onOpenAgentActivity = useOptionalEventCallback(onOpenAgentActivityProp);
  const onEnableComputerControl = useOptionalEventCallback(onEnableComputerControlProp);
  const onRespondToAsyncUserInput = useOptionalEventCallback(onRespondToAsyncUserInputProp);
  const onContinueFailedTurn = useOptionalEventCallback(onContinueFailedTurnProp);
  const onResolveWorktreeSetup = useOptionalEventCallback(onResolveWorktreeSetupProp);
  const onImageExpand = useStableCallback(onImageExpandProp);
  const onSendVisualChoice = useOptionalEventCallback(onSendVisualChoiceProp);
  const editorKeybindings = resolveOptionalOrDefault(keybindings, EMPTY_EDITOR_KEYBINDINGS);
  const installedEditors = resolveOptionalOrDefault(availableEditors, EMPTY_AVAILABLE_EDITORS);
  const userMessageBubbleBorderClass = userMessageBubbleBorderClassName(isTemporaryThread);
  // The anchor survives timeline remounts, so one set at mount describes a slide that already played: land at the end, do not replay it.
  const [inheritedTailAnchorMessageId] = useState<MessageId | null>(
    () => tailAnchorMessageIdProp ?? null,
  );
  const hasInheritedTailAnchor =
    inheritedTailAnchorMessageId !== null && tailAnchorMessageId === inheritedTailAnchorMessageId;
  const [settledTailAnchorMessageId, setSettledTailAnchorMessageId] = useState<MessageId | null>(
    () => inheritedTailAnchorMessageId,
  );
  const tailAnchorSlideInFlight =
    tailAnchorMessageId !== null && tailAnchorMessageId !== settledTailAnchorMessageId;
  const handleTailAnchorSlideFinished = useCallback((messageId: MessageId) => {
    setSettledTailAnchorMessageId((current) => (current === messageId ? current : messageId));
  }, []);
  const crossTaskOrigin = resolveOptionalOrNull(crossTaskOriginProp);
  const matesSourceThreadId = resolveOptionalOrNull(crossTaskOrigin?.sourceThreadId);
  const matesSourceMate = useMatesStore((store) =>
    matesSourceThreadId ? mateByThreadId(store.data, matesSourceThreadId) : null,
  );
  const subagentThread = resolveOptionalOrNull(subagentThreadProp);
  const normalizedChatFontSizePx = normalizeChatFontSizePx(
    resolveOptionalOrDefault(chatFontSizePxProp, DEFAULT_CHAT_FONT_SIZE_PX),
  );
  // Bottom inset is viewport padding, not a taller footer, so the list's footer-layout and initial-scroll machinery is never resized externally.
  const listScrollStyle = useMemo(() => {
    if (!contentInsetRightPx && !contentInsetBottomPx) {
      return undefined;
    }
    const style: CSSProperties = {};
    if (contentInsetRightPx) {
      style.paddingRight = contentInsetRightPx;
    }
    if (contentInsetBottomPx) {
      style.paddingBottom = contentInsetBottomPx;
      Object.assign(
        style,
        composerOverlayScrollFadeVars(contentInsetBottomPx, contentInsetBottomClearancePx),
      );
    }
    return style;
  }, [contentInsetBottomClearancePx, contentInsetBottomPx, contentInsetRightPx]);
  const appTypographyScale = useMemo(
    () => getAppTypographyScale(normalizedChatFontSizePx),
    [normalizedChatFontSizePx],
  );
  const hubVariant = resolveOptionalOrNull(hubVariantProp);
  const isHubTranscript = hubVariant !== null;
  const chatTypographyStyle = useMemo(
    () =>
      isHubTranscript
        ? hubTranscriptTextStyle(normalizedChatFontSizePx)
        : getChatTranscriptTextStyle(normalizedChatFontSizePx),
    [isHubTranscript, normalizedChatFontSizePx],
  );
  const userMessageTypographyStyle = useMemo(
    () =>
      isHubTranscript
        ? hubTranscriptTextStyle(normalizedChatFontSizePx)
        : getChatTranscriptUserMessageTextStyle(normalizedChatFontSizePx),
    [isHubTranscript, normalizedChatFontSizePx],
  );
  const chatMessageFooterStyle = useMemo(
    () => getChatMessageFooterTextStyle(normalizedChatFontSizePx),
    [normalizedChatFontSizePx],
  );
  const [localExpandedWorkGroups, setLocalExpandedWorkGroups] = useState<Record<string, boolean>>(
    {},
  );
  const expandedWorkGroupsState = resolveOptionalOrDefault(
    expandedWorkGroups,
    localExpandedWorkGroups,
  );
  const handleToggleWorkGroup = useCallback(
    (groupId: string) => {
      if (onToggleWorkGroup) {
        onToggleWorkGroup(groupId);
        return;
      }
      setLocalExpandedWorkGroups((current) => ({
        ...current,
        [groupId]: !(current[groupId] ?? false),
      }));
    },
    [onToggleWorkGroup],
  );
  const [expandedCollapsedWork, setExpandedCollapsedWork] = useState<Record<string, boolean>>({});
  const setCollapsedWorkExpanded = useCallback((messageId: string, open: boolean) => {
    setExpandedCollapsedWork((current) => ({
      ...current,
      [messageId]: open,
    }));
  }, []);
  const [toolGroupSummaryOverrides, setToolGroupSummaryOverrides] = useState<
    Record<string, boolean>
  >({});
  const setToolGroupSummaryOpen = useCallback((groupKey: string, open: boolean) => {
    setToolGroupSummaryOverrides((current) => ({
      ...current,
      [groupKey]: open,
    }));
  }, []);
  const [expandedFileListByTurnId, setExpandedFileListByTurnId] = useState<Record<string, boolean>>(
    {},
  );
  const [expandedUserMessagesById, setExpandedUserMessagesById] = useState<Record<string, boolean>>(
    {},
  );
  const [editingUserMessageId, setEditingUserMessageId] = useState<MessageId | null>(null);
  const [submittingEditedUserMessageId, setSubmittingEditedUserMessageId] =
    useState<MessageId | null>(null);
  const [highlightedMessageId, setHighlightedMessageId] = useState<MessageId | null>(null);
  const goalAchievements = resolveOptionalOrDefault(goalAchievementsProp, EMPTY_GOAL_ACHIEVEMENTS);
  const goalAchievementByTurnId = useMemo<ReadonlyMap<TurnId, ThreadGoalAchievement>>(() => {
    if (goalAchievements.length === 0) {
      return EMPTY_GOAL_ACHIEVEMENTS_BY_TURN_ID;
    }
    const byTurnId = new Map<TurnId, ThreadGoalAchievement>();
    for (const achievement of goalAchievements) {
      if (achievement.turnId !== null) {
        byTurnId.set(achievement.turnId, achievement);
      }
    }
    return byTurnId;
  }, [goalAchievements]);
  const fallbackListRef = useRef<LegendListRef | null>(null);
  const resolvedListRef = listRef ?? fallbackListRef;
  const timelineRootRef = useRef<HTMLDivElement | null>(null);
  const activeFindMatchRef = useRef<ThreadFindMatch | null>(null);
  useLayoutEffect(() => {
    activeFindMatchRef.current = findHighlight?.activeMatch ?? null;
  }, [findHighlight]);
  const observeTimelineRow = useTimelineRowOverlapGuard();
  useTailAnchorScroll({
    listRef: resolvedListRef,
    timelineRootRef,
    anchorMessageId: hasInheritedTailAnchor ? null : tailAnchorMessageId,
    anchorScrollInFlightRef: tailAnchorScrollInFlightRef,
    onAnchorSlideFinished: handleTailAnchorSlideFinished,
    contentChangeSignal: timelineEntries,
    messageChangeSignal: resolveOptionalOrDefault(messageChangeSignalProp, timelineEntries),
    animateAnchorSlide: resolveOptionalOrDefault(animateTailAnchorSlide, !followLiveOutput),
  });

  const presentedWorktreeSetup = useWorktreeSetupPresentation(worktreeSetup);
  const conversationOnly = conversationOnlyProp === true;
  const hubThread = resolveOptionalOrNull(hubThreadProp);
  const hasHubThread = hubThread !== null;
  // Both maps are rebuilt every streamed flush; identity-stable maps keep `renderRowContent` (and `extraData`) stable.
  const derivedInlineVisualsById = useMemo(
    () => collectInlineVisuals(timelineEntries),
    [timelineEntries],
  );
  const inlineVisualsById = useStableValue(derivedInlineVisualsById, mapsEqual);
  const derivedInlineVisualOwners = useMemo(
    () => collectInlineVisualEmbedOwners(timelineEntries),
    [timelineEntries],
  );
  const inlineVisualOwners = useStableValue(derivedInlineVisualOwners, mapsEqual);
  const rowsInput = useMemo<MessagesTimelineRowsInput>(
    () => ({
      timelineEntries,
      isWorking,
      worktreeSetup: presentedWorktreeSetup?.snapshot ?? null,
      worktreeSetupOpen: presentedWorktreeSetup?.open ?? false,
      activeTurnInProgress,
      collapseFinishedTurns: collapseFinishedTurns !== false,
      activeTurnId,
      activeTurnStartedAt,
      turnDiffSummaryByAssistantMessageId,
      revertTurnCountByUserMessageId,
      ...(turnTimingByTurnId ? { turnTimingByTurnId } : {}),
      conversationOnly,
      embeddedVisualOwners: inlineVisualOwners,
    }),
    [
      timelineEntries,
      isWorking,
      presentedWorktreeSetup,
      activeTurnInProgress,
      collapseFinishedTurns,
      activeTurnId,
      activeTurnStartedAt,
      turnDiffSummaryByAssistantMessageId,
      revertTurnCountByUserMessageId,
      turnTimingByTurnId,
      conversationOnly,
      inlineVisualOwners,
    ],
  );
  const rows = useTimelineRows(rowsInput, heightCacheScope);
  const reading = useContext(TranscriptReadingContext);
  const structuralRows = useStableValue(rows, sameTimelineStructure);
  const readingTarget = reading?.initial;
  const readingIndex = useMemo(
    () =>
      readingTarget && !followLiveOutput
        ? structuralRows.findIndex((row) => row.id === readingTarget.rowId)
        : -1,
    [structuralRows, readingTarget, followLiveOutput],
  );
  const hubRowLayouts = useMemo(
    () =>
      isHubTranscript
        ? describeHubRows(structuralRows, {
            hasOlderMessages,
            isHidden: (row) => isHubRowHidden(row, conversationOnly, hubThread),
            endsWithThreadLine: (row) =>
              row.kind === "message" &&
              Boolean(hubWorkItemsByMessageId?.get(row.message.id)?.length),
          })
        : EMPTY_HUB_ROW_LAYOUTS,
    [
      isHubTranscript,
      structuralRows,
      hasOlderMessages,
      conversationOnly,
      hubThread,
      hubWorkItemsByMessageId,
    ],
  );
  const canRenderForkSourceDivider = forkSource !== null && onOpenThread !== undefined;
  const forkSourceDivider = useMemo(
    () =>
      forkSource && onOpenThread ? (
        <ForkSourceDivider source={forkSource} onOpenSourceThread={onOpenThread} />
      ) : null,
    [forkSource, onOpenThread],
  );
  const forkDividerBeforeRowId = useMemo(() => {
    if (!canRenderForkSourceDivider) {
      return null;
    }
    let lastImportedMessageIndex = -1;
    for (let index = 0; index < structuralRows.length; index += 1) {
      const row = structuralRows[index]!;
      if (row.kind === "message" && row.message.source === "fork-import") {
        lastImportedMessageIndex = index;
      }
    }
    return structuralRows[lastImportedMessageIndex + 1]?.id ?? null;
  }, [canRenderForkSourceDivider, structuralRows]);
  const forkDividerAtEnd = canRenderForkSourceDivider && forkDividerBeforeRowId === null;
  // Fixed inset only: the anchored-send reserve comes from LegendList's `anchoredEndSpace`; resizing the footer causes send-time scroll jumps.
  const listFooter = useMemo(
    () => (
      <>
        {forkDividerAtEnd ? (
          <div className={cn(CHAT_COLUMN_FRAME_CLASS_NAME, "px-1")}>{forkSourceDivider}</div>
        ) : null}
        <div
          aria-hidden="true"
          data-tail-anchor-spacer="true"
          style={{
            height: BOTTOM_CONTENT_INSET_PX + (hasHubThread ? HUB_THREAD_FLOATING_ROW_INSET_PX : 0),
          }}
        />
      </>
    ),
    [forkDividerAtEnd, forkSourceDivider, hasHubThread],
  );
  // `anchorOffset` carries the container's CSS vertical padding, which the list cannot see because it reads only style props.
  const tailAnchorRowIndex = useMemo(() => {
    if (tailAnchorMessageId === null) {
      return -1;
    }
    return structuralRows.findIndex(
      (row) => row.kind === "message" && row.message.id === tailAnchorMessageId,
    );
  }, [structuralRows, tailAnchorMessageId]);
  const [anchorVerticalInsetPx, setAnchorVerticalInsetPx] = useState(0);
  const measuredAnchorInsetRef = useRef<{
    node: HTMLElement;
    contentInsetBottomPx: number | undefined;
  } | null>(null);
  useLayoutEffect(() => {
    if (tailAnchorMessageId === null) {
      return;
    }
    const node = getScrollContainer(resolvedListRef);
    const view = node?.ownerDocument.defaultView;
    if (!node || !view) {
      return;
    }
    const previous = measuredAnchorInsetRef.current;
    if (
      previous !== null &&
      previous.node === node &&
      previous.contentInsetBottomPx === contentInsetBottomPx
    ) {
      return;
    }
    measuredAnchorInsetRef.current = { node, contentInsetBottomPx };
    // Measured by the node's own window: in the mini chat it is not this one.
    const style = view.getComputedStyle(node);
    // Only the *class-based* padding belongs here. The composer inset is applied through
    // `style.paddingBottom`, which the list already reads and reserves for itself —
    // counting it twice would push the anchored message a composer-height off the top.
    const bottomPadding = Math.max(
      0,
      (Number.parseFloat(style.paddingBottom) || 0) - (contentInsetBottomPx ?? 0),
    );
    const inset = (Number.parseFloat(style.paddingTop) || 0) + bottomPadding;
    setAnchorVerticalInsetPx((current) => (Math.abs(current - inset) > 0.5 ? inset : current));
  }, [contentInsetBottomPx, resolvedListRef, tailAnchorMessageId]);
  const anchoredEndSpace = useMemo(
    () =>
      tailAnchorRowIndex < 0
        ? undefined
        : {
            anchorIndex: tailAnchorRowIndex,
            anchorOffset: anchorVerticalInsetPx,
          },
    [anchorVerticalInsetPx, tailAnchorRowIndex],
  );
  // `anchoredEndSpaceSize` is internal to LegendList and absent from its public listener union; narrow the hook locally.
  useEffect(() => {
    const state = resolvedListRef.current?.getState?.();
    const listenForAnchoredEndSpace = state?.listen as
      | ((listenerType: "anchoredEndSpaceSize", callback: (size: number) => void) => () => void)
      | undefined;
    return listenForAnchoredEndSpace?.("anchoredEndSpaceSize", (size) => {
      timelineRootRef.current?.setAttribute("data-anchored-end-space", String(Math.round(size)));
    });
  }, [resolvedListRef]);
  const liveTailClaim = resolveLiveTailClaim(rows, workingIsThinking);
  const liveToolCallGroupId = resolveOptionalOrNull(liveTailClaim?.groupId);
  const liveToolCallChunkId = resolveOptionalOrNull(liveTailClaim?.chunkId);
  const liveToolCallEntryOnly = liveTailClaim?.entryOnly;
  const liveToolCallClaim = useMemo(
    () =>
      liveToolCallGroupId !== null && liveToolCallChunkId !== null
        ? {
            groupId: liveToolCallGroupId,
            chunkId: liveToolCallChunkId,
            entryOnly: liveToolCallEntryOnly,
          }
        : null,
    [liveToolCallGroupId, liveToolCallChunkId, liveToolCallEntryOnly],
  );
  const firstUserMessageId = useMemo(() => {
    for (const row of structuralRows) {
      if (row.kind === "message" && row.message.role === "user") {
        return row.message.id;
      }
    }
    return null;
  }, [structuralRows]);
  // The delivered-ids Set keeps its identity while members are unchanged: it reaches LegendList `extraData`, and a new one re-renders every row.
  const derivedSubagentDeliveredMessageIds = useMemo((): ReadonlySet<MessageId> => {
    if (!subagentThread) return EMPTY_MESSAGE_ID_SET;
    const ids = new Set<MessageId>();
    let answeringParent = false;
    for (const row of structuralRows) {
      if (row.kind !== "message") continue;
      if (row.message.role === "user") {
        answeringParent = row.message.dispatchOrigin === "agent";
      } else if (answeringParent && row.message.role === "assistant") {
        ids.add(row.message.id);
      }
    }
    return ids;
  }, [structuralRows, subagentThread]);
  const subagentDeliveredMessageIds = useStableValue(derivedSubagentDeliveredMessageIds, setsEqual);
  const liveSubagentRunEntryIds = useStableValue(
    resolveOptionalOrDefault(liveSubagentRunEntryIdsProp, EMPTY_LIVE_SUBAGENT_RUN_ENTRY_IDS),
    setsEqual,
  );
  const settledTurnCollapseTransitions = useSettledTurnCollapseTransitions(structuralRows);
  const hasToolGroupSummaryOverrides = Object.keys(toolGroupSummaryOverrides).length > 0;
  const canRememberRowHeight = useCallback(
    (row: MessagesTimelineRow) =>
      canRememberTimelineRowHeight(row, {
        forkDividerBeforeRowId,
        hasToolGroupSummaryOverrides,
        expandedWorkGroupsState,
        expandedUserMessagesById,
        editingUserMessageId,
        submittingEditedUserMessageId,
        expandedCollapsedWork,
        settledTurnCollapseTransitions,
        hubWorkItemsByMessageId,
        hubThread,
        hubRowLayouts,
        expandedFileListByTurnId,
      }),
    [
      editingUserMessageId,
      expandedCollapsedWork,
      expandedFileListByTurnId,
      expandedUserMessagesById,
      expandedWorkGroupsState,
      forkDividerBeforeRowId,
      hasToolGroupSummaryOverrides,
      hubRowLayouts,
      hubThread,
      hubWorkItemsByMessageId,
      settledTurnCollapseTransitions,
      submittingEditedUserMessageId,
    ],
  );
  const resolvedHeightCacheScope = resolveHeightCacheScopeKey(
    heightCacheScope,
    crossTaskOrigin,
    subagentThread,
    hubThread,
    hubVariant,
  );
  const rowHeightHints = useTimelineRowHeightHints(
    resolvedListRef,
    normalizedChatFontSizePx,
    resolvedHeightCacheScope,
    canRememberRowHeight,
  );
  const [enterAnimations] = useState(() =>
    createTimelineEnterAnimationController(
      MESSAGE_SEND_ENTER_ANIMATION_MS + MESSAGE_SEND_ENTER_CLEANUP_BUFFER_MS,
    ),
  );
  syncTimelineEnterIds(enterAnimations, enteringUserMessageIds);
  useLayoutEffect(() => {
    markTimelineExistingRows(enterAnimations, structuralRows);
  }, [enterAnimations, structuralRows]);
  useEffect(() => () => enterAnimations.dispose(), [enterAnimations]);
  const rowsRef = useRef(rows);
  useEffect(() => {
    rowsRef.current = rows;
  }, [rows]);
  const jumpHighlightTimeoutRef = useRef<number | null>(null);
  const findFineScrollFrameRef = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (jumpHighlightTimeoutRef.current !== null) {
        window.clearTimeout(jumpHighlightTimeoutRef.current);
      }
      if (findFineScrollFrameRef.current !== null) {
        window.cancelAnimationFrame(findFineScrollFrameRef.current);
      }
    },
    [],
  );
  useEffect(() => {
    if (!controllerRef) {
      return;
    }
    const scrollToMessage = (
      messageId: MessageId,
      segmentIndex?: number,
    ): ReturnType<typeof resolveThreadFindJumpTarget> => {
      const target = resolveThreadFindJumpTarget(rowsRef.current, {
        messageId,
        ...(segmentIndex === undefined ? {} : { segmentIndex }),
      });
      if (!target) {
        return null;
      }
      onNavigate?.();
      if (target.expandCollapsedWorkMessageId) {
        setCollapsedWorkExpanded(target.expandCollapsedWorkMessageId, true);
      }
      setExpandedUserMessagesById((previous) => {
        const expandIds = [messageId, target.visibleMessageId];
        let changed = false;
        const next = { ...previous };
        for (const id of expandIds) {
          if (next[id] !== true) {
            next[id] = true;
            changed = true;
          }
        }
        return changed ? next : previous;
      });
      void scrollLegendListToIndex(resolvedListRef, {
        index: target.rowIndex,
        animated: true,
        viewPosition: 0.2,
      });
      return target;
    };
    const clearJumpHighlightAfterDelay = () => {
      if (jumpHighlightTimeoutRef.current !== null) {
        window.clearTimeout(jumpHighlightTimeoutRef.current);
      }
      jumpHighlightTimeoutRef.current = window.setTimeout(() => {
        setHighlightedMessageId(null);
        jumpHighlightTimeoutRef.current = null;
      }, JUMP_HIGHLIGHT_DURATION_MS);
    };
    const cancelPendingFindFineScroll = () => {
      if (findFineScrollFrameRef.current !== null) {
        window.cancelAnimationFrame(findFineScrollFrameRef.current);
        findFineScrollFrameRef.current = null;
      }
    };
    const applyActiveFindMatch = () => {
      const root = timelineRootRef.current;
      const match = activeFindMatchRef.current;
      applyActiveChatFindMatch(root, null);
      if (!root || match === null) {
        return;
      }
      const segmentSelector =
        match.segmentIndex === undefined
          ? ":not([data-chat-find-segment-index])"
          : `[data-chat-find-segment-index="${String(match.segmentIndex)}"]`;
      const scope = root.querySelector(
        `[data-chat-find-document-id="${cssAttributeSelectorValue(match.messageId)}"]${segmentSelector}`,
      );
      applyActiveChatFindMatch(scope, match);
    };
    const scheduleFindMatchFineScroll = (
      target: NonNullable<ReturnType<typeof resolveThreadFindJumpTarget>>,
    ) => {
      cancelPendingFindFineScroll();
      const deadlineMs = getMonotonicTimeMs() + FIND_FINE_SCROLL_RETRY_TIMEOUT_MS;
      let attempts = 0;
      const tick = () => {
        findFineScrollFrameRef.current = null;
        const root = timelineRootRef.current;
        if (!root) {
          return;
        }
        applyActiveFindMatch();
        const narrationId = target.collapsedNarrationMessageId;
        const scope =
          narrationId === undefined
            ? root
            : (root.querySelector(
                `[data-chat-find-narration-id="${cssAttributeSelectorValue(narrationId)}"]`,
              ) ?? root);
        const activeMatch = scope.querySelector('[data-chat-find-match="active"]');
        if (activeMatch instanceof HTMLElement) {
          activeMatch.scrollIntoView({ block: "center", inline: "nearest", behavior: "smooth" });
          return;
        }
        if (narrationId !== undefined) {
          const narration = root.querySelector(
            `[data-chat-find-narration-id="${cssAttributeSelectorValue(narrationId)}"]`,
          );
          if (narration instanceof HTMLElement) {
            narration.scrollIntoView({ block: "center", inline: "nearest", behavior: "smooth" });
            return;
          }
        }
        attempts += 1;
        if (getMonotonicTimeMs() <= deadlineMs && attempts < FIND_FINE_SCROLL_MAX_RETRY_FRAMES) {
          findFineScrollFrameRef.current = window.requestAnimationFrame(tick);
        }
      };
      findFineScrollFrameRef.current = window.requestAnimationFrame(tick);
    };
    const controller: MessagesTimelineController = {
      scrollToMessage: (messageId, options) => {
        cancelPendingFindFineScroll();
        const target = scrollToMessage(messageId, options?.segmentIndex);
        if (!target) {
          return;
        }
        setHighlightedMessageId(target.visibleMessageId);
        clearJumpHighlightAfterDelay();
        if (options?.fineScrollFind || target.collapsedNarrationMessageId) {
          scheduleFindMatchFineScroll(target);
        }
      },
      setActiveFindMatch: (match) => {
        activeFindMatchRef.current = match;
        applyActiveFindMatch();
      },
      scrollToWorkEntry: (entryId) => {
        const target = resolveWorkEntryJumpTarget(rowsRef.current, entryId);
        if (!target) return;
        onNavigate?.();
        const selector = `[data-subagent-run-card="${cssAttributeSelectorValue(target.cardEntryId)}"]`;
        const mounted = timelineRootRef.current?.querySelector(selector);
        const pinnedOnScreen =
          mounted instanceof HTMLElement && !mounted.closest('[aria-hidden="true"], [inert]');
        if (target.expandCollapsedWorkMessageId && !pinnedOnScreen) {
          setCollapsedWorkExpanded(target.expandCollapsedWorkMessageId, true);
        }
        if (mounted instanceof HTMLElement) {
          mounted.scrollIntoView({ block: "center", inline: "nearest", behavior: "smooth" });
          return;
        }
        void scrollLegendListToIndex(resolvedListRef, {
          index: target.rowIndex,
          animated: true,
          viewPosition: 0.3,
        });
      },
    };
    controllerRef.current = controller;
    return () => {
      if (controllerRef.current === controller) {
        controllerRef.current = null;
      }
    };
  }, [controllerRef, onNavigate, resolvedListRef, setCollapsedWorkExpanded]);
  const tailContentRowId = useMemo(() => {
    for (let index = rows.length - 1; index >= 0; index -= 1) {
      const row = rows[index]!;
      if (row.kind === "working" || row.kind === "worktree-setup") continue;
      if (isWorkRowYieldedToLiveToolCall(row, liveToolCallClaim)) continue;
      return row.id;
    }
    return null;
  }, [rows, liveToolCallClaim]);
  const tailScrollFrameRef = useRef<number | null>(null);
  const tailScrollTimeoutsRef = useRef<number[]>([]);
  const tailExpansionScrollSuppressedRef = useRef(false);
  const clearTailExpansionScrollTimers = useCallback(() => {
    if (tailScrollFrameRef.current !== null) {
      window.cancelAnimationFrame(tailScrollFrameRef.current);
      tailScrollFrameRef.current = null;
    }
    for (const timeoutId of tailScrollTimeoutsRef.current) {
      window.clearTimeout(timeoutId);
    }
    tailScrollTimeoutsRef.current = [];
  }, []);
  const scrollTailExpansionToEnd = useCallback(() => {
    clearTailExpansionScrollTimers();
    if (tailExpansionScrollSuppressedRef.current) {
      return;
    }
    const scrollToEnd = () => {
      scrollLegendListToEnd(resolvedListRef);
    };
    tailScrollFrameRef.current = window.requestAnimationFrame(() => {
      tailScrollFrameRef.current = null;
      scrollToEnd();
    });
    for (const delay of [80, 180, 260]) {
      const timeoutId = window.setTimeout(scrollToEnd, delay);
      tailScrollTimeoutsRef.current.push(timeoutId);
    }
  }, [clearTailExpansionScrollTimers, resolvedListRef]);
  useEffect(() => clearTailExpansionScrollTimers, [clearTailExpansionScrollTimers]);
  const latestEditableUserMessageId = editableUserMessageId ?? null;
  const [volatileStore] = useState(() =>
    createTimelineVolatileStore({
      isWorking,
      isRevertingCheckpoint,
      activeTurnInProgress,
      workingLabel,
      workingIsThinking,
      workingIsWaitingOnUser,
      latestEditableUserMessageId,
      tailContentRowId,
      turnRecoveryDisabled: turnRecoveryDisabled ?? false,
      nowIso,
      liveToolCallClaim,
    }),
  );
  primeTimelineVolatileStore(volatileStore, {
    isWorking,
    isRevertingCheckpoint,
    activeTurnInProgress,
    workingLabel,
    workingIsThinking,
    workingIsWaitingOnUser,
    latestEditableUserMessageId,
    tailContentRowId,
    turnRecoveryDisabled: turnRecoveryDisabled ?? false,
    nowIso,
    liveToolCallClaim,
  });
  useEffect(() => {
    volatileStore.notifyIfDirty();
  });
  const handleUserImageLoad = useCallback(
    (rowId: string) => {
      if (volatileStore.get().tailContentRowId === rowId) {
        scrollTailExpansionToEnd();
      }
    },
    [scrollTailExpansionToEnd, volatileStore],
  );
  const previousRowCountRef = useRef(readingTarget ? 0 : rows.length);
  const pendingInitialScrollToEndRef = useRef(false);
  useLayoutEffect(() => {
    if (!readingTarget || !reading?.restore.isPending() || readingIndex < 0) return;
    if (!previousRowCountRef.current) {
      reading.restore.finish();
      return;
    }
    // A prepend can remeasure rows above the target while LegendList is scrolling to an estimated position.
    const params = { index: readingIndex, viewOffset: readingTarget.viewOffset, animated: false };
    let cancelled = false;
    void scrollLegendListToIndex(resolvedListRef, params)?.then(() => {
      if (cancelled || !reading.restore.isPending()) return;
      reading.restore.finish();
      const state = readLegendListState(resolvedListRef);
      if (
        state &&
        Math.abs(state.positionAtIndex(readingIndex) - state.scroll - params.viewOffset) > 1
      ) {
        void scrollLegendListToIndex(resolvedListRef, params);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [reading, readingTarget, readingIndex, resolvedListRef]);
  useEffect(() => {
    const previousRowCount = previousRowCountRef.current;
    previousRowCountRef.current = rows.length;
    if (previousRowCount > 0 || rows.length === 0 || reading?.initial) {
      return;
    }
    pendingInitialScrollToEndRef.current = true;
    onIsAtEndChange?.(true);
    const frameId = window.requestAnimationFrame(() => {
      scrollLegendListToEnd(resolvedListRef);
      pendingInitialScrollToEndRef.current = false;
    });
    return () => {
      pendingInitialScrollToEndRef.current = false;
      window.cancelAnimationFrame(frameId);
    };
  }, [onIsAtEndChange, resolvedListRef, rows.length, reading]);
  const userMessageAnchors = useMemo<MessageTrailAnchor[]>(() => {
    const anchors: MessageTrailAnchor[] = [];
    structuralRows.forEach((row, index) => {
      if (row.kind === "message" && row.message.role === "user") {
        anchors.push({ id: row.message.id, rowIndex: index });
      }
    });
    return anchors;
  }, [structuralRows]);
  const userMessageAnchorsRef = useRef(userMessageAnchors);
  useLayoutEffect(() => {
    userMessageAnchorsRef.current = userMessageAnchors;
  }, [userMessageAnchors]);
  const lastTrailViewportRef = useRef<{
    anchors: MessageTrailAnchor[];
    top: number;
    bottom: number;
  } | null>(null);
  const emitTrailHighlightsForViewport = useCallback(
    (topRowIndex: number, bottomRowIndex: number) => {
      if (!onTrailHighlightsChange || !Number.isFinite(topRowIndex)) {
        return;
      }
      const anchors = userMessageAnchorsRef.current;
      const last = lastTrailViewportRef.current;
      if (
        last &&
        last.anchors === anchors &&
        last.top === topRowIndex &&
        last.bottom === bottomRowIndex
      ) {
        return;
      }
      lastTrailViewportRef.current = { anchors, top: topRowIndex, bottom: bottomRowIndex };
      onTrailHighlightsChange(resolveActiveTrailSnapshot(anchors, topRowIndex, bottomRowIndex));
    },
    [onTrailHighlightsChange],
  );
  // At-end ownership stays synchronous: auto-follow reads it in the same frame, and deferring could let scrollToEnd override a user scroll.
  const listScrollFrameRef = useRef<number | null>(null);
  const scrollbarHideTimerRef = useRef<number | null>(null);
  const scrollbarHideDeadlineRef = useRef(0);
  const scrollbarElementRef = useRef<HTMLElement | null>(null);
  const revealChatScrollbar = useCallback((element: HTMLElement | null) => {
    if (!element) return;
    scrollbarElementRef.current = element;
    if (!element.hasAttribute("data-chat-scrollbar-active")) {
      element.setAttribute("data-chat-scrollbar-active", "true");
    }
    scrollbarHideDeadlineRef.current = getMonotonicTimeMs() + SCROLLBAR_HIDE_DELAY_MS;
    if (scrollbarHideTimerRef.current !== null) {
      return;
    }
    const scheduleHide = (delayMs: number) => {
      scrollbarHideTimerRef.current = window.setTimeout(() => {
        const remainingMs = scrollbarHideDeadlineRef.current - getMonotonicTimeMs();
        if (remainingMs > 16) {
          scheduleHide(remainingMs);
          return;
        }
        scrollbarHideTimerRef.current = null;
        scrollbarElementRef.current?.removeAttribute("data-chat-scrollbar-active");
      }, delayMs);
    };
    scheduleHide(SCROLLBAR_HIDE_DELAY_MS);
  }, []);
  useEffect(() => {
    return () => {
      if (listScrollFrameRef.current !== null) {
        window.cancelAnimationFrame(listScrollFrameRef.current);
        listScrollFrameRef.current = null;
      }
      if (scrollbarHideTimerRef.current !== null) {
        window.clearTimeout(scrollbarHideTimerRef.current);
        scrollbarHideTimerRef.current = null;
      }
      scrollbarElementRef.current?.removeAttribute("data-chat-scrollbar-active");
      scrollbarElementRef.current?.removeAttribute("data-chat-scrollbar-edge");
    };
  }, []);
  const handleListScroll = useCallback<NonNullable<MessagesTimelineProps["onMessagesScroll"]>>(
    (event) => {
      const target = scrollbarElementRef.current;
      if (
        target &&
        (target.hasAttribute("data-chat-scrollbar-active") ||
          target.hasAttribute("data-chat-scrollbar-edge") ||
          document.activeElement === target)
      ) {
        revealChatScrollbar(target);
      }
      onMessagesScroll?.(event);
      const state = readLegendListState(resolvedListRef);
      if (!state) {
        return;
      }
      tailExpansionScrollSuppressedRef.current = !state.isAtEnd;
      if (!state.isAtEnd) {
        clearTailExpansionScrollTimers();
      }
      onIsAtEndChange?.(state.isAtEnd);
      if (state.isAtEnd) {
        pendingInitialScrollToEndRef.current = false;
      }
      if (
        hasOlderMessages &&
        onLoadOlderMessages &&
        !state.isAtEnd &&
        !pendingInitialScrollToEndRef.current
      ) {
        const scroller = readLegendListScrollContainer(resolvedListRef);
        if (
          scroller &&
          scroller.scrollTop <= LOAD_OLDER_MESSAGES_SCROLL_THRESHOLD_PX &&
          scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop > 100
        ) {
          onLoadOlderMessages();
        }
      }
      if (!onTrailHighlightsChange || listScrollFrameRef.current !== null) {
        return;
      }
      listScrollFrameRef.current = window.requestAnimationFrame(() => {
        listScrollFrameRef.current = null;
        const frameState = readLegendListState(resolvedListRef);
        if (frameState) {
          emitTrailHighlightsForViewport(frameState.start, frameState.end);
        }
      });
    },
    [
      clearTailExpansionScrollTimers,
      emitTrailHighlightsForViewport,
      hasOlderMessages,
      onIsAtEndChange,
      onLoadOlderMessages,
      onMessagesScroll,
      onTrailHighlightsChange,
      resolvedListRef,
      revealChatScrollbar,
    ],
  );
  useEffect(() => {
    if (!hasOlderMessages || !onLoadOlderMessages || rows.length === 0) {
      return;
    }
    let secondFrameId: number | null = null;
    const firstFrameId = window.requestAnimationFrame(() => {
      secondFrameId = window.requestAnimationFrame(() => {
        secondFrameId = null;
        const scroller = readLegendListScrollContainer(resolvedListRef);
        if (
          scroller &&
          scroller.clientHeight > 0 &&
          scroller.scrollHeight <= scroller.clientHeight + 80
        ) {
          onLoadOlderMessages();
        }
      });
    });
    return () => {
      window.cancelAnimationFrame(firstFrameId);
      if (secondFrameId !== null) {
        window.cancelAnimationFrame(secondFrameId);
      }
    };
  }, [hasOlderMessages, onLoadOlderMessages, resolvedListRef, rows.length]);
  const suppressTailExpansionScroll = useCallback(() => {
    pendingInitialScrollToEndRef.current = false;
    tailExpansionScrollSuppressedRef.current = true;
    clearTailExpansionScrollTimers();
  }, [clearTailExpansionScrollTimers]);
  // Retries only keep an existing bottom stick; a user gesture must cancel every delayed re-stick.
  const handleMessagesPointerCancel = useCallback<
    NonNullable<MessagesTimelineProps["onMessagesPointerCancel"]>
  >(
    (event) => {
      clearTailExpansionScrollTimers();
      onMessagesPointerCancel?.(event);
    },
    [clearTailExpansionScrollTimers, onMessagesPointerCancel],
  );
  const handleMessagesPointerDown = useCallback<
    NonNullable<MessagesTimelineProps["onMessagesPointerDown"]>
  >(
    (event) => {
      pendingInitialScrollToEndRef.current = false;
      clearTailExpansionScrollTimers();
      if (event.currentTarget instanceof HTMLElement) {
        const rect = event.currentTarget.getBoundingClientRect();
        if (event.clientX >= rect.right - 20) {
          revealChatScrollbar(event.currentTarget);
        }
      }
      onMessagesPointerDown?.(event);
    },
    [clearTailExpansionScrollTimers, onMessagesPointerDown, revealChatScrollbar],
  );
  const handleMessagesTouchMove = useCallback<
    NonNullable<MessagesTimelineProps["onMessagesTouchMove"]>
  >(
    (event) => {
      suppressTailExpansionScroll();
      if (event.currentTarget instanceof HTMLElement) {
        revealChatScrollbar(event.currentTarget);
      }
      onMessagesTouchMove?.(event);
    },
    [onMessagesTouchMove, revealChatScrollbar, suppressTailExpansionScroll],
  );
  const handleMessagesTouchStart = useCallback<
    NonNullable<MessagesTimelineProps["onMessagesTouchStart"]>
  >(
    (event) => {
      clearTailExpansionScrollTimers();
      onMessagesTouchStart?.(event);
    },
    [clearTailExpansionScrollTimers, onMessagesTouchStart],
  );
  const handleMessagesWheel = useCallback<NonNullable<MessagesTimelineProps["onMessagesWheel"]>>(
    (event) => {
      suppressTailExpansionScroll();
      if (event.currentTarget instanceof HTMLElement) {
        revealChatScrollbar(event.currentTarget);
      }
      onMessagesWheel?.(event);
    },
    [onMessagesWheel, revealChatScrollbar, suppressTailExpansionScroll],
  );
  const handleEmbeddedScrollIntent = useCallback(
    (upward: boolean) => {
      suppressTailExpansionScroll();
      onEmbeddedScrollIntent?.(upward);
    },
    [onEmbeddedScrollIntent, suppressTailExpansionScroll],
  );
  const inlineVisualActions = useMemo(
    () => ({
      threadId: threadId ? ThreadId.makeUnsafe(threadId) : undefined,
      cwd: markdownCwd,
      onSendChoice: onSendVisualChoice,
      onOpenThread,
    }),
    [threadId, markdownCwd, onSendVisualChoice, onOpenThread],
  );
  const renderInlineVisual = useCallback(
    (visualId: string) => {
      const visual = inlineVisualsById.get(visualId);
      if (visual === undefined || !threadId) return null;
      return (
        <InlineVisual
          threadId={ThreadId.makeUnsafe(threadId)}
          visual={visual}
          actions={inlineVisualActions}
          onScrollIntent={handleEmbeddedScrollIntent}
        />
      );
    },
    [handleEmbeddedScrollIntent, inlineVisualActions, inlineVisualsById, threadId],
  );
  const resolveInlineVisualEmbed = useMemo(
    () => createInlineVisualEmbedResolverCache(inlineVisualOwners, renderInlineVisual),
    [inlineVisualOwners, renderInlineVisual],
  );
  const handleViewableItemsChanged = useCallback<
    NonNullable<ComponentProps<typeof LegendList>["onViewableItemsChanged"]>
  >(
    ({ viewableItems }) => {
      let topIndex = Number.POSITIVE_INFINITY;
      let bottomIndex = Number.NEGATIVE_INFINITY;
      for (const token of viewableItems) {
        if (token.isViewable) {
          topIndex = Math.min(topIndex, token.index);
          bottomIndex = Math.max(bottomIndex, token.index);
        }
      }
      emitTrailHighlightsForViewport(topIndex, bottomIndex);
    },
    [emitTrailHighlightsForViewport],
  );
  useEffect(() => {
    if (!onTrailHighlightsChange) {
      return;
    }
    const frameId = window.requestAnimationFrame(() => {
      const state = readLegendListState(resolvedListRef);
      if (state) {
        emitTrailHighlightsForViewport(state.start, state.end);
      }
    });
    return () => {
      window.cancelAnimationFrame(frameId);
    };
  }, [emitTrailHighlightsForViewport, onTrailHighlightsChange, resolvedListRef, rows.length]);
  const toggleFileListExpanded = useCallback(
    (turnId: TurnId) => {
      setExpandedFileListByTurnId((current) => ({
        ...current,
        [turnId]: !(current[turnId] ?? false),
      }));
    },
    [setExpandedFileListByTurnId],
  );
  const cancelUserMessageEdit = useCallback(() => {
    setEditingUserMessageId(null);
  }, [setEditingUserMessageId]);
  const startUserMessageEdit = useCallback(
    (messageId: MessageId) => {
      setEditingUserMessageId(messageId);
    },
    [setEditingUserMessageId],
  );
  const submitUserMessageEdit = useCallback(
    (messageId: MessageId, text: string, allowEmpty = false) => {
      if (!onEditUserMessage) {
        return Promise.resolve();
      }
      const nextText = text.trim();
      if (!nextText && !allowEmpty) {
        return Promise.resolve();
      }
      setSubmittingEditedUserMessageId(messageId);
      return Promise.resolve(onEditUserMessage(messageId, nextText))
        .then((saved) => {
          if (saved) {
            cancelUserMessageEdit();
          }
        })
        .finally(() => {
          setSubmittingEditedUserMessageId(null);
        });
    },
    [cancelUserMessageEdit, onEditUserMessage, setSubmittingEditedUserMessageId],
  );

  const renderSettledTurnHeader = (row: Extract<MessagesTimelineRow, { kind: "message" }>) => {
    const knownAbsoluteFilePaths = knownAbsoluteFilePathsForRow(row);
    const collapsedTurnItems = foldedTurnItems(row.collapsedTurnItems, liveSubagentRunEntryIds);
    const hasCollapsedWork = collapsedTurnItems.length > 0;
    const showsHeaderWithoutWork = turnHeaderShowsWithoutWork(row.turnHeader);
    const isCollapsedWorkExpanded = hasCollapsedWork
      ? (expandedCollapsedWork[row.message.id] ?? false)
      : false;
    const settledCollapseTransition = isCollapsedWorkExpanded
      ? undefined
      : settledTurnCollapseTransitions[row.message.id];
    const renderCollapsedTurnItem = (item: CollapsedTurnItem, keyPrefix: string) => {
      if (item.kind === "work") {
        const workRowKey = `${keyPrefix}:work:${row.message.id}:${item.id}`;
        return (
          <TimelineWorkEntryRow
            key={workRowKey}
            workEntry={item.entry}
            chatMetaFontSizePx={appTypographyScale.chatMetaPx}
            textFontSizePx={normalizedChatFontSizePx}
            density="compact"
            mutedProse
            markdownCwd={markdownCwd}
            threadId={threadId}
            onImageExpand={onImageExpand}
            timestampFormat={timestampFormat}
            {...(onOpenAgentActivity ? { onOpenAgentActivity } : {})}
            {...(onOpenAutomation ? { onOpenAutomation } : {})}
            {...(computerControlEnabled !== undefined ? { computerControlEnabled } : {})}
            {...(onEnableComputerControl ? { onEnableComputerControl } : {})}
          />
        );
      }
      return (
        <div
          key={`${keyPrefix}:narration:${row.message.id}:${item.id}`}
          className={cn("first:pt-0.5", MUTED_LABEL_TEXT_CLASS_NAME)}
          data-chat-find-narration-id={item.message.id}
          data-chat-find-document-id={item.message.id}
        >
          <ChatMarkdown
            text={item.message.text}
            cwd={markdownCwd}
            threadId={threadId}
            messageId={item.message.id}
            imageAttachments={item.message.attachments}
            previewVideoLinks
            directionMode="auto-blocks"
            isStreaming={false}
            style={{ ...chatTypographyStyle, color: MUTED_LABEL_TEXT_COLOR }}
            shareParse
            onImageExpand={onImageExpand}
            knownAbsoluteFilePaths={knownAbsoluteFilePaths}
            {...(onOpenThread ? { onOpenThread } : {})}
            {...threadFindMarkdownProps(findHighlight, item.message.id)}
          />
        </div>
      );
    };
    const renderCollapsedTurnLine = (line: CollapsedTurnLine, keyPrefix: string) => {
      if (line.kind === "item") return renderCollapsedTurnItem(line.item, keyPrefix);
      const summaryOverrideKey = `turn:${row.message.id}:${line.id}`;
      return (
        <ToolCallGroupSummaryRow
          key={`${keyPrefix}:tool-group:${row.message.id}:${line.id}`}
          summary={line.summary}
          open={toolGroupSummaryOverrides[summaryOverrideKey] ?? false}
          onToggle={(open) => setToolGroupSummaryOpen(summaryOverrideKey, open)}
          fontSizePx={normalizedChatFontSizePx}
          renderChildren={() => (
            <div className={WORK_ROW_DISCLOSED_CLASS_NAME}>
              {line.entries.map((entry) =>
                renderCollapsedTurnItem({ kind: "work", id: entry.id, entry }, keyPrefix),
              )}
            </div>
          )}
        />
      );
    };
    return (
      <>
        {settledCollapseTransition && (
          <div
            aria-hidden="true"
            inert
            className="pointer-events-none mb-3 select-none"
            data-settled-turn-collapse-transition="true"
          >
            <DisclosureRegion
              open={settledCollapseTransition.open}
              contentClassName={cn(WORK_ROW_STACK_CLASS_NAME, "pb-2.5")}
            >
              {collapsedTurnLines(settledCollapseTransition.items, t).map((line) =>
                renderCollapsedTurnLine(line, "settling-turn-close"),
              )}
            </DisclosureRegion>
          </div>
        )}
        {row.turnHeader && (hasCollapsedWork || showsHeaderWithoutWork) && !conversationOnly && (
          <div className="mb-1.5">
            {hasCollapsedWork ? (
              <Collapsible
                className="group/collapsed-work"
                open={isCollapsedWorkExpanded}
                onOpenChange={(open) => {
                  setCollapsedWorkExpanded(row.message.id, open);
                }}
              >
                <TurnHeaderLine
                  kind="settled"
                  header={row.turnHeader}
                  fontSize={chatTypographyStyle.fontSize}
                  disclosure={{
                    open: isCollapsedWorkExpanded,
                    renderTrigger: (content) => (
                      <CollapsibleTrigger
                        // ChatView's click anchor keeps this trigger's screen position while the height animates, so opening must not tail-scroll.
                        className="-ml-2 inline-flex min-w-0 max-w-full items-center rounded-[0.75rem] px-2 py-1 text-left leading-5 transition-colors duration-150 hover:bg-[var(--color-background-button-secondary-hover)] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {content}
                      </CollapsibleTrigger>
                    ),
                  }}
                />
                <CollapsiblePanel>
                  <div
                    className={disclosureContentClassName(
                      isCollapsedWorkExpanded,
                      cn(WORK_ROW_STACK_CLASS_NAME, "mt-2 border-l border-border pl-4"),
                    )}
                  >
                    {collapsedTurnLines(collapsedTurnItems, t).map((line) =>
                      renderCollapsedTurnLine(line, "collapsed-panel"),
                    )}
                  </div>
                </CollapsiblePanel>
              </Collapsible>
            ) : showsHeaderWithoutWork ? (
              <TurnHeaderLine
                kind="settled"
                header={row.turnHeader}
                fontSize={chatTypographyStyle.fontSize}
              />
            ) : null}
          </div>
        )}
      </>
    );
  };

  const renderWorkLines = (
    lines: ReadonlyArray<WorkLine>,
    options: {
      summaryKeyPrefix: string;
      renderEntry: (entry: WorkLogEntry, grouped: boolean) => ReactNode;
      groupId: string | null;
      expanded: boolean;
      overflowLabel: (hiddenCount: number) => string;
    },
  ) =>
    lines.map((line) => {
      if (line.kind === "entry") return options.renderEntry(line.entry, false);
      if (line.kind === "group") {
        const summaryKey = `${options.summaryKeyPrefix}:${line.id}`;
        return (
          <ToolCallGroupSummaryRow
            key={`tool-summary:${summaryKey}`}
            summary={line.summary}
            open={toolGroupSummaryOverrides[summaryKey] ?? false}
            onToggle={(open) => setToolGroupSummaryOpen(summaryKey, open)}
            fontSizePx={normalizedChatFontSizePx}
            renderChildren={() => (
              <div className={WORK_ROW_DISCLOSED_CLASS_NAME}>
                {line.entries.map((entry) => options.renderEntry(entry, true))}
              </div>
            )}
          />
        );
      }
      const { groupId } = options;
      if (groupId === null) return null;
      return (
        <div key={`work-overflow:${groupId}`} className="py-0.5">
          <button
            type="button"
            className={cn(
              "leading-5 transition-colors duration-150 hover:text-foreground",
              MUTED_LABEL_TEXT_CLASS_NAME,
            )}
            style={{ fontSize: `${normalizedChatFontSizePx}px` }}
            onClick={() => handleToggleWorkGroup(groupId)}
          >
            {options.expanded
              ? t("workspace:timeline_showLess")
              : options.overflowLabel(line.hiddenCount)}
          </button>
        </div>
      );
    });

  const renderSynaraThreadCreation = (
    creation: NonNullable<WorkLogEntry["synaraThreadCreation"]>,
  ) =>
    conversationOnly ? (
      <p key={creation.operationId} className="mt-2 flex flex-wrap gap-x-2 gap-y-1 text-ui">
        {creation.threads.map((thread) =>
          isHubTranscript ? (
            <HubThreadLink
              key={thread.threadId}
              threadId={ThreadId.makeUnsafe(thread.threadId)}
              onOpen={() => onOpenThread?.(ThreadId.makeUnsafe(thread.threadId))}
            >
              {thread.title}
            </HubThreadLink>
          ) : (
            <button
              key={thread.threadId}
              type="button"
              className="text-foreground underline decoration-foreground/30 underline-offset-2 hover:decoration-foreground/70"
              onClick={() => onOpenThread?.(ThreadId.makeUnsafe(thread.threadId))}
            >
              {thread.title}
            </button>
          ),
        )}
      </p>
    ) : (
      <div key={creation.operationId} className="mt-2 mb-4">
        <SynaraThreadCreationCard
          creation={creation}
          {...(onOpenThread
            ? {
                onOpenThread: (createdThreadId) =>
                  onOpenThread(ThreadId.makeUnsafe(createdThreadId)),
              }
            : {})}
        />
      </div>
    );

  const renderWorkRow = (row: Extract<MessagesTimelineRow, { kind: "work" }>) => (
    <>
      {row.groupedEntries.map((entry) =>
        entry.turnFailure ? (
          <TimelineTurnFailureBanner
            key={entry.id}
            entry={entry}
            threadId={threadId}
            volatileStore={volatileStore}
            timestampFormat={timestampFormat}
            recoverableTurnId={recoverableTurnId ?? null}
            onContinueFailedTurn={onContinueFailedTurn}
            onChangeRecoveryModel={onChangeRecoveryModel}
          />
        ) : null,
      )}
      {row.groupedEntries.map((workEntry) =>
        workEntry.providerHandoff ? (
          <ProviderHandoffDivider
            key={`provider-handoff:${workEntry.id}`}
            info={workEntry.providerHandoff}
          />
        ) : null,
      )}
      {!conversationOnly && (
        <TimelineStandaloneWorkSection
          row={row}
          volatileStore={volatileStore}
          isExpanded={expandedWorkGroupsState[row.id] ?? false}
          renderWorkLines={(entries, expanded) =>
            renderWorkLines(standaloneWorkLines(entries, expanded), {
              summaryKeyPrefix: row.id,
              renderEntry: (workEntry) => (
                <TimelineWorkEntryRow
                  key={`work-row:${workEntry.id}`}
                  workEntry={workEntry}
                  chatMetaFontSizePx={appTypographyScale.chatMetaPx}
                  textFontSizePx={normalizedChatFontSizePx}
                  density="compact"
                  markdownCwd={markdownCwd}
                  threadId={threadId}
                  onImageExpand={onImageExpand}
                  timestampFormat={timestampFormat}
                  {...(onOpenAgentActivity ? { onOpenAgentActivity } : {})}
                  {...(onOpenAutomation ? { onOpenAutomation } : {})}
                  {...(computerControlEnabled !== undefined ? { computerControlEnabled } : {})}
                  {...(onEnableComputerControl ? { onEnableComputerControl } : {})}
                />
              ),
              groupId: row.id,
              expanded,
              overflowLabel: (hiddenCount) => t("chat:showMore", { value0: hiddenCount }),
            })
          }
        />
      )}
      {synaraThreadCreationsOf(row.groupedEntries).map(renderSynaraThreadCreation)}
      {conversationOnly ? (
        <TimelineConversationOnlyWorkNotices
          row={row}
          threadId={threadId}
          onOpenThread={onOpenThread}
        />
      ) : null}
    </>
  );

  const renderMessageSegmentRow = (
    row: Extract<MessagesTimelineRow, { kind: "message-segment" }>,
  ) => {
    const segmentText = row.message.textSegments?.[row.segmentIndex]?.text ?? row.message.text;
    if (segmentText.trim().length === 0) return null;
    return (
      <div
        className="chat-message-segment flex flex-col gap-1.5"
        data-chat-find-document-id={row.message.id}
        data-chat-find-segment-index={row.segmentIndex}
      >
        <InlineVisualEmbedContext.Provider value={resolveInlineVisualEmbed(row.message.id)}>
          <HubAssistantMarkdown
            sourceMessageId={row.message.id}
            enabled={conversationOnly}
            text={segmentText}
            cwd={markdownCwd}
            threadId={threadId}
            messageId={`${row.message.id}:segment:${row.segmentIndex}`}
            imageAttachments={row.message.attachments}
            previewVideoLinks
            directionMode="auto-blocks"
            isStreaming={false}
            style={chatTypographyStyle}
            shareParse
            onImageExpand={onImageExpand}
            {...(onOpenThread ? { onOpenThread } : {})}
            {...threadFindMarkdownProps(findHighlight, row.message.id, row.segmentIndex)}
          />
        </InlineVisualEmbedContext.Provider>
      </div>
    );
  };

  const hubCoordinatorGroupOf = (row: MessagesTimelineRow) =>
    row.kind === "message" && row.message.role === "user" && !subagentThread
      ? hubThread?.coordinatorGroups.get(row.message.id)
      : undefined;

  const describeHubCoordinatorMessage = (
    row: AssistantMessageTimelineRow,
  ): HubThreadCoordinatorMessage => {
    const model = deriveUserMessageRowModel({
      row,
      crossTaskOrigin: null,
      firstUserMessageId,
      matesSourceMate: null,
      expandedUserMessagesById,
      editingUserMessageId,
      hasEditUserMessage: false,
    });
    return {
      id: row.message.id,
      text: hubWorkBriefFromPrompt(row.message.text) ?? model.userMessageText,
      attachments: (
        <TimelineUserAttachments
          rowId={row.id}
          renderedAssistantSelections={model.renderedAssistantSelections}
          renderedBrowserAnnotations={model.renderedBrowserAnnotations}
          renderedFileComments={model.displayedUserMessage.fileComments}
          renderedPastedTexts={model.displayedUserMessage.pastedTexts}
          renderedPullRequestContexts={model.displayedUserMessage.pullRequestContexts}
          userFiles={model.userFiles}
          userImages={model.userImages}
          showUserText={model.showUserText}
          resolvedTheme={resolvedTheme}
          onImageExpand={onImageExpand}
          onUserImageLoad={handleUserImageLoad}
        />
      ),
      actions: (
        <TimelineUserMessageFooter
          messageId={row.message.id}
          createdAt={row.message.createdAt}
          copyText={model.displayedUserMessage.copyText}
          canShowEditUserMessage={false}
          canRevertAgentWork={typeof row.revertTurnCount === "number"}
          timestampFormat={timestampFormat}
          formatLocale={formatLocale}
          chatMessageFooterStyle={chatMessageFooterStyle}
          volatileStore={volatileStore}
          onStartEdit={startUserMessageEdit}
          onRevert={onRevertUserMessage}
        />
      ),
    };
  };

  const renderHubCoordinatorRow = (
    group: HubThreadCoordinatorGroup,
    onViewCoordinator: () => void,
  ) => {
    const open = expandedUserMessagesById[group.id] ?? false;
    const messages = open
      ? structuralRows.flatMap((row) =>
          row.kind === "message" && group.messageIds.includes(row.message.id)
            ? [describeHubCoordinatorMessage(row)]
            : [],
        )
      : [];
    return (
      <HubThreadCoordinatorRow
        group={group}
        messages={messages}
        open={open}
        onToggle={() =>
          setExpandedUserMessagesById((previous) => ({
            ...previous,
            [group.id]: !(previous[group.id] ?? false),
          }))
        }
        onViewCoordinator={onViewCoordinator}
      />
    );
  };

  const renderUserMessageRow = (row: AssistantMessageTimelineRow) => {
    if (row.message.id.startsWith(MATE_DELEGATION_MESSAGE_PREFIX)) {
      return (
        <Suspense fallback={null}>
          <LazyMatesMessageFromRow messageId={row.message.id} />
        </Suspense>
      );
    }
    const model = deriveUserMessageRowModel({
      row,
      crossTaskOrigin,
      firstUserMessageId,
      matesSourceMate,
      expandedUserMessagesById,
      editingUserMessageId,
      hasEditUserMessage: Boolean(onEditUserMessage),
    });
    if (matesSourceMate && model.hubBrief !== null) {
      return (
        <Suspense fallback={null}>
          <LazyMatesHubBriefRow
            mate={matesSourceMate}
            brief={model.hubBrief}
            sentAt={row.message.createdAt}
            threadId={threadId ? ThreadId.makeUnsafe(threadId) : null}
          />
        </Suspense>
      );
    }
    if (subagentThread && row.message.dispatchOrigin === "agent") {
      return (
        <SubagentBriefCard
          parentTitle={subagentThread.parentTitle}
          text={model.userMessageText}
          timestamp={formatDayAwareTimestamp(
            row.message.createdAt,
            timestampFormat,
            undefined,
            formatLocale,
          )}
          markdownCwd={markdownCwd}
          textStyle={chatTypographyStyle}
        />
      );
    }
    const messageWorkItems = hubWorkItemsByMessageId?.get(row.message.id);
    const showNonCompletedTurnHeader =
      row.turnHeader !== undefined && row.turnHeader.outcome !== "completed" && !conversationOnly;
    return (
      <>
        <div className={cn("flex w-full flex-col", isHubTranscript ? "gap-7" : "gap-3")}>
          {model.showCrossTaskOrigin && crossTaskOrigin ? (
            <CrossTaskOriginLabel
              origin={crossTaskOrigin}
              {...(onOpenThread ? { onOpenSourceThread: onOpenThread } : {})}
            />
          ) : null}
          <div className="flex w-full justify-end">
            <div
              className={cn(
                "group flex flex-col items-end gap-1",
                isHubTranscript && "relative",
                model.isEditingThisMessage
                  ? "w-full max-w-full"
                  : isHubTranscript
                    ? "max-w-[85%]"
                    : "max-w-[75%]",
              )}
            >
              {model.showCrossTaskOrigin ? null : (
                <UserDispatchModeChip
                  dispatchMode={row.message.dispatchMode}
                  dispatchOrigin={row.message.dispatchOrigin}
                  hasLeadingMedia={model.hasLeadingMedia}
                />
              )}
              <TimelineUserAttachments
                rowId={row.id}
                renderedAssistantSelections={model.renderedAssistantSelections}
                renderedBrowserAnnotations={model.renderedBrowserAnnotations}
                renderedFileComments={model.displayedUserMessage.fileComments}
                renderedPastedTexts={model.displayedUserMessage.pastedTexts}
                renderedPullRequestContexts={model.displayedUserMessage.pullRequestContexts}
                userFiles={model.userFiles}
                userImages={model.userImages}
                showUserText={model.showUserText}
                resolvedTheme={resolvedTheme}
                onImageExpand={onImageExpand}
                onUserImageLoad={handleUserImageLoad}
              />
              <TimelineUserMessageContent
                row={row}
                model={model}
                volatileStore={volatileStore}
                submittingEditedUserMessageId={submittingEditedUserMessageId}
                userMessageTypographyStyle={userMessageTypographyStyle}
                userMessageBubbleBorderClass={userMessageBubbleBorderClass}
                isHubTranscript={isHubTranscript}
                normalizedChatFontSizePx={normalizedChatFontSizePx}
                resolvedTheme={resolvedTheme}
                markdownCwd={markdownCwd}
                findHighlight={findHighlight}
                onCancelEdit={cancelUserMessageEdit}
                onSubmitEdit={(messageId, text, allowEmpty) =>
                  void submitUserMessageEdit(messageId, text, allowEmpty)
                }
                onToggleExpanded={(messageId) => {
                  setExpandedUserMessagesById((previous) => ({
                    ...previous,
                    [messageId]: !(previous[messageId] ?? false),
                  }));
                }}
              />
              {!model.isEditingThisMessage && (
                <TimelineUserMessageFooter
                  messageId={row.message.id}
                  createdAt={row.message.createdAt}
                  copyText={model.displayedUserMessage.copyText}
                  canShowEditUserMessage={model.canShowEditUserMessage}
                  canRevertAgentWork={typeof row.revertTurnCount === "number"}
                  timestampFormat={timestampFormat}
                  formatLocale={formatLocale}
                  chatMessageFooterStyle={chatMessageFooterStyle}
                  volatileStore={volatileStore}
                  showAsHubBar={isHubTranscript}
                  onStartEdit={startUserMessageEdit}
                  onRevert={onRevertUserMessage}
                />
              )}
            </div>
          </div>
          {messageWorkItems?.length && !hubRowLayouts.get(row.id)?.threadLineMoved ? (
            <HubWorkItemRows
              items={messageWorkItems}
              placement="below"
              onOpenThread={onOpenThread}
            />
          ) : null}
        </div>
        {showNonCompletedTurnHeader && row.turnHeader ? (
          <div className="pt-2">
            <TurnHeaderLine
              kind="settled"
              header={row.turnHeader}
              fontSize={chatTypographyStyle.fontSize}
            />
          </div>
        ) : null}
      </>
    );
  };

  const renderAssistantMessageRow = (row: AssistantMessageTimelineRow) => {
    const context = deriveAssistantRowContext({
      row,
      liveSubagentRunEntryIds,
      goalAchievementByTurnId,
      subagentDeliveredMessageIds,
      timestampFormat,
      formatLocale,
    });
    const flags = resolveAssistantMessageFlags({
      row,
      pinnedMessageIds,
      canPinMessage,
      hasTogglePinMessage: Boolean(onTogglePinMessage),
      hasForkFromMessage: Boolean(onForkFromMessage),
    });
    const threadLineFrom = hubRowLayouts.get(row.id)?.threadLineFrom;
    const leadingWorkItems = threadLineFrom && hubWorkItemsByMessageId?.get(threadLineFrom);
    const responseActionClassName = context.responseContinues
      ? MESSAGE_HOVER_REVEAL_CLASS_NAME
      : undefined;
    const renderInlineWorkSlot = (
      entries: WorkLogEntry[],
      workGroupId: string | null,
      placement: "leading" | "inline",
    ) => {
      if (conversationOnly || context.hasCollapsedWork || entries.length === 0) return null;
      const expanded =
        workGroupId !== null ? (expandedWorkGroupsState[workGroupId] ?? false) : false;
      return (
        <TimelineAssistantInlineWorkSection
          entries={entries}
          workGroupId={workGroupId}
          placement={placement}
          expanded={expanded}
          volatileStore={volatileStore}
          renderLines={(lines) =>
            renderWorkLines(lines, {
              summaryKeyPrefix: `${placement}:${row.message.id}`,
              renderEntry: (workEntry, grouped) => (
                <TimelineWorkEntryRow
                  key={`${placement}-tool-row:${row.message.id}:${workEntry.id}`}
                  workEntry={workEntry}
                  chatMetaFontSizePx={appTypographyScale.chatMetaPx}
                  textFontSizePx={normalizedChatFontSizePx}
                  density="compact"
                  markdownCwd={markdownCwd}
                  threadId={threadId}
                  onImageExpand={onImageExpand}
                  timestampFormat={timestampFormat}
                  {...(onOpenAgentActivity ? { onOpenAgentActivity } : {})}
                  {...(onOpenAutomation ? { onOpenAutomation } : {})}
                  {...(computerControlEnabled !== undefined ? { computerControlEnabled } : {})}
                  {...(onEnableComputerControl ? { onEnableComputerControl } : {})}
                  {...(grouped || workEntry.tone === "tool"
                    ? {
                        fileDiffStatByPath: context.fileDiffStatByPath,
                        onOpenTurnDiff,
                        ...(context.turnSummary?.turnId
                          ? { turnId: context.turnSummary.turnId }
                          : {}),
                      }
                    : {})}
                />
              ),
              groupId: workGroupId,
              expanded,
              overflowLabel: (hiddenCount) => t("chat:moreToolCalls", { value0: hiddenCount }),
            })
          }
        />
      );
    };
    const renderedMarkdownText = resolveRenderedAssistantMarkdownText(
      resolveAssistantMessageDisplayText(row),
      conversationOnly,
      context.synaraThreadCreationRecaps,
    );
    const fileChangesCard =
      !conversationOnly && context.turnSummary && !row.assistantTurnInProgress ? (
        <TimelineTurnFileChangesCard
          turnSummary={context.turnSummary}
          fileListExpanded={expandedFileListByTurnId[context.turnSummary.turnId] ?? false}
          fileListHasMounted={Object.hasOwn(expandedFileListByTurnId, context.turnSummary.turnId)}
          workspaceRoot={workspaceRoot}
          editorKeybindings={editorKeybindings}
          installedEditors={installedEditors}
          fontSize={chatTypographyStyle.fontSize}
          onOpenTurnDiff={onOpenTurnDiff}
          onUndoTurnFiles={onUndoTurnFiles}
          onToggleFileListExpanded={toggleFileListExpanded}
        />
      ) : null;
    return (
      <>
        {row.turnHeaderRowId === undefined ? renderSettledTurnHeader(row) : null}
        {leadingWorkItems?.length ? (
          <div className="mb-2">
            <HubWorkItemRows
              items={leadingWorkItems}
              placement="above"
              onOpenThread={onOpenThread}
            />
          </div>
        ) : null}
        <div className={cn("group min-w-0", isHubTranscript ? "relative" : "py-0.5")}>
          {renderInlineWorkSlot(
            context.rawLeadingWorkEntries,
            row.leadingWorkGroupId ?? null,
            "leading",
          )}
          <TimelineAssistantPrimaryContent
            row={row}
            renderedMarkdownText={renderedMarkdownText}
            showHubCards={conversationOnly}
            resolveInlineVisualEmbed={resolveInlineVisualEmbed}
            markdownCwd={markdownCwd}
            threadId={threadId}
            chatTypographyStyle={chatTypographyStyle}
            onImageExpand={onImageExpand}
            knownAbsoluteFilePaths={context.knownAbsoluteFilePaths}
            onOpenThread={onOpenThread}
            findHighlight={findHighlight}
            onRespondToAsyncUserInput={onRespondToAsyncUserInput}
          />
          {renderInlineWorkSlot(
            context.rawInlineWorkEntries,
            row.inlineWorkGroupId ?? null,
            "inline",
          )}
          <TimelineAssistantSupplementalBlocks
            row={row}
            conversationOnly={conversationOnly}
            turnSummary={context.turnSummary}
            inlineEditedFilesFromTurnSummary={context.inlineEditedFilesFromTurnSummary}
            collapsedComputerActionEntries={context.collapsedComputerActionEntries}
            synaraThreadCreationRecaps={context.synaraThreadCreationRecaps}
            renderSynaraThreadCreation={renderSynaraThreadCreation}
            canvasTurnRecaps={context.canvasTurnRecaps}
            pinnedSubagentEntries={context.pinnedSubagentEntries}
            chatMetaFontSizePx={appTypographyScale.chatMetaPx}
            normalizedChatFontSizePx={normalizedChatFontSizePx}
            markdownCwd={markdownCwd}
            threadId={threadId}
            onImageExpand={onImageExpand}
            timestampFormat={timestampFormat}
            computerControlEnabled={computerControlEnabled}
            onEnableComputerControl={onEnableComputerControl}
            onOpenTurnDiff={onOpenTurnDiff}
            fileChangesCard={fileChangesCard}
          />
          <TimelineAssistantMessageFooter
            messageId={row.message.id}
            showCopy={flags.assistantCopyState.visible}
            copyText={flags.assistantCopyState.text ?? ""}
            showForkAction={flags.showForkAction}
            showPinToggle={flags.showPinToggle}
            messagePinned={flags.messagePinned}
            responseActionClassName={responseActionClassName}
            assistantMeta={context.assistantMeta}
            goalAchievement={context.goalAchievement}
            showDeliveredNote={context.showDeliveredNote}
            subagentThread={subagentThread}
            chatMessageFooterStyle={chatMessageFooterStyle}
            hubBar={isHubTranscript ? { createdAt: row.message.createdAt, timestampFormat } : null}
            onForkFromMessage={onForkFromMessage}
            onTogglePinMessage={onTogglePinMessage}
          />
          {isHubTranscript ? <HubConversationStartActions messageId={row.message.id} /> : null}
        </div>
      </>
    );
  };

  const renderRowBody = (
    row: MessagesTimelineRow,
    hubCoordinatorGroup: HubThreadCoordinatorGroup | undefined,
  ): ReactNode => {
    switch (row.kind) {
      case "work":
        return renderWorkRow(row);
      case "message-segment":
        return renderMessageSegmentRow(row);
      case "message":
        if (row.message.role !== "user") return renderAssistantMessageRow(row);
        return hubCoordinatorGroup && hubThread
          ? renderHubCoordinatorRow(hubCoordinatorGroup, hubThread.onViewCoordinator)
          : renderUserMessageRow(row);
      case "proposed-plan":
        return (
          <div className="min-w-0 py-0.5">
            <ProposedPlanCard
              planMarkdown={row.proposedPlan.planMarkdown}
              cwd={markdownCwd}
              workspaceRoot={workspaceRoot}
              chatTypographyStyle={chatTypographyStyle}
            />
          </div>
        );
      case "inline-visual":
        if (!threadId) return null;
        return (
          <>
            {row.turnHeaderSource ? renderSettledTurnHeader(row.turnHeaderSource) : null}
            <div className="min-w-0">
              <InlineVisual
                threadId={ThreadId.makeUnsafe(threadId)}
                visual={row.visual}
                actions={inlineVisualActions}
                onScrollIntent={handleEmbeddedScrollIntent}
              />
            </div>
          </>
        );
      case "user-input":
        return isHubTranscript ? (
          <HubAnsweredQuestions items={row.entry.userInputExchange} />
        ) : (
          <UserInputExchange
            items={row.entry.userInputExchange}
            chatTypographyStyle={chatTypographyStyle}
            answerTypographyStyle={userMessageTypographyStyle}
            labelStyle={chatMessageFooterStyle}
          />
        );
      case "working-header":
        if (conversationOnly) return null;
        return (
          <TimelineWorkingHeaderRow
            createdAt={row.createdAt}
            resumedBy={row.resumedBy ?? null}
            fontSize={chatTypographyStyle.fontSize}
            volatileStore={volatileStore}
          />
        );
      case "working":
        return (
          <TimelineWorkingRow
            row={row}
            volatileStore={volatileStore}
            chatFontSizePx={appTypographyScale.chatPx}
            threadId={threadId}
          />
        );
      case "worktree-setup":
        return (
          <DisclosureRegion open={row.open}>
            <div className="pt-0.5 pb-1">
              <WorktreeSetupCard
                steps={row.steps}
                pendingAction={worktreeSetupPendingAction}
                onResolve={onResolveWorktreeSetup}
              />
            </div>
          </DisclosureRegion>
        );
    }
  };

  const renderRowContent = (row: MessagesTimelineRow) => {
    const hubCoordinatorGroup = hubCoordinatorGroupOf(row);
    if (
      hubCoordinatorGroup &&
      row.kind === "message" &&
      row.message.id !== hubCoordinatorGroup.id
    ) {
      return <></>;
    }
    return (
      <TimelineRowShell
        row={row}
        volatileStore={volatileStore}
        enterAnimations={enterAnimations}
        observeTimelineRow={observeTimelineRow}
        highlighted={isTimelineRowHighlighted(row, highlightedMessageId)}
        hubLayout={
          isHubTranscript ? (hubRowLayouts.get(row.id) ?? HUB_TRANSCRIPT_ROW_DEFAULT) : null
        }
        timestampFormat={timestampFormat}
      >
        {forkDividerBeforeRowId === row.id ? forkSourceDivider : null}
        {renderRowBody(row, hubCoordinatorGroup)}
        <TimelineTurnEndMarker
          row={row}
          conversationOnly={conversationOnly}
          fontSize={chatTypographyStyle.fontSize}
        />
      </TimelineRowShell>
    );
  };

  const [rowRenderer] = useState(() => createTimelineRowRenderer(renderRowContent));
  primeTimelineRowRenderer(rowRenderer, renderRowContent);
  const renderTimelineItem = rowRenderer.render;

  const timelineExtraData = useMemo(
    () => ({
      t,
      formatLocale,
      resolvedTheme,
      normalizedChatFontSizePx,
      timestampFormat,
      conversationOnly,
      markdownCwd,
      workspaceRoot,
      threadId,
      forkDividerBeforeRowId,
      forkSourceDivider,
      recoverableTurnId,
      computerControlEnabled,
      worktreeSetupPendingAction,
      liveSubagentRunEntryIds,
      goalAchievementByTurnId,
      resolveInlineVisualEmbed,
      inlineVisualActions,
      isTemporaryThread,
      editorKeybindings,
      installedEditors,
      matesSourceMate,
      canPinMessage,
      onContinueFailedTurn,
      onChangeRecoveryModel,
      onOpenAgentActivity,
      onOpenAutomation,
      onEnableComputerControl,
      onOpenThread,
      onUndoTurnFiles,
      onEditUserMessage,
      onTogglePinMessage,
      onForkFromMessage,
      onRespondToAsyncUserInput,
      onResolveWorktreeSetup,
      hubWorkItemsByMessageId,
      hubThread,
      hubRowLayouts,
      crossTaskOrigin,
      subagentThread,
      subagentDeliveredMessageIds,
      editingUserMessageId,
      expandedCollapsedWork,
      expandedFileListByTurnId,
      expandedUserMessagesById,
      expandedWorkGroupsState,
      findHighlight,
      firstUserMessageId,
      highlightedMessageId,
      pinnedMessageIds,
      settledTurnCollapseTransitions,
      submittingEditedUserMessageId,
      toolGroupSummaryOverrides,
    }),
    [
      t,
      formatLocale,
      resolvedTheme,
      normalizedChatFontSizePx,
      timestampFormat,
      conversationOnly,
      markdownCwd,
      workspaceRoot,
      threadId,
      forkDividerBeforeRowId,
      forkSourceDivider,
      recoverableTurnId,
      computerControlEnabled,
      worktreeSetupPendingAction,
      liveSubagentRunEntryIds,
      goalAchievementByTurnId,
      resolveInlineVisualEmbed,
      inlineVisualActions,
      isTemporaryThread,
      editorKeybindings,
      installedEditors,
      matesSourceMate,
      canPinMessage,
      onContinueFailedTurn,
      onChangeRecoveryModel,
      onOpenAgentActivity,
      onOpenAutomation,
      onEnableComputerControl,
      onOpenThread,
      onUndoTurnFiles,
      onEditUserMessage,
      onTogglePinMessage,
      onForkFromMessage,
      onRespondToAsyncUserInput,
      onResolveWorktreeSetup,
      hubWorkItemsByMessageId,
      hubThread,
      hubRowLayouts,
      crossTaskOrigin,
      subagentThread,
      subagentDeliveredMessageIds,
      editingUserMessageId,
      expandedCollapsedWork,
      expandedFileListByTurnId,
      expandedUserMessagesById,
      expandedWorkGroupsState,
      findHighlight,
      firstUserMessageId,
      highlightedMessageId,
      pinnedMessageIds,
      settledTurnCollapseTransitions,
      submittingEditedUserMessageId,
      toolGroupSummaryOverrides,
    ],
  );
  const hasRenderableTranscriptContent =
    hasMessages || rows.length > 0 || canRenderForkSourceDivider;
  const hasScrollContainer = hasRenderableTranscriptContent || isWorking;
  useEffect(() => {
    if (!hasScrollContainer) return;
    const root = timelineRootRef.current;
    const scroller = root?.querySelector<HTMLElement>("[data-chat-scroll-container='true']");
    if (!scroller) return;
    scrollbarElementRef.current = scroller;
    let hoveringEdge = false;
    let cachedRightEdge: number | null = null;
    const insideTransformedCanvas = scroller.closest("[data-infinity-world]") !== null;
    const measureRightEdge = () => {
      cachedRightEdge = scroller.getBoundingClientRect().right;
    };
    const invalidateRightEdge = () => {
      cachedRightEdge = null;
    };
    const resizeObserver =
      typeof ResizeObserver === "function" ? new ResizeObserver(invalidateRightEdge) : null;
    resizeObserver?.observe(scroller);
    const setEdgeHover = (next: boolean) => {
      if (hoveringEdge === next) return;
      hoveringEdge = next;
      if (next) {
        scroller.setAttribute("data-chat-scrollbar-edge", "true");
      } else {
        scroller.removeAttribute("data-chat-scrollbar-edge");
      }
    };
    const handlePointerEnter = () => {
      measureRightEdge();
    };
    const handlePointerMove = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      if (cachedRightEdge === null || insideTransformedCanvas) {
        measureRightEdge();
      }
      setEdgeHover(event.clientX >= (cachedRightEdge ?? 0) - 20);
    };
    const handlePointerLeave = () => {
      cachedRightEdge = null;
      setEdgeHover(false);
    };
    window.addEventListener("resize", invalidateRightEdge, { passive: true });
    scroller.addEventListener("pointerenter", handlePointerEnter, { passive: true });
    scroller.addEventListener("pointermove", handlePointerMove, { passive: true });
    scroller.addEventListener("pointerleave", handlePointerLeave, { passive: true });
    return () => {
      resizeObserver?.disconnect();
      window.removeEventListener("resize", invalidateRightEdge);
      scroller.removeEventListener("pointerenter", handlePointerEnter);
      scroller.removeEventListener("pointermove", handlePointerMove);
      scroller.removeEventListener("pointerleave", handlePointerLeave);
      scroller.removeAttribute("data-chat-scrollbar-edge");
    };
  }, [hasScrollContainer]);
  if (!hasScrollContainer) {
    const emptyState = (
      <TimelineEmptyState historyHeader={historyHeader} emptyStateContent={emptyStateContent} />
    );
    return hubVariant ? (
      <div data-hub-conversation={hubVariant} className="contents">
        {emptyState}
      </div>
    ) : (
      emptyState
    );
  }

  const legendListScrollProps = resolveTimelineLegendListProps({
    tailAnchorMessageId,
    hasInheritedTailAnchor,
    readingTarget,
    readingIndex,
    anchoredEndSpace,
    followLiveOutput,
    tailAnchorSlideInFlight,
    listScrollStyle,
  });

  return (
    <InlineVisualActionsContext.Provider value={inlineVisualActions}>
      <InlineVisualEmbedContext.Provider value={null}>
        <HubTranscriptVariantContext.Provider value={hubVariant}>
          <div
            ref={timelineRootRef}
            className="contents"
            data-messages-timeline-root="true"
            data-hub-conversation={hubVariant ?? undefined}
          >
            <LegendList<MessagesTimelineRow>
              ref={resolvedListRef}
              data={rows}
              keyExtractor={extractTimelineRowKey}
              renderItem={renderTimelineItem}
              estimatedItemSize={90}
              drawDistance={TIMELINE_DRAW_DISTANCE_PX}
              getEstimatedItemSize={rowHeightHints.getEstimatedItemSize}
              onItemSizeChanged={rowHeightHints.onItemSizeChanged}
              extraData={timelineExtraData}
              {...legendListScrollProps}
              onClickCapture={onMessagesClickCapture}
              onMouseUp={onMessagesMouseUp}
              onPointerCancel={handleMessagesPointerCancel}
              onPointerDown={handleMessagesPointerDown}
              onPointerUp={onMessagesPointerUp}
              onScroll={handleListScroll}
              {...(onTrailHighlightsChange
                ? {
                    onViewableItemsChanged: handleViewableItemsChanged,
                    viewabilityConfig: TRAIL_VIEWABILITY_CONFIG,
                  }
                : {})}
              onTouchEnd={onMessagesTouchEnd}
              onTouchMove={handleMessagesTouchMove}
              onTouchStart={handleMessagesTouchStart}
              onWheel={handleMessagesWheel}
              data-chat-scroll-container="true"
              showsHorizontalScrollIndicator={false}
              ListFooterComponent={listFooter}
              ListHeaderComponent={historyHeader}
              className={cn(
                "scroll-edge-fade h-full overscroll-contain py-3 [scrollbar-gutter:stable] sm:py-4",
                ENVIRONMENT_CONTENT_INSET_MOTION_CLASS,
                isHubTranscript ? null : CHAT_COLUMN_GUTTER_CLASS_NAME,
              )}
            />
          </div>
        </HubTranscriptVariantContext.Provider>
      </InlineVisualEmbedContext.Provider>
    </InlineVisualActionsContext.Provider>
  );
});

type TimelineMessage = Extract<MessagesTimelineRow, { kind: "message" }>["message"];
type SettledTurnCollapseTransition = {
  open: boolean;
  items: readonly CollapsedTurnItem[];
};

const CACHEABLE_NON_MESSAGE_ROW_KINDS: ReadonlySet<MessagesTimelineRow["kind"]> = new Set([
  "message-segment",
  "proposed-plan",
  "user-input",
  "inline-visual",
]);

interface RowHeightRememberGuardState {
  readonly forkDividerBeforeRowId: string | null;
  readonly hasToolGroupSummaryOverrides: boolean;
  readonly expandedWorkGroupsState: Record<string, boolean>;
  readonly expandedUserMessagesById: Record<string, boolean>;
  readonly editingUserMessageId: MessageId | null;
  readonly submittingEditedUserMessageId: MessageId | null;
  readonly expandedCollapsedWork: Record<string, boolean>;
  readonly settledTurnCollapseTransitions: Record<string, SettledTurnCollapseTransition>;
  readonly hubWorkItemsByMessageId: ReadonlyMap<MessageId, readonly HubWorkItem[]> | undefined;
  readonly hubThread: HubThreadTranscript | null;
  readonly hubRowLayouts: ReadonlyMap<string, HubRowLayout>;
  readonly expandedFileListByTurnId: Record<string, boolean>;
}

function hasTransientMessageRowState(
  row: Extract<MessagesTimelineRow, { kind: "message" }>,
  state: RowHeightRememberGuardState,
): boolean {
  const messageId = row.message.id;
  if (
    state.hasToolGroupSummaryOverrides ||
    state.expandedUserMessagesById[messageId] ||
    state.editingUserMessageId === messageId ||
    state.submittingEditedUserMessageId === messageId ||
    state.expandedCollapsedWork[messageId] ||
    state.settledTurnCollapseTransitions[messageId] !== undefined ||
    state.hubWorkItemsByMessageId?.has(messageId) ||
    state.hubThread?.coordinatorGroups.has(messageId) ||
    hasHubCardFence(row.message.text)
  ) {
    return true;
  }
  if (row.leadingWorkGroupId && state.expandedWorkGroupsState[row.leadingWorkGroupId]) {
    return true;
  }
  if (row.inlineWorkGroupId && state.expandedWorkGroupsState[row.inlineWorkGroupId]) {
    return true;
  }
  const turnId = row.assistantTurnDiffSummary?.turnId;
  return Boolean(turnId && state.expandedFileListByTurnId[turnId]);
}

function canRememberTimelineRowHeight(
  row: MessagesTimelineRow,
  state: RowHeightRememberGuardState,
): boolean {
  const hubLayout = state.hubRowLayouts.get(row.id);
  if (
    row.id === state.forkDividerBeforeRowId ||
    hubLayout?.dividerAt ||
    (hubLayout &&
      (hubLayout.gap === "none" ||
        hubLayout.threadLineFrom !== undefined ||
        row.kind === "user-input"))
  ) {
    return false;
  }
  if (row.kind === "work") {
    return !state.expandedWorkGroupsState[row.id] && !state.hasToolGroupSummaryOverrides;
  }
  if (row.kind === "message") {
    return !hasTransientMessageRowState(row, state);
  }
  return CACHEABLE_NON_MESSAGE_ROW_KINDS.has(row.kind);
}
type SettledTurnCollapseTimer = {
  closeFrame: number | null;
  cleanupTimeout: number | null;
};

function sameTimelineStructure(
  previous: readonly MessagesTimelineRow[],
  next: readonly MessagesTimelineRow[],
): boolean {
  if (previous.length !== next.length) return false;
  for (let i = 0; i < next.length; i += 1) {
    const before = previous[i]!;
    const after = next[i]!;
    if (before === after) continue;
    if (before.id !== after.id || before.kind !== after.kind) return false;
    if (before.kind !== "message" || after.kind !== "message") continue;
    if (
      before.message.id !== after.message.id ||
      before.message.role !== after.message.role ||
      before.message.source !== after.message.source ||
      before.message.dispatchOrigin !== after.message.dispatchOrigin ||
      before.message.streaming !== after.message.streaming ||
      before.assistantTurnInProgress !== after.assistantTurnInProgress ||
      before.collapsedTurnItems !== after.collapsedTurnItems
    )
      return false;
  }
  return true;
}

function syncTimelineEnterIds(
  controller: TimelineEnterAnimationController,
  enteringUserMessageIds: ReadonlySet<MessageId>,
): void {
  controller.syncEnteringIds(enteringUserMessageIds);
}

function markTimelineExistingRows(
  controller: TimelineEnterAnimationController,
  rows: readonly MessagesTimelineRow[],
): void {
  controller.markExistingRows(
    rows.map((row) => ({
      id: row.id,
      userMessageId: row.kind === "message" && row.message.role === "user" ? row.message.id : null,
    })),
  );
}

const TimelineRowShell = memo(function TimelineRowShell(props: {
  row: MessagesTimelineRow;
  volatileStore: TimelineVolatileStore;
  enterAnimations: TimelineEnterAnimationController;
  observeTimelineRow: (element: HTMLElement | null) => (() => void) | void;
  highlighted: boolean;
  hubLayout: HubRowLayout | null;
  timestampFormat: TimestampFormat;
  children: ReactNode;
}) {
  const {
    row,
    volatileStore,
    enterAnimations,
    observeTimelineRow,
    highlighted,
    hubLayout,
    timestampFormat,
    children,
  } = props;
  const checkWorkYielded = row.kind === "work";
  const checkAssistantTail =
    row.kind === "message" && row.message.role === "assistant" && row.assistantTurnInProgress;
  const yieldedToLiveToolCall = useTimelineVolatileSelector(
    volatileStore,
    (snapshot) =>
      checkWorkYielded ? isWorkRowYieldedToLiveToolCall(row, snapshot.liveToolCallClaim) : false,
    checkWorkYielded,
  );
  const isLiveTailAssistant = useTimelineVolatileSelector(
    volatileStore,
    (snapshot) => (checkAssistantTail ? snapshot.tailContentRowId === row.id : false),
    checkAssistantTail,
  );
  const { messageId, messageRole, userMessageId, isAssistantMessage } =
    resolveTimelineRowMessageData(row);
  const attachRef = useCallback(
    (element: HTMLDivElement | null) => {
      enterAnimations.attachRow(row.id, userMessageId, element);
      return observeTimelineRow(element);
    },
    [enterAnimations, observeTimelineRow, row.id, userMessageId],
  );

  return (
    <div
      ref={attachRef}
      className={cn(
        hubLayout ? "hub-transcript-row" : [CHAT_COLUMN_FRAME_CLASS_NAME, "px-1"],
        "transition-colors duration-500 [contain:layout_style]",
        hubLayout
          ? null
          : resolveTimelineRowPaddingClass(row, yieldedToLiveToolCall, isLiveTailAssistant),
        isAssistantMessage ? "group/assistant" : null,
        highlighted ? "rounded-xl bg-[var(--color-background-elevated-secondary)]" : null,
      )}
      data-timeline-row-kind={row.kind}
      data-message-id={messageId}
      data-message-role={messageRole}
      data-hub-gap={hubLayout?.gap}
    >
      {hubLayout?.dividerAt ? (
        <HubConversationDateDivider at={hubLayout.dividerAt} timestampFormat={timestampFormat} />
      ) : null}
      {children}
    </div>
  );
});

const TimelineTurnFailureBanner = memo(function TimelineTurnFailureBanner(props: {
  entry: WorkLogEntry;
  threadId: string | null | undefined;
  volatileStore: TimelineVolatileStore;
  timestampFormat: TimestampFormat;
  recoverableTurnId: TurnId | null;
  onContinueFailedTurn: ((turnId: TurnId) => Promise<boolean>) | undefined;
  onChangeRecoveryModel: (() => void) | undefined;
}) {
  const {
    entry,
    threadId,
    volatileStore,
    timestampFormat,
    recoverableTurnId,
    onContinueFailedTurn,
    onChangeRecoveryModel,
  } = props;
  const turnRecoveryDisabled = useTimelineVolatileSelector(
    volatileStore,
    (snapshot) => snapshot.turnRecoveryDisabled,
  );
  const failure = entry.turnFailure;
  if (!failure) return null;
  if (failure.usageLimit) {
    return (
      <div data-turn-failure={entry.turnId ?? entry.id}>
        <UsageLimitPauseDivider
          provider={failure.provider}
          createdAt={entry.createdAt}
          cause={failure.cause}
          timestampFormat={timestampFormat}
          onContinue={
            entry.turnId && entry.turnId === recoverableTurnId && onContinueFailedTurn
              ? () => {
                  void onContinueFailedTurn(entry.turnId!);
                }
              : undefined
          }
          continueDisabled={turnRecoveryDisabled}
        />
      </div>
    );
  }
  if (failure.loginExpired) {
    return (
      <div data-turn-failure={entry.turnId ?? entry.id}>
        <ClaudeLoginExpiredDivider
          threadId={threadId ? ThreadId.makeUnsafe(threadId) : null}
          onContinue={
            entry.turnId && entry.turnId === recoverableTurnId && onContinueFailedTurn
              ? () => {
                  void onContinueFailedTurn(entry.turnId!);
                }
              : undefined
          }
          continueDisabled={turnRecoveryDisabled}
        />
      </div>
    );
  }
  return (
    <div data-turn-failure={entry.turnId ?? entry.id}>
      <ThreadErrorBanner
        title={entry.label}
        error={failure.message}
        {...(entry.turnId && entry.turnId === recoverableTurnId && onContinueFailedTurn
          ? {
              onContinue: () => {
                void onContinueFailedTurn(entry.turnId!);
              },
              ...(onChangeRecoveryModel ? { onChangeModel: onChangeRecoveryModel } : {}),
            }
          : {})}
        recoveryDisabled={turnRecoveryDisabled}
      />
    </div>
  );
});

const TimelineStandaloneWorkSection = memo(function TimelineStandaloneWorkSection(props: {
  row: Extract<MessagesTimelineRow, { kind: "work" }>;
  volatileStore: TimelineVolatileStore;
  isExpanded: boolean;
  renderWorkLines: (entries: WorkLogEntry[], expanded: boolean) => ReactNode;
}) {
  const { row, volatileStore, isExpanded, renderWorkLines } = props;
  const liveChunkId = useTimelineVolatileSelector(volatileStore, (snapshot) =>
    snapshot.liveToolCallClaim?.groupId === row.id ? snapshot.liveToolCallClaim.chunkId : null,
  );
  const liveEntryOnly = useTimelineVolatileSelector(volatileStore, (snapshot) =>
    snapshot.liveToolCallClaim?.groupId === row.id
      ? snapshot.liveToolCallClaim.entryOnly
      : undefined,
  );
  const groupedEntries = withoutLiveToolCallRun(
    standaloneWorkGroupListEntries(row.groupedEntries),
    liveChunkId,
    liveEntryOnly,
  );
  if (groupedEntries.length === 0) {
    return null;
  }
  return (
    <div className={WORK_ROW_STACK_CLASS_NAME}>{renderWorkLines(groupedEntries, isExpanded)}</div>
  );
});

const TimelineAssistantInlineWorkSection = memo(function TimelineAssistantInlineWorkSection(props: {
  entries: WorkLogEntry[];
  workGroupId: string | null;
  placement: "leading" | "inline";
  expanded: boolean;
  volatileStore: TimelineVolatileStore;
  renderLines: (lines: ReadonlyArray<WorkLine>) => ReactNode;
}) {
  const { entries, workGroupId, placement, expanded, volatileStore, renderLines } = props;
  const liveChunkId = useTimelineVolatileSelector(volatileStore, (snapshot) =>
    workGroupId !== null && snapshot.liveToolCallClaim?.groupId === workGroupId
      ? snapshot.liveToolCallClaim.chunkId
      : null,
  );
  const liveEntryOnly = useTimelineVolatileSelector(volatileStore, (snapshot) =>
    workGroupId !== null && snapshot.liveToolCallClaim?.groupId === workGroupId
      ? snapshot.liveToolCallClaim.entryOnly
      : undefined,
  );
  const activeTurnInProgress = useTimelineVolatileSelector(
    volatileStore,
    (snapshot) => snapshot.activeTurnInProgress,
  );
  const filteredEntries = withoutLiveToolCallRun(entries, liveChunkId, liveEntryOnly);
  const lines = inlineWorkLines(filteredEntries, {
    expanded,
    keep: activeTurnInProgress ? "last" : "first",
  });
  if (lines.length === 0) {
    return null;
  }
  return (
    <div className={cn(WORK_ROW_STACK_CLASS_NAME, placement === "leading" ? "mb-3.5" : "mt-3.5")}>
      {renderLines(lines)}
    </div>
  );
});

const TimelineUserEditFormSlot = memo(function TimelineUserEditFormSlot(props: {
  volatileStore: TimelineVolatileStore;
  initialValue: string;
  isSubmitting: boolean;
  allowEmpty: boolean;
  chatTypographyStyle: CSSProperties;
  borderClassName: string;
  onCancel: () => void;
  onSubmit: (value: string) => void;
}) {
  const isRevertingCheckpoint = useTimelineVolatileSelector(
    props.volatileStore,
    (snapshot) => snapshot.isRevertingCheckpoint,
  );
  return (
    <UserMessageEditForm
      initialValue={props.initialValue}
      disabled={props.isSubmitting || isRevertingCheckpoint}
      allowEmpty={props.allowEmpty}
      chatTypographyStyle={props.chatTypographyStyle}
      borderClassName={props.borderClassName}
      onCancel={props.onCancel}
      onSubmit={props.onSubmit}
    />
  );
});

const TimelineUserEditButton = memo(function TimelineUserEditButton(props: {
  messageId: MessageId;
  volatileStore: TimelineVolatileStore;
  onStartEdit: (messageId: MessageId) => void;
}) {
  const { t } = useTranslation();
  const { messageId, volatileStore, onStartEdit } = props;
  const isEditable = useTimelineVolatileSelector(
    volatileStore,
    (snapshot) => snapshot.latestEditableUserMessageId === messageId,
  );
  const isRevertingCheckpoint = useTimelineVolatileSelector(
    volatileStore,
    (snapshot) => snapshot.isRevertingCheckpoint,
  );
  if (!isEditable) {
    return null;
  }
  return (
    <MessageActionButton
      label={t("chat:timeline_editMessage")}
      tooltip={t("chat:timeline_editAndResend")}
      disabled={isRevertingCheckpoint}
      className={cn(
        MESSAGE_HOVER_REVEAL_CLASS_NAME,
        "disabled:text-[var(--color-text-foreground-tertiary)]",
      )}
      onClick={() => {
        const current = volatileStore.get();
        if (current.isRevertingCheckpoint || current.latestEditableUserMessageId !== messageId) {
          return;
        }
        onStartEdit(messageId);
      }}
    >
      <PencilIcon className={MESSAGE_ACTION_ICON_CLASS_NAME} />
    </MessageActionButton>
  );
});

const TimelineUserRevertButton = memo(function TimelineUserRevertButton(props: {
  messageId: MessageId;
  volatileStore: TimelineVolatileStore;
  onRevert: (messageId: MessageId) => void;
}) {
  const { t } = useTranslation();
  const { messageId, volatileStore, onRevert } = props;
  const disabled = useTimelineVolatileSelector(
    volatileStore,
    (snapshot) => snapshot.isRevertingCheckpoint || snapshot.isWorking,
  );
  return (
    <MessageActionButton
      label={t("chat:timeline_revertToThisMessage")}
      tooltip={t("chat:timeline_revertToThisMessage")}
      disabled={disabled}
      className={cn(
        MESSAGE_HOVER_REVEAL_CLASS_NAME,
        "disabled:text-[var(--color-text-foreground-tertiary)]",
      )}
      onClick={() => {
        const current = volatileStore.get();
        if (current.isWorking || current.isRevertingCheckpoint) {
          return;
        }
        onRevert(messageId);
      }}
    >
      <Undo2Icon className={MESSAGE_ACTION_ICON_CLASS_NAME} />
    </MessageActionButton>
  );
});

const TimelineWorkingHeaderRow = memo(function TimelineWorkingHeaderRow(props: {
  createdAt: string;
  resumedBy: Extract<MessagesTimelineRow, { kind: "working-header" }>["resumedBy"];
  fontSize: CSSProperties["fontSize"];
  volatileStore: TimelineVolatileStore;
}) {
  const nowIso = useTimelineVolatileSelector(props.volatileStore, (snapshot) => snapshot.nowIso);
  return (
    <TurnHeaderLine
      kind="live"
      startedAt={props.createdAt}
      nowLabel={nowIso ? (formatClockElapsed(props.createdAt, nowIso) ?? "0s") : null}
      resumedBy={props.resumedBy ?? null}
      fontSize={props.fontSize}
    />
  );
});

const TimelineWorkingRow = memo(function TimelineWorkingRow(props: {
  row: Extract<MessagesTimelineRow, { kind: "working" }>;
  volatileStore: TimelineVolatileStore;
  chatFontSizePx: number;
  threadId: string | null | undefined;
}) {
  const { row, volatileStore, chatFontSizePx, threadId } = props;
  const workingLabel = useTimelineVolatileSelector(
    volatileStore,
    (snapshot) => snapshot.workingLabel,
  );
  const workingIsThinking = useTimelineVolatileSelector(
    volatileStore,
    (snapshot) => snapshot.workingIsThinking,
  );
  const workingIsWaitingOnUser = useTimelineVolatileSelector(
    volatileStore,
    (snapshot) => snapshot.workingIsWaitingOnUser,
  );
  const hasLiveToolCallClaim = useTimelineVolatileSelector(
    volatileStore,
    (snapshot) => snapshot.liveToolCallClaim !== null,
  );
  const workingIcon =
    workingIsThinking || workingIsWaitingOnUser
      ? null
      : workingLabel === "Checking message delivery…"
        ? MessageDeliveryCheckIcon
        : ActivityLoadingIcon;
  const liveToolCallDisplay = hasLiveToolCallClaim ? (row.liveToolCall?.display ?? null) : null;
  const workingState = liveToolCallDisplay
    ? liveToolCallDisplay.tone === "failed"
      ? "tool-call-failed"
      : "tool-call"
    : workingIsWaitingOnUser
      ? "waiting"
      : workingIsThinking
        ? "thinking"
        : "label";
  const shimmers = workingState !== "tool-call-failed" && workingState !== "waiting";
  return (
    <div
      ref={syncAnimationsToTimelineOrigin}
      className={cn(
        "flex w-fit max-w-full items-center gap-2 py-1 leading-5 font-system-ui",
        shimmers ? "shimmer-group" : null,
        MUTED_LABEL_TEXT_CLASS_NAME,
      )}
      style={{ fontSize: `${chatFontSizePx}px` }}
      data-working-indicator="true"
      data-working-state={workingState}
    >
      {liveToolCallDisplay ? (
        <LiveToolCallLine
          entry={liveToolCallDisplay.entry}
          failed={liveToolCallDisplay.tone === "failed"}
          threadId={threadId}
        />
      ) : (
        <>
          {workingIcon ? (
            <span aria-hidden="true" className="flex shrink-0">
              {renderWorkEntryIcon(workingIcon, MESSAGE_ACTION_ICON_CLASS_NAME)}
            </span>
          ) : null}
          <span>{workingLabel}</span>
        </>
      )}
    </div>
  );
});

interface WorktreeSetupPresentation {
  snapshot: WorktreeSetupSnapshot;
  open: boolean;
}

function useWorktreeSetupPresentation(
  worktreeSetup: WorktreeSetupSnapshot | null,
): WorktreeSetupPresentation | null {
  const [presented, setPresented] = useState<WorktreeSetupPresentation | null>(null);
  const closeFrameRef = useRef<number | null>(null);
  const cleanupTimeoutRef = useRef<number | null>(null);

  const clearCloseTimers = useCallback(() => {
    if (closeFrameRef.current !== null) {
      window.cancelAnimationFrame(closeFrameRef.current);
      closeFrameRef.current = null;
    }
    if (cleanupTimeoutRef.current !== null) {
      window.clearTimeout(cleanupTimeoutRef.current);
      cleanupTimeoutRef.current = null;
    }
  }, []);

  useLayoutEffect(() => {
    reconcileWorktreeSetupPresentation({
      worktreeSetup,
      presented,
      clearCloseTimers,
      closeFrameRef,
      cleanupTimeoutRef,
      setPresented,
    });
  }, [worktreeSetup, presented, clearCloseTimers]);

  useLayoutEffect(() => clearCloseTimers, [clearCloseTimers]);

  return presented;
}

// Module helper (not compiled) keeps the synchronous open setState out of the compiled hook and keeps its order against the close timers.
function reconcileWorktreeSetupPresentation(params: {
  worktreeSetup: WorktreeSetupSnapshot | null;
  presented: WorktreeSetupPresentation | null;
  clearCloseTimers: () => void;
  closeFrameRef: RefObject<number | null>;
  cleanupTimeoutRef: RefObject<number | null>;
  setPresented: Dispatch<SetStateAction<WorktreeSetupPresentation | null>>;
}): void {
  const {
    worktreeSetup,
    presented,
    clearCloseTimers,
    closeFrameRef,
    cleanupTimeoutRef,
    setPresented,
  } = params;
  if (worktreeSetup) {
    clearCloseTimers();
    setPresented((current) =>
      current?.open && current.snapshot === worktreeSetup
        ? current
        : { snapshot: worktreeSetup, open: true },
    );
    return;
  }
  if (!presented?.open || closeFrameRef.current !== null) {
    return;
  }
  closeFrameRef.current = window.requestAnimationFrame(() => {
    closeFrameRef.current = null;
    setPresented((current) => (current?.open ? { ...current, open: false } : current));
    cleanupTimeoutRef.current = window.setTimeout(() => {
      cleanupTimeoutRef.current = null;
      setPresented(null);
    }, DISCLOSURE_TRANSITION_MS + DISCLOSURE_CLEANUP_BUFFER_MS);
  });
}

function useSettledTurnCollapseTransitions(
  rows: readonly MessagesTimelineRow[],
): Readonly<Record<string, SettledTurnCollapseTransition>> {
  const [transitions, setTransitions] = useState<Record<string, SettledTurnCollapseTransition>>({});
  const previousAssistantMessageIdsRef = useRef<ReadonlySet<string>>(new Set());
  const previousCollapsedItemsRef = useRef<ReadonlyMap<string, readonly CollapsedTurnItem[]>>(
    new Map(),
  );
  const watchedLiveMessageIdsRef = useRef(new Set<string>());
  const timersRef = useRef(new Map<string, SettledTurnCollapseTimer>());

  const clearTransitionTimer = useCallback((messageId: string) => {
    const timer = timersRef.current.get(messageId);
    if (!timer) {
      return;
    }
    if (timer.closeFrame !== null) {
      window.cancelAnimationFrame(timer.closeFrame);
    }
    if (timer.cleanupTimeout !== null) {
      window.clearTimeout(timer.cleanupTimeout);
    }
    timersRef.current.delete(messageId);
  }, []);

  const scheduleTransitionClose = useCallback(
    (messageId: string) => {
      clearTransitionTimer(messageId);
      const closeFrame = window.requestAnimationFrame(() => {
        const timer = timersRef.current.get(messageId);
        if (!timer) {
          return;
        }
        timersRef.current.set(messageId, { ...timer, closeFrame: null });
        setTransitions((current) => {
          const transition = current[messageId];
          if (!transition || !transition.open) {
            return current;
          }
          return {
            ...current,
            [messageId]: { ...transition, open: false },
          };
        });

        const cleanupTimeout = window.setTimeout(() => {
          timersRef.current.delete(messageId);
          setTransitions((current) => {
            if (!current[messageId]) {
              return current;
            }
            const next = { ...current };
            delete next[messageId];
            return next;
          });
        }, DISCLOSURE_TRANSITION_MS + DISCLOSURE_CLEANUP_BUFFER_MS);
        timersRef.current.set(messageId, { closeFrame: null, cleanupTimeout });
      });
      timersRef.current.set(messageId, { closeFrame, cleanupTimeout: null });
    },
    [clearTransitionTimer],
  );

  useLayoutEffect(() => {
    applySettledTurnCollapseTransitions({
      rows,
      previousAssistantMessageIdsRef,
      previousCollapsedItemsRef,
      watchedLiveMessageIdsRef,
      clearTransitionTimer,
      scheduleTransitionClose,
      setTransitions,
    });
  }, [clearTransitionTimer, rows, scheduleTransitionClose]);

  useEffect(
    () => () => {
      for (const messageId of Array.from(timersRef.current.keys())) {
        clearTransitionTimer(messageId);
      }
    },
    [clearTransitionTimer],
  );

  return transitions;
}

// Module helper (not compiled): the open state must commit before scheduleTransitionClose schedules the closing rAF.
function applySettledTurnCollapseTransitions(params: {
  rows: readonly MessagesTimelineRow[];
  previousAssistantMessageIdsRef: RefObject<ReadonlySet<string>>;
  previousCollapsedItemsRef: RefObject<ReadonlyMap<string, readonly CollapsedTurnItem[]>>;
  watchedLiveMessageIdsRef: RefObject<Set<string>>;
  clearTransitionTimer: (messageId: string) => void;
  scheduleTransitionClose: (messageId: string) => void;
  setTransitions: Dispatch<SetStateAction<Record<string, SettledTurnCollapseTransition>>>;
}): void {
  const {
    rows,
    previousAssistantMessageIdsRef,
    previousCollapsedItemsRef,
    watchedLiveMessageIdsRef,
    clearTransitionTimer,
    scheduleTransitionClose,
    setTransitions,
  } = params;
  const currentAssistantMessageIds = new Set<string>();
  const currentCollapsed = new Map<string, readonly CollapsedTurnItem[]>();
  const watchedLiveMessageIds = watchedLiveMessageIdsRef.current;

  for (const row of rows) {
    if (row.kind !== "message" || row.message.role !== "assistant") {
      continue;
    }
    const messageId = row.message.id;
    currentAssistantMessageIds.add(messageId);
    if (row.assistantTurnInProgress || row.message.streaming) {
      watchedLiveMessageIds.add(messageId);
    }
    if (row.collapsedTurnItems && row.collapsedTurnItems.length > 0) {
      currentCollapsed.set(messageId, row.collapsedTurnItems);
    }
  }

  for (const messageId of watchedLiveMessageIds) {
    if (!currentAssistantMessageIds.has(messageId)) {
      watchedLiveMessageIds.delete(messageId);
    }
  }

  const previousAssistantMessageIds = previousAssistantMessageIdsRef.current;
  const previousCollapsedItems = previousCollapsedItemsRef.current;
  const startedTransitions: Array<{
    messageId: string;
    items: readonly CollapsedTurnItem[];
  }> = [];

  for (const [messageId, items] of currentCollapsed) {
    if (
      watchedLiveMessageIds.has(messageId) &&
      previousAssistantMessageIds.has(messageId) &&
      !previousCollapsedItems.has(messageId)
    ) {
      startedTransitions.push({ messageId, items });
    }
  }

  previousAssistantMessageIdsRef.current = currentAssistantMessageIds;
  previousCollapsedItemsRef.current = currentCollapsed;

  setTransitions((current) => {
    let next: Record<string, SettledTurnCollapseTransition> | null = null;
    const ensureNext = () => {
      next ??= { ...current };
      return next;
    };

    for (const messageId of Object.keys(current)) {
      if (!currentCollapsed.has(messageId)) {
        clearTransitionTimer(messageId);
        delete ensureNext()[messageId];
      }
    }

    for (const transition of startedTransitions) {
      ensureNext()[transition.messageId] = {
        open: true,
        items: transition.items,
      };
    }

    return next ?? current;
  });

  for (const transition of startedTransitions) {
    scheduleTransitionClose(transition.messageId);
  }
}

function useOptionalEventCallback<Args extends unknown[], Result>(
  callback: ((...args: Args) => Result) | undefined,
): ((...args: Args) => Result) | undefined {
  const stableCallback = useStableCallback((...args: Args) => callback!(...args));
  return callback ? stableCallback : undefined;
}

type MessageTimelineRow = Extract<MessagesTimelineRow, { kind: "message" }>;
type FileDiffStat = { additions: number; deletions: number };

const EMPTY_FILE_DIFF_STATS: ReadonlyMap<string, FileDiffStat> = new Map();
const knownAbsoluteFilePathsByRow = new WeakMap<MessageTimelineRow, string[]>();
const fileDiffStatsByTurnSummary = new WeakMap<
  TurnDiffSummary,
  ReadonlyMap<string, FileDiffStat>
>();

function knownAbsoluteFilePathsForRow(row: MessageTimelineRow): string[] {
  const cached = knownAbsoluteFilePathsByRow.get(row);
  if (cached) return cached;
  const paths = collectAbsoluteFilePathsFromWorkEntries([
    ...(row.leadingWorkEntries ?? []),
    ...(row.inlineWorkEntries ?? []),
    ...(row.collapsedTurnItems ?? []).flatMap((item) => (item.kind === "work" ? [item.entry] : [])),
  ]);
  knownAbsoluteFilePathsByRow.set(row, paths);
  return paths;
}

function fileDiffStatByPathForTurnSummary(
  turnSummary: TurnDiffSummary | undefined,
): ReadonlyMap<string, FileDiffStat> {
  if (!turnSummary) return EMPTY_FILE_DIFF_STATS;
  const cached = fileDiffStatsByTurnSummary.get(turnSummary);
  if (cached) return cached;
  const stats = new Map(
    turnSummary.files.map((file) => [
      file.path,
      { additions: file.additions ?? 0, deletions: file.deletions ?? 0 },
    ]),
  );
  fileDiffStatsByTurnSummary.set(turnSummary, stats);
  return stats;
}

// Module scope: the per-message cache is written while rows render, which React Compiler rejects inside a component.
function createInlineVisualEmbedResolverCache(
  owners: ReadonlyMap<string, string>,
  renderInlineVisual: (visualId: string) => ReactNode,
): (messageId: string) => (visualId: string) => ReactNode {
  const resolvers = new Map<string, (visualId: string) => ReactNode>();
  return (messageId) => {
    let resolver = resolvers.get(messageId);
    if (!resolver) {
      resolver = (visualId) =>
        owners.get(visualId) === messageId ? renderInlineVisual(visualId) : null;
      resolvers.set(messageId, resolver);
    }
    return resolver;
  };
}

const UserImageAttachmentThumbnail = memo(function UserImageAttachmentThumbnail(props: {
  image: Extract<NonNullable<TimelineMessage["attachments"]>[number], { type: "image" }>;
  userImages: Array<
    Extract<NonNullable<TimelineMessage["attachments"]>[number], { type: "image" }>
  >;
  onImageExpand: (preview: ExpandedImagePreview) => void;
  onTimelineImageLoad: () => void;
  resolvedTheme: "light" | "dark";
}) {
  const { t } = useTranslation();
  const tileUrl = props.image.thumbnailUrl ?? props.image.previewUrl;

  const {
    ref: imageRef,
    src: imageSrc,
    error: imageError,
    onLoad: onImageLoad,
    onError: onImageError,
  } = useExecutionImageSource(tileUrl);
  return (
    <button
      type="button"
      className="flex size-15 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-border bg-background/82 text-left shadow-[0_1px_0_rgba(255,255,255,0.2)_inset] transition-colors hover:bg-background/94"
      aria-label={t("chat:preview", { value0: props.image.name })}
      title={props.image.name}
      onClick={() => {
        const preview = buildExpandedImagePreview(props.userImages, props.image.id);
        if (!preview) return;
        props.onImageExpand(preview);
      }}
    >
      {tileUrl && !imageError ? (
        <img
          ref={imageRef}
          src={imageSrc}
          alt={props.image.name}
          loading="lazy"
          decoding="async"
          className="size-full object-cover"
          onLoad={(event) => {
            if (onImageLoad(event)) props.onTimelineImageLoad();
          }}
          onError={(event) => {
            if (onImageError(event)) props.onTimelineImageLoad();
          }}
        />
      ) : (
        <div className="flex size-full items-center justify-center">
          <FileEntryIcon
            pathValue={props.image.name}
            kind="file"
            theme={props.resolvedTheme}
            className="size-4 opacity-70"
          />
        </div>
      )}
    </button>
  );
});

function renderFindWrappedText(
  text: string,
  keyPrefix: string,
  query: string | undefined,
  activeRange: { startOffset: number; endOffset: number } | null,
  sourceOffset = 0,
): ReactNode {
  if (!query) {
    return text;
  }
  const parts = splitTextWithFindMatches(text, query, activeRange, sourceOffset);
  if (parts.length === 1 && !parts[0]!.match) {
    return text;
  }
  return parts.map((part, partIndex) =>
    part.match ? (
      <span
        key={`${keyPrefix}:${partIndex}`}
        className={part.active ? "chat-find-match chat-find-match-active" : "chat-find-match"}
        data-chat-find-match={part.active ? "active" : "true"}
        data-chat-find-start={part.startOffset}
      >
        {part.text}
      </span>
    ) : (
      part.text
    ),
  );
}

function renderUserMessageInlineText(
  text: string,
  keyPrefix: string,
  resolvedTheme: "light" | "dark",
  mentionReferences: ReadonlyArray<ProviderMentionReference> = [],
  findQuery?: string,
  findActiveRange: { startOffset: number; endOffset: number } | null = null,
): ReactNode[] {
  let sourceOffset = 0;
  return splitPromptIntoDisplaySegments(text, mentionReferences).flatMap((segment, index) => {
    const key = `${keyPrefix}:${index}`;
    if (segment.type === "text") {
      const content =
        segment.text.length > 0
          ? [
              <span key={`${key}:text`}>
                {renderFindWrappedText(
                  segment.text,
                  `${key}:find`,
                  findQuery,
                  findActiveRange,
                  sourceOffset,
                )}
              </span>,
            ]
          : [];
      sourceOffset += segment.text.length;
      return content;
    }
    if (segment.type === "skill") {
      const chip = <InlineSkillChip skillName={segment.name} />;
      const highlighted =
        findQuery && collectCaseInsensitiveSubstringRanges(segment.name, findQuery).length > 0 ? (
          <span
            key={`${key}:skill`}
            className="chat-find-match"
            data-chat-find-match="true"
            data-chat-find-start={sourceOffset}
          >
            {chip}
          </span>
        ) : (
          <span key={`${key}:skill`}>{chip}</span>
        );
      sourceOffset += segment.name.length;
      return [highlighted];
    }
    if (segment.type === "mention") {
      return [
        <InlineMentionChip
          key={`${key}:mention`}
          path={segment.path}
          theme={resolvedTheme}
          mentionReferences={mentionReferences}
          {...(segment.kind ? { kind: segment.kind } : {})}
        />,
      ];
    }
    if (segment.type === "agent-mention") {
      return [<InlineAgentChip key={`${key}:agent`} alias={segment.alias} color={segment.color} />];
    }
    if (segment.type === "link") {
      return [<InlineLinkChip key={`${key}:link`} url={segment.url} interactive />];
    }
    if (segment.type === "slash-command") {
      return [<InlineSlashCommandChip key={`${key}:command`} command={segment.command} />];
    }
    return [];
  });
}

function hasOnlyInlineSkillChips(
  text: string,
  mentionReferences: ReadonlyArray<ProviderMentionReference> = [],
): boolean {
  const segments = splitPromptIntoDisplaySegments(text, mentionReferences);
  let skillCount = 0;

  for (const segment of segments) {
    if (segment.type === "skill") {
      skillCount += 1;
      continue;
    }
    if (segment.type === "text" && segment.text.trim().length === 0) {
      continue;
    }
    return false;
  }

  return skillCount > 0;
}

const UserMessageEditForm = memo(function UserMessageEditForm(props: {
  initialValue: string;
  disabled: boolean;
  allowEmpty: boolean;
  chatTypographyStyle: CSSProperties;
  borderClassName: string;
  onCancel: () => void;
  onSubmit: (value: string) => void;
}) {
  const { t } = useTranslation();

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [draft, setDraft] = useState(props.initialValue);
  const canSubmit = canSubmitUserMessageEdit({
    draft,
    allowEmpty: props.allowEmpty,
    disabled: props.disabled,
  });

  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) {
      return;
    }
    textarea.focus();
    textarea.setSelectionRange(textarea.value.length, textarea.value.length);
  }, []);

  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) {
      return;
    }
    textarea.style.height = "auto";
    textarea.style.height = `${textarea.scrollHeight}px`;
  }, [draft]);

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      props.onCancel();
      return;
    }
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      if (canSubmit) {
        props.onSubmit(draft);
      }
    }
  };

  return (
    <form
      className={cn(
        "w-full",
        USER_MESSAGE_BUBBLE_BACKGROUND_CLASS_NAME,
        USER_MESSAGE_BUBBLE_RADIUS_CLASS_NAME,
        props.borderClassName,
        USER_MESSAGE_BUBBLE_SHELL_CHROME_CLASS_NAME,
      )}
      onSubmit={(event) => {
        event.preventDefault();
        if (canSubmit) {
          props.onSubmit(draft);
        }
      }}
    >
      <textarea
        ref={textareaRef}
        value={draft}
        disabled={props.disabled}
        rows={1}
        aria-label={t("chat:timeline_editMessage")}
        className="max-h-60 min-h-0 w-full resize-none overflow-y-auto border-0 bg-transparent p-0 font-system-ui text-foreground outline-none placeholder:text-[var(--color-text-foreground-tertiary)] disabled:opacity-70"
        style={props.chatTypographyStyle}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={handleKeyDown}
      />
      <div className="mt-2 flex justify-end gap-2">
        <Button
          type="button"
          size="xs"
          variant="outline"
          className="rounded-full px-2.5"
          style={props.chatTypographyStyle}
          disabled={props.disabled}
          onClick={props.onCancel}
        >
          {t("common:form_cancel")}
        </Button>
        <Button
          type="submit"
          size="xs"
          className="rounded-full px-2.5"
          style={props.chatTypographyStyle}
          disabled={!canSubmit}
        >
          {t("chat:send")}
        </Button>
      </div>
    </form>
  );
});

const UserMessageBody = memo(function UserMessageBody(props: {
  text: string;
  mentionReferences: ReadonlyArray<ProviderMentionReference>;
  terminalContexts: ParsedTerminalContextEntry[];
  chatTypographyStyle: CSSProperties;
  resolvedTheme: "light" | "dark";
  markdownCwd: string | undefined;
  findQuery?: string;
  findActiveRange?: { startOffset: number; endOffset: number } | null;
}) {
  if (props.terminalContexts.length > 0) {
    const markdownText = resolveUserMessageMarkdownText(props.text, props.terminalContexts);
    if (markdownText.length === 0) {
      return null;
    }
    return (
      <ChatMarkdown
        text={markdownText}
        cwd={props.markdownCwd}
        directionMode="auto-blocks"
        variant="user"
        mentionReferences={props.mentionReferences}
        terminalContexts={props.terminalContexts}
        className="font-system-ui wrap-break-word"
        style={props.chatTypographyStyle}
        findQuery={props.findQuery}
        findActiveRange={props.findActiveRange}
      />
    );
  }

  if (props.text.length === 0) {
    return null;
  }

  if (
    props.terminalContexts.length === 0 &&
    hasOnlyInlineSkillChips(props.text, props.mentionReferences)
  ) {
    return (
      <div
        className="flex max-w-full min-w-0 items-center leading-none text-foreground [&>span]:translate-y-0"
        style={props.chatTypographyStyle}
      >
        {renderUserMessageInlineText(
          props.text,
          "user-message-inline-chip-only",
          props.resolvedTheme,
          props.mentionReferences,
          props.findQuery,
          props.findActiveRange ?? null,
        )}
      </div>
    );
  }

  return (
    <ChatMarkdown
      variant="user"
      text={props.text}
      cwd={props.markdownCwd}
      directionMode="auto-blocks"
      isStreaming={false}
      shareParse
      mentionReferences={props.mentionReferences}
      className="font-system-ui"
      style={props.chatTypographyStyle}
      findQuery={props.findQuery}
      findActiveRange={props.findActiveRange}
    />
  );
});

function UserInputExchange(props: {
  items: ReadonlyArray<WorkLogUserInputExchangeItem>;
  chatTypographyStyle: CSSProperties;
  answerTypographyStyle: CSSProperties;
  labelStyle: CSSProperties;
}) {
  const { t } = useTranslation();

  return (
    <div className="flex min-w-0 flex-col gap-2 py-0.5">
      {props.items.map((item) => {
        const compact =
          item.answer !== null &&
          item.options.length > 0 &&
          item.header.trim() === item.question.trim();
        const answer = (
          <p className="whitespace-pre-wrap break-words" style={props.answerTypographyStyle}>
            {item.answer ?? t("chat:noAnswer")}
          </p>
        );
        return (
          <div key={item.id} className="flex min-w-0 flex-col gap-2">
            <div className={cn(USER_INPUT_EXCHANGE_BUBBLE_CLASS_NAME, "self-start")}>
              {!compact && (
                <p className={MUTED_LABEL_TEXT_CLASS_NAME} style={props.labelStyle}>
                  {item.header}
                </p>
              )}
              <p className="whitespace-pre-wrap break-words" style={props.chatTypographyStyle}>
                {item.question}
              </p>
              {compact
                ? answer
                : item.options.length > 0 && (
                    <p className="text-muted-foreground" style={props.labelStyle}>
                      {item.options.join(" · ")}
                    </p>
                  )}
            </div>
            {!compact && (
              <div className={cn(USER_INPUT_EXCHANGE_BUBBLE_CLASS_NAME, "self-end")}>
                <p className={MUTED_LABEL_TEXT_CLASS_NAME} style={props.labelStyle}>
                  {t("chat:answer")}
                </p>
                {answer}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
