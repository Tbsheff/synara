import "~/index.css";

import { ProjectId, ThreadId } from "@synara/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { page, userEvent } from "vitest/browser";
import { render as renderBare } from "vitest-browser-react";

import { useComposerFocusRequestStore } from "~/composerFocusRequestStore";
import { useStore } from "~/store";
import { makeProject } from "~/storeTestFixtures";
import type { SidebarThreadSummary } from "~/types";

const HUB_PROJECT_ID = ProjectId.makeUnsafe("project-hub-1");
const LINKED_REPO_ID = ProjectId.makeUnsafe("project-repo-1");
const OTHER_PROJECT_ID = ProjectId.makeUnsafe("project-other-1");
const COORDINATOR_ID = ThreadId.makeUnsafe("thread-coordinator");
const WORKER_A = ThreadId.makeUnsafe("thread-worker-a");
const WORKER_B = ThreadId.makeUnsafe("thread-worker-b");
const EXTERNAL_THREAD = ThreadId.makeUnsafe("thread-external");

const navigateMock = vi.fn();
const dispatchCommandMock = vi.fn(async () => ({ sequence: 1 }));

vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-router")>();
  return {
    ...actual,
    useNavigate: () => navigateMock,
  };
});

const mockNativeApi = {
  orchestration: { dispatchCommand: dispatchCommandMock },
  shell: { openExternal: vi.fn() },
  pullRequests: { landing: vi.fn(async () => ({ landing: [] })) },
};

vi.mock("~/nativeApi", () => ({
  readNativeApi: () => mockNativeApi,
  ensureNativeApi: () => mockNativeApi,
}));

vi.mock("~/threadDetailSubscriptionRetention", () => ({
  retainThreadDetailSubscription: () => () => {},
}));

vi.mock("../ChatThreadSurfacePrimitives", () => ({
  EMBEDDED_CHAT_PANEL_STATE: {
    panel: null,
    diffTurnId: null,
    diffFilePath: null,
    hasOpenedPanel: false,
    lastOpenPanel: "browser",
  },
  noopChatSurfaceAction: () => {},
  DeferredChatView: (props: {
    threadId: ThreadId;
    composerPlaceholder?: string;
    onOpenLinkedThread?: (threadId: ThreadId) => void;
  }) => (
    <div
      data-testid="embedded-worker-chat"
      data-thread-id={props.threadId}
      data-composer-placeholder={props.composerPlaceholder ?? ""}
    >
      <span>Worker chat {props.threadId}</span>
      <HubThreadFloatingRow visible={false} onScrollToBottom={() => {}} />
      <button
        type="button"
        data-testid="link-to-coordinator"
        onClick={() => props.onOpenLinkedThread?.(COORDINATOR_ID)}
      >
        Link coordinator
      </button>
      <button
        type="button"
        data-testid="link-to-sibling"
        onClick={() => props.onOpenLinkedThread?.(WORKER_B)}
      >
        Link sibling
      </button>
      <button
        type="button"
        data-testid="link-to-external"
        onClick={() => props.onOpenLinkedThread?.(EXTERNAL_THREAD)}
      >
        Link external
      </button>
    </div>
  ),
}));

import { HubThreadFloatingRow } from "../../hub/HubThreadFloatingRow";
import { HubWorkerPane } from "./HubWorkerPane";

function render(ui: React.ReactElement) {
  const queryClient = new QueryClient();
  return renderBare(ui, {
    wrapper: ({ children }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    ),
  });
}

function makeSidebarThread(
  overrides: Partial<SidebarThreadSummary> & { id: ThreadId },
): SidebarThreadSummary {
  const { id, ...rest } = overrides;
  return {
    id,
    projectId: HUB_PROJECT_ID,
    title: `Thread ${id}`,
    modelSelection: { provider: "codex", model: "gpt-5-codex" },
    interactionMode: "default",
    branch: null,
    worktreePath: null,
    session: {
      provider: "codex",
      status: "ready",
      orchestrationStatus: "ready",
      createdAt: "2026-12-14T10:00:00.000Z",
      updatedAt: "2026-12-14T10:00:00.000Z",
    },
    createdAt: "2026-12-14T10:00:00.000Z",
    updatedAt: "2026-12-14T10:00:00.000Z",
    latestTurn: null,
    latestUserMessageAt: null,
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    hasActionableProposedPlan: false,
    hasLiveTailWork: false,
    pendingBackgroundWorkCount: 0,
    ...rest,
  };
}

async function openMoreMenu() {
  await page.getByTestId("hub-thread-menu").click();
}

describe("HubWorkerPane", () => {
  beforeEach(async () => {
    await page.viewport(1200, 720);
    vi.clearAllMocks();
    window.localStorage.clear();
    useComposerFocusRequestStore.setState(useComposerFocusRequestStore.getInitialState(), true);
    useStore.setState(useStore.getInitialState(), true);
    useStore.setState({
      projects: [
        makeProject({ id: HUB_PROJECT_ID, name: "Release Hub", cwd: "/tmp/hub" }),
        makeProject({ id: LINKED_REPO_ID, name: "synara", cwd: "/tmp/synara" }),
        makeProject({ id: OTHER_PROJECT_ID, name: "other", cwd: "/tmp/other" }),
      ],
      threadIds: [COORDINATOR_ID, WORKER_A, WORKER_B, EXTERNAL_THREAD],
      sidebarThreadSummaryById: {
        [COORDINATOR_ID]: makeSidebarThread({ id: COORDINATOR_ID, title: "Release Coordinator" }),
        [WORKER_A]: makeSidebarThread({
          id: WORKER_A,
          title: "Audit API contract",
          hasPendingApprovals: true,
        }),
        [WORKER_B]: makeSidebarThread({
          id: WORKER_B,
          projectId: LINKED_REPO_ID,
          title: "Fix sidebar layout",
          session: {
            provider: "codex",
            status: "running",
            orchestrationStatus: "running",
            createdAt: "2026-12-14T10:00:00.000Z",
            updatedAt: "2026-12-14T11:00:00.000Z",
          },
        }),
        [EXTERNAL_THREAD]: makeSidebarThread({
          id: EXTERNAL_THREAD,
          projectId: OTHER_PROJECT_ID,
          title: "Unrelated chat",
        }),
      },
    });
  });

  afterEach(() => {
    useStore.setState(useStore.getInitialState(), true);
    window.localStorage.clear();
  });

  it("switches Hub threads from the header menu, expands full view, and goes back to the list on Escape", async () => {
    const onSelectThread = vi.fn();
    const onOpenFullThread = vi.fn();
    const onBackToThreads = vi.fn();
    const onClose = vi.fn();
    const pane = (isFocused: boolean) => (
      <div className="relative flex h-[600px] w-[1100px]">
        <HubWorkerPane
          projectId={HUB_PROJECT_ID}
          projectName="Release Hub"
          coordinatorThreadId={COORDINATOR_ID}
          workerThreadId={WORKER_A}
          memberThreadIds={new Set([WORKER_A, WORKER_B])}
          needsYouThreadIds={new Set([WORKER_A])}
          fit="side-by-side"
          isFocused={isFocused}
          onFocus={vi.fn()}
          onSelectThread={onSelectThread}
          onOpenFullThread={onOpenFullThread}
          onBackToThreads={onBackToThreads}
          onClose={onClose}
        />
      </div>
    );

    const rendered = await render(pane(true));

    await expect
      .element(page.getByTestId("embedded-worker-chat"))
      .toHaveAttribute("data-thread-id", WORKER_A);
    await expect
      .element(page.getByTestId("embedded-worker-chat"))
      .toHaveAttribute("data-composer-placeholder", "Reply in thread");
    await expect.element(page.getByTestId("hub-threads-waiting-badge")).toHaveTextContent("1");

    await openMoreMenu();
    await expect
      .element(page.getByTestId("hub-worker-status-pill"))
      .toHaveTextContent("Waiting on you");
    await page.getByRole("menuitem", { name: "Switch thread" }).click();
    await expect.element(page.getByRole("menuitem", { name: /Audit API contract/ })).toBeVisible();
    await expect.element(page.getByRole("menuitem", { name: /Fix sidebar layout/ })).toBeVisible();
    await page.getByRole("menuitem", { name: /Fix sidebar layout/ }).click();
    expect(onSelectThread).toHaveBeenCalledWith(WORKER_B);

    await openMoreMenu();
    await page.getByRole("menuitem", { name: "Open full view" }).click();
    expect(onOpenFullThread).toHaveBeenCalledWith(WORKER_A);

    await page.getByRole("button", { name: "Close thread pane" }).click();
    expect(onClose).toHaveBeenCalledTimes(1);

    await rendered.rerender(pane(false));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", cancelable: true }));
    expect(onBackToThreads).not.toHaveBeenCalled();

    await rendered.rerender(pane(true));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", cancelable: true }));
    expect(onBackToThreads).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("renames from the title and leaves the thread open when Escape cancels", async () => {
    const onBackToThreads = vi.fn();
    await render(
      <div className="relative flex h-[600px] w-[1100px]">
        <HubWorkerPane
          projectId={HUB_PROJECT_ID}
          projectName="Release Hub"
          coordinatorThreadId={COORDINATOR_ID}
          workerThreadId={WORKER_A}
          memberThreadIds={new Set([WORKER_A, WORKER_B])}
          needsYouThreadIds={new Set()}
          fit="side-by-side"
          isFocused
          onFocus={vi.fn()}
          onSelectThread={vi.fn()}
          onOpenFullThread={vi.fn()}
          onBackToThreads={onBackToThreads}
          onClose={vi.fn()}
        />
      </div>,
    );

    await page.getByTestId("hub-thread-title").click();
    await page.getByTestId("hub-thread-title-input").fill("Dropped title");
    await userEvent.keyboard("{Escape}");
    await expect.element(page.getByTestId("hub-thread-title")).toBeVisible();
    expect(onBackToThreads).not.toHaveBeenCalled();
    expect(dispatchCommandMock).not.toHaveBeenCalled();

    await openMoreMenu();
    await page.getByRole("menuitem", { name: "Rename" }).click();
    await expect.element(page.getByTestId("hub-thread-title-input")).toHaveFocus();
    await page.getByTestId("hub-thread-title-input").fill("Audit the contract");
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() => {
      expect(dispatchCommandMock).toHaveBeenCalledWith(
        expect.objectContaining({
          type: "thread.meta.update",
          threadId: WORKER_A,
          title: "Audit the contract",
        }),
      );
    });
  });

  it("renders a click-to-close backdrop scrim in overlay fit and full width in full fit", async () => {
    const onClose = vi.fn();

    const rendered = await render(
      <div className="relative flex h-[600px] w-[700px]">
        <HubWorkerPane
          projectId={HUB_PROJECT_ID}
          projectName="Release Hub"
          coordinatorThreadId={COORDINATOR_ID}
          workerThreadId={WORKER_A}
          memberThreadIds={new Set([WORKER_A, WORKER_B])}
          needsYouThreadIds={new Set()}
          fit="overlay"
          isFocused
          onFocus={vi.fn()}
          onSelectThread={vi.fn()}
          onOpenFullThread={vi.fn()}
          onClose={onClose}
        />
      </div>,
    );

    const scrim = rendered.container.querySelector(
      'button[tabindex="-1"][aria-label="Close thread pane"]',
    );
    expect(scrim).not.toBeNull();
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", cancelable: true }));
    expect(onClose).toHaveBeenCalledOnce();
    onClose.mockClear();
    (scrim as HTMLButtonElement).click();
    expect(onClose).toHaveBeenCalledTimes(1);

    await rendered.rerender(
      <div className="relative flex h-[600px] w-[420px]">
        <HubWorkerPane
          projectId={HUB_PROJECT_ID}
          projectName="Release Hub"
          coordinatorThreadId={COORDINATOR_ID}
          workerThreadId={WORKER_A}
          memberThreadIds={new Set([WORKER_A, WORKER_B])}
          needsYouThreadIds={new Set()}
          fit="full"
          isFocused
          onFocus={vi.fn()}
          onSelectThread={vi.fn()}
          onOpenFullThread={vi.fn()}
          onClose={onClose}
        />
      </div>,
    );

    expect(
      rendered.container.querySelector('button[tabindex="-1"][aria-label="Close thread pane"]'),
    ).toBeNull();
    expect(rendered.container.querySelector('[data-hub-worker-fit="full"]')).not.toBeNull();
  });

  it("routes linked threads inside the worker pane to close, switch, or open full view", async () => {
    const onSelectThread = vi.fn();
    const onOpenFullThread = vi.fn();
    const onClose = vi.fn();

    await render(
      <div className="relative flex h-[600px] w-[1100px]">
        <HubWorkerPane
          projectId={HUB_PROJECT_ID}
          projectName="Release Hub"
          coordinatorThreadId={COORDINATOR_ID}
          workerThreadId={WORKER_A}
          memberThreadIds={new Set([WORKER_A, WORKER_B])}
          needsYouThreadIds={new Set()}
          fit="side-by-side"
          isFocused
          onFocus={vi.fn()}
          onSelectThread={onSelectThread}
          onOpenFullThread={onOpenFullThread}
          onClose={onClose}
        />
      </div>,
    );

    await page.getByTestId("link-to-coordinator").click();
    expect(onClose).toHaveBeenCalledTimes(1);

    await page.getByTestId("link-to-sibling").click();
    expect(onSelectThread).toHaveBeenCalledWith(WORKER_B);

    await page.getByTestId("link-to-external").click();
    expect(onOpenFullThread).toHaveBeenCalledWith(EXTERNAL_THREAD);
  });

  it("navigates between Threads, Context, Back, and New thread from the unified right-pane header", async () => {
    const onBackToThreads = vi.fn();
    const onOpenContext = vi.fn();
    const onClose = vi.fn();

    await render(
      <div className="relative flex h-[600px] w-[1100px]">
        <HubWorkerPane
          projectId={HUB_PROJECT_ID}
          projectName="Release Hub"
          coordinatorThreadId={COORDINATOR_ID}
          workerThreadId={WORKER_A}
          memberThreadIds={new Set([WORKER_A, WORKER_B])}
          needsYouThreadIds={new Set()}
          fit="side-by-side"
          isFocused
          onFocus={vi.fn()}
          onSelectThread={vi.fn()}
          onOpenFullThread={vi.fn()}
          onBackToThreads={onBackToThreads}
          onOpenContext={onOpenContext}
          onClose={onClose}
        />
      </div>,
    );

    const threadsTab = page.getByRole("tab", { name: /Threads/ });
    await expect.element(threadsTab).toHaveAttribute("aria-selected", "true");
    await expect.element(threadsTab).toHaveTextContent("2");
    await threadsTab.click();
    expect(onBackToThreads).toHaveBeenCalledTimes(1);

    await page.getByRole("button", { name: "Back", exact: true }).click();
    expect(onBackToThreads).toHaveBeenCalledTimes(2);

    await page.getByRole("tab", { name: "Context" }).click();
    expect(onOpenContext).toHaveBeenCalledTimes(1);

    await page.getByTestId("hub-worker-new-thread").click();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("shows Ready for review in the menu and opens or dismisses linked PRs from the pill", async () => {
    const pr = {
      number: 42,
      title: "Polish orchestrator pane",
      url: "https://github.com/Tbsheff/synara/pull/42",
      baseBranch: "main",
      headBranch: "synara/orchestrator",
      state: "open" as const,
      isDraft: false,
      mergeability: "mergeable" as const,
    };
    const prWorker = ThreadId.makeUnsafe("thread-worker-pr");
    useStore.setState((state) => ({
      threadIds: [...(state.threadIds ?? []), prWorker],
      sidebarThreadSummaryById: {
        ...state.sidebarThreadSummaryById,
        [prWorker]: makeSidebarThread({
          id: prWorker,
          projectId: LINKED_REPO_ID,
          title: "Polish orchestrator pane",
          branch: "synara/orchestrator",
          lastKnownPr: pr,
          pullRequests: [
            {
              pullRequest: pr,
              source: "agent",
              linkedAt: "2026-12-15T10:00:00.000Z",
            },
          ],
        }),
      },
    }));

    const onOpenPullRequest = vi.fn();

    await render(
      <div className="relative flex h-[600px] w-[1100px]">
        <HubWorkerPane
          projectId={HUB_PROJECT_ID}
          projectName="Release Hub"
          coordinatorThreadId={COORDINATOR_ID}
          workerThreadId={prWorker}
          memberThreadIds={new Set([WORKER_A, WORKER_B, prWorker])}
          needsYouThreadIds={new Set()}
          fit="side-by-side"
          isFocused
          onFocus={vi.fn()}
          onSelectThread={vi.fn()}
          onOpenFullThread={vi.fn()}
          onOpenPullRequest={onOpenPullRequest}
          onClose={vi.fn()}
        />
      </div>,
    );

    await openMoreMenu();
    await expect
      .element(page.getByTestId("hub-worker-status-pill"))
      .toHaveTextContent("Ready for review");
    await userEvent.keyboard("{Escape}");

    const pill = page.getByTestId("hub-thread-pr-pill");
    await expect.element(pill).toHaveTextContent("1 PR");
    await pill.click();
    await page.getByRole("link", { name: /#42 Polish orchestrator pane/ }).click();
    expect(onOpenPullRequest).toHaveBeenCalledWith(pr.url);
    expect(mockNativeApi.shell.openExternal).not.toHaveBeenCalled();

    await page.getByRole("button", { name: "Dismiss #42" }).click();
    await vi.waitFor(() => {
      expect(dispatchCommandMock).toHaveBeenCalledWith(
        expect.objectContaining({ type: "thread.pull-request.unlink", threadId: prWorker }),
      );
    });
  });

  it("wires + to onCreateThread and marks the active worker resolved in one click", async () => {
    const onCreateThread = vi.fn();
    const onClose = vi.fn();

    await render(
      <div className="relative flex h-[600px] w-[1100px]">
        <HubWorkerPane
          projectId={HUB_PROJECT_ID}
          projectName="Release Hub"
          coordinatorThreadId={COORDINATOR_ID}
          workerThreadId={WORKER_A}
          memberThreadIds={new Set([WORKER_A, WORKER_B])}
          needsYouThreadIds={new Set([WORKER_A])}
          fit="side-by-side"
          isFocused
          onFocus={vi.fn()}
          onSelectThread={vi.fn()}
          onOpenFullThread={vi.fn()}
          onCreateThread={onCreateThread}
          onClose={onClose}
        />
      </div>,
    );

    await page.getByTestId("hub-worker-new-thread").click();
    expect(onCreateThread).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();

    const threadsTab = page.getByRole("tab", { name: /Threads/ });
    await expect.element(threadsTab).toHaveTextContent("2");

    await openMoreMenu();
    await page.getByTestId("hub-worker-resolve").click();
    await vi.waitFor(() => {
      expect(dispatchCommandMock).toHaveBeenCalledWith(
        expect.objectContaining({
          type: "thread.archive",
          threadId: WORKER_A,
        }),
      );
    });
    await expect.element(threadsTab).toHaveTextContent("1");
    await openMoreMenu();
    await expect.element(page.getByTestId("hub-worker-reopen")).toBeVisible();
  });

  it("shows failed status with error details, lists every PR in the pill, and restores coordinator focus on close", async () => {
    const pr1 = {
      number: 101,
      title: "Fix retry lock",
      url: "https://github.com/Tbsheff/synara/pull/101",
      baseBranch: "main",
      headBranch: "synara/retry-lock",
      state: "open" as const,
      isDraft: false,
      mergeability: "mergeable" as const,
    };
    const pr2 = {
      number: 102,
      title: "Add concurrency test",
      url: "https://github.com/Tbsheff/synara/pull/102",
      baseBranch: "main",
      headBranch: "synara/retry-test",
      state: "open" as const,
      isDraft: true,
      mergeability: "unknown" as const,
    };
    const failedWorker = ThreadId.makeUnsafe("thread-worker-failed");
    useStore.setState((state) => ({
      threadIds: [...(state.threadIds ?? []), failedWorker],
      sidebarThreadSummaryById: {
        ...state.sidebarThreadSummaryById,
        [failedWorker]: makeSidebarThread({
          id: failedWorker,
          projectId: LINKED_REPO_ID,
          title: "Run nightly E2E",
          session: {
            provider: "codex",
            status: "error",
            orchestrationStatus: "error",
            lastError: "OAuth token expired",
            createdAt: "2026-12-14T10:00:00.000Z",
            updatedAt: "2026-12-14T11:00:00.000Z",
          },
          lastKnownPr: pr1,
          pullRequests: [
            { pullRequest: pr1, source: "agent", linkedAt: "2026-12-15T10:00:00.000Z" },
            { pullRequest: pr2, source: "agent", linkedAt: "2026-12-15T10:01:00.000Z" },
          ],
        }),
      },
    }));

    const onOpenPullRequest = vi.fn();
    const onBackToThreads = vi.fn();
    await render(
      <div className="relative flex h-[600px] w-[1100px]">
        <HubWorkerPane
          projectId={HUB_PROJECT_ID}
          projectName="Release Hub"
          coordinatorThreadId={COORDINATOR_ID}
          workerThreadId={failedWorker}
          memberThreadIds={new Set([WORKER_A, WORKER_B, failedWorker])}
          needsYouThreadIds={new Set([failedWorker])}
          fit="side-by-side"
          isFocused
          onFocus={vi.fn()}
          onSelectThread={vi.fn()}
          onOpenFullThread={vi.fn()}
          onOpenPullRequest={onOpenPullRequest}
          onBackToThreads={onBackToThreads}
          onClose={vi.fn()}
        />
      </div>,
    );

    await openMoreMenu();
    const statusPill = page.getByTestId("hub-worker-status-pill");
    await expect.element(statusPill).toHaveTextContent("Failed");
    await expect.element(statusPill).toHaveAttribute("data-hub-worker-status", "failed");
    await expect.element(statusPill).toHaveTextContent("OAuth token expired");
    await userEvent.keyboard("{Escape}");

    await page.getByTestId("hub-thread-pr-pill").click();
    await page.getByRole("link", { name: /#102 Add concurrency test/ }).click();
    expect(onOpenPullRequest).toHaveBeenCalledWith(pr2.url);

    await page.getByRole("button", { name: "Back", exact: true }).click();
    expect(onBackToThreads).toHaveBeenCalledTimes(1);
    expect(useComposerFocusRequestStore.getState().requestsByThreadId[COORDINATOR_ID]).toBe(1);
  });
});
