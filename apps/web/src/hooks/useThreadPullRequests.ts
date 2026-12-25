import type {
  GitStatusResult,
  OrchestrationThreadPullRequest,
  OrchestrationThreadPullRequestLink,
  ProjectId,
  PullRequestLandingReason,
  ThreadId,
} from "@synara/contracts";
import { PULL_REQUEST_LANDING_MAX_ITEMS } from "@synara/contracts";
import { resolveThreadWorkspaceCwd } from "@synara/shared/threadEnvironment";
import {
  isExplicitPullRequestLinkSource,
  isPullRequestDismissed,
  resolveCurrentPullRequestLink,
  visiblePullRequestLinks,
} from "@synara/shared/threadPullRequestLinks";
import { useQueries } from "@tanstack/react-query";
import { useMemo } from "react";

import { resolveSidebarThreadPullRequest } from "../components/Sidebar.logic";
import { gitResolvePullRequestQueryOptions, gitStatusQueryOptions } from "../lib/gitReactQuery";
import { parseGitHubItemUrl } from "../lib/linkContextMenu";
import { ensureNativeApi } from "../nativeApi";
import type { SidebarThreadSummary } from "../types";

export type ThreadPullRequest =
  | (NonNullable<GitStatusResult["pr"]> & {
      readonly landing?: PullRequestLandingReason | undefined;
    })
  | null;

export type ThreadPullRequestSource = Pick<
  SidebarThreadSummary,
  "id" | "projectId" | "branch" | "envMode" | "worktreePath" | "lastKnownPr" | "pullRequests"
>;

/** A linked PR is the thread's PR regardless of checkout branch, so branch validation for branch-discovered PRs must not hide it. */
function hasExplicitCurrentPullRequest(
  links: ReadonlyArray<OrchestrationThreadPullRequestLink> | null | undefined,
): boolean {
  const current = resolveCurrentPullRequestLink(links);
  return current !== null && isExplicitPullRequestLinkSource(current.source);
}

function resolveCurrentExplicitPullRequestLink(
  links: ReadonlyArray<OrchestrationThreadPullRequestLink> | null | undefined,
): OrchestrationThreadPullRequestLink | null {
  return resolveCurrentPullRequestLink(
    visiblePullRequestLinks(links).filter((link) => isExplicitPullRequestLinkSource(link.source)),
  );
}

const THREAD_PR_STALE_TIME_MS = 30_000;
// Every visible row costs one GitHub API call per tick, so badges poll at the relaxed git-status cadence.
const THREAD_PR_REFETCH_INTERVAL_MS = 300_000;
const THREAD_PR_LANDING_REFETCH_INTERVAL_MS = 60_000;

export function toThreadPullRequest(
  pr:
    | NonNullable<ThreadPullRequest>
    | {
        number: number;
        title: string;
        url: string;
        baseBranch: string;
        headBranch: string;
        state: "open" | "closed" | "merged";
        isDraft?: boolean | undefined;
        mergeability?: "mergeable" | "conflicting" | "unknown" | undefined;
        additions?: number | null | undefined;
        deletions?: number | null | undefined;
        changedFiles?: number | null | undefined;
      },
): ThreadPullRequest {
  return {
    number: pr.number,
    title: pr.title,
    url: pr.url,
    baseBranch: pr.baseBranch,
    headBranch: pr.headBranch,
    state: pr.state,
    isDraft: pr.isDraft ?? false,
    mergeability: pr.mergeability ?? "unknown",
    additions: pr.additions ?? null,
    deletions: pr.deletions ?? null,
    changedFiles: pr.changedFiles ?? null,
  };
}

export function resolveThreadPullRequestFallback(input: {
  readonly branch: string | null;
  readonly hasDedicatedWorktree: boolean;
  readonly lastKnownPr: OrchestrationThreadPullRequest | null | undefined;
  readonly pullRequests?: ReadonlyArray<OrchestrationThreadPullRequestLink> | null | undefined;
}): ThreadPullRequest {
  if (input.lastKnownPr && hasExplicitCurrentPullRequest(input.pullRequests)) {
    return toThreadPullRequest(input.lastKnownPr);
  }
  const resolved = resolveSidebarThreadPullRequest({
    threadBranch: input.branch,
    liveBranch: null,
    hasLiveStatus: false,
    hasDedicatedWorktree: input.hasDedicatedWorktree,
    livePullRequest: null,
    persistedPullRequest: input.lastKnownPr ? toThreadPullRequest(input.lastKnownPr) : null,
  });
  if (resolved !== null) return resolved;
  const explicitFallback = resolveCurrentExplicitPullRequestLink(input.pullRequests);
  return explicitFallback ? toThreadPullRequest(explicitFallback.pullRequest) : null;
}

export function useThreadPullRequests(input: {
  readonly threads: readonly ThreadPullRequestSource[];
  readonly projectCwdById: ReadonlyMap<ProjectId, string>;
  readonly requireLiveStatus?: boolean;
}): ReadonlyMap<ThreadId, ThreadPullRequest> {
  const { threads, projectCwdById, requireLiveStatus } = input;
  const threadGitTargets = useMemo(
    () =>
      threads.map((thread) => ({
        threadId: thread.id,
        branch: thread.branch,
        lastKnownPr: thread.lastKnownPr ?? null,
        hasExplicitPullRequest: hasExplicitCurrentPullRequest(thread.pullRequests),
        explicitFallbackPullRequest:
          resolveCurrentExplicitPullRequestLink(thread.pullRequests)?.pullRequest ?? null,
        pullRequests: thread.pullRequests,
        hasDedicatedWorktree: thread.worktreePath !== null,
        cwd: resolveThreadWorkspaceCwd({
          projectCwd: projectCwdById.get(thread.projectId) ?? null,
          envMode: thread.envMode,
          worktreePath: thread.worktreePath,
        }),
      })),
    [projectCwdById, threads],
  );
  const threadGitStatusCwds = useMemo(
    () => [
      ...new Set(
        threadGitTargets
          .filter((target) => target.hasDedicatedWorktree)
          .map((target) => target.cwd)
          .filter((cwd): cwd is string => cwd !== null),
      ),
    ],
    [threadGitTargets],
  );
  const threadGitStatusQueries = useQueries({
    queries: threadGitStatusCwds.map((cwd) => ({
      ...gitStatusQueryOptions(cwd),
      staleTime: THREAD_PR_STALE_TIME_MS,
      refetchInterval: THREAD_PR_REFETCH_INTERVAL_MS,
    })),
  });
  const threadStoredPrTargets = useMemo(
    () =>
      threadGitTargets.flatMap((target) =>
        target.cwd !== null &&
        target.lastKnownPr !== null &&
        target.lastKnownPr.url.trim().length > 0
          ? [{ ...target, cwd: target.cwd, lastKnownPr: target.lastKnownPr }]
          : [],
      ),
    [threadGitTargets],
  );
  const threadStoredPrQueries = useQueries({
    queries: threadStoredPrTargets.map((target) => ({
      ...gitResolvePullRequestQueryOptions({
        cwd: target.cwd,
        reference: target.lastKnownPr.url,
        pollIntervalMs: THREAD_PR_REFETCH_INTERVAL_MS,
      }),
      staleTime: THREAD_PR_STALE_TIME_MS,
    })),
  });
  return useMemo(() => {
    const statusByCwd = new Map<string, GitStatusResult>();
    for (let index = 0; index < threadGitStatusCwds.length; index += 1) {
      const cwd = threadGitStatusCwds[index];
      if (!cwd) continue;
      const status = threadGitStatusQueries[index]?.data;
      if (status) {
        statusByCwd.set(cwd, status);
      }
    }

    const storedPrByThreadId = new Map<ThreadId, ThreadPullRequest>();
    const liveResolvedStoredPrByThreadId = new Map<ThreadId, ThreadPullRequest>();
    for (let index = 0; index < threadStoredPrTargets.length; index += 1) {
      const target = threadStoredPrTargets[index];
      if (!target) {
        continue;
      }
      const result = threadStoredPrQueries[index]?.data?.pullRequest ?? null;
      if (result) {
        storedPrByThreadId.set(target.threadId, toThreadPullRequest(result));
        liveResolvedStoredPrByThreadId.set(target.threadId, toThreadPullRequest(result));
        continue;
      }
      storedPrByThreadId.set(target.threadId, toThreadPullRequest(target.lastKnownPr));
    }

    const map = new Map<ThreadId, ThreadPullRequest>();
    for (const target of threadGitTargets) {
      const status = target.cwd ? statusByCwd.get(target.cwd) : undefined;
      if (requireLiveStatus && status === undefined) {
        continue;
      }
      const persistedPr = requireLiveStatus
        ? (liveResolvedStoredPrByThreadId.get(target.threadId) ?? null)
        : (storedPrByThreadId.get(target.threadId) ??
          (target.lastKnownPr ? toThreadPullRequest(target.lastKnownPr) : null));
      if (target.hasExplicitPullRequest) {
        if (persistedPr) map.set(target.threadId, persistedPr);
        continue;
      }
      const livePullRequest = status?.pr ?? null;
      const resolved = resolveSidebarThreadPullRequest({
        threadBranch: target.branch,
        liveBranch: status?.branch ?? null,
        hasLiveStatus: status !== undefined,
        hasDedicatedWorktree: target.hasDedicatedWorktree,
        livePullRequest:
          livePullRequest && !isPullRequestDismissed(target.pullRequests, livePullRequest.url)
            ? livePullRequest
            : null,
        persistedPullRequest: persistedPr,
      });
      map.set(
        target.threadId,
        resolved ??
          (!requireLiveStatus && target.explicitFallbackPullRequest
            ? toThreadPullRequest(target.explicitFallbackPullRequest)
            : null),
      );
    }
    return map;
  }, [
    requireLiveStatus,
    threadGitStatusCwds,
    threadGitStatusQueries,
    threadGitTargets,
    threadStoredPrQueries,
    threadStoredPrTargets,
  ]);
}

interface LandingRequest {
  readonly repository: string;
  readonly numbers: readonly number[];
}

export function collectLandingRequests(
  pullRequests: Iterable<ThreadPullRequest>,
): LandingRequest[] {
  const numbersByRepository = new Map<string, Set<number>>();
  for (const pullRequest of pullRequests) {
    if (pullRequest?.state !== "open" || pullRequest.isDraft) continue;
    const target = parseGitHubItemUrl(pullRequest.url);
    if (target?.kind !== "pullRequest") continue;
    const repository = target.repository.toLowerCase();
    const numbers = numbersByRepository.get(repository) ?? new Set<number>();
    numbersByRepository.set(repository, numbers.add(target.number));
  }
  return [...numbersByRepository].flatMap(([repository, numbers]) => {
    const sorted = [...numbers].toSorted((left, right) => left - right);
    const requests: LandingRequest[] = [];
    for (let start = 0; start < sorted.length; start += PULL_REQUEST_LANDING_MAX_ITEMS) {
      requests.push({
        repository,
        numbers: sorted.slice(start, start + PULL_REQUEST_LANDING_MAX_ITEMS),
      });
    }
    return requests;
  });
}

export function applyLandingReasons(
  pullRequests: ReadonlyMap<ThreadId, ThreadPullRequest>,
  reasonByKey: Readonly<Record<string, PullRequestLandingReason>>,
): ReadonlyMap<ThreadId, ThreadPullRequest> {
  if (Object.keys(reasonByKey).length === 0) return pullRequests;
  return new Map(
    Array.from(pullRequests, ([threadId, pullRequest]) => {
      const target = pullRequest ? parseGitHubItemUrl(pullRequest.url) : null;
      const landing = target
        ? reasonByKey[`${target.repository.toLowerCase()}#${target.number}`]
        : undefined;
      return [threadId, pullRequest && landing ? { ...pullRequest, landing } : pullRequest];
    }),
  );
}

export function useLandingPullRequests(
  pullRequests: ReadonlyMap<ThreadId, ThreadPullRequest>,
  enabled: boolean,
): ReadonlyMap<ThreadId, ThreadPullRequest> {
  const requests = useMemo(
    () => (enabled ? collectLandingRequests(pullRequests.values()) : []),
    [enabled, pullRequests],
  );
  const reasonByKey = useQueries({
    queries: requests.map((request) => ({
      queryKey: ["pull-requests", "landing", request.repository, request.numbers] as const,
      queryFn: () => ensureNativeApi().pullRequests.landing(request),
      staleTime: THREAD_PR_STALE_TIME_MS,
      refetchInterval: THREAD_PR_LANDING_REFETCH_INTERVAL_MS,
      refetchIntervalInBackground: false,
    })),
    combine: (results): Record<string, PullRequestLandingReason> =>
      Object.fromEntries(
        results.flatMap((result, index) =>
          result.isError
            ? []
            : (result.data?.landing ?? []).map(
                ({ number, reason }) =>
                  [`${requests[index]?.repository}#${number}`, reason] as const,
              ),
        ),
      ),
  });
  return useMemo(() => applyLandingReasons(pullRequests, reasonByKey), [pullRequests, reasonByKey]);
}
