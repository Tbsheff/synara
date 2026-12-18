import "../../index.css";

import {
  ProjectId,
  ThreadId,
  type PullRequestDetail,
  type PullRequestDetailInput,
} from "@synara/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import type { ReactNode } from "react";

import { openPullRequestUrlInDock } from "~/lib/openPullRequestInDock";
import { useRightDockStore } from "~/rightDockStore";
import { useSplitViewStore } from "~/splitViewStore";
import { useStore } from "~/store";
import { TooltipProvider } from "~/components/ui/tooltip";

const PARENT_THREAD = ThreadId.makeUnsafe("thread-opus-swarm");
const SUBAGENT_THREAD = ThreadId.makeUnsafe("thread-saga-dedupe");
const PROJECT_ID = ProjectId.makeUnsafe("project-devroot");
const PR_URL = "https://github.com/enzo-health/bonaparte/pull/19566";
const SECOND_PR_URL = "https://github.com/enzo-health/bonaparte/pull/19567";

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(async (_input: unknown) => {}),
  openExternal: vi.fn(async (_url: string) => {}),
  detail: vi.fn<(input: PullRequestDetailInput) => Promise<PullRequestDetail>>(),
}));

vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-router")>()),
  useNavigate: () => mocks.navigate,
}));

vi.mock("../../nativeApi", () => ({
  readNativeApi: () => ({
    pullRequests: {
      detail: mocks.detail,
      diff: vi.fn(async () => ({ patch: "", truncated: false })),
      action: vi.fn(),
      comment: vi.fn(),
      editTitle: vi.fn(),
    },
    shell: {
      openExternal: mocks.openExternal,
    },
    git: {
      listBranches: vi.fn(async () => ({ isRepo: false, branches: [] })),
    },
    projects: {
      resolveEntry: vi.fn(),
    },
  }),
  ensureNativeApi: () => ({
    pullRequests: {
      detail: mocks.detail,
      diff: vi.fn(async () => ({ patch: "", truncated: false })),
      action: vi.fn(),
      comment: vi.fn(),
      editTitle: vi.fn(),
    },
    shell: {
      openExternal: mocks.openExternal,
    },
  }),
}));

vi.mock("../../hooks/useHandleNewChat", () => ({
  useHandleNewChat: () => ({ handleNewChat: vi.fn() }),
}));

vi.mock("../../hooks/useHandleNewThread", () => ({
  useHandleNewThread: () => ({ handleNewThread: vi.fn() }),
}));

vi.mock("../../hooks/useBrowserPanelDesktopBridge", () => ({
  useBrowserPanelDesktopBridge: () => {},
}));

vi.mock("../../hooks/useDeviceEventBridge", () => ({
  useDevicePaneOpenRequests: () => {},
}));

vi.mock("../../hooks/useDeviceSupport", () => ({
  useDeviceSupport: () => false,
}));

vi.mock("../../hooks/useRepoDiffTotals", () => ({
  useRepoDiffTotals: () => ({ fileCount: 0, additions: 0, deletions: 0 }),
}));

vi.mock("../../hooks/useStartGitHubItemThread", () => ({
  useStartGitHubItemThread: () => ({ start: vi.fn(), pendingAction: null }),
}));

vi.mock("../canvas/canvasPane", () => ({
  canvasDockPaneIcons: () => undefined,
  openCanvasPaneForAgent: () => {},
  useCanvasPaneOpenRequests: () => {},
}));

vi.mock("../canvas/designCanvasAccess", () => ({
  useDesignCanvasAccess: () => "denied",
}));

vi.mock("./project/useProjectAgentSummaries", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./project/useProjectAgentSummaries")>()),
  useProjectAgentSummaries: () => ({ summariesByProjectId: new Map(), loaded: true }),
}));

vi.mock("./project/useHubWorkItems", () => ({
  useHubWorkItems: () => [],
}));

vi.mock("./ChatPaneKeepAlive", () => ({
  KeptChatPane: ({ children }: { children: ReactNode }) => children,
  ChatPaneBody: ({ children }: { children: ReactNode }) => (
    <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col">{children}</div>
  ),
}));

vi.mock("./ChatThreadSurfacePrimitives", () => ({
  DeferredChatView: (props: { threadId: ThreadId; onCloseThreadPane?: () => void }) => {
    const isParent = props.threadId === PARENT_THREAD;
    return (
      <div
        data-testid={`mock-chat-${props.threadId}`}
        className="flex h-full min-h-0 min-w-0 flex-1 flex-col p-4"
      >
        <div className="flex items-center justify-between gap-2">
          <span>
            {isParent ? "Opus Neon Swarm QA Review Refactor" : "Ground-up saga API dedupe design"}
          </span>
          {props.onCloseThreadPane ? (
            <button type="button" aria-label="Close chat" onClick={props.onCloseThreadPane}>
              Close chat
            </button>
          ) : null}
        </div>
        {isParent ? (
          <div className="mt-4 flex flex-col gap-2">
            <button type="button" onClick={() => openPullRequestUrlInDock(props.threadId, PR_URL)}>
              enzo-health/bonaparte#19566
            </button>
            <button
              type="button"
              onClick={() => openPullRequestUrlInDock(props.threadId, SECOND_PR_URL)}
            >
              enzo-health/bonaparte#19567
            </button>
          </div>
        ) : (
          <input aria-label="Right chat state probe" defaultValue="preserved" />
        )}
      </div>
    );
  },
  ChatMountLoader: () => null,
  EMBEDDED_CHAT_PANEL_STATE: {
    panel: null,
    diffTurnId: null,
    diffFilePath: null,
    hasOpenedPanel: false,
    lastOpenPanel: "browser",
  },
  LazyBrowserPanel: () => null,
  LazyDevicePanel: () => null,
  LazyDiffPanel: () => null,
  noopChatSurfaceAction: () => {},
}));

import { SingleChatSurface } from "./SingleChatSurface";
import { SplitChatSurface } from "./SplitChatSurface";

function makePrDetail(number: number): PullRequestDetail {
  return {
    projectId: null,
    projectTitle: null,
    workspaceRoot: null,
    repository: "enzo-health/bonaparte",
    number,
    title: `refactor(sagas): add saga table guard [${number}]`,
    body: "Fixes QA-3049",
    url: `https://github.com/enzo-health/bonaparte/pull/${number}`,
    author: { login: "Tbsheff", name: "Tyler", avatarUrl: null, url: null },
    state: "open",
    isDraft: false,
    mergeable: "MERGEABLE",
    mergeability: "mergeable",
    mergeStateStatus: "CLEAN",
    reviewDecision: "APPROVED",
    additions: 1367,
    deletions: 269,
    changedFiles: 58,
    headBranch: "Tbsheff/sagas-s1-guard-vocabulary",
    baseBranch: "main",
    createdAt: "2026-12-18T18:00:00.000Z",
    updatedAt: "2026-12-18T18:10:00.000Z",
    mergedAt: null,
    closedAt: null,
    maintainerCanModify: true,
    reviewers: [],
    labels: [],
    checks: [],
    comments: [],
    commentsTruncated: false,
    commentsIncomplete: false,
    commits: [],
    mergeCapabilities: {
      merge: true,
      squash: true,
      rebase: false,
      deleteBranchOnMerge: false,
    },
    stack: null,
  };
}

function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        gcTime: 0,
      },
    },
  });
}

describe("PR right panel layout coordination", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useRightDockStore.setState({ dockStateByThreadId: {} });
    useSplitViewStore.setState({
      hasHydrated: true,
      splitViewsById: {},
      splitViewIdBySourceThreadId: {},
    });
    useStore.setState(useStore.getInitialState(), true);
    mocks.detail.mockImplementation(async (input) => makePrDetail(input.number));
  });

  afterEach(() => {
    useRightDockStore.setState({ dockStateByThreadId: {} });
    useSplitViewStore.setState({
      hasHydrated: true,
      splitViewsById: {},
      splitViewIdBySourceThreadId: {},
    });
    useStore.setState(useStore.getInitialState(), true);
  });

  it("opens PR in the existing right panel without adding a third column, and restores the prior right chat on close", async () => {
    await page.viewport(1440, 900);
    const splitViewId = useSplitViewStore.getState().createFromDrop({
      sourceThreadId: PARENT_THREAD,
      ownerProjectId: PROJECT_ID,
      droppedThreadId: SUBAGENT_THREAD,
      direction: "horizontal",
      side: "second",
    });

    const queryClient = createQueryClient();
    const screen = await render(
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <div className="h-dvh w-dvw overflow-hidden">
            <SplitChatSurface splitViewId={splitViewId} routeThreadId={PARENT_THREAD} />
          </div>
        </TooltipProvider>
      </QueryClientProvider>,
    );

    try {
      const leftChat = page.getByTestId(`mock-chat-${PARENT_THREAD}`);
      const rightChat = page.getByTestId(`mock-chat-${SUBAGENT_THREAD}`);
      await expect.element(leftChat).toBeVisible();
      await expect.element(rightChat).toBeVisible();
      await expect.element(rightChat.getByRole("button", { name: "Close chat" })).toBeVisible();

      const rightProbeInput = page
        .getByLabelText("Right chat state probe")
        .element() as HTMLInputElement;
      rightProbeInput.value = "unsaved-right-chat-draft";

      const initialLeftRect = leftChat.element().getBoundingClientRect();
      const initialRightRect = rightChat.element().getBoundingClientRect();
      expect(initialLeftRect.width).toBeGreaterThan(400);
      expect(initialRightRect.width).toBeGreaterThan(400);
      expect(initialLeftRect.right).toBeLessThanOrEqual(initialRightRect.left + 2);

      await page.getByRole("button", { name: "enzo-health/bonaparte#19566" }).click();

      const prPanel = page.getByTestId("split-pull-request-panel");
      await expect.element(prPanel).toBeVisible();
      await expect
        .element(page.getByText("refactor(sagas): add saga table guard [19566]"))
        .toBeVisible();

      const afterLeftRect = leftChat.element().getBoundingClientRect();
      const prRect = prPanel.element().getBoundingClientRect();
      expect(Math.abs(afterLeftRect.left - initialLeftRect.left)).toBeLessThanOrEqual(2);
      expect(Math.abs(afterLeftRect.width - initialLeftRect.width)).toBeLessThanOrEqual(2);
      expect(Math.abs(prRect.left - initialRightRect.left)).toBeLessThanOrEqual(2);
      expect(Math.abs(prRect.right - initialRightRect.right)).toBeLessThanOrEqual(2);
      expect(Math.abs(prRect.width - initialRightRect.width)).toBeLessThanOrEqual(2);
      expect(afterLeftRect.right).toBeLessThanOrEqual(prRect.left + 2);

      const rightLeafWrapper = rightChat.element().closest<HTMLElement>("[data-split-leaf-id]")!;
      expect(rightLeafWrapper.getAttribute("aria-hidden")).toBe("true");
      expect(rightLeafWrapper.inert).toBe(true);
      expect(mocks.openExternal).not.toHaveBeenCalled();

      await page.getByRole("button", { name: "enzo-health/bonaparte#19567" }).click();
      await expect
        .element(page.getByText("refactor(sagas): add saga table guard [19567]"))
        .toBeVisible();
      expect(document.querySelectorAll('[data-testid="split-pull-request-panel"]')).toHaveLength(1);

      await page.getByRole("button", { name: "Close panel" }).click();
      await expect
        .poll(() => document.querySelectorAll('[data-testid="split-pull-request-panel"]').length)
        .toBe(0);
      await expect.element(rightChat).toBeVisible();
      await expect.element(rightChat.getByRole("button", { name: "Close chat" })).toBeVisible();
      expect(rightLeafWrapper.getAttribute("aria-hidden")).toBeNull();
      expect(rightLeafWrapper.inert).toBe(false);
      expect(
        (page.getByLabelText("Right chat state probe").element() as HTMLInputElement).value,
      ).toBe("unsaved-right-chat-draft");
    } finally {
      await screen.unmount();
      queryClient.clear();
    }
  });

  it("opens PR on the right side (not middle or browser) when no right panel is open", async () => {
    await page.viewport(1440, 900);
    const queryClient = createQueryClient();
    const screen = await render(
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <div className="h-dvh w-dvw overflow-hidden">
            <SingleChatSurface threadId={PARENT_THREAD} search={{}} projectId={PROJECT_ID} />
          </div>
        </TooltipProvider>
      </QueryClientProvider>,
    );

    try {
      const mainChat = page.getByTestId(`mock-chat-${PARENT_THREAD}`);
      await expect.element(mainChat).toBeVisible();
      expect(useRightDockStore.getState().dockStateByThreadId[PARENT_THREAD]?.open ?? false).toBe(
        false,
      );

      await page.getByRole("button", { name: "enzo-health/bonaparte#19566" }).click();

      await expect
        .element(page.getByText("refactor(sagas): add saga table guard [19566]"))
        .toBeVisible();

      const chatRect = mainChat.element().getBoundingClientRect();
      const dockContent = document.querySelector<HTMLElement>("[data-right-dock-content]")!;
      const dockRect = dockContent.getBoundingClientRect();

      expect(chatRect.width).toBeGreaterThan(380);
      expect(dockRect.width).toBeGreaterThan(380);
      expect(chatRect.right).toBeLessThanOrEqual(dockRect.left + 2);
      expect(Math.abs(dockRect.right - window.innerWidth)).toBeLessThanOrEqual(2);
      expect(mocks.openExternal).not.toHaveBeenCalled();

      await page.getByRole("button", { name: /Close PR #19566/i }).click();
      await expect
        .poll(() => useRightDockStore.getState().dockStateByThreadId[PARENT_THREAD]?.open ?? false)
        .toBe(false);
    } finally {
      await screen.unmount();
      queryClient.clear();
    }
  });

  it("opens PR on the right side for a vertical split without creating a middle column", async () => {
    await page.viewport(1440, 900);
    const splitViewId = useSplitViewStore.getState().createFromDrop({
      sourceThreadId: PARENT_THREAD,
      ownerProjectId: PROJECT_ID,
      droppedThreadId: SUBAGENT_THREAD,
      direction: "vertical",
      side: "second",
    });

    const queryClient = createQueryClient();
    const screen = await render(
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <div className="h-dvh w-dvw overflow-hidden">
            <SplitChatSurface splitViewId={splitViewId} routeThreadId={PARENT_THREAD} />
          </div>
        </TooltipProvider>
      </QueryClientProvider>,
    );

    try {
      await page.getByRole("button", { name: "enzo-health/bonaparte#19566" }).click();
      const prDock = page.getByTestId("split-pull-request-dock");
      await expect.element(prDock).toBeVisible();
      await expect
        .element(page.getByText("refactor(sagas): add saga table guard [19566]"))
        .toBeVisible();

      const splitContainerRect = document
        .querySelector<HTMLElement>('[data-split-container="true"]')!
        .getBoundingClientRect();
      const prRect = prDock.element().getBoundingClientRect();
      expect(splitContainerRect.right).toBeLessThanOrEqual(prRect.left + 2);
      expect(Math.abs(prRect.right - window.innerWidth)).toBeLessThanOrEqual(2);

      await page.getByRole("button", { name: "Close panel" }).click();
      await expect
        .poll(() => document.querySelectorAll('[data-testid="split-pull-request-dock"]').length)
        .toBe(0);
    } finally {
      await screen.unmount();
      queryClient.clear();
    }
  });
});
