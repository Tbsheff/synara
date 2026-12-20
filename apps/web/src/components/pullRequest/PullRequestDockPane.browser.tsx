import "~/index.css";

import {
  ProjectId,
  PullRequestsUnavailableError,
  ThreadId,
  type PullRequestDetail,
  type PullRequestDetailInput,
} from "@synara/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { useComposerDraftStore } from "~/composerDraftStore";
import { deferred } from "~/lib/pullRequestReactQuery.testUtils";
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
    changedFiles: 2,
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
    commits: [
      {
        oid: "abc1234def567890",
        messageHeadline: "feat(pr): polish right dock",
        messageBody: "",
        committedDate: "2026-12-16T08:00:00.000Z",
        authors: [{ login: "tyler", name: "Tyler", avatarUrl: null, url: null }],
      },
    ],
    mergeCapabilities: {
      merge: true,
      squash: true,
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

const MULTI_FILE_PATCH = [
  "diff --git a/src/PullRequestDockPane.tsx b/src/PullRequestDockPane.tsx",
  "index 1111111..2222222 100644",
  "--- a/src/PullRequestDockPane.tsx",
  "+++ b/src/PullRequestDockPane.tsx",
  "@@ -10,3 +10,4 @@ PullRequestDockPane",
  " const pr = usePullRequest(url);",
  '-window.open(url, "_blank");',
  '+const tab = useDockTab("pr", pr.number);',
  "+return <DockPanel />;",
  "diff --git a/src/PullRequestService.ts b/src/PullRequestService.ts",
  "index 3333333..4444444 100644",
  "--- a/src/PullRequestService.ts",
  "+++ b/src/PullRequestService.ts",
  "@@ -1,2 +1,3 @@ PullRequestService",
  " export const service = true;",
  "+export const nativeDock = true;",
].join("\n");

describe("PullRequestDockPane", () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    vi.clearAllMocks();
    detailMock.mockReset();
    diffMock.mockReset();
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    useRightDockStore.setState(useRightDockStore.getInitialState(), true);
    useComposerDraftStore.setState(useComposerDraftStore.getInitialState(), true);
  });

  afterEach(() => {
    queryClient.clear();
    useRightDockStore.setState(useRightDockStore.getInitialState(), true);
    useComposerDraftStore.setState(useComposerDraftStore.getInitialState(), true);
  });

  it("wraps labels and code and keeps the composer visible while scrolling comments", async () => {
    const projectId = ProjectId.makeUnsafe("proj-1");
    const longLabel = "workspace-navigation-and-keyboard-shortcuts".repeat(2);
    const code =
      "```ts\nconst selectedFile = workspace.findFileByPath(previousSelection.relativePath);\n```";
    const comment = makeExternalDetail().comments[0]!;
    detailMock.mockResolvedValue(
      makeExternalDetail({
        projectId,
        labels: [
          { name: "bug", color: "d73a4a" },
          { name: longLabel, color: "fffefe" },
        ],
        body: [
          "## What changed",
          "1. Open a file.\n2. Switch branches.",
          "> Keep the active file in view.",
          code,
        ].join("\n\n"),
        comments: [
          {
            ...comment,
            body: code + "\n\n" + "Confirm the selected file stays in view.\n\n".repeat(20),
          },
          { ...comment, id: "last", body: "Confirmed on macOS." },
        ],
      }),
    );
    await render(
      <QueryClientProvider client={queryClient}>
        <div className="flex h-[720px] w-[340px]">
          <PullRequestDockPane
            pane={makePrPane({ pullRequestProjectId: projectId })}
            hostThreadId={THREAD_ID}
            pollingEnabled={false}
          />
        </div>
      </QueryClientProvider>,
    );

    await expect.element(page.getByRole("heading", { name: "What changed" })).toBeVisible();
    const label = page.getByText(longLabel).element();
    const header = label.closest("header")!;
    expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth);
    expect(label.getBoundingClientRect().height).toBeGreaterThan(
      page.getByText("bug").element().getBoundingClientRect().height,
    );
    expect(label.getBoundingClientRect().right).toBeLessThanOrEqual(
      header.getBoundingClientRect().right,
    );
    const descriptionCode = page.getByRole("tabpanel").element().querySelector("pre")!;
    expect(descriptionCode.scrollWidth).toBeLessThanOrEqual(descriptionCode.clientWidth);

    await page.getByRole("tab", { name: /Comments/ }).click();
    const panel = page.getByRole("tabpanel").element();
    const composer = page.getByRole("textbox", { name: /Leave a comment/ }).element();
    const composerTop = composer.getBoundingClientRect().top;
    expect(composer.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      panel.getBoundingClientRect().bottom,
    );
    const pre = panel.querySelector("pre")!;
    expect(pre.scrollWidth).toBeLessThanOrEqual(pre.clientWidth);
    const last = page.getByText("Confirmed on macOS.").element();
    expect(last.getBoundingClientRect().top).toBeGreaterThan(composerTop);
    const list = page.getByRole("region", { name: "Comments" }).element();
    list.scrollTop = list.scrollHeight;
    expect(last.getBoundingClientRect().bottom).toBeLessThanOrEqual(composerTop);
    expect(composer.getBoundingClientRect().top).toBe(composerTop);
    expect(header.contains(page.getByText(longLabel).element())).toBe(true);
  });

  it("renders Frame 5 compact header, unified readiness strip, underline tabs, inline diff cards, hunk ask action, and inline PR link switching", async () => {
    const pane = makePrPane({
      pullRequestProjectId: ProjectId.makeUnsafe("proj-1"),
    });
    useRightDockStore.getState().openPane(THREAD_ID, {
      paneId: pane.id,
      kind: "pullRequest",
      pullRequestProjectId: ProjectId.makeUnsafe("proj-1"),
      pullRequestRepository: "openai/codex",
      pullRequestNumber: 99,
      pullRequestInitialTab: "summary",
    });

    detailMock.mockResolvedValue(
      makeExternalDetail({
        projectId: ProjectId.makeUnsafe("proj-1"),
        projectTitle: "codex",
      }),
    );
    diffMock.mockResolvedValue({
      patch: MULTI_FILE_PATCH,
      truncated: false,
    });

    await render(
      <QueryClientProvider client={queryClient}>
        <div className="flex h-[760px] w-[520px]">
          <PullRequestDockPane pane={pane} hostThreadId={THREAD_ID} pollingEnabled={false} />
        </div>
      </QueryClientProvider>,
    );

    await expect
      .element(page.getByRole("heading", { name: "Native sidebar pull request viewer" }))
      .toBeVisible();
    await expect.element(page.getByText("openai/codex#99")).toBeVisible();
    await expect.element(page.getByText("feat/native-pr")).toBeVisible();
    await expect.element(page.getByText("1/1 checks passed · Ready to merge")).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Review" })).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Merge PR" })).toBeVisible();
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

    await page.getByRole("tab", { name: /Changes/ }).click();
    const diffViewport = page.getByTestId("pr-dock-diff-viewport");
    await expect.element(diffViewport).toBeVisible();
    await expect.element(diffViewport).toHaveAttribute("data-diff-mode", "stacked");

    await expect.element(page.getByText("PullRequestDockPane.tsx")).toBeVisible();
    await expect.element(page.getByText("@@ -10,3 +10,4 @@ PullRequestDockPane")).toBeVisible();
    await expect.element(page.getByText("PullRequestService.ts")).toBeVisible();

    const peerButton = page.getByRole("button", { name: /PullRequestService\.ts/ });
    await expect.element(peerButton).toHaveAttribute("aria-expanded", "false");
    await peerButton.click();
    await expect.element(peerButton).toHaveFocus();
    await expect.element(peerButton).toHaveAttribute("aria-expanded", "true");
    await expect.element(page.getByText("@@ -1,2 +1,3 @@ PullRequestService")).toBeVisible();

    await page.getByRole("button", { name: "Ask SynMate →" }).first().click();
    const draftPrompt = useComposerDraftStore.getState().draftsByThreadId[THREAD_ID]?.prompt ?? "";
    expect(draftPrompt).toContain("PR #99");
    expect(draftPrompt).toContain("src/PullRequestDockPane.tsx");
    expect(draftPrompt).toContain("@@ -10,3 +10,4 @@ PullRequestDockPane");

    await page.getByRole("button", { name: "Switch to split diff" }).click();
    await expect.element(diffViewport).toHaveAttribute("data-diff-mode", "split");

    await page.getByRole("tab", { name: /Commits/ }).click();
    await expect.element(page.getByText("feat(pr): polish right dock")).toBeVisible();
    await expect.element(page.getByText("abc1234")).toBeVisible();

    await page.getByRole("tab", { name: /Comments/ }).click();
    await expect.element(page.getByText("Looks clean!")).toBeVisible();
  });

  it("keeps narrow tabs in place and loads the diff only when selected", async () => {
    detailMock.mockResolvedValue(
      makeExternalDetail({
        reviewDecision: "REVIEW_REQUIRED",
        commits: [],
        comments: [],
      }),
    );
    diffMock.mockResolvedValue({ patch: "", truncated: false });

    await render(
      <QueryClientProvider client={queryClient}>
        <div className="flex h-[540px] w-[340px]">
          <PullRequestDockPane pane={makePrPane()} pollingEnabled={false} />
        </div>
      </QueryClientProvider>,
    );

    const readiness = page.getByRole("button", { name: /1\/1 checks passed · Review required/ });
    await expect.element(readiness).toBeVisible();
    const summary = page.getByRole("tab", { name: /Summary/ });
    const changes = page.getByRole("tab", { name: /Changes/ });
    await summary.click();
    const tabPositions = () =>
      page
        .getByRole("tab")
        .elements()
        .map((tab) => {
          const { x, y, width, height } = tab.getBoundingClientRect();
          return { x, y, width, height };
        });
    const initial = tabPositions();
    await userEvent.keyboard("{ArrowLeft}");
    await expect.element(changes).toHaveFocus();
    await expect.element(summary).toHaveAttribute("aria-selected", "true");
    expect(diffMock).not.toHaveBeenCalled();
    await userEvent.keyboard("{Enter}");
    await expect.element(page.getByText("This pull request has no file changes.")).toBeVisible();
    await expect.element(page.getByRole("tabpanel", { name: /Changes/ })).toBeVisible();
    expect(tabPositions()).toEqual(initial);
    await page.getByRole("tab", { name: /Comments/ }).click();
    await expect.element(page.getByText("No comments")).toBeVisible();
    await page.getByRole("tab", { name: /Commits/ }).click();
    await expect.element(page.getByText("No commits to show.")).toBeVisible();

    await readiness.click();
    await expect.element(page.getByRole("button", { name: /typecheck Succeeded/ })).toBeVisible();
  });

  it("keeps the PR header and tabs available when the diff fails", async () => {
    const detail = deferred<PullRequestDetail>();
    detailMock.mockReturnValue(detail.promise);
    diffMock.mockRejectedValue(new Error("GitHub did not return the patch."));

    await render(
      <QueryClientProvider client={queryClient}>
        <div className="flex h-[460px] w-[340px]">
          <PullRequestDockPane
            pane={makePrPane({ pullRequestInitialTab: "code" })}
            pollingEnabled={false}
          />
        </div>
      </QueryClientProvider>,
    );
    await expect.element(page.getByRole("status", { name: /Loading pull request/ })).toBeVisible();
    detail.resolve(makeExternalDetail());
    await expect.element(page.getByRole("alert")).toHaveTextContent("Could not load the diff.");
    await expect.element(page.getByText("GitHub did not return the patch.")).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Open on GitHub" })).toBeVisible();
    await page.getByRole("tab", { name: /Summary/ }).click();
    await expect.element(page.getByText("Looks clean!")).toBeVisible();
  });

  it("includes hostThreadId when reopening a closed PR from the thread dock", async () => {
    const projectId = ProjectId.makeUnsafe("proj-reopen");
    diffMock.mockResolvedValue({ patch: "", truncated: false });
    detailMock.mockResolvedValue(
      makeExternalDetail({
        projectId,
        state: "closed",
        closedAt: "2026-12-16T11:00:00.000Z",
      }),
    );
    mockNativeApi.pullRequests.action.mockResolvedValue({
      projectId,
      repository: "openai/codex",
      number: 99,
      action: "reopen",
      mergeOutcome: null,
    });

    await render(
      <QueryClientProvider client={queryClient}>
        <div className="flex h-[720px] w-[420px]">
          <PullRequestDockPane
            pane={makePrPane({ pullRequestProjectId: projectId })}
            hostThreadId={THREAD_ID}
            pollingEnabled={false}
          />
        </div>
      </QueryClientProvider>,
    );

    await expect
      .element(page.getByRole("heading", { name: "Native sidebar pull request viewer" }))
      .toBeVisible();
    await page.getByRole("button", { name: "Reopen PR" }).click();

    await expect.poll(() => mockNativeApi.pullRequests.action.mock.calls.length).toBe(1);
    expect(mockNativeApi.pullRequests.action).toHaveBeenCalledWith({
      projectId,
      repository: "openai/codex",
      number: 99,
      action: "reopen",
      threadId: THREAD_ID,
    });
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
