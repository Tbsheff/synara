import {
  EventId,
  MessageId,
  ProjectId,
  ThreadId,
  TurnId,
  type OrchestrationReadModel,
  type OrchestrationThreadHistoryPage,
  type OrchestrationThreadHistoryWindow,
} from "@synara/contracts";
import { describe, expect, it } from "vitest";

import {
  evictThreadDetailFromClientState,
  prependThreadHistoryPage,
  syncServerThreadDetailHotPath,
} from "./storeProjection";
import { initialState, type AppState } from "./storeState";
import { getThreadFromState } from "./threadDerivation";

type ReadModelThread = OrchestrationReadModel["threads"][number];

const THREAD_ID = ThreadId.makeUnsafe("thread-hist-1");
const PROJECT_ID = ProjectId.makeUnsafe("project-hist-1");

const ts = (sec: number) => new Date(Date.UTC(2026, 10, 1, 0, 0, 0) + sec * 1000).toISOString();

function makeMessage(turn: number, role: "user" | "assistant") {
  const at = ts(turn * 10 + (role === "user" ? 0 : 5));
  return {
    id: MessageId.makeUnsafe(`msg-${role}-${turn}`),
    role,
    text: `${role} message ${turn}`,
    turnId: TurnId.makeUnsafe(`turn-${turn}`),
    streaming: false,
    source: "native" as const,
    createdAt: at,
    updatedAt: at,
  };
}

function makeActivity(turn: number) {
  return {
    id: EventId.makeUnsafe(`act-${turn}`),
    tone: "tool" as const,
    kind: "tool.completed",
    summary: `Tool ${turn}`,
    payload: { detail: `turn ${turn}` },
    turnId: TurnId.makeUnsafe(`turn-${turn}`),
    sequence: turn,
    createdAt: ts(turn * 10 + 2),
  };
}

function makeCheckpoint(turn: number) {
  return {
    turnId: TurnId.makeUnsafe(`turn-${turn}`),
    checkpointTurnCount: turn,
    checkpointRef: `ref-${turn}` as ReadModelThread["checkpoints"][number]["checkpointRef"],
    status: "ready" as const,
    files: [{ path: `src/f-${turn}.ts`, kind: "modified" as const, additions: 1, deletions: 0 }],
    assistantMessageId: MessageId.makeUnsafe(`msg-assistant-${turn}`),
    completedAt: ts(turn * 10 + 5),
  };
}

function makeReadModelThread(turns: number[]): ReadModelThread {
  const messages = turns.flatMap((turn) => [
    makeMessage(turn, "user"),
    makeMessage(turn, "assistant"),
  ]);
  const lastTurn = turns.at(-1) ?? 1;
  return {
    id: THREAD_ID,
    projectId: PROJECT_ID,
    title: "Windowed thread",
    modelSelection: { provider: "codex", model: "gpt-5-codex" },
    runtimeMode: "full-access",
    interactionMode: "default",
    branch: null,
    worktreePath: null,
    handoff: null,
    latestTurn: {
      turnId: TurnId.makeUnsafe(`turn-${lastTurn}`),
      state: "completed",
      requestedAt: ts(lastTurn * 10),
      startedAt: ts(lastTurn * 10),
      completedAt: ts(lastTurn * 10 + 5),
      assistantMessageId: MessageId.makeUnsafe(`msg-assistant-${lastTurn}`),
    },
    createdAt: ts(0),
    updatedAt: ts(lastTurn * 10 + 5),
    archivedAt: null,
    deletedAt: null,
    messages,
    proposedPlans: [],
    activities: turns.map(makeActivity),
    pendingInteractions: [],
    checkpoints: turns.map(makeCheckpoint),
    session: null,
  };
}

describe("store history pagination", () => {
  it("tracks historyWindow, prepends older pages deduplicated, preserves loaded prefix across tail resync, and resets on rollback", () => {
    const tailWindow: OrchestrationThreadHistoryWindow = {
      hasOlderMessages: true,
      oldestMessageCursor: {
        sequence: 19,
        createdAt: ts(100),
        messageId: MessageId.makeUnsafe("msg-user-10"),
      },
    };
    let state: AppState = syncServerThreadDetailHotPath(
      initialState,
      makeReadModelThread([10, 11, 12]),
      100,
      0,
      tailWindow,
    );

    expect(state.threadHistoryWindowById?.[THREAD_ID]).toEqual(tailWindow);
    const tailMessagesBefore = getThreadFromState(state, THREAD_ID)!.messages;
    expect(tailMessagesBefore.map((m) => m.id)).toEqual([
      "msg-user-10",
      "msg-assistant-10",
      "msg-user-11",
      "msg-assistant-11",
      "msg-user-12",
      "msg-assistant-12",
    ]);

    const page: OrchestrationThreadHistoryPage = {
      threadId: THREAD_ID,
      messages: [
        makeMessage(8, "user"),
        makeMessage(8, "assistant"),
        makeMessage(9, "user"),
        makeMessage(9, "assistant"),
        makeMessage(10, "user"),
      ],
      activities: [makeActivity(8), makeActivity(9), makeActivity(10)],
      checkpoints: [makeCheckpoint(8), makeCheckpoint(9), makeCheckpoint(10)],
      hasOlderMessages: true,
      oldestMessageCursor: {
        sequence: 15,
        createdAt: ts(80),
        messageId: MessageId.makeUnsafe("msg-user-8"),
      },
    };

    state = prependThreadHistoryPage(state, page);
    const afterPrepend = getThreadFromState(state, THREAD_ID)!;
    expect(afterPrepend.messages.map((m) => m.id)).toEqual([
      "msg-user-8",
      "msg-assistant-8",
      "msg-user-9",
      "msg-assistant-9",
      "msg-user-10",
      "msg-assistant-10",
      "msg-user-11",
      "msg-assistant-11",
      "msg-user-12",
      "msg-assistant-12",
    ]);
    expect(afterPrepend.messages[4]).toBe(tailMessagesBefore[0]);
    expect(afterPrepend.activities.map((a) => a.id)).toEqual([
      "act-8",
      "act-9",
      "act-10",
      "act-11",
      "act-12",
    ]);
    expect(afterPrepend.turnDiffSummaries.map((d) => d.turnId)).toEqual([
      "turn-8",
      "turn-9",
      "turn-10",
      "turn-11",
      "turn-12",
    ]);
    expect(state.threadHistoryWindowById?.[THREAD_ID]?.oldestMessageCursor?.messageId).toBe(
      "msg-user-8",
    );

    state = syncServerThreadDetailHotPath(
      state,
      makeReadModelThread([10, 11, 12, 13]),
      110,
      0,
      tailWindow,
    );
    const afterResync = getThreadFromState(state, THREAD_ID)!;
    expect(afterResync.messages.map((m) => m.id)).toEqual([
      "msg-user-8",
      "msg-assistant-8",
      "msg-user-9",
      "msg-assistant-9",
      "msg-user-10",
      "msg-assistant-10",
      "msg-user-11",
      "msg-assistant-11",
      "msg-user-12",
      "msg-assistant-12",
      "msg-user-13",
      "msg-assistant-13",
    ]);
    expect(state.threadHistoryWindowById?.[THREAD_ID]?.oldestMessageCursor?.messageId).toBe(
      "msg-user-8",
    );

    state = syncServerThreadDetailHotPath(state, makeReadModelThread([10, 11]), 120, 115, {
      hasOlderMessages: false,
      oldestMessageCursor: null,
    });
    expect(getThreadFromState(state, THREAD_ID)!.messages.map((m) => m.id)).toEqual([
      "msg-user-10",
      "msg-assistant-10",
      "msg-user-11",
      "msg-assistant-11",
    ]);
    expect(state.threadHistoryWindowById?.[THREAD_ID]).toBeUndefined();

    state = syncServerThreadDetailHotPath(
      state,
      makeReadModelThread([10, 11]),
      130,
      115,
      tailWindow,
    );
    expect(state.threadHistoryWindowById?.[THREAD_ID]).toEqual(tailWindow);
    state = evictThreadDetailFromClientState(state, THREAD_ID);
    expect(state.threadHistoryWindowById?.[THREAD_ID]).toBeUndefined();
  });
});
