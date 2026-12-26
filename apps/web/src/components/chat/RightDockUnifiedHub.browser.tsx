import "~/index.css";

import { ProjectAgentConfig, ProjectId, ThreadId } from "@synara/contracts";
import type { ProjectAgentOverview, ProjectAgentSummary } from "@synara/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

const HUB_PROJECT_ID = ProjectId.makeUnsafe("project-hub-unified");
const COORDINATOR_ID = ThreadId.makeUnsafe("thread-hub-coordinator");
const WORKER_A = ThreadId.makeUnsafe("thread-hub-worker-a");
const WORKER_B = ThreadId.makeUnsafe("thread-hub-worker-b");
const WIDTH_STORAGE_KEY = "test_unified_hub_right_sidebar_width";

const nativeApiHarness = vi.hoisted(() => {
  const api = {
    projectAgent: {
      getOverview: vi.fn(),
      listSummaries: vi.fn(async () => ({ summaries: [] as ProjectAgentSummary[] })),
      listTasks: vi.fn(async () => ({ tasks: [] })),
      listActivity: vi.fn(async () => ({ activity: [], nextCursor: null })),
      listDocuments: vi.fn(async () => ({ documents: [] })),
      listThreadIndex: vi.fn(async () => ({ threads: [] })),
      subscribe: vi.fn(async () => undefined),
      unsubscribe: vi.fn(async () => undefined),
      onEvent: vi.fn(() => () => {}),
      configure: vi.fn(),
      readDocument: vi.fn(async () => ({
        head: {
          projectId: "project-hub-unified",
          logicalPath: "instructions.md",
          revision: 1,
          contentHash: "h",
          diskHash: "h",
          conflictPending: false,
          updatedAt: "2026-09-01T00:00:00.000Z",
        },
        document: { logicalPath: "instructions.md", content: "", revision: 1 },
        history: [],
      })),
      writeDocument: vi.fn(),
      linkProject: vi.fn(),
      unlinkProject: vi.fn(),
    },
    automation: {
      list: vi.fn(async () => ({ definitions: [], runs: [] })),
      onEvent: vi.fn(() => () => {}),
    },
    orchestration: { dispatchCommand: vi.fn(async () => ({ sequence: 1 })) },
    server: { getConfig: vi.fn(async () => ({ cwd: "/srv" })) },
    provider: { listModels: vi.fn(async () => ({ models: [], source: "disabled" })) },
    contextMenu: { show: vi.fn(async () => null) },
    git: {},
    shell: {},
  };
  return { api };
});

vi.mock("~/nativeApi", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/nativeApi")>()),
  readNativeApi: () => nativeApiHarness.api,
  ensureNativeApi: () => nativeApiHarness.api,
}));

vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-router")>()),
  useParams: () => null,
}));
vi.mock("~/hooks/useDiffRouteSearch", () => ({ useDiffRouteSearch: () => ({}) }));

import { useGroupPanelClosedStore } from "~/groupPanelClosedStore";
import { selectHubViewState, useHubViewStateStore } from "~/hubViewStateStore";
import { cn } from "~/lib/utils";
import { selectRightDockState, useRightDockStore } from "~/rightDockStore";
import { resolveActivePane, type RightDockThreadState } from "~/rightDockStore.logic";
import { useStore } from "~/store";
import { makeProject } from "~/storeTestFixtures";
import type { SidebarThreadSummary } from "~/types";
import { ToastProvider, toastManager } from "../ui/toast";
import { SidebarProvider } from "../ui/sidebar";
import { ProjectPanel } from "./project/ProjectPanel";
import { clearProjectAgentCacheForTests } from "./project/useProjectAgent";
import { useProjectAgentSummariesStore } from "./project/useProjectAgentSummaries";
import { HubHeaderActions } from "./HubHeaderActions";
import { RightDock } from "./RightDock";
import {
  resolveActiveSingleChatRightSurface,
  resolveUnifiedRightSidebarState,
} from "./rightSurfaceCoordination.logic";

function makeHubThreadSummary(id: ThreadId, title: string): SidebarThreadSummary {
  return {
    id,
    projectId: HUB_PROJECT_ID,
    title,
    modelSelection: { provider: "codex", model: "gpt-5-codex" },
    runtimeMode: "full-access",
    interactionMode: "default",
    session: null,
    latestTurn: null,
    createdAt: "2026-12-17T04:00:00.000Z",
    updatedAt: "2026-12-17T05:00:00.000Z",
    archivedAt: null,
    branch: null,
    worktreePath: null,
    workingDirectory: null,
    envMode: "local",
    parentThreadId: id === COORDINATOR_ID ? null : COORDINATOR_ID,
    sourceThreadId: null,
    sidechatSourceThreadId: null,
    sidechatContext: null,
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    hasActionableProposedPlan: false,
    latestUserMessageAt: null,
    latestAssistantMessageAt: null,
    lastKnownPr: null,
    pullRequests: [],
    hasSidechats: false,
    goal: null,
  } as unknown as SidebarThreadSummary;
}

function seedHubProjectPanelState() {
  const config = ProjectAgentConfig.makeUnsafe({
    projectId: HUB_PROJECT_ID,
    coordinatorThreadId: COORDINATOR_ID,
    coordinatorName: "SynMate",
    coordinatorModelSelection: { provider: "codex", model: "gpt-5-codex" },
    limits: {
      maxConcurrentWorkers: 4,
      maxNewWorkersPerTurn: 2,
      maxWorkerCreationsPerGoal: 12,
      maxAutomaticContinuationsPerGoal: 2,
      maxRepairRoundsPerTask: 2,
    },
    captureEnabled: true,
    enabled: true,
    automationId: null,
    revision: 1,
    createdAt: "2026-09-01T00:00:00.000Z",
    updatedAt: "2026-09-01T00:00:00.000Z",
    disabledAt: null,
  });
  const overview: ProjectAgentOverview = {
    projectId: HUB_PROJECT_ID,
    configured: true,
    config,
    goal: null,
    digest: null,
    linkedProjectIds: [],
    blockers: [],
    recentOutcomes: [],
    coordinatorStatus: "idle",
  } as ProjectAgentOverview;
  nativeApiHarness.api.projectAgent.getOverview.mockResolvedValue(overview);
  useProjectAgentSummariesStore.setState({
    summariesByProjectId: new Map([
      [
        HUB_PROJECT_ID,
        {
          projectId: HUB_PROJECT_ID,
          configured: true,
          coordinatorName: "SynMate",
          coordinatorThreadId: COORDINATOR_ID,
          coordinatorIcon: null,
          coordinatorColor: null,
          coordinatorStatus: "idle",
          revision: 1,
          pausedAt: null,
          archivedAt: null,
          memberThreadIds: [WORKER_A, WORKER_B],
          needsYouThreadIds: [],
          linkedProjectIds: [],
          hasGoal: false,
        } as ProjectAgentSummary,
      ],
    ]),
    loaded: true,
    membersLoaded: true,
  });
  useStore.setState({
    projects: [makeProject({ id: HUB_PROJECT_ID, kind: "group", name: "SynMate", cwd: "/tmp" })],
    sidebarThreadSummaryById: {
      [COORDINATOR_ID]: makeHubThreadSummary(COORDINATOR_ID, "SynMate"),
      [WORKER_A]: makeHubThreadSummary(WORKER_A, "Audit unified sidebar layout"),
      [WORKER_B]: makeHubThreadSummary(WORKER_B, "Verify pinned Threads tab"),
    },
    threadIds: [COORDINATOR_ID, WORKER_A, WORKER_B],
    threadsHydrated: true,
  });
}

function UnifiedHubProjectPanelHarness({
  shellWidth,
  onOpenThread = () => {},
}: {
  readonly shellWidth: number;
  readonly onOpenThread?: (id: ThreadId) => void;
}) {
  const waiting = useStore(
    (state) => state.sidebarThreadSummaryById[WORKER_B]?.hasPendingApprovals,
  );
  const dockState = useRightDockStore(selectRightDockState(COORDINATOR_ID));
  const openPane = useRightDockStore((store) => store.openPane);
  const closePane = useRightDockStore((store) => store.closePane);
  const setActivePane = useRightDockStore((store) => store.setActivePane);
  const setDockOpen = useRightDockStore((store) => store.setDockOpen);
  const hubPanelClosed = useGroupPanelClosedStore((state) =>
    state.closedProjectIds.includes(HUB_PROJECT_ID),
  );
  const setGroupPanelClosed = useGroupPanelClosedStore((state) => state.setGroupPanelClosed);
  const hubViewState = useHubViewStateStore(selectHubViewState(HUB_PROJECT_ID));
  const setHubActiveTab = useHubViewStateStore((state) => state.setActiveTab);

  const activePane = resolveActivePane(dockState);
  const activeRightSurface = resolveActiveSingleChatRightSurface({
    rightDockOpen: dockState.open,
    hasHubCoordinator: true,
    activeHubWorkerThreadId: null,
    hubPanelClosed,
  });
  const unified = resolveUnifiedRightSidebarState({
    hasHubCoordinator: true,
    activeRightSurface,
    hubActiveTab: hubViewState.activeTab,
    activeHubWorkerThreadId: null,
    activeDockPane: activePane,
  });
  const effectiveDockState: RightDockThreadState = {
    open: unified.open,
    panes: dockState.panes,
    activePaneId: unified.showDockPane ? dockState.activePaneId : null,
  };

  return (
    <div
      data-sidebar-layout="rail"
      data-sidebar-side="left"
      data-testid="hub-project-shell"
      style={{ display: "flex", width: shellWidth, height: 640, position: "relative" }}
    >
      <main data-testid="coordinator-chat" style={{ flex: 1, minWidth: 0 }}>
        Coordinator chat
      </main>
      <RightDock
        state={effectiveDockState}
        minWidth={360}
        defaultWidth="460px"
        shouldAcceptWidth={() => true}
        addMenuKinds={["diff", "terminal", "browser"]}
        paneLabelOverrides={{
          "pr-42": "PR #42 Native Review Panel",
          "artifact-1": "Architecture Design Document",
          "canvas-1": "Unified Sidebar Wireframes",
        }}
        onSelectPane={(paneId) => setActivePane(COORDINATOR_ID, paneId)}
        onClosePane={(paneId) => {
          if (hubPanelClosed) setGroupPanelClosed(HUB_PROJECT_ID, false);
          closePane(COORDINATOR_ID, paneId);
        }}
        onCollapse={() => {
          setGroupPanelClosed(HUB_PROJECT_ID, true);
          if (dockState.open) setDockOpen(COORDINATOR_ID, false);
        }}
        onOpenChange={(open) => {
          setGroupPanelClosed(HUB_PROJECT_ID, !open);
          if (!open && dockState.open) setDockOpen(COORDINATOR_ID, false);
        }}
        onAddPane={(kind) => openPane(COORDINATOR_ID, { kind })}
        hub={{
          ariaLabel: "SynMate",
          activePinnedTabKey: unified.activeHubTabKey,
          threadCount: 2,
          waitingCount: waiting ? 1 : 0,
          onSelectThreads: () => {
            setGroupPanelClosed(HUB_PROJECT_ID, false);
            setHubActiveTab(HUB_PROJECT_ID, "activity");
            if (dockState.open) setDockOpen(COORDINATOR_ID, false);
          },
          onSelectContext: () => {
            setGroupPanelClosed(HUB_PROJECT_ID, false);
            setHubActiveTab(HUB_PROJECT_ID, "context");
            if (dockState.open) setDockOpen(COORDINATOR_ID, false);
          },
          renderContent: ({ isVisible }) => (
            <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
              <div
                aria-hidden={!isVisible || undefined}
                inert={!isVisible}
                className={cn(
                  "absolute inset-0 flex min-h-0 flex-1 flex-col overflow-hidden",
                  !isVisible
                    ? "pointer-events-none invisible -z-10 [contain:strict] [content-visibility:hidden]"
                    : "z-0 [content-visibility:visible]",
                )}
              >
                <ProjectPanel
                  open={unified.open}
                  variant="pane"
                  hideHeader
                  projectId={HUB_PROJECT_ID}
                  projectName="SynMate"
                  workspacePath="/tmp"
                  defaultModelSelection={null}
                  activeThreadId={null}
                  isCoordinatorThreadActive
                  onOpenCoordinator={() => {}}
                  onOpenThread={onOpenThread}
                  onOpenThreadSplit={() => {}}
                  onOpenAutomation={() => {}}
                  onClose={() => setGroupPanelClosed(HUB_PROJECT_ID, true)}
                />
              </div>
            </div>
          ),
        }}
        renderPane={(pane) => <div data-testid={`tool-pane-${pane.id}`}>Tool pane {pane.id}</div>}
      />
    </div>
  );
}

function renderWithProviders(content: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false } } });
  return render(
    <QueryClientProvider client={client}>
      <SidebarProvider>{content}</SidebarProvider>
    </QueryClientProvider>,
  );
}

function UnifiedHubRightSidebarHarness({
  shellWidth,
  onCreateThread,
  onJumpToNextWaiting,
}: {
  readonly shellWidth: number | string;
  readonly onCreateThread?: () => void;
  readonly onJumpToNextWaiting?: () => void;
}) {
  const dockState = useRightDockStore(selectRightDockState(COORDINATOR_ID));
  const openPane = useRightDockStore((store) => store.openPane);
  const closePane = useRightDockStore((store) => store.closePane);
  const movePane = useRightDockStore((store) => store.movePane);
  const setActivePane = useRightDockStore((store) => store.setActivePane);
  const setDockOpen = useRightDockStore((store) => store.setDockOpen);
  const hubPanelClosed = useGroupPanelClosedStore((state) =>
    state.closedProjectIds.includes(HUB_PROJECT_ID),
  );
  const setGroupPanelClosed = useGroupPanelClosedStore((state) => state.setGroupPanelClosed);
  const hubViewState = useHubViewStateStore(selectHubViewState(HUB_PROJECT_ID));
  const setHubActiveTab = useHubViewStateStore((state) => state.setActiveTab);
  const setHubOpenWorker = useHubViewStateStore((state) => state.setOpenWorkerThreadId);
  const setHubRightPaneZoomed = useHubViewStateStore((state) => state.setRightPaneZoomed);
  const [workerDraft, setWorkerDraft] = useState("Keep worker note");

  const activePane = resolveActivePane(dockState);
  const activeHubWorkerThreadId = hubViewState.openWorkerThreadId;
  const activeRightSurface = resolveActiveSingleChatRightSurface({
    rightDockOpen: dockState.open,
    hasHubCoordinator: true,
    activeHubWorkerThreadId,
    hubPanelClosed,
  });
  const unified = resolveUnifiedRightSidebarState({
    hasHubCoordinator: true,
    activeRightSurface,
    hubActiveTab: hubViewState.activeTab,
    activeHubWorkerThreadId,
    activeDockPane: activePane,
  });

  const effectiveDockState: RightDockThreadState = {
    open: unified.open,
    panes: dockState.panes,
    activePaneId: unified.showDockPane ? dockState.activePaneId : null,
  };

  const handleToggleSidebar = (open: boolean) => {
    setGroupPanelClosed(HUB_PROJECT_ID, !open);
    if (!open) {
      setHubRightPaneZoomed(HUB_PROJECT_ID, false);
      if (dockState.open) setDockOpen(COORDINATOR_ID, false);
    }
  };

  const handleSelectThreads = () => {
    if (unified.activeView === "hub-worker") {
      setHubOpenWorker(HUB_PROJECT_ID, null);
      setHubActiveTab(HUB_PROJECT_ID, "activity");
      return;
    }
    setGroupPanelClosed(HUB_PROJECT_ID, false);
    setHubActiveTab(HUB_PROJECT_ID, "activity");
    if (dockState.open) setDockOpen(COORDINATOR_ID, false);
  };

  const handleSelectContext = () => {
    setGroupPanelClosed(HUB_PROJECT_ID, false);
    setHubActiveTab(HUB_PROJECT_ID, "context");
    if (dockState.open) setDockOpen(COORDINATOR_ID, false);
  };

  const handleClosePane = (paneId: string) => {
    if (hubPanelClosed) setGroupPanelClosed(HUB_PROJECT_ID, false);
    closePane(COORDINATOR_ID, paneId);
  };

  return (
    <div className="flex w-full">
      {typeof shellWidth === "number" ? (
        <div className="relative z-50 flex w-40 shrink-0 flex-col gap-1 p-2">
          <button
            type="button"
            onClick={() =>
              openPane(COORDINATOR_ID, {
                paneId: "pr-42",
                kind: "pullRequest",
                pullRequestRepository: "Tbsheff/synara",
                pullRequestNumber: 42,
              })
            }
          >
            Open PR 42
          </button>
          <button
            type="button"
            onClick={() =>
              openPane(COORDINATOR_ID, {
                paneId: "artifact-1",
                kind: "artifact",
                artifactId: "a".repeat(32),
              })
            }
          >
            Open Artifact
          </button>
          <HubHeaderActions
            environment={{ open: false, onOpenChange: vi.fn() }}
            library={{ open: false, onOpenChange: vi.fn() }}
            project={{ open: unified.showHubLayer, onOpenChange: handleToggleSidebar }}
            rightDockOpen={unified.open}
            onToggleRightDock={() => handleToggleSidebar(!unified.open)}
          />
        </div>
      ) : null}
      <div
        data-testid="hub-chat-shell"
        style={{ display: "flex", width: shellWidth, height: 600, position: "relative" }}
      >
        <main data-testid="coordinator-chat" style={{ flex: 1, minWidth: 0 }}>
          Coordinator chat
        </main>
        <RightDock
          state={effectiveDockState}
          maximized={hubViewState.rightPaneZoomed}
          onMaximizedChange={(next) => setHubRightPaneZoomed(HUB_PROJECT_ID, next)}
          minWidth={360}
          defaultWidth="480px"
          widthStorageKey={WIDTH_STORAGE_KEY}
          shouldAcceptWidth={() => true}
          addMenuKinds={["diff", "terminal", "browser"]}
          paneLabelOverrides={{ "pr-42": "PR #42", "artifact-1": "Spec" }}
          onSelectPane={(paneId) => setActivePane(COORDINATOR_ID, paneId)}
          onClosePane={handleClosePane}
          onMovePane={(paneId, overPaneId) => movePane(COORDINATOR_ID, paneId, overPaneId)}
          onCollapse={() => handleToggleSidebar(false)}
          onOpenChange={handleToggleSidebar}
          onAddPane={(kind) => openPane(COORDINATOR_ID, { kind })}
          hub={{
            ariaLabel: "Release Hub",
            activePinnedTabKey: unified.activeHubTabKey,
            threadCount: 3,
            waitingCount: 1,
            onSelectThreads: handleSelectThreads,
            onSelectContext: handleSelectContext,
            onJumpToNextWaiting,
            onCreateThread,
            renderContent: ({ isVisible }) => (
              <div data-testid="hub-content-root" data-visible={String(isVisible)}>
                {activeHubWorkerThreadId && hubViewState.activeTab !== "context" ? (
                  <div data-testid="inline-worker-view">
                    <p>Inline worker {activeHubWorkerThreadId}</p>
                    <input
                      aria-label="Worker draft"
                      value={workerDraft}
                      onChange={(event) => setWorkerDraft(event.target.value)}
                    />
                  </div>
                ) : hubViewState.activeTab === "context" ? (
                  <div data-testid="hub-context-view">Hub context documents</div>
                ) : (
                  <div data-testid="hub-threads-view">
                    <button
                      type="button"
                      onClick={() => {
                        setHubActiveTab(HUB_PROJECT_ID, "activity");
                        setHubOpenWorker(HUB_PROJECT_ID, WORKER_A);
                      }}
                    >
                      Open Worker A
                    </button>
                  </div>
                )}
              </div>
            ),
          }}
          renderPane={(pane) => (
            <div data-testid={`tool-pane-${pane.id}`}>
              Tool pane {pane.id}
              <button type="button" onClick={() => handleClosePane(pane.id)}>
                Close inside {pane.id}
              </button>
            </div>
          )}
        />
      </div>
    </div>
  );
}

describe("RightDock unified Hub sidebar", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearProjectAgentCacheForTests();
    window.localStorage.clear();
    useRightDockStore.setState(useRightDockStore.getInitialState(), true);
    useHubViewStateStore.setState(useHubViewStateStore.getInitialState(), true);
    useGroupPanelClosedStore.setState(useGroupPanelClosedStore.getInitialState(), true);
    useProjectAgentSummariesStore.setState(useProjectAgentSummariesStore.getInitialState(), true);
    useStore.setState(useStore.getInitialState(), true);
  });

  afterEach(() => {
    clearProjectAgentCacheForTests();
    useRightDockStore.setState(useRightDockStore.getInitialState(), true);
    useHubViewStateStore.setState(useHubViewStateStore.getInitialState(), true);
    useGroupPanelClosedStore.setState(useGroupPanelClosedStore.getInitialState(), true);
    useProjectAgentSummariesStore.setState(useProjectAgentSummariesStore.getInitialState(), true);
    useStore.setState(useStore.getInitialState(), true);
    window.localStorage.clear();
  });

  it("unifies Threads, Context, Worker, and tool tabs in one sidebar and preserves worker state across tool open/close", async () => {
    await page.viewport(1280, 800);
    const onCreateThread = vi.fn();
    const onJumpToNextWaiting = vi.fn();
    const screen = await renderWithProviders(
      <UnifiedHubRightSidebarHarness
        shellWidth={1120}
        onCreateThread={onCreateThread}
        onJumpToNextWaiting={onJumpToNextWaiting}
      />,
    );

    try {
      expect(document.querySelectorAll("[data-right-dock-content]")).toHaveLength(1);
      expect(document.querySelectorAll("[data-hub-worker-pane]")).toHaveLength(0);

      const threadsTab = page.getByTestId("hub-panel-tab-threads");
      const contextTab = page.getByTestId("hub-panel-tab-context");
      await expect.element(threadsTab).toHaveAttribute("aria-selected", "true");
      await expect.element(threadsTab).toHaveTextContent("3");
      await expect.element(page.getByTestId("hub-threads-waiting-badge")).not.toBeInTheDocument();
      await expect.element(contextTab).toHaveAttribute("aria-selected", "false");

      await contextTab.click();
      await expect.element(page.getByTestId("hub-threads-waiting-badge")).toHaveTextContent("1");
      await page.getByTestId("hub-threads-waiting-badge").click();
      expect(onJumpToNextWaiting).toHaveBeenCalledTimes(1);
      await threadsTab.click();

      await page.getByRole("button", { name: "Open Worker A", exact: true }).click();
      await expect.element(page.getByTestId("inline-worker-view")).toBeVisible();
      await page.getByRole("textbox", { name: "Worker draft" }).fill("Preserved across PR");

      await page.getByRole("button", { name: "Open PR 42", exact: true }).click();
      expect(document.querySelectorAll("[data-right-dock-content]")).toHaveLength(1);
      await expect.element(page.getByTestId("tool-pane-pr-42")).toBeVisible();
      await expect
        .element(page.getByRole("tab", { name: "PR #42" }))
        .toHaveAttribute("aria-selected", "true");
      await expect.element(threadsTab).toHaveAttribute("aria-selected", "false");

      await page.getByRole("button", { name: "Open Artifact", exact: true }).click();
      await expect.element(page.getByTestId("tool-pane-artifact-1")).toBeVisible();
      await expect
        .element(page.getByRole("tab", { name: "Spec" }))
        .toHaveAttribute("aria-selected", "true");

      await threadsTab.click();
      await expect.element(page.getByTestId("inline-worker-view")).toBeVisible();
      await expect
        .element(page.getByRole("textbox", { name: "Worker draft" }))
        .toHaveValue("Preserved across PR");
      await expect.element(page.getByRole("tab", { name: "PR #42" })).toBeVisible();
      await expect.element(page.getByRole("tab", { name: "Spec" })).toBeVisible();

      await contextTab.click();
      await expect.element(page.getByTestId("hub-context-view")).toBeVisible();
      await expect.element(contextTab).toHaveAttribute("aria-selected", "true");

      await page.getByRole("tab", { name: "Spec" }).click();
      await expect.element(page.getByTestId("tool-pane-artifact-1")).toBeVisible();

      await page.getByRole("button", { name: "Close Spec", exact: true }).click();
      await expect.element(page.getByTestId("tool-pane-pr-42")).toBeVisible();

      await threadsTab.click();
      await page.getByRole("tab", { name: "PR #42" }).click();
      await page.getByRole("button", { name: "Close PR #42", exact: true }).click();
      await expect.element(page.getByTestId("inline-worker-view")).toBeVisible();
      await expect
        .element(page.getByRole("textbox", { name: "Worker draft" }))
        .toHaveValue("Preserved across PR");
      await expect.element(threadsTab).toHaveAttribute("aria-selected", "true");

      await threadsTab.click();
      await expect.element(page.getByTestId("hub-threads-view")).toBeVisible();

      await page.getByRole("button", { name: "Add panel", exact: true }).click();
      await page.getByTestId("hub-right-dock-new-thread").click();
      expect(onCreateThread).toHaveBeenCalledTimes(1);
    } finally {
      await screen.unmount();
    }
  });

  it("groups the three panel actions under Activity and keeps the sidebar direct", async () => {
    await page.viewport(640, 400);
    const environment = vi.fn();
    const project = vi.fn();
    const library = vi.fn();
    const toggle = vi.fn();
    const screen = await renderWithProviders(
      <div className="flex gap-1 p-6" data-testid="hub-actions">
        <HubHeaderActions
          environment={{ open: true, onOpenChange: environment }}
          project={{ open: false, onOpenChange: project, attention: true, attentionCount: 1 }}
          library={{ open: false, onOpenChange: library }}
          rightDockOpen={false}
          onToggleRightDock={toggle}
        />
      </div>,
    );
    try {
      expect(page.getByTestId("hub-actions").element().querySelectorAll("button")).toHaveLength(2);
      const activity = page.getByRole("button", {
        name: /Activity, Open Hub activity, 1 thread needs you/,
      });
      await expect.element(activity).toHaveTextContent("1");
      await activity.click();
      await expect.element(page.getByRole("menuitemcheckbox", { name: /Inbox/ })).toBeVisible();
      await expect
        .element(page.getByTestId("hub-header-menu-attention-count"))
        .toHaveTextContent("1");
      await userEvent.keyboard("{Escape}");
      await expect.element(activity).toHaveFocus();
      await expect.element(page.getByRole("menu")).not.toBeInTheDocument();
      for (const [name, action, next] of [
        [/Inbox, Toggle environment panel/, environment, false],
        [/Controls, Toggle hub panel/, project, true],
        [/Collection, Toggle library panel/, library, true],
      ] as const) {
        await activity.click();
        await page.getByRole("menuitemcheckbox", { name }).click();
        expect(action.mock.calls.map(([open]) => open)).toEqual([next]);
        await expect.element(page.getByRole("menu")).not.toBeInTheDocument();
      }
      const closedPane = page.getByRole("button", {
        name: "Toggle right sidebar, needs attention",
      });
      await expect.element(closedPane).toBeVisible();
      await closedPane.click();
      expect(toggle).toHaveBeenCalledOnce();
    } finally {
      await screen.unmount();
    }
  });

  it.each([false, true])(
    "hides a focused worker on the first click and restores it (maximized %s)",
    async (maximized) => {
      await page.viewport(1440, 800);
      const screen = await renderWithProviders(<UnifiedHubRightSidebarHarness shellWidth={1000} />);
      try {
        await page.getByRole("button", { name: "Open Worker A" }).click();
        if (maximized) {
          await page.getByRole("button", { name: "Maximize panel" }).click();
          await expect.element(page.getByRole("button", { name: "Restore panel" })).toBeVisible();
        }
        const draft = page.getByRole("textbox", { name: "Worker draft" });
        await draft.fill("Keep this draft");
        await expect.element(draft).toHaveFocus();
        const coordinatorWidth = () =>
          Math.round(page.getByTestId("coordinator-chat").element().getBoundingClientRect().width);
        const dockWidth = () =>
          Math.round(
            screen.container
              .querySelector<HTMLElement>("[data-slot='sidebar-container']")!
              .getBoundingClientRect().width,
          );
        await expect.poll(dockWidth).toBe(maximized ? 1000 : 500);
        await page.getByRole("button", { name: "Collapse panel" }).click();
        await expect
          .poll(() =>
            screen.container.querySelector("[data-slot='sidebar']")?.getAttribute("data-state"),
          )
          .toBe("collapsed");
        await expect.poll(coordinatorWidth).toBe(1000);
        await page.getByRole("button", { name: "Toggle right sidebar" }).click();
        await expect.element(page.getByTestId("inline-worker-view")).toHaveTextContent(WORKER_A);
        await expect.element(draft).toHaveValue("Keep this draft");
        await expect.poll(coordinatorWidth).toBe(500);
        await expect.poll(dockWidth).toBe(500);
        await expect.element(draft).toBeVisible();
      } finally {
        await screen.unmount();
      }
    },
  );

  it("resizes one width, stays maximized when closing the last tool tab, and collapses cleanly", async () => {
    await page.viewport(1280, 800);
    const screen = await renderWithProviders(<UnifiedHubRightSidebarHarness shellWidth={1000} />);
    const measure = () =>
      Math.round(
        screen.container
          .querySelector<HTMLElement>("[data-slot='sidebar-container']")!
          .getBoundingClientRect().width,
      );

    try {
      await expect.poll(measure).toBe(500);
      const rail = page.getByRole("button", { name: "Resize Sidebar" });
      await rail.dropTo(rail, {
        sourcePosition: { x: 4, y: 300 },
        targetPosition: { x: -76, y: 300 },
        force: true,
      });
      await expect.poll(measure).toBe(580);

      await page.getByRole("button", { name: "Open PR 42", exact: true }).click();
      await expect.poll(measure).toBe(580);

      await page.getByRole("button", { name: "Maximize panel", exact: true }).click();
      await expect.poll(measure).toBe(1000);

      await page.getByRole("button", { name: "Close PR #42", exact: true }).click();
      await expect.element(page.getByTestId("hub-threads-view")).toBeVisible();
      await expect.poll(measure).toBe(1000);

      await page.getByRole("button", { name: "Collapse panel", exact: true }).click();
      await expect
        .poll(() => document.querySelector("[data-slot='sidebar']")?.getAttribute("data-state"))
        .toBe("collapsed");

      await page.getByRole("button", { name: "Toggle right sidebar", exact: true }).click();
      await expect.poll(measure).toBe(580);
    } finally {
      await screen.unmount();
    }
  });

  it("switches to a single overlay sheet on narrow and mobile viewports without crushing main chat", async () => {
    await page.viewport(820, 800);
    const screen = await renderWithProviders(<UnifiedHubRightSidebarHarness shellWidth="100vw" />);

    try {
      await expect
        .poll(() => document.querySelectorAll('[data-mobile="true"][data-slot="sidebar"]').length)
        .toBe(1);
      const chatWidth = document
        .querySelector<HTMLElement>('[data-testid="coordinator-chat"]')!
        .getBoundingClientRect().width;
      expect(chatWidth).toBeGreaterThanOrEqual(800);

      await page.viewport(640, 800);
      await expect
        .poll(() => document.querySelectorAll('[data-mobile="true"][data-slot="sidebar"]').length)
        .toBe(1);
      expect(document.querySelectorAll("[data-hub-worker-pane]")).toHaveLength(0);
    } finally {
      await screen.unmount();
    }
  });

  it.each([
    [320, 568],
    [390, 844],
    [820, 800],
    [1280, 800],
  ])("keeps Overview usable during completion at %ipx", async (width, height) => {
    await page.viewport(width, height);
    seedHubProjectPanelState();
    const onOpen = vi.fn();
    const onOpenThread = vi.fn();
    const screen = await renderWithProviders(
      <ToastProvider>
        <UnifiedHubProjectPanelHarness shellWidth={width} onOpenThread={onOpenThread} />
      </ToastProvider>,
    );
    try {
      const search = page.getByTestId("hub-threads-search");
      await search.fill("Audit");
      const result = page.getByRole("button", {
        name: "Audit unified sidebar layout",
        exact: true,
      });
      await expect.element(result).toBeVisible();
      const footer = page.getByTestId("hub-panel-scheduled-row").element();
      const footerTop = footer.getBoundingClientRect().top;
      const top = search.element().getBoundingClientRect().top;
      toastManager.add({
        type: "success",
        title: "Review evidence",
        description: "Finished working.",
        timeout: 0,
        actionProps: { children: "Open", onClick: onOpen },
        data: {
          threadId: WORKER_B,
          allowCrossThreadVisibility: true,
          compactContextual: true,
          taskCompletion: true,
          dismissAfterVisibleMs: 8000,
        },
      });
      await expect.element(page.getByText("Finished working.")).toBeVisible();
      const toast = document.querySelector<HTMLElement>('[data-slot="toast-root"]')!;
      await expect.poll(() => toast.hasAttribute("data-starting-style")).toBe(false);
      await Promise.allSettled(toast.getAnimations().map((animation) => animation.finished));
      const rect = toast.getBoundingClientRect();
      expect(search.element()).toHaveFocus();
      expect(search.element().getBoundingClientRect().top).toBeCloseTo(top);
      if (width !== 1280) {
        expect(footer.getBoundingClientRect().top).toBeCloseTo(footerTop);
        expect(rect.top).toBeGreaterThanOrEqual(
          footer.closest('[role="tabpanel"]')!.getBoundingClientRect().bottom,
        );
        expect(rect.top).toBeGreaterThan(result.element().getBoundingClientRect().bottom);
        expect(rect.bottom).toBeLessThan(height);
        expect(rect.left).toBeGreaterThan(0);
        expect(rect.right).toBeLessThan(width);
      } else expect(rect.top).toBe(52);
      await search.click();
      await result.click();
      expect(onOpenThread).toHaveBeenCalledWith(WORKER_A);
      await page.getByRole("button", { name: "Open", exact: true }).click();
      expect(onOpen).toHaveBeenCalledOnce();
      await userEvent.keyboard("{Tab}");
      await expect.element(page.getByRole("button", { name: "Dismiss toast" })).toHaveFocus();
      await userEvent.keyboard("{Enter}");
      await expect.element(page.getByText("Finished working.")).not.toBeInTheDocument();
      expect(footer.getBoundingClientRect().top).toBeCloseTo(footerTop);
    } finally {
      await screen.unmount();
    }
  });
  it.each([1280, 390])(
    "opens a waiting child from Overview and retains search at %ipx",
    async (width) => {
      await page.viewport(width, 800);
      seedHubProjectPanelState();
      const child = {
        ...makeHubThreadSummary(WORKER_B, "Check keyboard navigation"),
        parentThreadId: WORKER_A,
        hasPendingApprovals: true,
      };
      useStore.setState((state) => ({
        sidebarThreadSummaryById: { ...state.sidebarThreadSummaryById, [WORKER_B]: child },
      }));
      const onOpenThread = vi.fn();
      const screen = await renderWithProviders(
        <UnifiedHubProjectPanelHarness shellWidth={width} onOpenThread={onOpenThread} />,
      );
      try {
        const overview = page.getByRole("tab", { name: /Threads/ });
        await expect.element(overview).toBeVisible();
        const worker = page.getByRole("button", { name: /^Check keyboard navigation/ });
        await expect.element(worker).toBeVisible();
        expect(
          worker
            .element()
            .closest('[data-thread-depth="1"]')
            ?.closest("[data-hub-thread-bucket]")
            ?.getAttribute("data-hub-thread-bucket"),
        ).toBe("waiting");
        const search = page.getByTestId("hub-threads-search");
        expect(getComputedStyle(search.element()).fontFamily).toBe(
          getComputedStyle(overview.element()).fontFamily,
        );
        await worker.click();
        expect(onOpenThread).toHaveBeenCalledExactlyOnceWith(WORKER_B);
        await search.fill("keyboard");
        await overview.click();
        await userEvent.keyboard("{ArrowRight}");
        await expect
          .element(page.getByRole("tab", { name: "Context" }))
          .toHaveAttribute("aria-selected", "true");
        await userEvent.keyboard("{ArrowLeft}");
        await expect.element(search).toHaveValue("keyboard");
        expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
      } finally {
        await screen.unmount();
      }
    },
  );

  it("renders the unified right sidebar open with ProjectPanel thread rows when 0 dock panes are open", async () => {
    await page.viewport(1280, 800);
    seedHubProjectPanelState();
    const screen = await renderWithProviders(<UnifiedHubProjectPanelHarness shellWidth={1040} />);

    try {
      const threadsTab = page.getByTestId("hub-panel-tab-threads");
      await expect.element(threadsTab).toBeVisible();
      await expect.element(threadsTab).toHaveAttribute("aria-selected", "true");

      const firstRow = page.getByRole("button", {
        name: "Audit unified sidebar layout",
        exact: true,
      });
      const secondRow = page.getByRole("button", {
        name: "Verify pinned Threads tab",
        exact: true,
      });
      await expect.element(firstRow).toBeVisible();
      await expect.element(secondRow).toBeVisible();

      const sidebarContainer = document.querySelector<HTMLElement>(
        '[data-slot="sidebar"][data-side="right"] [data-slot="sidebar-container"]',
      )!;
      const firstRowRect = document
        .querySelector<HTMLElement>('button[title="Audit unified sidebar layout"]')!
        .getBoundingClientRect();
      expect(sidebarContainer.getBoundingClientRect().width).toBeGreaterThanOrEqual(360);
      expect(sidebarContainer.getBoundingClientRect().height).toBeGreaterThan(200);
      expect(firstRowRect.width).toBeGreaterThan(0);
      expect(firstRowRect.height).toBeGreaterThan(0);
    } finally {
      await screen.unmount();
    }
  });

  it("keeps pinned Threads tab visible across overflowing Canvas, Artifact, and PR tabs and switches cleanly to the thread list", async () => {
    await page.viewport(1280, 800);
    seedHubProjectPanelState();
    useRightDockStore.getState().openPane(COORDINATOR_ID, {
      paneId: "pr-42",
      kind: "pullRequest",
      pullRequestRepository: "Tbsheff/synara",
      pullRequestNumber: 42,
    });
    useRightDockStore.getState().openPane(COORDINATOR_ID, {
      paneId: "artifact-1",
      kind: "artifact",
      artifactId: "a".repeat(32),
    });
    useRightDockStore.getState().openPane(COORDINATOR_ID, {
      paneId: "canvas-1",
      kind: "canvas",
      canvasWorkId: "canvas-work-1",
    });

    const screen = await renderWithProviders(<UnifiedHubProjectPanelHarness shellWidth={920} />);

    try {
      await expect.element(page.getByTestId("tool-pane-canvas-1")).toBeVisible();

      const nav = document.querySelector<HTMLElement>('nav[aria-label="Open panels"]')!;
      const threadsTabEl = document.querySelector<HTMLElement>(
        '[data-testid="hub-panel-tab-threads"]',
      )!;
      const contextTabEl = document.querySelector<HTMLElement>(
        '[data-testid="hub-panel-tab-context"]',
      )!;

      const strip = document.querySelector<HTMLElement>(".unified-right-dock-tabs")!;
      await expect.poll(() => strip.scrollWidth > strip.clientWidth).toBe(true);

      await expect
        .poll(() => {
          const navRect = nav.getBoundingClientRect();
          const threadsRect = threadsTabEl.getBoundingClientRect();
          const contextRect = contextTabEl.getBoundingClientRect();
          return (
            threadsRect.width > 0 &&
            threadsRect.left >= navRect.left - 1 &&
            threadsRect.right <= navRect.right + 1 &&
            contextRect.width > 0 &&
            contextRect.left >= navRect.left - 1 &&
            contextRect.right <= navRect.right + 1
          );
        })
        .toBe(true);

      const hiddenThreadRow = document.querySelector<HTMLElement>(
        'button[title="Audit unified sidebar layout"]',
      );
      if (hiddenThreadRow) {
        await expect.poll(() => window.getComputedStyle(hiddenThreadRow).visibility).toBe("hidden");
      }

      await page.getByTestId("hub-panel-tab-threads").click();
      await expect
        .element(page.getByTestId("hub-panel-tab-threads"))
        .toHaveAttribute("aria-selected", "true");
      const visibleRow = page.getByRole("button", {
        name: "Audit unified sidebar layout",
        exact: true,
      });
      await expect.element(visibleRow).toBeVisible();
      const rowRect = document
        .querySelector<HTMLElement>('button[title="Audit unified sidebar layout"]')!
        .getBoundingClientRect();
      expect(rowRect.width).toBeGreaterThan(0);
      expect(rowRect.height).toBeGreaterThan(0);

      const overflowTrigger = page.getByTestId("hub-dock-overflow-tabs-trigger");
      await expect.element(overflowTrigger).toBeVisible();
      await expect.element(overflowTrigger).toHaveTextContent(/^\+?\d+$/);
      await overflowTrigger.click();
      const closeHiddenPr = page
        .getByRole("menu")
        .getByRole("button", { name: "Close PR #42 Native Review Panel", exact: true });
      await expect.element(closeHiddenPr).toBeVisible();
      await closeHiddenPr.click();
      expect(
        selectRightDockState(COORDINATOR_ID)(useRightDockStore.getState()).panes.some(
          (pane) => pane.id === "pr-42",
        ),
      ).toBe(false);
    } finally {
      await screen.unmount();
    }
  });

  it("navigates across pinned and tool tabs with ArrowRight, ArrowLeft, Home, End, and roving tabIndex", async () => {
    await page.viewport(1280, 800);
    const screen = await renderWithProviders(<UnifiedHubRightSidebarHarness shellWidth={1120} />);
    try {
      await page.getByRole("button", { name: "Open PR 42", exact: true }).click();
      await page.getByRole("button", { name: "Open Artifact", exact: true }).click();

      const threadsTab = page.getByTestId("hub-panel-tab-threads");
      const contextTab = page.getByTestId("hub-panel-tab-context");
      const prTab = page.getByRole("tab", { name: "PR #42" });
      const specTab = page.getByRole("tab", { name: "Spec" });

      await expect.element(specTab).toHaveAttribute("aria-selected", "true");
      await expect.element(specTab).toHaveAttribute("tabindex", "0");
      await expect.element(threadsTab).toHaveAttribute("tabindex", "-1");
      await expect.element(contextTab).toHaveAttribute("tabindex", "-1");
      await expect.element(prTab).toHaveAttribute("tabindex", "-1");

      await specTab.click();
      await userEvent.keyboard("{Home}");
      await expect.element(threadsTab).toHaveAttribute("aria-selected", "true");
      await expect.element(threadsTab).toHaveFocus();
      await expect.element(threadsTab).toHaveAttribute("tabindex", "0");
      await expect.element(specTab).toHaveAttribute("tabindex", "-1");

      await userEvent.keyboard("{ArrowRight}");
      await expect.element(contextTab).toHaveAttribute("aria-selected", "true");
      await expect.element(contextTab).toHaveFocus();

      await userEvent.keyboard("{ArrowRight}");
      await expect.element(prTab).toHaveAttribute("aria-selected", "true");
      await expect.element(prTab).toHaveFocus();

      await userEvent.keyboard("{End}");
      await expect.element(specTab).toHaveAttribute("aria-selected", "true");
      await expect.element(specTab).toHaveFocus();

      await userEvent.keyboard("{ArrowLeft}");
      await expect.element(prTab).toHaveAttribute("aria-selected", "true");
      await expect.element(prTab).toHaveFocus();
    } finally {
      await screen.unmount();
    }
  });
});
