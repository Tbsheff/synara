import { describe, expect, it } from "vitest";

import type { PullRequestComment, PullRequestCommit } from "@synara/contracts";

import type { RightDockPane } from "~/rightDockStore.logic";

import {
  buildPullRequestReadinessSummary,
  buildPullRequestTimelineEvents,
  describePullRequestChecksBrief,
  describePullRequestMergeStatus,
  formatPullRequestMergeActionLabel,
  pullRequestDetailInputFromPane,
  resolvePullRequestReviewerDetails,
  stripHtmlComments,
  summarizePullRequestCheckCounts,
} from "./pullRequestDetail.logic";

function makeCommit(overrides: Partial<PullRequestCommit> = {}): PullRequestCommit {
  return {
    oid: "abcdef1234567890",
    messageHeadline: "Fix the widget",
    messageBody: "",
    committedDate: "2026-07-02T10:00:00Z",
    authors: [],
    ...overrides,
  };
}

function makeComment(overrides: Partial<PullRequestComment> = {}): PullRequestComment {
  return {
    id: "comment-1",
    kind: "issue-comment",
    author: { login: "reviewer", name: null, avatarUrl: null, url: null },
    body: "Looks good",
    createdAt: "2026-07-03T10:00:00Z",
    updatedAt: null,
    url: null,
    path: null,
    reviewState: null,
    ...overrides,
  };
}

function makeTimelineSource() {
  return {
    createdAt: "2026-07-01T10:00:00Z",
    author: { login: "author", name: null, avatarUrl: null, url: null },
    commits: [makeCommit()],
    comments: [makeComment()],
    mergedAt: null,
    closedAt: null,
  };
}

describe("buildPullRequestTimelineEvents", () => {
  it("orders created, commit, and comment events chronologically", () => {
    const events = buildPullRequestTimelineEvents(makeTimelineSource());
    expect(events.map((event) => event.id)).toEqual(["created", "abcdef1234567890", "comment-1"]);
  });

  it("surfaces preserved commit author names in the timeline", () => {
    const events = buildPullRequestTimelineEvents({
      ...makeTimelineSource(),
      commits: [
        makeCommit({
          authors: [{ login: null, name: "Local author", avatarUrl: null, url: null }],
        }),
      ],
    });
    expect(events.find((event) => event.id === "abcdef1234567890")?.title).toBe(
      "Commit abcdef1 by Local author",
    );
  });

  it("falls back to placeholders for missing authors and empty commit messages", () => {
    const events = buildPullRequestTimelineEvents({
      ...makeTimelineSource(),
      author: null,
      commits: [makeCommit({ messageHeadline: "" })],
      comments: [makeComment({ author: null })],
    });
    expect(events[0]?.title).toBe("Someone opened this pull request");
    expect(events[1]?.body).toBe("No commit message.");
    expect(events[2]?.title).toBe("Someone commented");
  });

  it("names people as the list rows do: display name first, login as the fallback", () => {
    const events = buildPullRequestTimelineEvents({
      ...makeTimelineSource(),
      author: { login: "octo", name: "Octo Cat", avatarUrl: null, url: null },
    });
    expect(events[0]?.title).toBe("Octo Cat opened this pull request");
    expect(events[2]?.title).toBe("reviewer commented");
  });

  it("builds an issue's timeline: no commits, and the issue's own words", () => {
    const events = buildPullRequestTimelineEvents(
      {
        createdAt: "2026-07-01T10:00:00Z",
        author: { login: "author", name: null, avatarUrl: null, url: null },
        comments: [makeComment()],
        closedAt: "2026-07-05T10:00:00Z",
      },
      "issue",
    );
    expect(events.map((event) => event.title)).toEqual([
      "author opened this issue",
      "reviewer commented",
      "Issue closed",
    ]);
  });

  it("appends a merged event and suppresses the closed event when both timestamps exist", () => {
    const events = buildPullRequestTimelineEvents({
      ...makeTimelineSource(),
      mergedAt: "2026-07-04T10:00:00Z",
      closedAt: "2026-07-04T10:00:00Z",
    });
    const ids = events.map((event) => event.id);
    expect(ids).toContain("merged");
    expect(ids).not.toContain("closed");
    expect(events.at(-1)?.title).toBe("Pull request merged");
  });

  it("appends a closed event for a closed-but-unmerged pull request", () => {
    const events = buildPullRequestTimelineEvents({
      ...makeTimelineSource(),
      closedAt: "2026-07-04T10:00:00Z",
    });
    expect(events.at(-1)?.title).toBe("Pull request closed");
  });
});

describe("pullRequestDetailInputFromPane", () => {
  const basePane: RightDockPane = {
    id: "pane-1",
    kind: "pullRequest",
    threadId: null,
    diffTurnId: null,
    diffFilePath: null,
    filePath: null,
    pullRequestProjectId: "project-1" as RightDockPane["pullRequestProjectId"],
    pullRequestRepository: "acme/widgets",
    pullRequestNumber: 350,
    pullRequestInitialTab: null,
  };

  it("builds the detail input from a fully-populated pull request pane", () => {
    expect(pullRequestDetailInputFromPane(basePane)).toEqual({
      projectId: "project-1",
      repository: "acme/widgets",
      number: 350,
    });
  });

  it("builds the detail input from a pull request pane without a local project", () => {
    expect(pullRequestDetailInputFromPane({ ...basePane, pullRequestProjectId: null })).toEqual({
      repository: "acme/widgets",
      number: 350,
    });
  });

  it("returns null for empty pull request panes and other pane kinds", () => {
    expect(pullRequestDetailInputFromPane({ ...basePane, pullRequestNumber: null })).toBeNull();
    expect(pullRequestDetailInputFromPane({ ...basePane, kind: "diff" })).toBeNull();
  });
});

describe("stripHtmlComments", () => {
  it("removes multi-line comments anywhere in the body", () => {
    expect(stripHtmlComments("Before\n<!--\nline one\nline two\n-->\nAfter")).toBe(
      "Before\n\nAfter",
    );
  });

  it("keeps comments inside fenced code blocks", () => {
    const markdown = "Intro\n```html\n<!-- keep me -->\n```\n<!-- drop me -->";
    expect(stripHtmlComments(markdown)).toBe("Intro\n```html\n<!-- keep me -->\n```");
  });
});

describe("describePullRequestMergeStatus", () => {
  const open = { state: "open", isDraft: false, baseBranch: "main" } as const;
  it("names the merge state in words", () => {
    expect(describePullRequestMergeStatus({ ...open, mergeability: "mergeable" })).toEqual({
      tone: "success",
      label: "Can merge without conflicts",
    });
    expect(describePullRequestMergeStatus({ ...open, mergeability: "conflicting" }).label).toBe(
      "Conflicts with main",
    );
    expect(
      describePullRequestMergeStatus({
        ...open,
        isDraft: true,
        mergeability: "mergeable",
      }).label,
    ).toBe("Draft");
    expect(
      describePullRequestMergeStatus({
        ...open,
        state: "merged",
        mergeability: "unknown",
      }).label,
    ).toBe("Merged");
  });
});

describe("describePullRequestChecksBrief", () => {
  it("counts checks by outcome", () => {
    expect(describePullRequestChecksBrief([])).toEqual({
      tone: "none",
      label: "No checks",
    });
    expect(describePullRequestChecksBrief([{ status: "success" }, { status: "success" }])).toEqual({
      tone: "success",
      label: "2 successful",
    });
    expect(
      describePullRequestChecksBrief([
        { status: "failure" },
        { status: "pending" },
        { status: "success" },
      ]),
    ).toEqual({ tone: "failure", label: "1 failing, 1 pending, 1 successful" });
  });
});

describe("buildPullRequestReadinessSummary", () => {
  const baseDetail = {
    state: "open" as const,
    isDraft: false,
    mergeability: "mergeable" as const,
    mergeStateStatus: "CLEAN",
    reviewDecision: "APPROVED",
    baseBranch: "main",
    changedFiles: 4,
    checks: [
      {
        name: "typecheck",
        status: "success" as const,
        description: null,
        url: null,
        startedAt: null,
        completedAt: null,
      },
      {
        name: "unit",
        status: "success" as const,
        description: null,
        url: null,
        startedAt: null,
        completedAt: null,
      },
    ],
    stack: null,
  };

  it("summarizes passing checks and ready-to-merge state", () => {
    expect(
      buildPullRequestReadinessSummary(baseDetail, { mergeBlocker: null, stackLabel: null }),
    ).toEqual({
      tone: "success",
      headline: "2/2 checks passed · Ready to merge",
      subline: "Approved · typecheck, unit",
    });
  });

  it("highlights failing checks with failure tone", () => {
    const result = buildPullRequestReadinessSummary(
      {
        ...baseDetail,
        checks: [
          ...baseDetail.checks,
          {
            name: "lint",
            status: "failure",
            description: null,
            url: null,
            startedAt: null,
            completedAt: null,
          },
        ],
      },
      { mergeBlocker: null, stackLabel: null },
    );
    expect(result.tone).toBe("failure");
    expect(result.headline).toBe("2/3 checks passed · 1 failing");
    expect(result.subline).toContain("Failing: lint");
  });

  it("reports merge conflicts as failure", () => {
    const result = buildPullRequestReadinessSummary(
      {
        ...baseDetail,
        mergeability: "conflicting",
        mergeStateStatus: "DIRTY",
      },
      { mergeBlocker: "Resolve merge conflicts before merging", stackLabel: null },
    );
    expect(result.tone).toBe("failure");
    expect(result.headline).toBe("2/2 checks passed · Conflicts with main");
  });
});

function makeCheckForCount(
  status: "success" | "failure" | "cancelled" | "pending" | "skipped" | "neutral",
) {
  return {
    name: status,
    status,
    description: null,
    url: null,
    startedAt: null,
    completedAt: null,
  };
}

describe("summarizePullRequestCheckCounts", () => {
  it("breaks down passing, failing, pending, and skipped checks", () => {
    expect(
      summarizePullRequestCheckCounts([
        makeCheckForCount("success"),
        makeCheckForCount("success"),
        makeCheckForCount("failure"),
        makeCheckForCount("cancelled"),
        makeCheckForCount("pending"),
        makeCheckForCount("skipped"),
        makeCheckForCount("neutral"),
      ]),
    ).toEqual({
      total: 7,
      passing: 2,
      failing: 2,
      pending: 1,
      skipped: 2,
    });
  });
});

describe("resolvePullRequestReviewerDetails", () => {
  it("prefers explicit server reviewerDetails when present", () => {
    const explicit = [
      {
        actor: { login: "team-core", name: "Core", avatarUrl: null, url: null },
        state: "PENDING" as const,
        isTeam: true,
      },
    ];
    expect(
      resolvePullRequestReviewerDetails({
        reviewers: [{ login: "someone", name: null, avatarUrl: null, url: null }],
        reviewerDetails: explicit,
        comments: [],
      }),
    ).toBe(explicit);
  });

  it("derives reviewer states from reviews while preserving decisive approvals over later comments", () => {
    const resolved = resolvePullRequestReviewerDetails({
      reviewers: [
        { login: "alice", name: "Alice", avatarUrl: null, url: null },
        { login: "bob", name: "Bob", avatarUrl: null, url: null },
        { login: "carol", name: "Carol", avatarUrl: null, url: null },
      ],
      reviewerDetails: undefined,
      comments: [
        makeComment({
          id: "r1",
          kind: "review",
          author: { login: "alice", name: "Alice", avatarUrl: null, url: null },
          reviewState: "APPROVED",
          createdAt: "2026-07-03T10:00:00Z",
        }),
        makeComment({
          id: "r2",
          kind: "review",
          author: { login: "alice", name: "Alice", avatarUrl: null, url: null },
          reviewState: "COMMENTED",
          createdAt: "2026-07-03T11:00:00Z",
        }),
        makeComment({
          id: "r3",
          kind: "review",
          author: { login: "bob", name: "Bob", avatarUrl: null, url: null },
          reviewState: "CHANGES_REQUESTED",
          createdAt: "2026-07-03T12:00:00Z",
        }),
      ],
    });
    expect(resolved.map((entry) => [entry.actor.login, entry.state])).toEqual([
      ["alice", "APPROVED"],
      ["bob", "CHANGES_REQUESTED"],
      ["carol", "PENDING"],
    ]);
  });
});

describe("formatPullRequestMergeActionLabel", () => {
  it("formats merge method labels and stack count labels", () => {
    expect(formatPullRequestMergeActionLabel("merge", null, "Merge stack")).toBe(
      "Merge pull request",
    );
    expect(formatPullRequestMergeActionLabel("squash", null, "Merge stack")).toBe(
      "Squash and merge",
    );
    expect(formatPullRequestMergeActionLabel("rebase", null, "Merge stack")).toBe(
      "Rebase and merge",
    );
    expect(formatPullRequestMergeActionLabel("squash", 3, "Merge stack")).toBe("Merge stack (3)");
  });
});
