import { type HubWorkItem, MessageId, ThreadId } from "@synara/contracts";
import { describe, expect, it } from "vitest";

import {
  buildCoordinatorGroups,
  groupCoordinatorMessages,
  type HubThreadMessageRef,
  isDelegatedByCoordinator,
} from "./HubThreadTranscript.logic";

const WORKER = ThreadId.makeUnsafe("thread-worker");
const COORDINATOR = ThreadId.makeUnsafe("thread-coordinator");
const OTHER = ThreadId.makeUnsafe("thread-other");
const id = (value: string) => MessageId.makeUnsafe(value);

function message(
  value: string,
  role: HubThreadMessageRef["role"],
  minute: number,
  dispatchOrigin?: HubThreadMessageRef["dispatchOrigin"],
): HubThreadMessageRef {
  return {
    id: id(value),
    role,
    dispatchOrigin,
    createdAt: new Date(Date.UTC(2026, 11, 1, 10, minute)).toISOString(),
  };
}

function workItem(overrides: Partial<HubWorkItem>): HubWorkItem {
  return {
    workerThreadId: WORKER,
    state: "completed",
    resultSummary: null,
    updatedAt: "2026-12-01T10:30:00.000Z",
    ...overrides,
  } as HubWorkItem;
}

const messages = [
  message("m1", "user", 0, "agent"),
  message("m2", "user", 1, "agent"),
  message("m3", "assistant", 2),
  message("m4", "user", 3),
  message("gateway-wake:1", "user", 4, "agent"),
  message("m5", "user", 40, "agent"),
];

describe("coordinator message groups", () => {
  it("joins consecutive coordinator messages and leaves people and wake-ups alone", () => {
    expect(groupCoordinatorMessages(messages).map((group) => group.messageIds)).toEqual([
      [id("m1"), id("m2")],
      [id("m5")],
    ]);
  });

  it("puts a report on the run it answers and the steps on the last run only", () => {
    const step = { id: "s1", text: "Trace the slow click", status: "completed" as const };
    const groups = buildCoordinatorGroups({
      groups: groupCoordinatorMessages(messages),
      threadId: WORKER,
      workItems: [
        workItem({ resultSummary: "Found the slow query" }),
        workItem({ workerThreadId: OTHER, resultSummary: "Someone else's report" }),
        workItem({
          state: "failed",
          resultSummary: "Raw provider error",
          updatedAt: "2026-12-01T10:50:00.000Z",
          progress: {
            summary: null,
            steps: [step],
            updatedAt: "2026-12-01T10:50:00.000Z",
          } as unknown as HubWorkItem["progress"],
        }),
      ],
    });
    expect(groups.get(id("m2"))).toMatchObject({ sent: ["Found the slow query"], steps: [] });
    expect(groups.get(id("m5"))).toMatchObject({ sent: [], steps: [step] });
  });

  it("does not credit the coordinator for a thread another agent started", () => {
    const base = { threadId: WORKER, coordinatorThreadId: COORDINATOR, sourceThreadId: null };
    expect(isDelegatedByCoordinator({ ...base, parentThreadId: COORDINATOR, workItems: [] })).toBe(
      true,
    );
    expect(isDelegatedByCoordinator({ ...base, parentThreadId: OTHER, workItems: [] })).toBe(false);
    expect(
      isDelegatedByCoordinator({ ...base, parentThreadId: OTHER, workItems: [workItem({})] }),
    ).toBe(true);
  });
});
