import "~/index.css";

import {
  ProjectId,
  PullRequestsUnavailableError,
  ThreadId,
  type PullRequestDetail,
  type PullRequestDetailInput,
} from "@synara/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { RightDock } from "~/components/chat/RightDock";
import { SidebarProvider } from "~/components/ui/sidebar";
import { useComposerDraftStore } from "~/composerDraftStore";
import { canComposerHandlePanelWidth } from "~/lib/panelResize";
import { deferred } from "~/lib/pullRequestReactQuery.testUtils";
import { useRightDockStore } from "~/rightDockStore";
import {
  createDefaultRightDockState,
  openPaneInState,
  type RightDockPane,
} from "~/rightDockStore.logic";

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
    reviewerDetails: [],
    assignees: [],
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

  it("wraps labels and code in narrow dock, expands long descriptions, and keeps the discussion composer reachable", async () => {
    const projectId = ProjectId.makeUnsafe("proj-1");
    const longLabel = "workspace-navigation-and-keyboard-shortcuts".repeat(2);
    const code =
      "```ts\nconst selectedFile = workspace.findFileByPath(previousSelection.relativePath);\n```";
    const comment = makeExternalDetail().comments[0]!;
    detailMock.mockResolvedValue(
      makeExternalDetail({
        projectId,
        assignees: [{ login: "tyler", name: "Tyler", avatarUrl: null, url: null }],
        labels: [
          { name: "bug", color: "d73a4a" },
          { name: longLabel, color: "fffefe" },
        ],
        body: [
          "## What changed",
          "1. Open a file.\n2. Switch branches.",
          "> Keep the active file in view.",
          code,
          "Additional implementation details.\n\n".repeat(12),
        ].join("\n\n"),
        comments: [
          { ...comment, id: "review-1", kind: "review", reviewState: "APPROVED", body: "Ship it." },
          {
            ...comment,
            body: code + "\n\n" + "Confirm the selected file stays in view.\n\n".repeat(20),
          },
          { ...comment, id: "last", body: "Confirmed on macOS." },
        ],
      }),
    );
    diffMock.mockResolvedValue({ patch: MULTI_FILE_PATCH, truncated: false });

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
    const infoRail = page.getByTestId("pr-dock-info-rail");
    await expect.element(infoRail).toBeVisible();
    const label = page.getByText(longLabel).element();
    expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth);
    expect(label.getBoundingClientRect().height).toBeGreaterThan(
      page.getByText("bug").element().getBoundingClientRect().height,
    );
    expect(label.getBoundingClientRect().right).toBeLessThanOrEqual(
      infoRail.element().getBoundingClientRect().right,
    );

    const readMore = page.getByRole("button", { name: "Read more" });
    await expect.element(readMore).toBeVisible();
    await readMore.click();
    await expect.element(page.getByRole("button", { name: "Read less" })).toBeVisible();

    const toggleInfo = page.getByRole("button", { name: "Toggle info panel" });
    await toggleInfo.click();
    await expect.element(infoRail).not.toBeInTheDocument();
    await toggleInfo.click();
    await expect.element(infoRail).toBeVisible();

    const descriptionCode = page.getByRole("tabpanel").element().querySelector("pre")!;
    expect(descriptionCode.scrollWidth).toBeLessThanOrEqual(descriptionCode.clientWidth);

    await page.getByRole("tab", { name: /Discussion/ }).click();
    await page.getByRole("button", { name: /Reviews 1/ }).click();
    await expect.element(page.getByText("Ship it.")).toBeVisible();
    await page.getByRole("button", { name: /All 3/ }).click();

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
  });

  it("renders Devin Review split layout with Info/Chat rail, assignees, reviewer states, readiness drawer, viewed diffs, file tree, and hunk ask action", async () => {
    const projectId = ProjectId.makeUnsafe("proj-1");
    const pane = makePrPane({ pullRequestProjectId: projectId });
    useRightDockStore.getState().openPane(THREAD_ID, {
      paneId: pane.id,
      kind: "pullRequest",
      pullRequestProjectId: projectId,
      pullRequestRepository: "openai/codex",
      pullRequestNumber: 99,
      pullRequestInitialTab: "summary",
    });

    detailMock.mockResolvedValue(
      makeExternalDetail({
        projectId,
        projectTitle: "codex",
        reviewDecision: "REVIEW_REQUIRED",
        reviewers: [
          { login: "alice", name: "Alice", avatarUrl: null, url: null },
          { login: "platform", name: "Platform", avatarUrl: null, url: null },
        ],
        reviewerDetails: [
          {
            actor: { login: "alice", name: "Alice", avatarUrl: null, url: null },
            state: "APPROVED",
          },
          {
            actor: { login: "platform", name: "Platform", avatarUrl: null, url: null },
            state: "PENDING",
            isTeam: true,
          },
        ],
        assignees: [{ login: "owner", name: "Owner", avatarUrl: null, url: null }],
        labels: [{ name: "not-self-approvable", color: "d73a4a" }],
        checks: [
          {
            name: "typecheck",
            status: "success",
            description: null,
            url: "https://github.com/openai/codex/checks/1",
            startedAt: null,
            completedAt: null,
          },
          {
            name: "e2e-tests",
            status: "pending",
            description: null,
            url: "https://github.com/openai/codex/checks/2",
            startedAt: null,
            completedAt: null,
          },
        ],
      }),
    );
    diffMock.mockResolvedValue({
      patch: MULTI_FILE_PATCH,
      truncated: false,
    });

    await page.viewport(1040, 840);
    await render(
      <QueryClientProvider client={queryClient}>
        <div className="flex h-[780px] w-[920px]">
          <PullRequestDockPane pane={pane} hostThreadId={THREAD_ID} pollingEnabled={false} />
        </div>
      </QueryClientProvider>,
    );

    await expect
      .element(page.getByRole("heading", { name: "Native sidebar pull request viewer" }))
      .toBeVisible();
    await expect.element(page.getByText("openai/codex#99")).toBeVisible();
    await expect.element(page.getByText("feat/native-pr")).toBeVisible();
    await expect
      .element(page.getByTestId("pr-dock-top-bar").getByRole("button", { name: "Review" }))
      .toBeVisible();
    await expect.element(page.getByRole("button", { name: "Merge pull request" })).toBeVisible();

    const infoRail = page.getByTestId("pr-dock-info-rail");
    await expect.element(infoRail).toBeVisible();
    await expect.element(infoRail.getByText("alice")).toBeVisible();
    await expect.element(infoRail.getByText("@platform")).toBeVisible();
    await expect.element(infoRail.getByText("Owner")).toBeVisible();
    await expect.element(infoRail.getByText("not-self-approvable")).toBeVisible();
    await expect.element(infoRail.getByText("1/2")).toBeVisible();

    await infoRail.getByRole("tab", { name: "Chat" }).click();
    await expect.element(infoRail.getByRole("button", { name: /Fix findings/ })).toBeVisible();
    await infoRail.getByRole("tab", { name: "Info" }).click();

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

    const readiness = page.getByRole("button", { name: /1\/2 checks passed · 1 pending/ });
    await readiness.click();
    await expect.element(page.getByRole("button", { name: /e2e-tests Running/ })).toBeVisible();

    const diffViewport = page.getByTestId("pr-dock-diff-viewport");
    await expect.element(diffViewport).toBeVisible();
    await expect.element(diffViewport).toHaveAttribute("data-diff-mode", "stacked");

    await page.getByRole("button", { name: "Files" }).click();
    const fileTree = page.getByTestId("pr-dock-file-tree");
    await expect.element(fileTree).toBeVisible();
    await fileTree.getByRole("button", { name: /PullRequestService\.ts/ }).click();
    await expect.element(page.getByText("@@ -1,2 +1,3 @@ PullRequestService")).toBeVisible();

    const viewedCheckbox = page.getByRole("checkbox", {
      name: "Mark src/PullRequestDockPane.tsx as viewed",
    });
    await viewedCheckbox.click();
    await expect.element(page.getByText("1/2 viewed")).toBeVisible();
    await viewedCheckbox.click();

    await page.getByRole("button", { name: "Ask SynMate →" }).first().click();
    const draftPrompt = useComposerDraftStore.getState().draftsByThreadId[THREAD_ID]?.prompt ?? "";
    expect(draftPrompt).toContain("PR #99");
    expect(draftPrompt).toContain("src/PullRequestDockPane.tsx");
    expect(draftPrompt).toContain("@@ -10,3 +10,4 @@ PullRequestDockPane");

    await page.getByRole("button", { name: "Switch to split diff" }).click();
    await expect.element(diffViewport).toHaveAttribute("data-diff-mode", "split");

    await page.getByRole("tab", { name: /Commits/ }).click();
    await expect.element(page.getByText("Current")).toBeVisible();
    await expect.element(page.getByText("feat(pr): polish right dock")).toBeVisible();
    await expect.element(page.getByText("abc1234")).toBeVisible();

    await page.getByRole("tab", { name: /Discussion/ }).click();
    await expect.element(page.getByText("Looks clean!")).toBeVisible();
  });

  it("supports keyboard navigation across overview tabs and clean empty states in narrow dock", async () => {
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

    const descriptionTab = page.getByRole("tab", { name: "Description" });
    const discussionTab = page.getByRole("tab", { name: "Discussion" });
    await expect.element(descriptionTab).toBeVisible();
    await expect.element(page.getByText("No assignees")).toBeVisible();
    await expect.element(page.getByText("No reviewers")).toBeVisible();
    await expect.element(page.getByText("This pull request has no file changes.")).toBeVisible();

    await descriptionTab.click();
    await userEvent.keyboard("{ArrowRight}");
    await expect.element(discussionTab).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await expect.element(page.getByText("No comments")).toBeVisible();

    await page.getByRole("tab", { name: "Commits" }).click();
    await expect.element(page.getByText("No commits to show.")).toBeVisible();
  });

  it("keeps the PR header and overview tabs available when the diff fails", async () => {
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
    await page.getByRole("tab", { name: /Discussion/ }).click();
    await expect.element(page.getByText("Looks clean!")).toBeVisible();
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

  it("preserves split chat state and PR preview state across RightDock drag-resizing and wide-to-narrow transitions", async () => {
    await page.viewport(1680, 820);
    const projectId = ProjectId.makeUnsafe("proj-1");
    const storageKey = "test_pr_dock_width:drag_resize";
    localStorage.removeItem(storageKey);

    detailMock.mockResolvedValue(
      makeExternalDetail({
        projectId,
        projectTitle: "codex",
        reviewDecision: "REVIEW_REQUIRED",
        reviewers: [{ login: "alice", name: "Alice", avatarUrl: null, url: null }],
        reviewerDetails: [
          {
            actor: { login: "alice", name: "Alice", avatarUrl: null, url: null },
            state: "APPROVED",
          },
        ],
        assignees: [{ login: "owner", name: "Owner", avatarUrl: null, url: null }],
        labels: [{ name: "not-self-approvable", color: "d73a4a" }],
      }),
    );
    diffMock.mockResolvedValue({ patch: MULTI_FILE_PATCH, truncated: false });

    const initialDockState = openPaneInState(createDefaultRightDockState(), {
      paneId: "pane-pr-resize",
      kind: "pullRequest",
      pullRequestProjectId: projectId,
      pullRequestRepository: "openai/codex",
      pullRequestNumber: 99,
      pullRequestInitialTab: "summary",
    });

    function SplitChatHarness() {
      const [dockState, setDockState] = useState(initialDockState);
      const [chatDraft, setChatDraft] = useState("");
      return (
        <QueryClientProvider client={queryClient}>
          <SidebarProvider>
            <div className="flex h-screen w-screen overflow-hidden">
              <section
                data-testid="split-chat-column"
                className="flex min-w-0 flex-1 flex-col overflow-hidden border-r border-border"
              >
                <div
                  data-testid="split-chat-transcript"
                  className="min-h-0 flex-1 overflow-y-auto p-3"
                >
                  {Array.from({ length: 24 }, (_, index) => (
                    <p key={index} className="py-2">
                      Chat message {index + 1}
                    </p>
                  ))}
                </div>
                <form
                  data-chat-composer-form="true"
                  data-chat-pane-scope="single"
                  className="w-full shrink-0 border-t border-border p-3"
                >
                  <textarea
                    aria-label="Split chat draft"
                    value={chatDraft}
                    onChange={(event) => setChatDraft(event.currentTarget.value)}
                    className="w-full rounded border border-border p-2"
                  />
                  <div data-chat-composer-footer="true" className="mt-2 flex gap-4">
                    <span>Composer controls</span>
                    <span data-chat-composer-actions="right" className="w-20 shrink-0">
                      Send
                    </span>
                  </div>
                </form>
              </section>
              <RightDock
                state={dockState}
                minWidth={360}
                defaultWidth="840px"
                widthStorageKey={storageKey}
                shouldAcceptWidth={({ nextWidth, wrapper }) => {
                  const previous = wrapper.style.getPropertyValue("--sidebar-width");
                  return canComposerHandlePanelWidth({
                    nextWidth,
                    applyWidth: (value) =>
                      wrapper.style.setProperty("--sidebar-width", `${value}px`),
                    resetWidth: () => wrapper.style.setProperty("--sidebar-width", previous),
                  });
                }}
                addMenuKinds={[]}
                onClosePane={() => {}}
                onCollapse={() => setDockState((current) => ({ ...current, open: false }))}
                onOpenChange={(open) => setDockState((current) => ({ ...current, open }))}
                onAddPane={() => {}}
                renderPane={(pane) => (
                  <PullRequestDockPane
                    pane={pane}
                    hostThreadId={THREAD_ID}
                    pollingEnabled={false}
                  />
                )}
              />
            </div>
          </SidebarProvider>
        </QueryClientProvider>
      );
    }

    const screen = await render(<SplitChatHarness />);
    const measureDockWidth = () =>
      Math.round(
        screen.container
          .querySelector<HTMLElement>("[data-slot='sidebar-container']")!
          .getBoundingClientRect().width,
      );
    const dragResize = async (delta: number) => {
      const rail = page.getByRole("button", { name: "Resize Sidebar" });
      await rail.dropTo(rail, {
        sourcePosition: { x: 4, y: 300 },
        targetPosition: { x: 4 - delta, y: 300 },
        force: true,
      });
    };

    try {
      await expect
        .element(page.getByRole("heading", { name: "Native sidebar pull request viewer" }))
        .toBeVisible();
      await expect.poll(measureDockWidth).toBe(840);

      expect(screen.container.querySelectorAll("[data-slot='sidebar-container']")).toHaveLength(1);
      const dockRoot = () => screen.container.querySelector<HTMLElement>("[data-dock-layout]")!;
      await expect.poll(() => dockRoot().dataset.dockLayout).toBe("wide");

      const headerRectWide = page
        .getByRole("heading", { name: "Native sidebar pull request viewer" })
        .element()
        .getBoundingClientRect();
      const infoRectWide = page.getByTestId("pr-dock-info-rail").element().getBoundingClientRect();
      expect(infoRectWide.left).toBeGreaterThanOrEqual(headerRectWide.right - 2);

      const chatInput = page.getByRole("textbox", { name: "Split chat draft" });
      await chatInput.fill("Keep this split chat draft intact");
      const transcript = page.getByTestId("split-chat-transcript").element();
      transcript.scrollTop = 180;

      await page.getByTestId("pr-dock-info-rail").getByRole("tab", { name: "Chat" }).click();
      await expect
        .element(
          page.getByTestId("pr-dock-info-rail").getByRole("button", { name: /Fix findings/ }),
        )
        .toBeVisible();
      await page.getByRole("tab", { name: /Commits/ }).click();
      await expect.element(page.getByText("Current")).toBeVisible();
      await page
        .getByRole("checkbox", { name: "Mark src/PullRequestDockPane.tsx as viewed" })
        .click();
      await expect.element(page.getByText("1/2 viewed")).toBeVisible();

      await dragResize(-360);
      await expect.poll(measureDockWidth).toBe(480);
      await expect.poll(() => dockRoot().dataset.dockLayout).toBe("narrow");

      const dockRectNarrow = screen.container
        .querySelector<HTMLElement>("[data-slot='sidebar-container']")!
        .getBoundingClientRect();
      const headerRectNarrow = page
        .getByRole("heading", { name: "Native sidebar pull request viewer" })
        .element()
        .getBoundingClientRect();
      const infoRectNarrow = page
        .getByTestId("pr-dock-info-rail")
        .element()
        .getBoundingClientRect();
      expect(infoRectNarrow.top).toBeGreaterThanOrEqual(headerRectNarrow.bottom - 2);
      expect(infoRectNarrow.right).toBeLessThanOrEqual(dockRectNarrow.right + 1);

      await expect.element(chatInput).toHaveValue("Keep this split chat draft intact");
      expect(transcript.scrollTop).toBe(180);
      await expect.element(page.getByText("Current")).toBeVisible();
      await expect.element(page.getByText("1/2 viewed")).toBeVisible();
      await expect
        .element(
          page.getByTestId("pr-dock-info-rail").getByRole("button", { name: /Fix findings/ }),
        )
        .toBeVisible();

      await dragResize(360);
      await expect.poll(measureDockWidth).toBe(840);
      await expect.poll(() => dockRoot().dataset.dockLayout).toBe("wide");

      await expect.element(chatInput).toHaveValue("Keep this split chat draft intact");
      expect(transcript.scrollTop).toBe(180);
      await expect.element(page.getByText("1/2 viewed")).toBeVisible();
      await expect
        .element(
          page.getByTestId("pr-dock-info-rail").getByRole("button", { name: /Fix findings/ }),
        )
        .toBeVisible();
    } finally {
      await screen.unmount();
      localStorage.removeItem(storageKey);
    }
  });
});
