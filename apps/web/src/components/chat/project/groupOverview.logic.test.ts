import { describe, expect, it } from "vitest";

import { AutomationDefinition, ProjectId, type ProjectTask, ThreadId } from "@synara/contracts";

import { useStore } from "../../../store";
import type { SidebarThreadSummary } from "../../../types";
import type { ThreadPullRequest } from "../../../hooks/useThreadPullRequests";

import {
  buildGroupThreadRows,
  collectGroupAutomations,
  collectGroupThreadSummaries,
  createGroupAttentionCountSelector,
  createGroupNeedsAttentionSelector,
  firstLineOf,
  groupThreadNeedsAttention,
  limitGroupThreadEntries,
  orderGroupThreadRowsWithHierarchy,
  partitionGroupThreadRows,
  resolveGroupThreadState,
} from "./groupOverview.logic";

const GROUP_ID = ProjectId.makeUnsafe("group-1");
const LINKED_ID = ProjectId.makeUnsafe("linked-1");
const COORDINATOR_THREAD_ID = ThreadId.makeUnsafe("thread-coordinator");

function makeThread(overrides: Partial<SidebarThreadSummary> = {}): SidebarThreadSummary {
  return {
    id: ThreadId.makeUnsafe("thread-1"),
    projectId: GROUP_ID,
    title: "Thread",
    modelSelection: { provider: "codex", model: "gpt-5.4" },
    interactionMode: "default",
    branch: null,
    worktreePath: null,
    session: null,
    createdAt: "2026-03-09T10:00:00.000Z",
    updatedAt: "2026-03-09T10:00:00.000Z",
    latestTurn: null,
    latestUserMessageAt: null,
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    hasActionableProposedPlan: false,
    hasLiveTailWork: false,
    pendingBackgroundWorkCount: 0,
    ...overrides,
  };
}

function makeTask(overrides: Partial<ProjectTask> = {}): ProjectTask {
  return {
    id: "task-1" as never,
    projectId: GROUP_ID,
    goalId: "goal-1" as never,
    title: "Task",
    description: "line one\nline two",
    acceptanceCriteria: null,
    status: "ready",
    dependsOnTaskIds: [],
    assignedThreadId: null,
    repairCount: 0,
    revision: 1 as never,
    archivedAt: null,
    createdAt: "2026-03-09T10:00:00.000Z",
    updatedAt: "2026-03-09T10:00:00.000Z",
    ...overrides,
  };
}

function makePr(
  overrides: Partial<NonNullable<ThreadPullRequest>> = {},
): NonNullable<ThreadPullRequest> {
  return {
    number: 1,
    title: "PR",
    url: "https://github.com/o/r/pull/1",
    baseBranch: "main",
    headBranch: "feature",
    state: "open",
    isDraft: false,
    mergeability: "unknown",
    additions: null,
    deletions: null,
    changedFiles: null,
    ...overrides,
  };
}

describe("resolveGroupThreadState", () => {
  const base = { task: null, indexArchived: false, pullRequest: null };

  it("waits on pending approvals and pending user input", () => {
    expect(
      resolveGroupThreadState({ ...base, thread: makeThread({ hasPendingApprovals: true }) }),
    ).toBe("waiting");
    expect(
      resolveGroupThreadState({ ...base, thread: makeThread({ hasPendingUserInput: true }) }),
    ).toBe("waiting");
  });

  it("drops pending flags the session can no longer answer", () => {
    const thread = makeThread({
      hasPendingApprovals: true,
      hasPendingUserInput: true,
      session: {
        provider: "codex",
        status: "closed",
        activeTurnId: null,
        lastError: null,
        orchestrationStatus: null,
      } as never,
    });
    expect(resolveGroupThreadState({ ...base, thread })).toBe("idle");
  });

  it("waits on errored sessions and failed turns", () => {
    expect(
      resolveGroupThreadState({
        ...base,
        thread: makeThread({
          session: {
            provider: "codex",
            status: "error",
            activeTurnId: null,
            lastError: "boom",
            orchestrationStatus: null,
          } as never,
        }),
      }),
    ).toBe("waiting");
    expect(
      resolveGroupThreadState({
        ...base,
        thread: makeThread({
          latestTurn: {
            turnId: "turn-1" as never,
            state: "error",
            assistantMessageId: null,
            requestedAt: "2026-03-09T10:00:00.000Z",
            startedAt: "2026-03-09T10:00:00.000Z",
            completedAt: "2026-03-09T10:05:00.000Z",
          },
        }),
      }),
    ).toBe("waiting");
  });

  it("marks running and connecting sessions working", () => {
    expect(
      resolveGroupThreadState({
        ...base,
        thread: makeThread({
          session: {
            provider: "codex",
            status: "running",
            activeTurnId: "turn-1" as never,
            lastError: null,
            orchestrationStatus: "running",
          } as never,
        }),
      }),
    ).toBe("working");
    expect(
      resolveGroupThreadState({
        ...base,
        thread: makeThread({
          session: {
            provider: "codex",
            status: "connecting",
            activeTurnId: null,
            lastError: null,
            orchestrationStatus: null,
          } as never,
        }),
      }),
    ).toBe("working");
  });

  it("marks open non-draft PRs ready for review and drafts idle", () => {
    expect(
      resolveGroupThreadState({
        ...base,
        thread: makeThread(),
        pullRequest: makePr({ state: "open" }),
      }),
    ).toBe("review");
    expect(
      resolveGroupThreadState({
        ...base,
        thread: makeThread(),
        pullRequest: makePr({ state: "open", isDraft: true }),
      }),
    ).toBe("idle");
  });

  it("keeps live requests visible even after task completion", () => {
    expect(
      resolveGroupThreadState({
        ...base,
        thread: makeThread(),
        pullRequest: makePr({ state: "merged" }),
      }),
    ).toBe("resolved");
    expect(
      resolveGroupThreadState({
        ...base,
        thread: makeThread({ archivedAt: "2026-03-09T11:00:00.000Z" }),
      }),
    ).toBe("resolved");
    expect(
      resolveGroupThreadState({
        ...base,
        thread: makeThread({ hasPendingApprovals: true }),
        task: makeTask({ status: "done" }),
      }),
    ).toBe("waiting");
    expect(resolveGroupThreadState({ ...base, thread: makeThread(), indexArchived: true })).toBe(
      "resolved",
    );
  });
});

describe("collectGroupThreadSummaries", () => {
  it("keeps hub threads plus member threads in linked repos, minus the coordinator", () => {
    const groupThread = makeThread({ id: ThreadId.makeUnsafe("t-group") });
    const linkedMember = makeThread({
      id: ThreadId.makeUnsafe("t-linked"),
      projectId: LINKED_ID,
    });
    const linkedStray = makeThread({
      id: ThreadId.makeUnsafe("t-stray"),
      projectId: LINKED_ID,
    });
    const coordinator = makeThread({ id: COORDINATOR_THREAD_ID });
    const result = collectGroupThreadSummaries({
      threads: [groupThread, linkedMember, linkedStray, coordinator],
      groupProjectId: GROUP_ID,
      memberThreadIds: new Set([linkedMember.id]),
      coordinatorThreadId: COORDINATOR_THREAD_ID,
    });
    expect(result.map((thread) => thread.id)).toEqual([groupThread.id, linkedMember.id]);
  });

  it("includes coordinator-spawned linked-repo workers and nested children while excluding unrelated threads", () => {
    const spawned = makeThread({
      id: ThreadId.makeUnsafe("t-spawned"),
      projectId: LINKED_ID,
      sourceThreadId: COORDINATOR_THREAD_ID,
    });
    const nested = makeThread({
      id: ThreadId.makeUnsafe("t-nested"),
      projectId: LINKED_ID,
      sourceThreadId: spawned.id,
    });
    const unrelated = makeThread({
      id: ThreadId.makeUnsafe("t-unrelated"),
      projectId: LINKED_ID,
    });
    const result = collectGroupThreadSummaries({
      threads: [spawned, nested, unrelated],
      groupProjectId: GROUP_ID,
      memberThreadIds: new Set(),
      coordinatorThreadId: COORDINATOR_THREAD_ID,
    });
    expect(result.map((thread) => thread.id)).toEqual([spawned.id, nested.id]);
  });
});

describe("buildGroupThreadRows", () => {
  it.each([
    ["2026-03-09T10:04:00.000Z", "Latest reply"],
    ["2026-03-09T10:06:00.000Z", "Delivery ready"],
  ])("uses only results from the current turn (%s)", (updatedAt, expected) => {
    const thread = makeThread({
      hasActionableProposedPlan: true,
      latestReplyPreview: "Latest reply\nMore",
      latestTurn: {
        turnId: "turn-2" as never,
        state: "completed",
        assistantMessageId: null,
        requestedAt: "2026-03-09T10:05:00.000Z",
        startedAt: "2026-03-09T10:05:00.000Z",
        completedAt: "2026-03-09T10:06:00.000Z",
      },
    });
    const [row] = buildGroupThreadRows({
      threads: [thread],
      latestWorkByThread: new Map([
        [
          thread.id,
          {
            id: "delivery",
            sourceThreadId: COORDINATOR_THREAD_ID,
            sourceMessageId: null,
            workerThreadId: thread.id,
            title: "Deliver report",
            state: "completed",
            queueReason: null,
            resultSummary: "Delivery ready\nMore",
            progress: null,
            revision: 1,
            createdAt: thread.createdAt,
            updatedAt,
          },
        ],
      ]),
      taskByThreadId: new Map(),
      indexArchivedThreadIds: new Set(),
      pullRequests: new Map(),
      projectNameById: new Map(),
      groupProjectId: GROUP_ID,
      groupProjectName: "My hub",
    });
    expect(row?.line).toEqual({ kind: "text", text: expected });
  });

  it("labels linked-repo rows and takes the first description line", () => {
    const linked = makeThread({ id: ThreadId.makeUnsafe("t-linked"), projectId: LINKED_ID });
    const task = makeTask({
      assignedThreadId: linked.id,
      description: "  fix the thing  \nmore detail",
    });
    const [row] = buildGroupThreadRows({
      threads: [linked],
      taskByThreadId: new Map([[linked.id, task]]),
      indexArchivedThreadIds: new Set(),
      pullRequests: new Map(),
      projectNameById: new Map([[LINKED_ID, "linked-repo"]]),
      groupProjectId: GROUP_ID,
      groupProjectName: "My hub",
    });
    expect(row?.projectName).toBe("linked-repo");
    expect(row?.taskLine).toBe("fix the thing");
    expect(row?.state).toBe("idle");
  });

  it("hides the project name when the thread belongs to the hub folder", () => {
    const thread = makeThread();
    const [row] = buildGroupThreadRows({
      threads: [thread],
      taskByThreadId: new Map(),
      indexArchivedThreadIds: new Set(),
      pullRequests: new Map(),
      projectNameById: new Map([[GROUP_ID, "My hub"]]),
      groupProjectId: GROUP_ID,
      groupProjectName: "My hub",
    });
    expect(row?.projectName).toBeNull();
  });
});

describe("partitionGroupThreadRows", () => {
  it("buckets rows by state newest-first and keeps Resolved collapsible", () => {
    const older = makeThread({
      id: ThreadId.makeUnsafe("t-old"),
      updatedAt: "2026-03-08T10:00:00.000Z",
    });
    const newer = makeThread({
      id: ThreadId.makeUnsafe("t-new"),
      updatedAt: "2026-03-09T10:00:00.000Z",
    });
    const done = makeThread({
      id: ThreadId.makeUnsafe("t-done"),
      archivedAt: "2026-03-07T10:00:00.000Z",
    });
    const rows = buildGroupThreadRows({
      threads: [older, newer, done],
      taskByThreadId: new Map(),
      indexArchivedThreadIds: new Set(),
      pullRequests: new Map(),
      projectNameById: new Map(),
      groupProjectId: GROUP_ID,
      groupProjectName: "My hub",
    });
    const sections = partitionGroupThreadRows(rows);
    expect(sections.get("idle")?.map((row) => row.thread.id)).toEqual([newer.id, older.id]);
    expect(sections.get("resolved")?.map((row) => row.thread.id)).toEqual([done.id]);
  });
});

describe("thread row line, unread mark and reopen", () => {
  const completedTurn = {
    turnId: "turn-1" as never,
    state: "completed" as const,
    assistantMessageId: null,
    requestedAt: "2026-03-09T10:00:00.000Z",
    startedAt: "2026-03-09T10:00:00.000Z",
    completedAt: "2026-03-09T10:05:00.000Z",
  };
  const buildRow = (
    thread: SidebarThreadSummary,
    extra: Partial<Parameters<typeof buildGroupThreadRows>[0]> = {},
  ) => {
    const [row] = buildGroupThreadRows({
      threads: [thread],
      taskByThreadId: new Map(),
      indexArchivedThreadIds: new Set(),
      pullRequests: new Map(),
      projectNameById: new Map(),
      groupProjectId: GROUP_ID,
      groupProjectName: "My hub",
      ...extra,
    });
    return row!;
  };
  const withPr = (thread: SidebarThreadSummary, pullRequest: ThreadPullRequest) =>
    buildRow(thread, { pullRequests: new Map([[thread.id, pullRequest]]) });

  it("says what a waiting thread needs before what it last said", () => {
    const replied = { latestReplyPreview: "Old reply" };
    const approval = buildRow(makeThread({ ...replied, hasPendingApprovals: true }));
    expect(approval.line).toEqual({
      kind: "key",
      key: "workspace:hubReviewPermission",
    });
    expect(approval.lineTone).toBe("action");
    const question = buildRow(makeThread({ ...replied, hasPendingUserInput: true }));
    expect(question.line).toEqual({
      kind: "key",
      key: "workspace:hubAnswerQuestion",
    });
    expect(question.lineTone).toBe("action");
    const failed = buildRow(
      makeThread({ ...replied, latestTurn: { ...completedTurn, state: "error" } }),
    );
    expect(failed.line).toEqual({ kind: "key", key: "workspace:hubThreadFailed" });
    expect(failed.lineTone).toBe("error");
    expect(buildRow(makeThread(replied)).lineTone).toBe("default");
  });

  it("says why a landing thread needs nothing", () => {
    const thread = makeThread({ latestReplyPreview: "Opened the pull request" });
    expect(withPr(thread, makePr({ landing: "merge-queue" })).line).toEqual({
      kind: "key",
      key: "workspace:hubLandingQueue",
    });
    expect(withPr(thread, makePr({ landing: "auto-merge" })).line).toEqual({
      kind: "key",
      key: "workspace:hubLandingAutoMerge",
    });
  });

  it("shows what happened, and falls back to the review request", () => {
    const replied = makeThread({ latestReplyPreview: "Fixed the parser\nDetails" });
    expect(withPr(replied, makePr()).line).toEqual({ kind: "text", text: "Fixed the parser" });
    expect(withPr(makeThread(), makePr()).line).toEqual({
      kind: "key",
      key: "workspace:hubReviewPullRequest",
    });
  });

  it("marks a finished turn unread until the thread is visited", () => {
    const finished = { latestTurn: completedTurn, lastVisitedAt: "2026-03-09T10:01:00.000Z" };
    expect(buildRow(makeThread(finished)).unread).toBe(true);
    expect(
      buildRow(makeThread({ ...finished, lastVisitedAt: "2026-03-09T10:06:00.000Z" })).unread,
    ).toBe(false);
  });

  it("offers reopen only when reopening would change the state", () => {
    const thread = makeThread();
    expect(buildRow(makeThread({ archivedAt: "2026-03-09T11:00:00.000Z" })).canReopen).toBe(true);
    expect(
      buildRow(thread, { taskByThreadId: new Map([[thread.id, makeTask({ status: "done" })]]) })
        .canReopen,
    ).toBe(true);
    expect(withPr(thread, makePr({ state: "merged" })).canReopen).toBe(false);
    expect(buildRow(thread).canReopen).toBe(false);
  });
});

describe("limitGroupThreadEntries", () => {
  const entries = (depths: readonly number[]) =>
    depths.map((depth, index) => ({
      depth,
      row: { thread: makeThread({ id: ThreadId.makeUnsafe(`t-${index}`) }) } as never,
    }));

  it("shows five rows and counts the rest", () => {
    const { visible, hiddenCount } = limitGroupThreadEntries(entries([0, 0, 0, 0, 0, 0, 0]));
    expect([visible.length, hiddenCount]).toEqual([5, 2]);
    expect(limitGroupThreadEntries(entries([0, 0])).hiddenCount).toBe(0);
  });

  it("never cuts a parent away from its child threads", () => {
    const { visible, hiddenCount } = limitGroupThreadEntries(entries([0, 0, 0, 0, 0, 1, 2, 0]));
    expect([visible.length, hiddenCount]).toEqual([7, 1]);
  });
});

const definition = (overrides: Partial<AutomationDefinition>): AutomationDefinition =>
  ({
    id: "auto-1",
    projectId: ProjectId.makeUnsafe("other"),
    sourceThreadId: null,
    name: "Automation",
    prompt: "do it",
    schedule: { type: "manual" },
    enabled: true,
    nextRunAt: null,
    modelSelection: { provider: "codex", model: "gpt-5.4" },
    runtimeMode: "local",
    interactionMode: "chat",
    worktreeMode: "auto",
    mode: "new_conversation",
    targetThreadId: null,
    maxIterations: null,
    minimumIntervalSeconds: 60,
    maxRuntimeSeconds: null,
    retryPolicy: "once",
    misfirePolicy: "skip",
    acknowledgedRisks: [],
    iterationCount: 0,
    createdAt: "2026-03-09T10:00:00.000Z",
    updatedAt: "2026-03-09T10:00:00.000Z",
    archivedAt: null,
    ...overrides,
  }) as AutomationDefinition;

describe("collectGroupAutomations", () => {
  it("matches the hub project and member threads, skips archived", () => {
    const member = ThreadId.makeUnsafe("t-member");
    const own = definition({ id: "a-own" as never, projectId: GROUP_ID });
    const targeted = definition({ id: "a-target" as never, targetThreadId: member });
    const sourced = definition({ id: "a-source" as never, sourceThreadId: member });
    const archived = definition({
      id: "a-archived" as never,
      projectId: GROUP_ID,
      archivedAt: "2026-03-09T10:00:00.000Z",
    });
    const unrelated = definition({ id: "a-unrelated" as never });
    const result = collectGroupAutomations({
      definitions: [own, targeted, sourced, archived, unrelated],
      groupProjectId: GROUP_ID,
      memberThreadIds: new Set([member]),
    });
    expect(result.map((entry) => entry.id)).toEqual(["a-own", "a-target", "a-source"]);
  });
});

describe("groupThreadNeedsAttention", () => {
  it("lights for pending requests on live sessions only", () => {
    expect(groupThreadNeedsAttention(makeThread({ hasPendingApprovals: true }))).toBe(true);
    expect(
      groupThreadNeedsAttention(
        makeThread({
          hasPendingUserInput: true,
          session: {
            provider: "codex",
            status: "closed",
            activeTurnId: null,
            lastError: null,
            orchestrationStatus: null,
          } as never,
        }),
      ),
    ).toBe(false);
    expect(
      groupThreadNeedsAttention(
        makeThread({
          hasPendingApprovals: true,
          archivedAt: "2026-03-09T11:00:00.000Z",
        }),
      ),
    ).toBe(false);
  });
});

function stateWith(summaries: Record<string, SidebarThreadSummary>) {
  return {
    ...useStore.getState(),
    sidebarThreadSummaryById: summaries,
  };
}

it("counts a linked worker once and ignores its unrelated neighbors and the coordinator", () => {
  const worker = makeThread({
    projectId: LINKED_ID,
    hasPendingApprovals: true,
    hasPendingUserInput: true,
  });
  const other = makeThread({
    id: ThreadId.makeUnsafe("neighbor"),
    projectId: LINKED_ID,
    hasPendingApprovals: true,
  });
  const coordinator = makeThread({ id: COORDINATOR_THREAD_ID, hasPendingUserInput: true });
  const count = createGroupAttentionCountSelector({
    projectId: GROUP_ID,
    coordinatorThreadId: COORDINATOR_THREAD_ID,
    memberThreadIds: new Set([worker.id]),
  });
  const summaries = { [worker.id]: worker, [other.id]: other, [coordinator.id]: coordinator };
  expect(count(stateWith(summaries))).toBe(1);
  expect(count(stateWith(summaries))).toBe(1);
  expect(
    count(
      stateWith({
        ...summaries,
        [worker.id]: { ...worker, hasPendingApprovals: false, hasPendingUserInput: false },
      }),
    ),
  ).toBe(0);
});

describe("createGroupNeedsAttentionSelector", () => {
  it("flags the hub when a member thread waits, excluding the coordinator", () => {
    const waiting = makeThread({
      id: ThreadId.makeUnsafe("t-waiting"),
      hasPendingApprovals: true,
    });
    const coordinator = makeThread({
      id: COORDINATOR_THREAD_ID,
      hasPendingApprovals: true,
    });
    const selector = createGroupNeedsAttentionSelector({
      groups: new Map([
        [GROUP_ID, { projectId: GROUP_ID, coordinatorThreadId: COORDINATOR_THREAD_ID }],
      ]),
    });
    expect(selector(stateWith({ [waiting.id]: waiting, [coordinator.id]: coordinator }))).toEqual(
      new Set([GROUP_ID]),
    );
    expect(selector(stateWith({ [coordinator.id]: coordinator }))).toEqual(new Set());
  });

  it("returns a stable Set reference when membership is unchanged", () => {
    const waiting = makeThread({
      id: ThreadId.makeUnsafe("t-waiting"),
      hasPendingApprovals: true,
    });
    const idle = makeThread({ id: ThreadId.makeUnsafe("t-idle") });
    const selector = createGroupNeedsAttentionSelector({
      groups: new Map([[GROUP_ID, { projectId: GROUP_ID }]]),
    });
    const first = selector(stateWith({ [waiting.id]: waiting, [idle.id]: idle }));
    const second = selector(stateWith({ [waiting.id]: waiting, [idle.id]: { ...idle } }));
    expect(second).toBe(first);
  });
});

describe("firstLineOf", () => {
  it("returns the first non-empty trimmed line or null", () => {
    expect(firstLineOf("\n  hello there  \nsecond")).toBe("hello there");
    expect(firstLineOf("   \n   ")).toBeNull();
    expect(firstLineOf(null)).toBeNull();
  });
});

describe("orderGroupThreadRowsWithHierarchy", () => {
  it("groups child and grandchild threads directly beneath their spawning parent", () => {
    const parent = makeThread({ id: ThreadId.makeUnsafe("t-parent") });
    const child = makeThread({
      id: ThreadId.makeUnsafe("t-child"),
      sourceThreadId: parent.id,
    });
    const grandchild = makeThread({
      id: ThreadId.makeUnsafe("t-grandchild"),
      parentThreadId: child.id,
    });
    const standalone = makeThread({
      id: ThreadId.makeUnsafe("t-standalone"),
      sourceThreadId: COORDINATOR_THREAD_ID,
    });
    const rows = buildGroupThreadRows({
      threads: [standalone, grandchild, child, parent],
      taskByThreadId: new Map(),
      indexArchivedThreadIds: new Set(),
      pullRequests: new Map(),
      projectNameById: new Map(),
      groupProjectId: GROUP_ID,
      groupProjectName: "My hub",
    });

    const ordered = orderGroupThreadRowsWithHierarchy(rows);
    expect(ordered.map(({ row, depth }) => [row.thread.id, depth])).toEqual([
      [standalone.id, 0],
      [parent.id, 0],
      [child.id, 1],
      [grandchild.id, 2],
    ]);
  });

  it("keeps cyclic threads from looping infinitely", () => {
    const a = makeThread({
      id: ThreadId.makeUnsafe("t-a"),
      sourceThreadId: ThreadId.makeUnsafe("t-b"),
    });
    const b = makeThread({
      id: ThreadId.makeUnsafe("t-b"),
      sourceThreadId: ThreadId.makeUnsafe("t-a"),
    });
    const rows = buildGroupThreadRows({
      threads: [a, b],
      taskByThreadId: new Map(),
      indexArchivedThreadIds: new Set(),
      pullRequests: new Map(),
      projectNameById: new Map(),
      groupProjectId: GROUP_ID,
      groupProjectName: "My hub",
    });

    const ordered = orderGroupThreadRowsWithHierarchy(rows);
    expect(ordered.map(({ row }) => row.thread.id)).toEqual([a.id, b.id]);
  });
});
