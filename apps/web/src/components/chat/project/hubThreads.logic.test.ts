import { ProjectId, ThreadId } from "@synara/contracts";
import { describe, expect, it } from "vitest";

import type { ThreadPullRequest } from "../../../hooks/useThreadPullRequests";
import type { SidebarThreadSummary } from "../../../types";
import { buildGroupThreadRows, type GroupThreadRow } from "./groupOverview.logic";
import {
  countActiveHubThreadRows,
  countWaitingHubThreadRows,
  filterHubThreadRows,
  groupHubThreadRows,
  resolveHubPullRequestChips,
  resolveHubThreadDateBucket,
  resolveHubThreadStatusBadge,
  sortHubThreadRows,
} from "./hubThreads.logic";

const GROUP_ID = ProjectId.makeUnsafe("group-1");
const REPO_ID = ProjectId.makeUnsafe("repo-1");

const localIso = (year: number, month: number, day: number, hour: number) =>
  new Date(year, month, day, hour).toISOString();

function makeThread(
  id: string,
  overrides: Partial<SidebarThreadSummary> = {},
): SidebarThreadSummary {
  return {
    id: ThreadId.makeUnsafe(id),
    projectId: GROUP_ID,
    title: `Thread ${id}`,
    modelSelection: { provider: "codex", model: "gpt-5.4" },
    interactionMode: "default",
    branch: null,
    worktreePath: null,
    session: null,
    createdAt: "2026-12-15T10:00:00.000Z",
    updatedAt: "2026-12-15T10:00:00.000Z",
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

function makePr(
  overrides: Partial<NonNullable<ThreadPullRequest>> = {},
): NonNullable<ThreadPullRequest> {
  return {
    number: 42,
    title: "Add feature",
    url: "https://github.com/acme/synara/pull/42",
    baseBranch: "main",
    headBranch: "feat/add",
    state: "open",
    isDraft: false,
    mergeability: "mergeable",
    additions: 10,
    deletions: 2,
    changedFiles: 1,
    ...overrides,
  };
}

function buildRows(input: {
  threads: readonly SidebarThreadSummary[];
  pullRequests?: ReadonlyMap<ThreadId, ThreadPullRequest>;
  queuedThreadIds?: ReadonlySet<ThreadId>;
  needsYouThreadIds?: ReadonlySet<ThreadId>;
}): GroupThreadRow[] {
  return buildGroupThreadRows({
    threads: input.threads,
    taskByThreadId: new Map(),
    indexArchivedThreadIds: new Set(),
    pullRequests: input.pullRequests ?? new Map(),
    projectNameById: new Map([
      [GROUP_ID, "SynMate"],
      [REPO_ID, "synara"],
    ]),
    groupProjectId: GROUP_ID,
    groupProjectName: "SynMate",
    ...(input.needsYouThreadIds ? { needsYouThreadIds: input.needsYouThreadIds } : {}),
    ...(input.queuedThreadIds ? { queuedThreadIds: input.queuedThreadIds } : {}),
  });
}

describe("resolveHubThreadStatusBadge", () => {
  it("gives each of the six states its own label", () => {
    const states = ["review", "waiting", "working", "landing", "idle", "resolved"] as const;
    const labels = states.map((state) => resolveHubThreadStatusBadge(state).labelKey);
    expect(new Set(labels).size).toBe(states.length);
    expect(resolveHubThreadStatusBadge("landing")).toMatchObject({
      id: "landing",
      labelKey: "workspace:hubStateLanding",
    });
  });
});

describe("six-group classification and waiting count", () => {
  it("shows the six groups in display order and counts the threads that are not resolved", () => {
    const waiting = makeThread("t-waiting", { hasPendingApprovals: true });
    const workingRunning = makeThread("t-running", {
      session: {
        provider: "codex",
        status: "running",
        orchestrationStatus: "running",
        createdAt: "2026-12-15T10:00:00.000Z",
        updatedAt: "2026-12-15T10:05:00.000Z",
      },
    });
    const workingQueued = makeThread("t-queued");
    const reviewPr = makeThread("t-review-pr", { projectId: REPO_ID });
    const reviewTurn = makeThread("t-review-turn", {
      latestTurn: {
        turnId: "turn-1" as never,
        state: "completed",
        assistantMessageId: null,
        requestedAt: "2026-12-15T10:00:00.000Z",
        startedAt: "2026-12-15T10:00:00.000Z",
        completedAt: "2026-12-15T10:04:00.000Z",
      },
      lastVisitedAt: "2026-12-15T10:01:00.000Z",
    });
    const idleVisited = makeThread("t-idle", {
      latestTurn: {
        turnId: "turn-2" as never,
        state: "completed",
        assistantMessageId: null,
        requestedAt: "2026-12-15T09:00:00.000Z",
        startedAt: "2026-12-15T09:00:00.000Z",
        completedAt: "2026-12-15T09:04:00.000Z",
      },
      lastVisitedAt: "2026-12-15T09:10:00.000Z",
    });
    const landing = makeThread("t-landing", { projectId: REPO_ID });
    const resolvedMerged = makeThread("t-resolved-pr", { projectId: REPO_ID });
    const resolvedArchived = makeThread("t-resolved-archived", {
      archivedAt: "2026-12-15T08:00:00.000Z",
    });

    const rows = buildRows({
      threads: [
        waiting,
        workingRunning,
        workingQueued,
        reviewPr,
        reviewTurn,
        idleVisited,
        landing,
        resolvedMerged,
        resolvedArchived,
      ],
      pullRequests: new Map([
        [reviewPr.id, makePr({ number: 31, state: "open" })],
        [landing.id, makePr({ number: 30, landing: "merge-queue" })],
        [resolvedMerged.id, makePr({ number: 28, state: "merged" })],
      ]),
      queuedThreadIds: new Set([workingQueued.id]),
    });

    expect(countActiveHubThreadRows(rows)).toBe(7);
    expect(countWaitingHubThreadRows(rows)).toBe(1);

    const groups = groupHubThreadRows(rows, { groupBy: "status", sortBy: "last_activity" });
    expect(
      groups.map((group) => [
        group.id,
        group.defaultOpen,
        group.entries.map(({ row }) => row.thread.id).toSorted(),
      ]),
    ).toEqual([
      ["waiting", true, [waiting.id]],
      ["working", true, [workingQueued.id, workingRunning.id].toSorted()],
      ["review", true, [reviewPr.id, reviewTurn.id].toSorted()],
      ["landing", true, [landing.id]],
      ["idle", true, [idleVisited.id]],
      ["resolved", false, [resolvedArchived.id, resolvedMerged.id].toSorted()],
    ]);
  });
});

describe("filterHubThreadRows", () => {
  it("matches case-insensitively across title, project, branch, and PR number/title", () => {
    const auth = makeThread("t-auth", {
      title: "Fix OAuth redirect",
      projectId: REPO_ID,
      branch: "fix/oauth-callback",
    });
    const docs = makeThread("t-docs", {
      title: "Update README",
    });
    const rows = buildRows({
      threads: [auth, docs],
      pullRequests: new Map([[auth.id, makePr({ number: 77, title: "OAuth callback fix" })]]),
    });

    expect(filterHubThreadRows(rows, "   ")).toHaveLength(2);
    expect(filterHubThreadRows(rows, "oauth").map((r) => r.thread.id)).toEqual([auth.id]);
    expect(filterHubThreadRows(rows, "synara").map((r) => r.thread.id)).toEqual([auth.id]);
    expect(filterHubThreadRows(rows, "#77").map((r) => r.thread.id)).toEqual([auth.id]);
    expect(filterHubThreadRows(rows, "callback").map((r) => r.thread.id)).toEqual([auth.id]);
    expect(filterHubThreadRows(rows, "readme").map((r) => r.thread.id)).toEqual([docs.id]);
    expect(filterHubThreadRows(rows, "fix #77").map((r) => r.thread.id)).toEqual([auth.id]);
    expect(filterHubThreadRows(rows, "review oauth").map((r) => r.thread.id)).toEqual([auth.id]);
    expect(filterHubThreadRows(rows, "idle readme").map((r) => r.thread.id)).toEqual([docs.id]);
    expect(filterHubThreadRows(rows, "nonexistent")).toEqual([]);
  });
});

describe("sortHubThreadRows and groupHubThreadRows", () => {
  it("keeps children with their parent across states, dates and multiple pins", () => {
    const parent = makeThread("parent");
    const child = makeThread("child", {
      parentThreadId: parent.id,
      hasPendingApprovals: true,
      updatedAt: "2026-12-18T12:00:00.000Z",
    });
    const rows = buildRows({ threads: [child, parent] });
    for (const groupBy of ["status", "date", "none"] as const) {
      const options = { groupBy, sortBy: "name" as const, nowMs: Date.parse(child.updatedAt!) };
      const groups = groupHubThreadRows(rows, options);
      expect(groups).toHaveLength(1);
      if (groupBy === "status") expect(groups[0]?.id).toBe("waiting");
      const pinned = groupHubThreadRows(rows, { ...options, pinnedIds: [child.id, parent.id] });
      expect(pinned.map((group) => group.id)).toEqual(["pinned"]);
      expect(pinned[0]?.entries.map(({ row, depth }) => [row.thread.id, depth])).toEqual([
        [parent.id, 0],
        [child.id, 1],
      ]);
    }
  });

  it("sorts by last_activity, created, and name deterministically", () => {
    const zebra = makeThread("t-z", {
      title: "Zebra task",
      createdAt: "2026-12-10T10:00:00.000Z",
      updatedAt: "2026-12-15T12:00:00.000Z",
    });
    const alpha = makeThread("t-a", {
      title: "Alpha task",
      createdAt: "2026-12-14T10:00:00.000Z",
      updatedAt: "2026-12-14T11:00:00.000Z",
    });
    const middle = makeThread("t-m", {
      title: "middle task",
      createdAt: "2026-12-15T09:00:00.000Z",
      updatedAt: "2026-12-15T09:30:00.000Z",
    });
    const rows = buildRows({ threads: [zebra, alpha, middle] });

    expect(sortHubThreadRows(rows, "last_activity").map((r) => r.thread.id)).toEqual([
      zebra.id,
      middle.id,
      alpha.id,
    ]);
    expect(sortHubThreadRows(rows, "created").map((r) => r.thread.id)).toEqual([
      middle.id,
      alpha.id,
      zebra.id,
    ]);
    expect(sortHubThreadRows(rows, "name").map((r) => r.thread.id)).toEqual([
      alpha.id,
      middle.id,
      zebra.id,
    ]);
  });

  it("groups by date into Today, Yesterday, and Earlier and supports flat ungrouped mode", () => {
    const nowMs = new Date(2026, 11, 15, 15, 0, 0).getTime();
    const today = makeThread("t-today", {
      title: "Today work",
      updatedAt: localIso(2026, 11, 15, 11),
      createdAt: localIso(2026, 11, 15, 9),
    });
    const yesterday = makeThread("t-yesterday", {
      title: "Yesterday work",
      updatedAt: localIso(2026, 11, 14, 18),
      createdAt: localIso(2026, 11, 14, 10),
    });
    const earlier = makeThread("t-earlier", {
      title: "Earlier work",
      updatedAt: localIso(2026, 11, 10, 12),
      createdAt: localIso(2026, 11, 10, 12),
    });
    const rows = buildRows({ threads: [earlier, today, yesterday] });

    expect(resolveHubThreadDateBucket(today.updatedAt, nowMs)).toBe("today");
    expect(resolveHubThreadDateBucket(yesterday.updatedAt, nowMs)).toBe("yesterday");
    expect(resolveHubThreadDateBucket(earlier.updatedAt, nowMs)).toBe("earlier");

    const byDate = groupHubThreadRows(rows, {
      groupBy: "date",
      sortBy: "last_activity",
      nowMs,
    });
    expect(
      byDate.map((g) => [g.id, g.labelKey, g.entries.map(({ row }) => row.thread.id)]),
    ).toEqual([
      ["today", "workspace:today", [today.id]],
      ["yesterday", "workspace:yesterday", [yesterday.id]],
      ["earlier", "workspace:earlier", [earlier.id]],
    ]);

    const flat = groupHubThreadRows(rows, { groupBy: "none", sortBy: "name", nowMs });
    expect(flat).toHaveLength(1);
    expect(flat[0]?.labelKey).toBeNull();
    expect(flat[0]?.entries.map(({ row }) => row.thread.id)).toEqual([
      earlier.id,
      today.id,
      yesterday.id,
    ]);
  });
});

const pullRequest = (number: number, state: "open" | "merged" | "closed") => ({
  number,
  state,
  title: `PR ${number}`,
  url: `https://github.com/acme/demo/pull/${number}`,
});

describe("resolveHubPullRequestChips", () => {
  it("collapses three or more of one state into a count and keeps the others as links", () => {
    const chips = resolveHubPullRequestChips([
      pullRequest(1, "closed"),
      pullRequest(2, "closed"),
      pullRequest(3, "closed"),
      pullRequest(4, "merged"),
      pullRequest(5, "merged"),
      pullRequest(6, "open"),
    ]);
    expect(
      chips.map((chip) =>
        chip.kind === "single" ? chip.pullRequest.number : `${chip.count} ${chip.state}`,
      ),
    ).toEqual([6, 4, 5, "3 closed"]);
  });
});
