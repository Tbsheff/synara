import "~/index.css";

import { ProjectId, ThreadId } from "@synara/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";

import { useGroupPanelClosedStore } from "~/groupPanelClosedStore";
import { selectHubViewState, useHubViewStateStore } from "~/hubViewStateStore";
import { selectRightDockState, useRightDockStore } from "~/rightDockStore";
import { resolveActivePane, type RightDockThreadState } from "~/rightDockStore.logic";
import { SidebarProvider } from "../ui/sidebar";
import { RightDock } from "./RightDock";
import {
  resolveActiveSingleChatRightSurface,
  resolveUnifiedRightSidebarState,
} from "./rightSurfaceCoordination.logic";

const HUB_PROJECT_ID = ProjectId.makeUnsafe("project-hub-unified");
const COORDINATOR_ID = ThreadId.makeUnsafe("thread-hub-coordinator");
const WORKER_A = ThreadId.makeUnsafe("thread-hub-worker-a");
const WIDTH_STORAGE_KEY = "test_unified_hub_right_sidebar_width";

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
      if (activeHubWorkerThreadId !== null) setHubOpenWorker(HUB_PROJECT_ID, null);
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
          <button type="button" onClick={() => handleToggleSidebar(!unified.open)}>
            Toggle Unified Sidebar
          </button>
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
                {unified.showHubWorker ? (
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
    window.localStorage.clear();
    useRightDockStore.setState(useRightDockStore.getInitialState(), true);
    useHubViewStateStore.setState(useHubViewStateStore.getInitialState(), true);
    useGroupPanelClosedStore.setState(useGroupPanelClosedStore.getInitialState(), true);
  });

  afterEach(() => {
    useRightDockStore.setState(useRightDockStore.getInitialState(), true);
    useHubViewStateStore.setState(useHubViewStateStore.getInitialState(), true);
    useGroupPanelClosedStore.setState(useGroupPanelClosedStore.getInitialState(), true);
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
      await expect.element(page.getByTestId("hub-threads-waiting-badge")).toHaveTextContent("1");
      await expect.element(contextTab).toHaveAttribute("aria-selected", "false");

      await page.getByTestId("hub-threads-waiting-badge").click();
      expect(onJumpToNextWaiting).toHaveBeenCalledTimes(1);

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

      await page.getByRole("button", { name: "Toggle Unified Sidebar", exact: true }).click();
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
});
