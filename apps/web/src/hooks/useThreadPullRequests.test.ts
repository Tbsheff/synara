import type { GitStatusResult, OrchestrationThreadPullRequest } from "@synara/contracts";
import { ProjectId, ThreadId } from "@synara/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import {
  applyLandingReasons,
  collectLandingRequests,
  resolveThreadPullRequestFallback,
  useThreadPullRequests,
  type ThreadPullRequest,
  type ThreadPullRequestSource,
} from "./useThreadPullRequests";

const staleOpenPullRequest: OrchestrationThreadPullRequest = {
  number: 841,
  title: "Previous branch pull request",
  url: "https://github.com/acme/synara/pull/841",
  baseBranch: "main",
  headBranch: "feat/previous-branch",
  state: "open",
  isDraft: false,
  mergeability: "mergeable",
  additions: 12,
  deletions: 4,
  changedFiles: 2,
};

describe("resolveThreadPullRequestFallback", () => {
  it("rejects a stale open PR for a dedicated worktree on another branch", () => {
    expect(
      resolveThreadPullRequestFallback({
        branch: "feat/current-branch",
        hasDedicatedWorktree: true,
        lastKnownPr: staleOpenPullRequest,
      }),
    ).toBeNull();
  });

  it("keeps an explicitly linked PR when the worktree is on another branch", () => {
    expect(
      resolveThreadPullRequestFallback({
        branch: "feat/current-branch",
        hasDedicatedWorktree: true,
        lastKnownPr: staleOpenPullRequest,
        pullRequests: [
          {
            pullRequest: staleOpenPullRequest,
            source: "agent",
            linkedAt: "2026-11-13T10:00:00.000Z",
          },
        ],
      }),
    ).toMatchObject({ number: 841, state: "open" });
  });

  it("still validates a branch-discovered PR against the branch", () => {
    expect(
      resolveThreadPullRequestFallback({
        branch: "feat/current-branch",
        hasDedicatedWorktree: true,
        lastKnownPr: staleOpenPullRequest,
        pullRequests: [
          {
            pullRequest: staleOpenPullRequest,
            source: "discovered",
            linkedAt: "2026-11-13T10:00:00.000Z",
          },
        ],
      }),
    ).toBeNull();
  });

  it("falls back to an explicitly linked PR when a newer discovered PR fails branch validation", () => {
    const explicitPr: OrchestrationThreadPullRequest = {
      ...staleOpenPullRequest,
      number: 1,
      url: "https://github.com/acme/synara/pull/1",
      headBranch: "topic1",
    };
    const discoveredPr: OrchestrationThreadPullRequest = {
      ...staleOpenPullRequest,
      number: 2,
      url: "https://github.com/acme/synara/pull/2",
      headBranch: "topic2",
    };
    expect(
      resolveThreadPullRequestFallback({
        branch: "main",
        hasDedicatedWorktree: true,
        lastKnownPr: discoveredPr,
        pullRequests: [
          {
            pullRequest: explicitPr,
            source: "user",
            linkedAt: "2026-11-13T10:00:00.000Z",
          },
          {
            pullRequest: discoveredPr,
            source: "discovered",
            linkedAt: "2026-11-13T11:00:00.000Z",
          },
        ],
      }),
    ).toMatchObject({ number: 1, state: "open" });
  });
});

describe("landing pull requests", () => {
  const pullRequest = (
    number: number,
    overrides: Partial<NonNullable<ThreadPullRequest>> = {},
  ): NonNullable<ThreadPullRequest> => ({
    title: "Change",
    baseBranch: "main",
    headBranch: "feat/change",
    state: "open",
    isDraft: false,
    mergeability: "mergeable",
    additions: 1,
    deletions: 1,
    changedFiles: 1,
    number,
    url: `https://github.com/acme/synara/pull/${number}`,
    ...overrides,
  });

  it("asks GitHub once per repository, for open pull requests that are not drafts", () => {
    expect(
      collectLandingRequests([
        pullRequest(9),
        pullRequest(3, { url: "https://github.com/Acme/Synara/pull/3" }),
        pullRequest(9),
        pullRequest(4, { isDraft: true }),
        pullRequest(5, { state: "merged" }),
        pullRequest(6, { url: "https://gitlab.com/acme/synara/-/merge_requests/6" }),
        pullRequest(7, { url: "https://github.com/acme/other/pull/7" }),
        null,
      ]),
    ).toEqual([
      { repository: "acme/synara", numbers: [3, 9] },
      { repository: "acme/other", numbers: [7] },
    ]);
  });

  it("splits a repository with more pull requests than one read allows", () => {
    const many = Array.from({ length: 51 }, (_, index) => pullRequest(index + 1));
    expect(collectLandingRequests(many).map((request) => request.numbers.length)).toEqual([50, 1]);
  });

  it("marks only the pull request GitHub named, in the right repository", () => {
    const first = ThreadId.makeUnsafe("first");
    const second = ThreadId.makeUnsafe("second");
    const pullRequests = new Map<ThreadId, ThreadPullRequest>([
      [first, pullRequest(9)],
      [second, pullRequest(9, { url: "https://github.com/acme/other/pull/9" })],
    ]);
    const landed = applyLandingReasons(pullRequests, { "acme/synara#9": "merge-queue" });
    expect(landed.get(first)?.landing).toBe("merge-queue");
    expect(landed.get(second)?.landing).toBeUndefined();
    expect(applyLandingReasons(pullRequests, {})).toBe(pullRequests);
  });
});

describe("useThreadPullRequests requireLiveStatus", () => {
  const WORKTREE = "/tmp/wt-review";
  const PROJECT = ProjectId.makeUnsafe("project-1");
  const THREAD = ThreadId.makeUnsafe("thread-1");

  const openStoredPr: OrchestrationThreadPullRequest = {
    number: 42,
    title: "Open PR",
    url: "https://github.com/acme/repo/pull/42",
    baseBranch: "main",
    headBranch: "feat/x",
    state: "open",
    isDraft: false,
    mergeability: "mergeable",
    additions: 3,
    deletions: 1,
    changedFiles: 2,
  };

  const liveStatusOnBranch: GitStatusResult = {
    branch: "feat/x",
    hasWorkingTreeChanges: false,
    workingTree: { files: [], insertions: 0, deletions: 0 },
    hasUpstream: true,
    upstreamBranch: "origin/feat/x",
    aheadCount: 0,
    behindCount: 0,
    pr: null,
  };

  const threadSource = (
    overrides: Partial<ThreadPullRequestSource> = {},
  ): ThreadPullRequestSource => ({
    id: THREAD,
    projectId: PROJECT,
    branch: "feat/x",
    envMode: "worktree",
    worktreePath: WORKTREE,
    lastKnownPr: openStoredPr,
    ...overrides,
  });

  function readPullRequestMap(input: {
    threads: readonly ThreadPullRequestSource[];
    requireLiveStatus?: boolean;
    seed?: (queryClient: QueryClient) => void;
  }): ReadonlyMap<ThreadId, ThreadPullRequest> {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    input.seed?.(queryClient);
    const captured: { current: ReadonlyMap<ThreadId, ThreadPullRequest> | null } = {
      current: null,
    };
    function Probe(): ReactNode {
      captured.current = useThreadPullRequests({
        threads: input.threads,
        projectCwdById: new Map([[PROJECT, "/tmp/project"]]),
        ...(input.requireLiveStatus !== undefined
          ? { requireLiveStatus: input.requireLiveStatus }
          : {}),
      });
      return null;
    }
    renderToStaticMarkup(
      createElement(QueryClientProvider, { client: queryClient }, createElement(Probe)),
    );
    if (!captured.current) {
      throw new Error("Thread pull request probe did not render.");
    }
    return captured.current;
  }

  it("omits a thread whose live status has not resolved, persisted PR or not", () => {
    const map = readPullRequestMap({
      threads: [threadSource()],
      requireLiveStatus: true,
    });
    expect(map.has(THREAD)).toBe(false);
  });

  it("keeps the persisted fallback when requireLiveStatus is off", () => {
    const map = readPullRequestMap({ threads: [threadSource()] });
    expect(map.get(THREAD)?.number).toBe(42);
  });

  it("does not treat an unresolved stored-PR lookup as live confirmation", () => {
    const map = readPullRequestMap({
      threads: [threadSource()],
      requireLiveStatus: true,
      seed: (queryClient) => {
        queryClient.setQueryData(["git", "status", WORKTREE], liveStatusOnBranch);
      },
    });
    expect(map.get(THREAD)).toBeNull();
  });

  it.each([false, true])(
    "hides an unlinked worktree PR from live badges (live-only %s)",
    (requireLiveStatus) => {
      const map = readPullRequestMap({
        threads: [
          threadSource({
            lastKnownPr: null,
            pullRequests: [
              {
                pullRequest: { ...openStoredPr, url: "https://github.com/ACME/repo/pull/42/files" },
                linkedAt: "2026-11-13T09:00:00.000Z",
                dismissedAt: "2026-11-13T10:00:00.000Z",
                source: "created",
              },
            ],
          }),
        ],
        requireLiveStatus,
        seed: (queryClient) => {
          queryClient.setQueryData(["git", "status", WORKTREE], {
            ...liveStatusOnBranch,
            pr: openStoredPr,
          });
        },
      });

      expect(map.get(THREAD)).toBeNull();
    },
  );

  it("surfaces a stored PR once the live resolve query returns it", () => {
    const map = readPullRequestMap({
      threads: [threadSource()],
      requireLiveStatus: true,
      seed: (queryClient) => {
        queryClient.setQueryData(["git", "status", WORKTREE], liveStatusOnBranch);
        queryClient.setQueryData(["git", "pull-request", WORKTREE, openStoredPr.url], {
          pullRequest: openStoredPr,
        });
      },
    });
    expect(map.get(THREAD)?.number).toBe(42);
  });

  it("retains an older explicit PR link when a newer discovered PR fails live branch validation", () => {
    const explicitPr: OrchestrationThreadPullRequest = {
      ...openStoredPr,
      number: 1,
      url: "https://github.com/acme/repo/pull/1",
      headBranch: "topic1",
    };
    const discoveredPr: OrchestrationThreadPullRequest = {
      ...openStoredPr,
      number: 2,
      url: "https://github.com/acme/repo/pull/2",
      headBranch: "topic2",
    };
    const map = readPullRequestMap({
      threads: [
        threadSource({
          branch: "topic2",
          lastKnownPr: discoveredPr,
          pullRequests: [
            {
              pullRequest: explicitPr,
              source: "user",
              linkedAt: "2026-11-13T10:00:00.000Z",
            },
            {
              pullRequest: discoveredPr,
              source: "discovered",
              linkedAt: "2026-11-13T11:00:00.000Z",
            },
          ],
        }),
      ],
      seed: (queryClient) => {
        queryClient.setQueryData(["git", "status", WORKTREE], {
          ...liveStatusOnBranch,
          branch: "main",
          pr: null,
        });
        queryClient.setQueryData(["git", "pull-request", WORKTREE, discoveredPr.url], {
          pullRequest: discoveredPr,
        });
      },
    });
    expect(map.get(THREAD)?.number).toBe(1);
  });
});
