import "~/index.css";

import {
  PullRequestsUnavailableError,
  ThreadId,
  type PullRequestDetail,
  type PullRequestDetailInput,
} from "@synara/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";

import { useRightDockStore } from "~/rightDockStore";
import type { RightDockPane } from "~/rightDockStore.logic";

const THREAD_ID = ThreadId.makeUnsafe("thread-pr-dock-browser");

const detailMock = vi.fn<(input: PullRequestDetailInput) => Promise<PullRequestDetail>>();
const diffMock =
  vi.fn<(input: PullRequestDetailInput) => Promise<{ patch: string; truncated: boolean }>>();
const openExternalMock = vi.fn<(url: string) => Promise<void>>(async () => {});

const mockNativeApi = {
  pullRequests: {
    detail: detailMock,
    diff: diffMock,
    action: vi.fn(),
    comment: vi.fn(),
    editTitle: vi.fn(),
  },
  shell: {
    openExternal: openExternalMock,
  },
};

vi.mock("~/nativeApi", () => ({
  readNativeApi: () => mockNativeApi,
  ensureNativeApi: () => mockNativeApi,
}));

vi.mock("~/hooks/useStartGitHubItemThread", () => ({
  useStartGitHubItemThread: () => ({ start: vi.fn(), pendingAction: null }),
}));

vi.mock("~/components/DiffPanelPatchViewport", () => ({
  DiffPanelPatchViewport: (props: {
    diffRenderMode: string;
    renderableFiles: ReadonlyArray<{ name: string }>;
  }) => (
    <div data-testid="mock-pr-diff-viewport" data-diff-mode={props.diffRenderMode}>
      {props.renderableFiles.map((file) => file.name).join(",")}
    </div>
  ),
}));

vi.mock("~/components/DiffWorkerPoolProvider", () => ({
  DiffWorkerPoolProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

import { PullRequestDockPane } from "./PullRequestDockPane";

function makeExternalDetail(overrides: Partial<PullRequestDetail> = {}): PullRequestDetail {
  return {
    projectId: null,
    projectTitle: null,
    workspaceRoot: null,
    repository: "openai/codex",
    number: 99,
    title: "Native sidebar pull request viewer",
    body: "Follow-up to [related PR #104](https://github.com/openai/codex/pull/104).",
    url: "https://github.com/openai/codex/pull/99",
    author: { login: "tyler", name: "Tyler", avatarUrl: null, url: null },
    state: "open",
    isDraft: false,
    mergeable: "MERGEABLE",
    mergeability: "mergeable",
    mergeStateStatus: "CLEAN",
    reviewDecision: "APPROVED",
    additions: 18,
    deletions: 4,
    changedFiles: 1,
    headBranch: "feat/native-pr",
    baseBranch: "main",
    createdAt: "2026-12-15T10:00:00.000Z",
    updatedAt: "2026-12-16T10:00:00.000Z",
    mergedAt: null,
    closedAt: null,
    maintainerCanModify: false,
    reviewers: [],
    labels: [],
    checks: [
      {
        name: "typecheck",
        status: "success",
        description: null,
        url: "https://github.com/openai/codex/checks/1",
        startedAt: null,
        completedAt: null,
      },
    ],
    comments: [
      {
        id: "comment-1",
        kind: "issue-comment",
        author: { login: "reviewer", name: "Alex", avatarUrl: null, url: null },
        body: "Looks clean!",
        createdAt: "2026-12-16T09:00:00.000Z",
        updatedAt: null,
        url: "https://github.com/openai/codex/pull/99#issuecomment-1",
        path: null,
        reviewState: null,
      },
    ],
    commentsTruncated: false,
    commentsIncomplete: false,
    commits: [],
    mergeCapabilities: {
      merge: false,
      squash: false,
      rebase: false,
      deleteBranchOnMerge: false,
    },
    stack: null,
    stackMetadataIncomplete: false,
    ...overrides,
  };
}

function makePrPane(overrides: Partial<RightDockPane> = {}): RightDockPane {
  return {
    id: "pane-pr-1",
    kind: "pullRequest",
    threadId: null,
    diffTurnId: null,
    diffFilePath: null,
    filePath: null,
    pullRequestProjectId: null,
    pullRequestRepository: "openai/codex",
    pullRequestNumber: 99,
    pullRequestInitialTab: "summary",
    ...overrides,
  };
}

describe("PullRequestDockPane", () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    vi.clearAllMocks();
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    useRightDockStore.setState(useRightDockStore.getInitialState(), true);
  });

  afterEach(() => {
    queryClient.clear();
    useRightDockStore.setState(useRightDockStore.getInitialState(), true);
  });

  it("renders external PR details, unified diff by default, external link escape hatch, and switches PRs on inline PR link click", async () => {
    const pane = makePrPane();
    useRightDockStore.getState().openPane(THREAD_ID, {
      paneId: pane.id,
      kind: "pullRequest",
      pullRequestProjectId: null,
      pullRequestRepository: "openai/codex",
      pullRequestNumber: 99,
      pullRequestInitialTab: "summary",
    });

    detailMock.mockResolvedValue(makeExternalDetail());
    diffMock.mockResolvedValue({
      patch: [
        "diff --git a/src/app.ts b/src/app.ts",
        "index 1111111..2222222 100644",
        "--- a/src/app.ts",
        "+++ b/src/app.ts",
        "@@ -1 +1 @@",
        "-const a = 1;",
        "+const a = 2;",
      ].join("\n"),
      truncated: false,
    });

    await render(
      <QueryClientProvider client={queryClient}>
        <div className="flex h-[700px] w-[520px]">
          <PullRequestDockPane pane={pane} hostThreadId={THREAD_ID} pollingEnabled={false} />
        </div>
      </QueryClientProvider>,
    );

    await expect
      .element(page.getByRole("heading", { name: "Native sidebar pull request viewer" }))
      .toBeVisible();
    await expect.element(page.getByText("codex #99")).toBeVisible();
    await expect.element(page.getByText("feat/native-pr")).toBeVisible();
    await expect.element(page.getByText("Looks clean!")).toBeVisible();

    await page.getByRole("button", { name: "Open on GitHub" }).click();
    expect(openExternalMock).toHaveBeenCalledWith("https://github.com/openai/codex/pull/99");
    openExternalMock.mockClear();

    await page.getByRole("link", { name: "related PR #104" }).click();
    expect(openExternalMock).not.toHaveBeenCalled();
    expect(useRightDockStore.getState().dockStateByThreadId[THREAD_ID]?.panes).toEqual([
      expect.objectContaining({
        id: pane.id,
        kind: "pullRequest",
        pullRequestRepository: "openai/codex",
        pullRequestNumber: 104,
      }),
    ]);

    await page.getByRole("radio", { name: /Changes/ }).click();
    const diffViewport = page.getByTestId("mock-pr-diff-viewport");
    await expect.element(diffViewport).toBeVisible();
    await expect.element(diffViewport).toHaveAttribute("data-diff-mode", "stacked");

    await page.getByRole("button", { name: "Split", exact: true }).click();
    await expect.element(diffViewport).toHaveAttribute("data-diff-mode", "split");
  });

  it("keeps Open on GitHub accessible when gh authentication fails", async () => {
    const pane = makePrPane();
    detailMock.mockRejectedValue(
      new PullRequestsUnavailableError({
        reason: "gh-not-authenticated",
        message: "Not authenticated with GitHub CLI.",
      }),
    );

    await render(
      <QueryClientProvider client={queryClient}>
        <div className="flex h-[700px] w-[520px]">
          <PullRequestDockPane pane={pane} hostThreadId={THREAD_ID} pollingEnabled={false} />
        </div>
      </QueryClientProvider>,
    );

    await expect.element(page.getByText("gh auth login")).toBeVisible();
    const openButtons = page.getByRole("button", { name: "Open on GitHub" });
    await openButtons.first().click();
    expect(openExternalMock).toHaveBeenCalledWith("https://github.com/openai/codex/pull/99");
  });
});
