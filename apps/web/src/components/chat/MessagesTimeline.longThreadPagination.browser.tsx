import "../../index.css";

import {
  EventId,
  INLINE_VISUAL_ACTIVITY_KIND,
  MessageId,
  ProjectId,
  ThreadId,
  TurnId,
  type OrchestrationThread,
  type OrchestrationThreadActivity,
  type OrchestrationThreadHistoryPage,
} from "@synara/contracts";
import { useCallback, useMemo, useState } from "react";
import { expect, it } from "vitest";
import { render } from "vitest-browser-react";

import { MessagesTimeline } from "./MessagesTimeline";
import { deriveTimelineEntries, deriveWorkLogEntries } from "../../session-logic";
import { useStore } from "../../store";
import { getThreadFromState } from "../../threadDerivation";

const TOTAL_TURNS = 750;
const TAIL_MESSAGES = 40;
const PAGE_MESSAGES = 80;

const makeTimestamp = (offsetSec: number) =>
  new Date(Date.UTC(2026, 10, 1, 0, 0, 0) + offsetSec * 1000).toISOString();

const makeAssistantMarkdown = (turnIndex: number) =>
  [
    `### Turn ${turnIndex} Summary`,
    "",
    `Updated handler pipeline for batch #${turnIndex} in \`src/feature_${turnIndex % 30}.ts\`.`,
    "",
    "```ts",
    `export function handleBatch${turnIndex}(n: number): number {`,
    `  return n + ${turnIndex};`,
    "}",
    "```",
  ].join("\n");

function buildFullHistory(threadId: ThreadId) {
  const messages: OrchestrationThread["messages"][number][] = [];
  const activities: OrchestrationThreadActivity[] = [];
  const checkpoints: OrchestrationThread["checkpoints"][number][] = [];

  let actSeq = 1;
  for (let turn = 1; turn <= TOTAL_TURNS; turn += 1) {
    const turnId = TurnId.makeUnsafe(`turn-${turn}`);
    const userMsgId = MessageId.makeUnsafe(`msg-user-${turn}`);
    const asstMsgId = MessageId.makeUnsafe(`msg-asst-${turn}`);
    const userAt = makeTimestamp(turn * 10);
    const asstAt = makeTimestamp(turn * 10 + 5);

    messages.push({
      id: userMsgId,
      role: "user",
      text: `Inspect and update batch ${turn} in src/feature_${turn % 30}.ts.`,
      turnId,
      streaming: false,
      source: "native",
      createdAt: userAt,
      updatedAt: userAt,
    });
    messages.push({
      id: asstMsgId,
      role: "assistant",
      text: makeAssistantMarkdown(turn),
      turnId,
      streaming: false,
      source: "native",
      createdAt: asstAt,
      updatedAt: asstAt,
    });
    checkpoints.push({
      turnId,
      checkpointTurnCount: turn,
      checkpointRef: `ref-${turn}` as OrchestrationThread["checkpoints"][number]["checkpointRef"],
      status: "ready",
      files: [
        { path: `src/feature_${turn % 30}.ts`, kind: "modified", additions: 8, deletions: 2 },
      ],
      assistantMessageId: asstMsgId,
      completedAt: asstAt,
    });
    activities.push(
      {
        id: EventId.makeUnsafe(`act-${turn}-0`),
        tone: "tool",
        kind: "tool.started",
        summary: "Run tests",
        payload: {
          itemType: "command_execution",
          title: "Run tests",
          toolName: "Bash",
          toolCallId: `call-${turn}`,
          data: { item: { command: `bun run test batch-${turn}`, status: "running" } },
        },
        turnId,
        sequence: actSeq++,
        createdAt: makeTimestamp(turn * 10 + 1),
      },
      {
        id: EventId.makeUnsafe(`act-${turn}-1`),
        tone: "tool",
        kind: "tool.completed",
        summary: "Run tests",
        payload: {
          itemType: "command_execution",
          title: "Run tests",
          toolName: "Bash",
          toolCallId: `call-${turn}`,
          data: { item: { command: `bun run test batch-${turn}`, status: "completed" } },
        },
        turnId,
        sequence: actSeq++,
        createdAt: makeTimestamp(turn * 10 + 2),
      },
    );
    if (turn % 50 === 0) {
      activities.push({
        id: EventId.makeUnsafe(`act-${turn}-visual`),
        tone: "tool",
        kind: INLINE_VISUAL_ACTIVITY_KIND,
        summary: "Visual",
        payload: {
          visualId: `visual-${turn}`,
          title: `Chart ${turn}`,
          kind: "chart",
          status: "ready",
        },
        turnId,
        sequence: actSeq++,
        createdAt: makeTimestamp(turn * 10 + 3),
      });
    }
  }

  return { messages, activities, checkpoints };
}

function Harness({ threadId, onLoadOlder }: { threadId: ThreadId; onLoadOlder: () => void }) {
  const messageIds = useStore((s) => s.messageIdsByThreadId?.[threadId]);
  const messageById = useStore((s) => s.messageByThreadId?.[threadId]);
  const activityIds = useStore((s) => s.activityIdsByThreadId?.[threadId]);
  const activityById = useStore((s) => s.activityByThreadId?.[threadId]);
  const hasOlderMessages = useStore(
    (s) => s.threadHistoryWindowById?.[threadId]?.hasOlderMessages === true,
  );
  const [following, setFollowing] = useState(true);

  const messages = useMemo(
    () =>
      (messageIds ?? [])
        .map((id) => messageById?.[id])
        .filter((m): m is NonNullable<typeof m> => m !== undefined),
    [messageIds, messageById],
  );
  const activities = useMemo(
    () =>
      (activityIds ?? [])
        .map((id) => activityById?.[id])
        .filter((a): a is NonNullable<typeof a> => a !== undefined),
    [activityIds, activityById],
  );
  const visibleTurnIds = useMemo(() => {
    const ids = new Set<TurnId>();
    for (const m of messages) {
      if (m.turnId) ids.add(m.turnId);
    }
    return ids;
  }, [messages]);
  const workEntries = useMemo(
    () => deriveWorkLogEntries(activities, undefined, { visibleTurnIds }),
    [activities, visibleTurnIds],
  );
  const timelineEntries = useMemo(
    () => deriveTimelineEntries(messages, [], workEntries),
    [messages, workEntries],
  );
  const handleIsAtEndChange = useCallback((isAtEnd: boolean) => {
    setFollowing(isAtEnd);
  }, []);
  const handleWheel = useCallback((event: { deltaY: number }) => {
    if (event.deltaY < 0) setFollowing(false);
  }, []);

  return (
    <div style={{ width: 960, height: 700 }}>
      <MessagesTimeline
        threadId={threadId}
        hasMessages={messages.length > 0}
        hasOlderMessages={hasOlderMessages}
        onLoadOlderMessages={onLoadOlder}
        followLiveOutput={following}
        onIsAtEndChange={handleIsAtEndChange}
        onMessagesWheel={handleWheel}
        isWorking={false}
        activeTurnInProgress={false}
        activeTurnStartedAt={null}
        timelineEntries={timelineEntries}
        turnDiffSummaryByAssistantMessageId={new Map()}
        nowIso={makeTimestamp(TOTAL_TURNS * 10 + 10)}
        onOpenTurnDiff={() => {}}
        revertTurnCountByUserMessageId={new Map()}
        onRevertUserMessage={() => {}}
        isRevertingCheckpoint={false}
        onImageExpand={() => {}}
        markdownCwd={undefined}
        resolvedTheme="light"
        timestampFormat="locale"
        workspaceRoot={undefined}
      />
    </div>
  );
}

const nextFrames = (count = 3) =>
  new Promise<void>((resolve) => {
    let remaining = count;
    const step = () => {
      remaining -= 1;
      if (remaining <= 0) resolve();
      else requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });

it("loads a 1,500-message thread tail-first, backfills on scroll-up without scroll jump, and streams live tail updates", async () => {
  const threadId = ThreadId.makeUnsafe("thread-pagination-1500");
  const projectId = ProjectId.makeUnsafe("project-pagination-1500");
  const full = buildFullHistory(threadId);

  let loadedStartIndex = full.messages.length - TAIL_MESSAGES;
  const tailMessages = full.messages.slice(loadedStartIndex);
  const tailTurnIds = new Set(tailMessages.map((m) => m.turnId));
  const tailActivities = full.activities.filter((a) => a.turnId && tailTurnIds.has(a.turnId));
  const tailCheckpoints = full.checkpoints.filter((c) => tailTurnIds.has(c.turnId));

  useStore.setState(useStore.getInitialState(), true);
  useStore.getState().syncServerThreadDetailHotPath(
    {
      id: threadId,
      projectId,
      title: "Long Thread 1500",
      modelSelection: { provider: "codex", model: "gpt-5-codex" },
      runtimeMode: "full-access",
      interactionMode: "default",
      branch: null,
      worktreePath: null,
      handoff: null,
      latestTurn: {
        turnId: TurnId.makeUnsafe(`turn-${TOTAL_TURNS}`),
        state: "completed",
        requestedAt: makeTimestamp(TOTAL_TURNS * 10),
        startedAt: makeTimestamp(TOTAL_TURNS * 10),
        completedAt: makeTimestamp(TOTAL_TURNS * 10 + 5),
        assistantMessageId: MessageId.makeUnsafe(`msg-asst-${TOTAL_TURNS}`),
      },
      createdAt: makeTimestamp(0),
      updatedAt: makeTimestamp(TOTAL_TURNS * 10 + 5),
      archivedAt: null,
      deletedAt: null,
      messages: tailMessages,
      proposedPlans: [],
      activities: tailActivities,
      pendingInteractions: [],
      checkpoints: tailCheckpoints,
      session: null,
    },
    100_000,
    0,
    {
      hasOlderMessages: true,
      oldestMessageCursor: {
        sequence: loadedStartIndex + 1,
        createdAt: tailMessages[0]!.createdAt,
        messageId: tailMessages[0]!.id,
      },
    },
  );

  let backfillCount = 0;
  let backfillGate: (() => void) | null = null;
  let backfillTriggered = false;

  const onLoadOlder = () => {
    if (backfillTriggered || loadedStartIndex <= 0) return;
    backfillTriggered = true;
    backfillCount += 1;
    const nextStart = Math.max(0, loadedStartIndex - PAGE_MESSAGES);
    const pageMessages = full.messages.slice(nextStart, loadedStartIndex);
    const pageTurnIds = new Set(pageMessages.map((m) => m.turnId));
    const pageActivities = full.activities.filter((a) => a.turnId && pageTurnIds.has(a.turnId));
    const pageCheckpoints = full.checkpoints.filter((c) => pageTurnIds.has(c.turnId));
    loadedStartIndex = nextStart;
    const page: OrchestrationThreadHistoryPage = {
      threadId,
      messages: pageMessages,
      activities: pageActivities,
      checkpoints: pageCheckpoints,
      hasOlderMessages: nextStart > 0,
      oldestMessageCursor:
        nextStart > 0
          ? {
              sequence: nextStart + 1,
              createdAt: pageMessages[0]!.createdAt,
              messageId: pageMessages[0]!.id,
            }
          : null,
    };
    backfillGate = () => {
      useStore.getState().prependThreadHistoryPage(page);
      backfillTriggered = false;
    };
  };

  const screen = await render(<Harness threadId={threadId} onLoadOlder={onLoadOlder} />);
  try {
    await expect
      .poll(() => document.body.textContent ?? "", { timeout: 10_000 })
      .toContain(`Turn ${TOTAL_TURNS} Summary`);

    const scroller = document.querySelector<HTMLElement>("[data-chat-scroll-container='true']")!;
    expect(scroller).not.toBeNull();
    await expect
      .poll(() => Math.abs(scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop))
      .toBeLessThanOrEqual(4);
    expect(getThreadFromState(useStore.getState(), threadId)?.messages).toHaveLength(TAIL_MESSAGES);
    expect(backfillCount).toBe(0);

    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -120, bubbles: true }));
    await nextFrames(2);
    scroller.scrollTop = 400;
    scroller.dispatchEvent(new Event("scroll"));
    await expect.poll(() => backfillCount).toBe(1);
    await nextFrames(3);

    const scrollerRect = scroller.getBoundingClientRect();
    const visibleRowsBefore = [
      ...scroller.querySelectorAll<HTMLElement>("[data-message-id]"),
    ].filter((el) => {
      const rect = el.getBoundingClientRect();
      return rect.top >= scrollerRect.top && rect.top < scrollerRect.bottom - 40;
    });
    expect(visibleRowsBefore.length).toBeGreaterThan(0);
    const anchorEl = visibleRowsBefore[0]!;
    const anchorMessageId = anchorEl.getAttribute("data-message-id")!;
    const anchorTopBefore = anchorEl.getBoundingClientRect().top;

    backfillGate!();
    await expect
      .poll(() => getThreadFromState(useStore.getState(), threadId)?.messages.length)
      .toBe(TAIL_MESSAGES + PAGE_MESSAGES);
    await nextFrames(4);

    const anchorAfter = scroller.querySelector<HTMLElement>(
      `[data-message-id="${anchorMessageId}"]`,
    );
    expect(anchorAfter).not.toBeNull();
    const anchorTopAfter = anchorAfter!.getBoundingClientRect().top;
    expect(Math.abs(anchorTopAfter - anchorTopBefore)).toBeLessThanOrEqual(24);

    scroller.scrollTop = scroller.scrollHeight;
    scroller.dispatchEvent(new Event("scroll"));
    await nextFrames(3);
    const liveMessageId = MessageId.makeUnsafe("msg-asst-live-751");
    const liveTurnId = TurnId.makeUnsafe("turn-751");
    useStore.getState().applyOrchestrationEventsHotPath([
      {
        sequence: 100_001,
        eventId: EventId.makeUnsafe("ev-live-751"),
        aggregateKind: "thread",
        aggregateId: threadId,
        type: "thread.message-sent",
        occurredAt: makeTimestamp(TOTAL_TURNS * 10 + 20),
        commandId: null,
        causationEventId: null,
        correlationId: null,
        metadata: {},
        payload: {
          threadId,
          messageId: liveMessageId,
          role: "assistant",
          text: "Live streaming tail reply 751",
          turnId: liveTurnId,
          streaming: true,
          source: "native",
          createdAt: makeTimestamp(TOTAL_TURNS * 10 + 20),
          updatedAt: makeTimestamp(TOTAL_TURNS * 10 + 20),
        },
      },
    ]);
    await expect
      .poll(() => document.body.textContent ?? "")
      .toContain("Live streaming tail reply 751");
    await expect
      .poll(() => Math.abs(scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop))
      .toBeLessThanOrEqual(4);
  } finally {
    await screen.unmount();
    useStore.setState(useStore.getInitialState(), true);
  }
});

it("does not trigger spurious history backfill when a cold long thread hydrates from empty to tail", async () => {
  const threadId = ThreadId.makeUnsafe("thread-cold-hydrate-1500");
  const projectId = ProjectId.makeUnsafe("project-cold-hydrate-1500");
  const full = buildFullHistory(threadId);
  const loadedStartIndex = full.messages.length - TAIL_MESSAGES;
  const tailMessages = full.messages.slice(loadedStartIndex);
  const tailTurnIds = new Set(tailMessages.map((m) => m.turnId));
  const tailActivities = full.activities.filter((a) => a.turnId && tailTurnIds.has(a.turnId));
  const tailCheckpoints = full.checkpoints.filter((c) => tailTurnIds.has(c.turnId));

  useStore.setState(useStore.getInitialState(), true);
  let backfillCount = 0;
  const onLoadOlder = () => {
    backfillCount += 1;
  };

  const screen = await render(<Harness threadId={threadId} onLoadOlder={onLoadOlder} />);
  try {
    await nextFrames(2);
    const hydrateStart = performance.now();
    useStore.getState().syncServerThreadDetailHotPath(
      {
        id: threadId,
        projectId,
        title: "Cold Long Thread",
        modelSelection: { provider: "codex", model: "gpt-5-codex" },
        runtimeMode: "full-access",
        interactionMode: "default",
        branch: null,
        worktreePath: null,
        handoff: null,
        latestTurn: {
          turnId: TurnId.makeUnsafe(`turn-${TOTAL_TURNS}`),
          state: "completed",
          requestedAt: makeTimestamp(TOTAL_TURNS * 10),
          startedAt: makeTimestamp(TOTAL_TURNS * 10),
          completedAt: makeTimestamp(TOTAL_TURNS * 10 + 5),
          assistantMessageId: MessageId.makeUnsafe(`msg-asst-${TOTAL_TURNS}`),
        },
        createdAt: makeTimestamp(0),
        updatedAt: makeTimestamp(TOTAL_TURNS * 10 + 5),
        archivedAt: null,
        deletedAt: null,
        messages: tailMessages,
        proposedPlans: [],
        activities: tailActivities,
        pendingInteractions: [],
        checkpoints: tailCheckpoints,
        session: null,
      },
      100_000,
      0,
      {
        hasOlderMessages: true,
        oldestMessageCursor: {
          sequence: loadedStartIndex + 1,
          createdAt: tailMessages[0]!.createdAt,
          messageId: tailMessages[0]!.id,
        },
      },
    );

    await expect
      .poll(() => document.body.textContent ?? "", { timeout: 10_000 })
      .toContain(`Turn ${TOTAL_TURNS} Summary`);
    const paintMs = performance.now() - hydrateStart;
    expect(paintMs).toBeLessThan(2_000);

    const scroller = document.querySelector<HTMLElement>("[data-chat-scroll-container='true']")!;
    expect(scroller).not.toBeNull();
    await expect
      .poll(() => Math.abs(scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop))
      .toBeLessThanOrEqual(4);
    await nextFrames(4);
    expect(backfillCount).toBe(0);
  } finally {
    await screen.unmount();
    useStore.setState(useStore.getInitialState(), true);
  }
});
