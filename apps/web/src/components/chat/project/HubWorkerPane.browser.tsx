import "~/index.css";

import { ProjectGoalId, ProjectId, ProjectTask, ProjectTaskId, ThreadId } from "@synara/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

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
    composerHeaderSlot?: React.ReactNode;
    onOpenLinkedThread?: (threadId: ThreadId) => void;
  }) => (
    <div
      data-testid="embedded-worker-chat"
      data-thread-id={props.threadId}
      data-composer-placeholder={props.composerPlaceholder ?? ""}
    >
      <span>Worker chat {props.threadId}</span>
      {props.composerHeaderSlot}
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

import { HubWorkerPane } from "./HubWorkerPane";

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

describe("HubWorkerPane", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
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

  it("switches Hub threads from the header menu, expands full view, and keeps the side-by-side pane open on Escape", async () => {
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
          needsYouThreadIds={new Set([WORKER_A])}
          fit="side-by-side"
          isFocused
          onFocus={vi.fn()}
          onSelectThread={onSelectThread}
          onOpenFullThread={onOpenFullThread}
          onClose={onClose}
        />
      </div>,
    );

    await expect
      .element(page.getByTestId("embedded-worker-chat"))
      .toHaveAttribute("data-thread-id", WORKER_A);
    await expect
      .element(page.getByTestId("embedded-worker-chat"))
      .toHaveAttribute("data-composer-placeholder", "Reply in thread...");
    await expect
      .element(page.getByTestId("hub-worker-status-pill"))
      .toHaveTextContent("Waiting on you");
    await expect.element(page.getByTestId("hub-threads-waiting-badge")).toHaveTextContent("1");

    await page.getByRole("button", { name: "Switch Hub thread" }).click();
    await expect.element(page.getByRole("menuitem", { name: /Audit API contract/ })).toBeVisible();
    await expect.element(page.getByRole("menuitem", { name: /Fix sidebar layout/ })).toBeVisible();
    await page.getByRole("menuitem", { name: /Fix sidebar layout/ }).click();
    expect(onSelectThread).toHaveBeenCalledWith(WORKER_B);

    await page.getByRole("button", { name: "Open full screen" }).click();
    expect(onOpenFullThread).toHaveBeenCalledWith(WORKER_A);

    await userEvent.keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();
    await page.getByRole("button", { name: "Close thread pane" }).click();
    expect(onClose).toHaveBeenCalledTimes(1);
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

    const backdrop = 'button[aria-label="Close thread pane"][tabindex="-1"]';
    const scrim = rendered.container.querySelector<HTMLButtonElement>(backdrop);
    expect(scrim).not.toBeNull();
    scrim!.click();
    expect(onClose).toHaveBeenCalledTimes(1);

    await userEvent.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(2);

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

    expect(rendered.container.querySelector(backdrop)).toBeNull();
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

    await page.getByRole("button", { name: "Back to threads" }).click();
    expect(onBackToThreads).toHaveBeenCalledTimes(2);

    await page.getByRole("tab", { name: "Context" }).click();
    expect(onOpenContext).toHaveBeenCalledTimes(1);

    await page.getByTestId("hub-worker-new-thread").click();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("renders Ready for review status pill and linked PR pills in the worker footer", async () => {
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

    await expect
      .element(page.getByTestId("hub-worker-status-pill"))
      .toHaveTextContent("Ready for review");
    const prFooter = page.getByTestId("hub-worker-pr-footer");
    await expect.element(prFooter).toHaveTextContent("#42");
    await prFooter.click();
    expect(onOpenPullRequest).toHaveBeenCalledWith(pr.url);
    expect(mockNativeApi.shell.openExternal).not.toHaveBeenCalled();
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
    await expect.element(page.getByTestId("hub-worker-reopen")).toBeVisible();
  });

  it("reflects completed task status in the worker status pill and switcher", async () => {
    const idleWorker = ThreadId.makeUnsafe("thread-worker-done");
    const doneTask = ProjectTask.makeUnsafe({
      id: ProjectTaskId.makeUnsafe("task-done"),
      projectId: HUB_PROJECT_ID,
      goalId: ProjectGoalId.makeUnsafe("goal-1"),
      title: "Build",
      description: null,
      acceptanceCriteria: null,
      status: "done",
      dependsOnTaskIds: [],
      assignedThreadId: idleWorker,
      repairCount: 0,
      archivedAt: null,
      revision: 2,
      createdAt: "2026-12-14T10:00:00.000Z",
      updatedAt: "2026-12-14T10:00:00.000Z",
    });
    useStore.setState((state) => ({
      threadIds: [...(state.threadIds ?? []), idleWorker],
      sidebarThreadSummaryById: {
        ...state.sidebarThreadSummaryById,
        [idleWorker]: makeSidebarThread({
          id: idleWorker,
          title: "Build",
        }),
      },
    }));

    await render(
      <div className="relative flex h-[600px] w-[1100px]">
        <HubWorkerPane
          projectId={HUB_PROJECT_ID}
          projectName="Release Hub"
          coordinatorThreadId={COORDINATOR_ID}
          workerThreadId={idleWorker}
          memberThreadIds={new Set([WORKER_A, WORKER_B, idleWorker])}
          needsYouThreadIds={new Set()}
          taskByThreadId={new Map([[idleWorker, doneTask]])}
          indexArchivedThreadIds={new Set()}
          fit="side-by-side"
          isFocused
          onFocus={vi.fn()}
          onSelectThread={vi.fn()}
          onOpenFullThread={vi.fn()}
          onClose={vi.fn()}
        />
      </div>,
    );

    await expect.element(page.getByTestId("hub-worker-status-pill")).toHaveTextContent("Resolved");
    await page.getByRole("button", { name: "Switch Hub thread" }).click();
    await expect
      .element(
        page.getByRole("group", { name: "Resolved" }).getByRole("menuitem", { name: /Build/ }),
      )
      .toBeVisible();
  });

  it("hides reopen for an unarchived merged-PR worker without a task", async () => {
    const mergedPr = {
      number: 99,
      title: "Shipped PR",
      url: "https://github.com/Tbsheff/synara/pull/99",
      baseBranch: "main",
      headBranch: "synara/shipped",
      state: "merged" as const,
      isDraft: false,
      mergeability: "mergeable" as const,
    };
    const mergedWorker = ThreadId.makeUnsafe("thread-worker-merged");
    useStore.setState((state) => ({
      threadIds: [...(state.threadIds ?? []), mergedWorker],
      sidebarThreadSummaryById: {
        ...state.sidebarThreadSummaryById,
        [mergedWorker]: makeSidebarThread({
          id: mergedWorker,
          title: "Shipped worker",
          lastKnownPr: mergedPr,
          pullRequests: [
            {
              pullRequest: mergedPr,
              source: "agent",
              linkedAt: "2026-12-15T10:00:00.000Z",
            },
          ],
        }),
      },
    }));

    const rendered = await render(
      <div className="relative flex h-[600px] w-[1100px]">
        <HubWorkerPane
          projectId={HUB_PROJECT_ID}
          projectName="Release Hub"
          coordinatorThreadId={COORDINATOR_ID}
          workerThreadId={mergedWorker}
          memberThreadIds={new Set([mergedWorker])}
          needsYouThreadIds={new Set()}
          taskByThreadId={new Map()}
          indexArchivedThreadIds={new Set()}
          fit="side-by-side"
          isFocused
          onFocus={vi.fn()}
          onSelectThread={vi.fn()}
          onOpenFullThread={vi.fn()}
          onClose={vi.fn()}
        />
      </div>,
    );

    await expect.element(page.getByTestId("hub-worker-status-pill")).toHaveTextContent("Resolved");
    expect(rendered.container.querySelector('[data-testid="hub-worker-reopen"]')).toBeNull();
    expect(rendered.container.querySelector('[data-testid="hub-worker-resolve"]')).toBeNull();
  });
});
