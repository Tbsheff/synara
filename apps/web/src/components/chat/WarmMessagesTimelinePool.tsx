import { type LegendListRef } from "@legendapp/list/react";
import { type ThreadId } from "@synara/contracts";
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type RefObject,
} from "react";

import { subscribeThreadDetailEvictions } from "~/threadDetailSubscriptionRetention";
import { THREAD_SWITCH_ENTER_CLASS, THREAD_SWITCH_MOTION_CLASS } from "~/lib/disclosureMotion";
import { cn } from "~/lib/utils";
import { MessagesTimeline, type MessagesTimelineController } from "./MessagesTimeline";
import type { ActiveTrailSnapshot } from "./messageTrail.logic";

export const MAX_WARM_TIMELINES = 8;
export const MAX_SECONDARY_WARM_TIMELINES = 4;

export interface WarmTimelinePoolState {
  readonly retainedIds: readonly string[];
  readonly lruOrder: readonly string[];
}

export function retainWarmTimelineSlot(
  state: WarmTimelinePoolState,
  activeThreadId: string,
  maxSize: number = MAX_WARM_TIMELINES,
): WarmTimelinePoolState {
  const nextOrder = state.lruOrder.filter((id) => id !== activeThreadId);
  nextOrder.push(activeThreadId);
  const evicted = new Set<string>();
  while (nextOrder.length > maxSize) {
    const oldest = nextOrder.shift();
    if (oldest && oldest !== activeThreadId) {
      evicted.add(oldest);
    }
  }
  const hasActive = state.retainedIds.includes(activeThreadId);
  const hasEvicted = evicted.size > 0 && state.retainedIds.some((id) => evicted.has(id));
  if (hasActive && !hasEvicted) {
    return { retainedIds: state.retainedIds, lruOrder: nextOrder };
  }
  const nextRetained = state.retainedIds.filter((id) => !evicted.has(id));
  if (!hasActive) {
    nextRetained.push(activeThreadId);
  }
  return { retainedIds: nextRetained, lruOrder: nextOrder };
}

const mountedWarmTimelineCountByThreadId = new Map<string, number>();

export function isWarmTimelineThread(threadId: string): boolean {
  return (mountedWarmTimelineCountByThreadId.get(threadId) ?? 0) > 0;
}

function registerWarmTimelineThread(threadId: string): void {
  mountedWarmTimelineCountByThreadId.set(
    threadId,
    (mountedWarmTimelineCountByThreadId.get(threadId) ?? 0) + 1,
  );
}

function unregisterWarmTimelineThread(threadId: string): void {
  const next = (mountedWarmTimelineCountByThreadId.get(threadId) ?? 1) - 1;
  if (next <= 0) {
    mountedWarmTimelineCountByThreadId.delete(threadId);
  } else {
    mountedWarmTimelineCountByThreadId.set(threadId, next);
  }
}

export type WarmMessagesTimelineProps = Omit<
  ComponentProps<typeof MessagesTimeline>,
  "listRef" | "controllerRef"
>;

type TimelineEntryItem = WarmMessagesTimelineProps["timelineEntries"][number];

function timelineEntrySemanticallyEqual(a: TimelineEntryItem, b: TimelineEntryItem): boolean {
  if (a === b) return true;
  if (a.kind !== b.kind || a.id !== b.id) return false;
  if (a.kind === "message" && b.kind === "message") {
    return (
      a.message.text === b.message.text &&
      a.message.updatedAt === b.message.updatedAt &&
      a.message.streaming === b.message.streaming &&
      a.message.attachments?.length === b.message.attachments?.length
    );
  }
  if (a.kind === "proposed-plan" && b.kind === "proposed-plan") {
    return (
      a.proposedPlan.planMarkdown === b.proposedPlan.planMarkdown &&
      a.proposedPlan.updatedAt === b.proposedPlan.updatedAt &&
      a.proposedPlan.implementedAt === b.proposedPlan.implementedAt
    );
  }
  if (a.kind === "work" && b.kind === "work") {
    return (
      a.entry.label === b.entry.label &&
      a.entry.detail === b.entry.detail &&
      a.entry.tone === b.entry.tone &&
      a.entry.toolStatus === b.entry.toolStatus &&
      a.entry.preview === b.entry.preview &&
      a.entry.command === b.entry.command
    );
  }
  return false;
}

function timelineEntriesSemanticallyEqual(
  left: WarmMessagesTimelineProps["timelineEntries"],
  right: WarmMessagesTimelineProps["timelineEntries"],
): boolean {
  if (left === right) return true;
  if (left.length !== right.length) return false;
  for (let i = 0; i < left.length; i += 1) {
    if (!timelineEntrySemanticallyEqual(left[i]!, right[i]!)) {
      return false;
    }
  }
  return true;
}

function turnTimingsEqual(
  left: WarmMessagesTimelineProps["turnTimingByTurnId"],
  right: WarmMessagesTimelineProps["turnTimingByTurnId"],
): boolean {
  if (left === right) return true;
  if (!left || !right || left.size !== right.size) return false;
  for (const [key, a] of left) {
    const b = right.get(key);
    if (
      !b ||
      a.startedAt !== b.startedAt ||
      a.completedAt !== b.completedAt ||
      a.interrupted !== b.interrupted
    ) {
      return false;
    }
  }
  return true;
}

function turnDiffSummariesEqual(
  left: WarmMessagesTimelineProps["turnDiffSummaryByAssistantMessageId"],
  right: WarmMessagesTimelineProps["turnDiffSummaryByAssistantMessageId"],
): boolean {
  if (left === right) return true;
  if (left.size !== right.size) return false;
  for (const [key, a] of left) {
    const b = right.get(key);
    if (
      !b ||
      a.turnId !== b.turnId ||
      a.checkpointTurnCount !== b.checkpointTurnCount ||
      a.status !== b.status ||
      a.files.length !== b.files.length
    ) {
      return false;
    }
  }
  return true;
}

function hubWorkItemsMapEqual(
  left: WarmMessagesTimelineProps["hubWorkItemsByMessageId"],
  right: WarmMessagesTimelineProps["hubWorkItemsByMessageId"],
): boolean {
  if (left === right) return true;
  if (!left || !right || left.size !== right.size) return false;
  for (const [key, a] of left) {
    const b = right.get(key);
    if (!b || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
      const itemA = a[i]!;
      const itemB = b[i]!;
      if (
        itemA.id !== itemB.id ||
        itemA.state !== itemB.state ||
        itemA.revision !== itemB.revision
      ) {
        return false;
      }
    }
  }
  return true;
}

function expandedWorkGroupsEqual(
  left: WarmMessagesTimelineProps["expandedWorkGroups"],
  right: WarmMessagesTimelineProps["expandedWorkGroups"],
): boolean {
  if (left === right) return true;
  if (!left || !right) return false;
  const leftKeys = Object.keys(left);
  const rightKeys = Object.keys(right);
  if (leftKeys.length !== rightKeys.length) return false;
  for (const key of leftKeys) {
    if (left[key] !== right[key]) return false;
  }
  return true;
}

function mapsHaveSameSizeAndEntries<K, V>(
  left: ReadonlyMap<K, V> | undefined,
  right: ReadonlyMap<K, V> | undefined,
): boolean {
  if (left === right) return true;
  if (!left || !right || left.size !== right.size) return false;
  for (const [key, value] of left) {
    if (!right.has(key) || right.get(key) !== value) return false;
  }
  return true;
}

function hasAddedSetMembers<T>(
  previous: ReadonlySet<T> | undefined,
  next: ReadonlySet<T> | undefined,
): boolean {
  if (previous === next || !next || next.size === 0) return false;
  if (!previous || previous.size === 0) return true;
  for (const value of next) {
    if (!previous.has(value)) return true;
  }
  return false;
}

function setsHaveSameMembers<T>(
  left: ReadonlySet<T> | undefined,
  right: ReadonlySet<T> | undefined,
): boolean {
  if (left === right) return true;
  if (!left || !right || left.size !== right.size) return false;
  for (const value of left) {
    if (!right.has(value)) return false;
  }
  return true;
}

const SCALAR_TIMELINE_PROP_KEYS: ReadonlyArray<keyof WarmMessagesTimelineProps> = [
  "threadId",
  "hasMessages",
  "hasOlderMessages",
  "isWorking",
  "workingLabel",
  "activeTurnId",
  "activeTurnInProgress",
  "activeTurnStartedAt",
  "collapseFinishedTurns",
  "isTemporaryThread",
  "isRevertingCheckpoint",
  "editableUserMessageId",
  "followLiveOutput",
  "animateTailAnchorSlide",
  "tailAnchorMessageId",
  "markdownCwd",
  "workspaceRoot",
  "resolvedTheme",
  "chatFontSizePx",
  "timestampFormat",
  "contentInsetRightPx",
  "contentInsetBottomPx",
  "contentInsetBottomClearancePx",
  "conversationOnly",
  "hubVariant",
  "hubThread",
  "recoverableTurnId",
  "turnRecoveryDisabled",
  "worktreeSetup",
  "worktreeSetupPendingAction",
  "computerControlEnabled",
  "findHighlight",
  "subagentThread",
  "crossTaskOrigin",
  "forkSource",
  "goalAchievements",
  "historyHeader",
];

function scalarTimelinePropsEqual(
  previous: WarmMessagesTimelineProps,
  next: WarmMessagesTimelineProps,
): boolean {
  if ((next.isWorking || next.activeTurnInProgress) && previous.nowIso !== next.nowIso) {
    return false;
  }
  for (const key of SCALAR_TIMELINE_PROP_KEYS) {
    if (previous[key] !== next[key]) return false;
  }
  return true;
}

export function areWarmTimelinePropsEquivalent(
  previous: WarmMessagesTimelineProps | null,
  next: WarmMessagesTimelineProps | null,
): boolean {
  if (previous === next) return true;
  if (!previous || !next) return false;
  if (!scalarTimelinePropsEqual(previous, next)) return false;
  if (
    !expandedWorkGroupsEqual(previous.expandedWorkGroups, next.expandedWorkGroups) ||
    !setsHaveSameMembers(previous.pinnedMessageIds, next.pinnedMessageIds) ||
    hasAddedSetMembers(previous.enteringUserMessageIds, next.enteringUserMessageIds) ||
    !setsHaveSameMembers(previous.liveSubagentRunEntryIds, next.liveSubagentRunEntryIds) ||
    !turnDiffSummariesEqual(
      previous.turnDiffSummaryByAssistantMessageId,
      next.turnDiffSummaryByAssistantMessageId,
    ) ||
    !turnTimingsEqual(previous.turnTimingByTurnId, next.turnTimingByTurnId) ||
    !mapsHaveSameSizeAndEntries(
      previous.revertTurnCountByUserMessageId,
      next.revertTurnCountByUserMessageId,
    ) ||
    !hubWorkItemsMapEqual(previous.hubWorkItemsByMessageId, next.hubWorkItemsByMessageId)
  ) {
    return false;
  }
  return timelineEntriesSemanticallyEqual(previous.timelineEntries, next.timelineEntries);
}

interface FrozenTimelineBodyProps {
  readonly isActive: boolean;
  readonly timelineProps: WarmMessagesTimelineProps | null;
  readonly slotListRef: RefObject<LegendListRef | null>;
  readonly slotControllerRef: RefObject<MessagesTimelineController | null>;
  readonly onIsAtEndChange: (isAtEnd: boolean) => void;
  readonly onTrailHighlightsChange: (snapshot: ActiveTrailSnapshot) => void;
}

const FrozenTimelineBody = memo(
  function FrozenTimelineBody({
    timelineProps,
    slotListRef,
    slotControllerRef,
    onIsAtEndChange,
    onTrailHighlightsChange,
  }: FrozenTimelineBodyProps) {
    if (!timelineProps) {
      return null;
    }
    return (
      <MessagesTimeline
        {...timelineProps}
        listRef={slotListRef}
        controllerRef={slotControllerRef}
        onIsAtEndChange={onIsAtEndChange}
        onTrailHighlightsChange={onTrailHighlightsChange}
      />
    );
  },
  (previous, next) => {
    if (!next.isActive) return true;
    return (
      previous.slotListRef === next.slotListRef &&
      previous.slotControllerRef === next.slotControllerRef &&
      previous.onIsAtEndChange === next.onIsAtEndChange &&
      previous.onTrailHighlightsChange === next.onTrailHighlightsChange &&
      areWarmTimelinePropsEquivalent(previous.timelineProps, next.timelineProps)
    );
  },
);

interface WarmTimelineSlotProps {
  readonly slotThreadId: string;
  readonly isActive: boolean;
  readonly animateOnActivate: boolean;
  readonly timelineProps: WarmMessagesTimelineProps | null;
  readonly parentListRef: RefObject<LegendListRef | null>;
  readonly parentControllerRef: RefObject<MessagesTimelineController | null> | undefined;
}

const WarmTimelineSlot = memo(
  function WarmTimelineSlot({
    slotThreadId,
    isActive,
    animateOnActivate,
    timelineProps,
    parentListRef,
    parentControllerRef,
  }: WarmTimelineSlotProps) {
    const slotListRef = useRef<LegendListRef | null>(null);
    const slotControllerRef = useRef<MessagesTimelineController | null>(null);
    const isActiveRef = useRef(isActive);
    const onIsAtEndChangeRef = useRef(timelineProps?.onIsAtEndChange);
    const onTrailHighlightsChangeRef = useRef(timelineProps?.onTrailHighlightsChange);

    useLayoutEffect(() => {
      isActiveRef.current = isActive;
      if (timelineProps) {
        onIsAtEndChangeRef.current = timelineProps.onIsAtEndChange;
        onTrailHighlightsChangeRef.current = timelineProps.onTrailHighlightsChange;
      }
      if (!isActive) {
        return;
      }
      parentListRef.current = slotListRef.current;
      if (parentControllerRef) {
        parentControllerRef.current = slotControllerRef.current;
      }
    });

    useEffect(() => {
      registerWarmTimelineThread(slotThreadId);
      return () => {
        unregisterWarmTimelineThread(slotThreadId);
        if (parentListRef.current === slotListRef.current) {
          parentListRef.current = null;
        }
        if (parentControllerRef && parentControllerRef.current === slotControllerRef.current) {
          parentControllerRef.current = null;
        }
      };
    }, [parentControllerRef, parentListRef, slotThreadId]);

    const guardedOnIsAtEndChange = useCallback((isAtEnd: boolean) => {
      if (isActiveRef.current) {
        onIsAtEndChangeRef.current?.(isAtEnd);
      }
    }, []);

    const guardedOnTrailHighlightsChange = useCallback((snapshot: ActiveTrailSnapshot) => {
      if (isActiveRef.current) {
        onTrailHighlightsChangeRef.current?.(snapshot);
      }
    }, []);

    return (
      <div
        data-warm-timeline-slot={slotThreadId}
        data-warm-timeline-active={isActive ? "true" : "false"}
        aria-hidden={!isActive || undefined}
        inert={!isActive}
        className={cn(
          "absolute inset-0 flex min-h-0 min-w-0 flex-col overflow-hidden",
          isActive
            ? cn(
                "visible z-0 [content-visibility:visible] opacity-100",
                animateOnActivate && THREAD_SWITCH_MOTION_CLASS,
                animateOnActivate && THREAD_SWITCH_ENTER_CLASS,
              )
            : "pointer-events-none invisible -z-10 [contain:strict] [content-visibility:hidden] opacity-0",
        )}
      >
        <FrozenTimelineBody
          isActive={isActive}
          timelineProps={timelineProps}
          slotListRef={slotListRef}
          slotControllerRef={slotControllerRef}
          onIsAtEndChange={guardedOnIsAtEndChange}
          onTrailHighlightsChange={guardedOnTrailHighlightsChange}
        />
      </div>
    );
  },
  (previous, next) =>
    !previous.isActive &&
    !next.isActive &&
    previous.slotThreadId === next.slotThreadId &&
    previous.parentListRef === next.parentListRef &&
    previous.parentControllerRef === next.parentControllerRef,
);

export function WarmMessagesTimelinePool({
  activeThreadId,
  canRetainActive,
  isPaneVisible: isPaneVisibleProp,
  maxSlots: maxSlotsProp,
  timelineProps,
  listRef,
  controllerRef,
}: {
  readonly activeThreadId: string;
  readonly canRetainActive: boolean;
  readonly isPaneVisible?: boolean | undefined;
  readonly maxSlots?: number | undefined;
  readonly timelineProps: WarmMessagesTimelineProps;
  readonly listRef: RefObject<LegendListRef | null>;
  readonly controllerRef?: RefObject<MessagesTimelineController | null> | undefined;
}) {
  const isPaneVisible = isPaneVisibleProp ?? true;
  const maxSlots = maxSlotsProp ?? MAX_WARM_TIMELINES;
  const [initialThreadId] = useState(activeThreadId);
  const [hasSwitchedThread, setHasSwitchedThread] = useState(false);
  if (!hasSwitchedThread && activeThreadId !== initialThreadId) {
    setHasSwitchedThread(true);
  }
  const [pool, setPool] = useState<WarmTimelinePoolState>(() => ({
    retainedIds: canRetainActive ? [activeThreadId] : [],
    lruOrder: canRetainActive ? [activeThreadId] : [],
  }));

  useEffect(() => {
    if (!canRetainActive) {
      return;
    }
    setPool((previous) => {
      const next = retainWarmTimelineSlot(previous, activeThreadId, maxSlots);
      if (
        next.retainedIds === previous.retainedIds &&
        next.lruOrder.length === previous.lruOrder.length &&
        next.lruOrder.every((id, index) => id === previous.lruOrder[index])
      ) {
        return previous;
      }
      return next;
    });
  }, [activeThreadId, canRetainActive, maxSlots]);

  useEffect(() => {
    return subscribeThreadDetailEvictions((evictedThreadId: ThreadId) => {
      const id = String(evictedThreadId);
      setPool((previous) => {
        if (!previous.retainedIds.includes(id) && !previous.lruOrder.includes(id)) {
          return previous;
        }
        return {
          retainedIds: previous.retainedIds.filter((entry) => entry !== id),
          lruOrder: previous.lruOrder.filter((entry) => entry !== id),
        };
      });
    });
  }, []);

  const retainedIds = pool.retainedIds;
  const renderedIds = retainedIds.includes(activeThreadId)
    ? retainedIds
    : [...retainedIds, activeThreadId];

  return (
    <>
      {renderedIds.map((slotThreadId) => {
        const isActive = isPaneVisible && slotThreadId === activeThreadId;
        return (
          <WarmTimelineSlot
            key={slotThreadId}
            slotThreadId={slotThreadId}
            isActive={isActive}
            animateOnActivate={hasSwitchedThread}
            timelineProps={isActive ? timelineProps : null}
            parentListRef={listRef}
            parentControllerRef={controllerRef}
          />
        );
      })}
    </>
  );
}
