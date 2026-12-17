import type { ProjectId } from "@synara/contracts";
import type { QueryClient } from "@tanstack/react-query";

import { gitGithubRepositoryQueryOptions } from "./gitReactQuery";
import { parseGitHubItemUrl } from "./linkContextMenu";
import { useRightDockStore } from "~/rightDockStore";
import type { PullRequestInitialTab, RightDockHostId } from "~/rightDockStore.logic";

export interface ParsedGitHubPullRequestTarget {
  readonly repository: string;
  readonly number: number;
  readonly initialTab: PullRequestInitialTab;
}

const PULL_REQUEST_FILES_PATH_PATTERN = /^\/[^/\s]+\/[^/\s]+\/pull\/\d+\/files(?:\/|$)/i;
const PULL_REQUEST_COMMITS_PATH_PATTERN = /^\/[^/\s]+\/[^/\s]+\/pull\/\d+\/commits(?:\/|$)/i;

function resolvePullRequestInitialTab(url: string): PullRequestInitialTab {
  try {
    const pathname = new URL(url.trim()).pathname;
    if (PULL_REQUEST_FILES_PATH_PATTERN.test(pathname)) {
      return "code";
    }
    if (PULL_REQUEST_COMMITS_PATH_PATTERN.test(pathname)) {
      return "timeline";
    }
  } catch {
    return "summary";
  }
  return "summary";
}

export function parseGitHubPullRequestTarget(
  url: string | null | undefined,
): ParsedGitHubPullRequestTarget | null {
  const item = parseGitHubItemUrl(url);
  if (!item || item.kind !== "pullRequest") {
    return null;
  }
  return {
    repository: item.repository,
    number: item.number,
    initialTab: resolvePullRequestInitialTab(url!),
  };
}

export function resolveCachedProjectIdForPullRequestRepository(input: {
  readonly queryClient: QueryClient;
  readonly cwd: string | null;
  readonly projectId: ProjectId | null;
  readonly repository: string;
}): ProjectId | null {
  if (!input.cwd || !input.projectId) {
    return null;
  }
  const cached = input.queryClient.getQueryData(
    gitGithubRepositoryQueryOptions(input.cwd).queryKey,
  );
  if (!cached) {
    return null;
  }
  const targetKey = input.repository.toLowerCase();
  return cached.repositories.some(
    (candidate) => candidate.nameWithOwner.toLowerCase() === targetKey,
  )
    ? input.projectId
    : null;
}

export function openPullRequestUrlInDock(
  hostId: RightDockHostId,
  url: string,
  options?: {
    readonly projectId?: ProjectId | null | undefined;
    readonly initialTab?: PullRequestInitialTab | undefined;
  },
): boolean {
  const target = parseGitHubPullRequestTarget(url);
  if (!target) {
    return false;
  }
  useRightDockStore.getState().openPane(hostId, {
    kind: "pullRequest",
    pullRequestProjectId: options?.projectId ?? null,
    pullRequestRepository: target.repository,
    pullRequestNumber: target.number,
    pullRequestInitialTab: options?.initialTab ?? target.initialTab,
  });
  return true;
}
