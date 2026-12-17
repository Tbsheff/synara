import { ProjectId, ThreadId } from "@synara/contracts";
import { QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { gitGithubRepositoryQueryOptions } from "./gitReactQuery";
import {
  openPullRequestUrlInDock,
  parseGitHubPullRequestTarget,
  resolveCachedProjectIdForPullRequestRepository,
} from "./openPullRequestInDock";
import { useRightDockStore } from "~/rightDockStore";

const THREAD_ID = ThreadId.makeUnsafe("thread-pr-dock");
const PROJECT_ID = ProjectId.makeUnsafe("project-pr-dock");

function makeMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (key: string) => map.get(key) ?? null,
    key: (index: number) => Array.from(map.keys())[index] ?? null,
    removeItem: (key: string) => {
      map.delete(key);
    },
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  };
}

describe("openPullRequestInDock", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", makeMemoryStorage());
    useRightDockStore.setState(useRightDockStore.getInitialState(), true);
  });

  afterEach(() => {
    useRightDockStore.setState(useRightDockStore.getInitialState(), true);
    vi.unstubAllGlobals();
  });

  it("parses GitHub pull request URLs and selects the initial tab from subpaths", () => {
    expect(parseGitHubPullRequestTarget("https://github.com/acme/widgets/pull/42")).toEqual({
      repository: "acme/widgets",
      number: 42,
      initialTab: "summary",
    });
    expect(parseGitHubPullRequestTarget("https://github.com/acme/widgets/pull/42/files")).toEqual({
      repository: "acme/widgets",
      number: 42,
      initialTab: "code",
    });
    expect(parseGitHubPullRequestTarget("https://github.com/acme/widgets/pull/42/commits")).toEqual(
      {
        repository: "acme/widgets",
        number: 42,
        initialTab: "timeline",
      },
    );
    expect(parseGitHubPullRequestTarget("https://github.com/acme/widgets/issues/42")).toBeNull();
    expect(parseGitHubPullRequestTarget("https://example.com/acme/widgets/pull/42")).toBeNull();
  });

  it("opens and switches pull requests in the right dock store", () => {
    expect(
      openPullRequestUrlInDock(THREAD_ID, "https://github.com/acme/widgets/pull/42", {
        projectId: PROJECT_ID,
      }),
    ).toBe(true);
    expect(useRightDockStore.getState().dockStateByThreadId[THREAD_ID]).toMatchObject({
      open: true,
      panes: [
        expect.objectContaining({
          kind: "pullRequest",
          pullRequestProjectId: PROJECT_ID,
          pullRequestRepository: "acme/widgets",
          pullRequestNumber: 42,
          pullRequestInitialTab: "summary",
        }),
      ],
    });

    expect(
      openPullRequestUrlInDock(THREAD_ID, "https://github.com/openai/codex/pull/99/files"),
    ).toBe(true);
    expect(useRightDockStore.getState().dockStateByThreadId[THREAD_ID]?.panes).toEqual([
      expect.objectContaining({
        kind: "pullRequest",
        pullRequestProjectId: null,
        pullRequestRepository: "openai/codex",
        pullRequestNumber: 99,
        pullRequestInitialTab: "code",
      }),
    ]);

    expect(openPullRequestUrlInDock(THREAD_ID, "https://github.com/openai/codex/issues/10")).toBe(
      false,
    );
  });

  it("resolves a cached project id only when the repository matches case-insensitively", () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(gitGithubRepositoryQueryOptions("/repo/synara").queryKey, {
      repository: { nameWithOwner: "Tbsheff/synara", url: "https://github.com/Tbsheff/synara" },
      repositories: [{ nameWithOwner: "Tbsheff/synara", url: "https://github.com/Tbsheff/synara" }],
    });

    expect(
      resolveCachedProjectIdForPullRequestRepository({
        queryClient,
        cwd: "/repo/synara",
        projectId: PROJECT_ID,
        repository: "tbsheff/synara",
      }),
    ).toBe(PROJECT_ID);

    expect(
      resolveCachedProjectIdForPullRequestRepository({
        queryClient,
        cwd: "/repo/synara",
        projectId: PROJECT_ID,
        repository: "other/repo",
      }),
    ).toBeNull();
  });
});
