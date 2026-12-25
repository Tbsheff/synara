import {
  type OrchestrationSession,
  type OrchestrationThreadPullRequest,
  type OrchestrationThreadShell,
  ProjectGoalId,
  ProjectId,
  type ProjectTask,
  ProjectTaskId,
  ThreadId,
  TurnId,
} from "@synara/contracts";
import { describe, expect, it } from "vitest";

import {
  decideHubAutoResolve,
  HUB_AUTO_RESOLVE_AFTER_MS,
  type HubAutoResolveInput,
} from "./hubAutoResolveDecision.ts";

const QUIET_SINCE = "2026-03-01T10:00:00.000Z";
const QUIET_SINCE_MS = Date.parse(QUIET_SINCE);
const DUE_MS = QUIET_SINCE_MS + HUB_AUTO_RESOLVE_AFTER_MS;
const ONE_DAY_LATER = "2026-03-02T10:00:00.000Z";
const projectId = ProjectId.makeUnsafe("hub");

function shell(patch: Partial<OrchestrationThreadShell> = {}): OrchestrationThreadShell {
  return {
    id: ThreadId.makeUnsafe("worker"),
    projectId,
    title: "Worker",
    modelSelection: { provider: "codex", model: "gpt-5.5" },
    interactionMode: "default",
    runtimeMode: "full-access",
    branch: null,
    worktreePath: null,
    latestTurn: {
      turnId: TurnId.makeUnsafe("turn"),
      state: "completed",
      requestedAt: QUIET_SINCE,
      startedAt: QUIET_SINCE,
      completedAt: QUIET_SINCE,
      assistantMessageId: null,
    },
    handoff: null,
    session: null,
    createdAt: QUIET_SINCE,
    updatedAt: QUIET_SINCE,
    ...patch,
  } as OrchestrationThreadShell;
}

function session(patch: Partial<OrchestrationSession>): OrchestrationSession {
  return {
    threadId: ThreadId.makeUnsafe("worker"),
    status: "ready",
    providerName: "codex",
    runtimeMode: "full-access",
    activeTurnId: null,
    lastError: null,
    updatedAt: QUIET_SINCE,
    ...patch,
  } as OrchestrationSession;
}

function task(patch: Partial<ProjectTask> = {}): ProjectTask {
  return {
    id: ProjectTaskId.makeUnsafe("task"),
    projectId,
    goalId: ProjectGoalId.makeUnsafe("goal"),
    title: "Task",
    description: null,
    acceptanceCriteria: null,
    status: "review",
    dependsOnTaskIds: [],
    assignedThreadId: ThreadId.makeUnsafe("worker"),
    repairCount: 0,
    archivedAt: null,
    revision: 1,
    createdAt: QUIET_SINCE,
    updatedAt: QUIET_SINCE,
    ...patch,
  };
}

function pullRequest(
  patch: Partial<OrchestrationThreadPullRequest> = {},
): OrchestrationThreadPullRequest {
  return {
    number: 7,
    title: "Change",
    url: "https://github.com/example/repo/pull/7",
    baseBranch: "main",
    headBranch: "change",
    state: "open",
    ...patch,
  };
}

const decide = (patch: Partial<HubAutoResolveInput> = {}) =>
  decideHubAutoResolve({
    thread: shell(),
    subagents: [],
    task: null,
    needsYou: false,
    queuedThreadIds: new Set(),
    nowMs: DUE_MS,
    ...patch,
  });

const runningTurn = { ...shell().latestTurn!, state: "running" as const, completedAt: null };
const failedTurn = { ...shell().latestTurn!, state: "error" as const };

describe("decideHubAutoResolve", () => {
  it("resolves at exactly seven days and not one millisecond sooner", () => {
    expect(decide()).toEqual({ resolve: true, lastActivityMs: QUIET_SINCE_MS });
    expect(decide({ nowMs: DUE_MS - 1 })).toEqual({ resolve: false, reason: "recent" });
  });

  it.each<[string, string, Partial<HubAutoResolveInput>]>([
    ["an archived thread", "resolved", { thread: shell({ archivedAt: QUIET_SINCE }) }],
    ["an accepted task", "resolved", { task: task({ status: "done" }) }],
    ["a blocked task", "waiting", { task: task({ status: "blocked" }) }],
    ["a planned task", "waiting", { task: task({ status: "planned" }) }],
    ["an archived task", "resolved", { task: task({ archivedAt: QUIET_SINCE }) }],
    [
      "a running session",
      "working",
      {
        thread: shell({
          latestTurn: runningTurn,
          session: session({ status: "running", activeTurnId: runningTurn.turnId }),
        }),
      },
    ],
    [
      "a starting session",
      "working",
      { thread: shell({ session: session({ status: "starting" }) }) },
    ],
    ["a running turn without a session", "working", { thread: shell({ latestTurn: runningTurn }) }],
    ["background work", "working", { thread: shell({ pendingBackgroundTaskCount: 1 }) }],
    ["queued work", "working", { queuedThreadIds: new Set(["worker"]) }],
    ["a pending approval", "waiting", { thread: shell({ hasPendingApprovals: true }) }],
    ["a pending question", "waiting", { thread: shell({ hasPendingUserInput: true }) }],
    [
      "a pending question after its session stopped",
      "waiting",
      { thread: shell({ hasPendingUserInput: true, session: session({ status: "stopped" }) }) },
    ],
    ["a plan to approve", "waiting", { thread: shell({ hasActionableProposedPlan: true }) }],
    ["a worker that needs the user", "waiting", { needsYou: true }],
    [
      "an errored session",
      "waiting",
      { thread: shell({ session: session({ status: "error", lastError: "boom" }) }) },
    ],
    ["a failed turn", "waiting", { thread: shell({ latestTurn: failedTurn }) }],
    ["an open pull request", "open-pr", { thread: shell({ lastKnownPr: pullRequest() }) }],
    [
      "a draft pull request",
      "open-pr",
      { thread: shell({ lastKnownPr: pullRequest({ isDraft: true }) }) },
    ],
    [
      "an older open pull request behind a merged one",
      "open-pr",
      {
        thread: shell({
          lastKnownPr: pullRequest({ state: "merged" }),
          pullRequests: [
            { pullRequest: pullRequest(), source: "agent", linkedAt: QUIET_SINCE },
            {
              pullRequest: pullRequest({
                number: 8,
                url: "https://github.com/example/repo/pull/8",
                state: "merged",
              }),
              source: "agent",
              linkedAt: ONE_DAY_LATER,
            },
          ],
        }),
      },
    ],
    ["a snoozed thread", "scheduled", { thread: shell({ snoozedUntil: ONE_DAY_LATER }) }],
    [
      "a thread that resumes after a usage limit",
      "scheduled",
      {
        thread: shell({
          usageLimitRecovery: {} as NonNullable<OrchestrationThreadShell["usageLimitRecovery"]>,
        }),
      },
    ],
    [
      "a live subagent",
      "working",
      {
        subagents: [shell({ id: ThreadId.makeUnsafe("subagent"), pendingBackgroundTaskCount: 1 })],
      },
    ],
    [
      "a subagent with recent activity",
      "recent",
      {
        subagents: [shell({ id: ThreadId.makeUnsafe("subagent"), updatedAt: ONE_DAY_LATER })],
      },
    ],
    ["a task reopened a day later", "recent", { task: task({ updatedAt: ONE_DAY_LATER }) }],
  ])("skips %s", (_name, reason, input) => {
    expect(decide(input)).toEqual({ resolve: false, reason });
  });

  it.each<[string, Partial<HubAutoResolveInput>]>([
    ["an unfinished task", { task: task() }],
    ["a stopped session", { thread: shell({ session: session({ status: "stopped" }) }) }],
    ["a thread that never ran", { thread: shell({ latestTurn: null }) }],
    [
      "an unlinked open pull request",
      {
        thread: shell({
          pullRequests: [
            {
              pullRequest: pullRequest(),
              source: "agent",
              linkedAt: QUIET_SINCE,
              dismissedAt: QUIET_SINCE,
            },
          ],
        }),
      },
    ],
    [
      "an archived subagent with later activity",
      {
        subagents: [
          shell({
            id: ThreadId.makeUnsafe("subagent"),
            archivedAt: ONE_DAY_LATER,
            updatedAt: ONE_DAY_LATER,
          }),
        ],
      },
    ],
  ])("resolves %s", (_name, input) => {
    expect(decide(input)).toEqual({ resolve: true, lastActivityMs: QUIET_SINCE_MS });
  });
});
