import "../index.css";

import { ProjectId, ThreadId, type Mate, type ProjectAgentSummary } from "@synara/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-react";
import { page, userEvent } from "vitest/browser";

const harness = vi.hoisted(() => ({
  showContextMenu: vi.fn(
    async (_items: ReadonlyArray<{ id: string }>, _position?: { x: number; y: number }) =>
      null as string | null,
  ),
  listSummaries: vi.fn(
    async (): Promise<{ summaries: ProjectAgentSummary[] }> => ({ summaries: [] }),
  ),
  stopMate: vi.fn(async () => ({})),
}));

const api = {
  contextMenu: {
    show: harness.showContextMenu,
  },
  projectAgent: {
    listSummaries: harness.listSummaries,
    onEvent: () => () => {},
  },
  automation: {
    onEvent: () => () => {},
  },
  mates: {
    stop: harness.stopMate,
  },
};

vi.mock("../nativeApi", () => ({
  readNativeApi: () => api,
  ensureNativeApi: () => api,
}));

vi.mock("../threadDetailPrewarm", () => ({
  useThreadDetailPrewarm: () => ({
    prewarmThreadDetail: vi.fn(),
    prewarmThreadDetailForActivation: vi.fn(),
  }),
}));

vi.mock("./chat/project/useProjectAgent", () => ({
  prefetchProjectAgent: vi.fn(),
}));

import { useMatesStore } from "../mates/matesStore";
import { useStore } from "../store";
import type { SidebarThreadSummary } from "../types";
import { useProjectAgentSummariesStore } from "./chat/project/useProjectAgentSummaries";
import { SidebarOrchestratorsSection } from "./SidebarOrchestratorsSection";
import { TooltipProvider } from "./ui/tooltip";

const SYNMATE_ID = ProjectId.makeUnsafe("mate-synmate");
const SYNMATE_THREAD = ThreadId.makeUnsafe("thread-synmate");
const LEO_ID = ProjectId.makeUnsafe("mate-leo");
const LEO_THREAD = ThreadId.makeUnsafe("thread-leo");
const HUB_ID = ProjectId.makeUnsafe("hub-research");
const HUB_THREAD = ThreadId.makeUnsafe("thread-hub-research");
const HUB_COMBINED_ID = ProjectId.makeUnsafe("hub-combined");
const HUB_COMBINED_THREAD = ThreadId.makeUnsafe("thread-hub-combined");

function makeMate(input: {
  id: ProjectId;
  threadId: ThreadId;
  name: string;
  kind?: "main" | "mate";
  status?: Mate["status"];
  shape?: Mate["mascot"]["shape"];
  color?: string;
  markedUnread?: boolean;
}): Mate {
  return {
    id: input.id,
    threadId: input.threadId,
    kind: input.kind ?? "mate",
    name: input.name,
    role: "Orchestrator",
    status: input.status ?? "idle",
    mascot: {
      shape: input.shape ?? "clover",
      color: input.color ?? "#34c759",
    },
    instructions: "",
    scope: { projects: "all", folders: [] },
    modelSelection: { provider: "antigravity", model: "gemini-4-neon" },
    autonomy: "auto",
    pinnedSkills: [],
    pinned: true,
    revision: 1,
    createdAt: "2026-12-14T00:00:00.000Z",
    updatedAt: "2026-12-14T00:00:00.000Z",
    markedUnread: input.markedUnread,
  } as unknown as Mate;
}

function makeSummary(input: {
  projectId: ProjectId;
  coordinatorThreadId: ThreadId | null;
  coordinatorName?: string | null;
  coordinatorStatus?: ProjectAgentSummary["coordinatorStatus"];
  coordinatorIcon?: string | null;
  coordinatorColor?: string | null;
  memberThreadIds?: ThreadId[];
  needsYouThreadIds?: ThreadId[];
}): ProjectAgentSummary {
  return {
    projectId: input.projectId,
    configured: input.coordinatorThreadId !== null,
    coordinatorName: input.coordinatorName ?? null,
    coordinatorThreadId: input.coordinatorThreadId,
    coordinatorIcon: input.coordinatorIcon ?? null,
    coordinatorColor: input.coordinatorColor ?? null,
    coordinatorStatus: input.coordinatorStatus ?? "idle",
    revision: 1,
    pausedAt: null,
    archivedAt: null,
    memberThreadIds: input.memberThreadIds,
    needsYouThreadIds: input.needsYouThreadIds,
  };
}

function makeSidebarThreadSummary(input: {
  id: ThreadId;
  projectId: ProjectId;
  running?: boolean;
  needsYou?: boolean;
}): SidebarThreadSummary {
  return {
    id: input.id,
    projectId: input.projectId,
    title: input.id,
    modelSelection: { provider: "codex", model: "gpt-5-codex" },
    interactionMode: "default",
    branch: null,
    worktreePath: null,
    session: {
      provider: "codex",
      status: input.running ? "running" : "ready",
      createdAt: "2026-12-16T00:00:00.000Z",
      updatedAt: "2026-12-16T00:00:00.000Z",
      orchestrationStatus: input.running ? "running" : "ready",
    },
    createdAt: "2026-12-16T00:00:00.000Z",
    archivedAt: null,
    latestTurn: null,
    latestUserMessageAt: null,
    hasPendingApprovals: input.needsYou === true,
    hasPendingUserInput: false,
    hasActionableProposedPlan: false,
    hasLiveTailWork: input.running === true,
    pendingBackgroundWorkCount: 0,
  };
}

describe("SidebarOrchestratorsSection", () => {
  beforeEach(() => {
    harness.showContextMenu.mockReset();
    harness.showContextMenu.mockResolvedValue(null);
    harness.listSummaries.mockReset();
    harness.listSummaries.mockResolvedValue({ summaries: [] });
    harness.stopMate.mockReset();
    useMatesStore.setState(useMatesStore.getInitialState(), true);
    useStore.setState(useStore.getInitialState(), true);
    useProjectAgentSummariesStore.setState(useProjectAgentSummariesStore.getInitialState(), true);
    document.documentElement.classList.remove("dark");
  });

  afterEach(() => {
    document.documentElement.classList.remove("dark");
    vi.restoreAllMocks();
  });

  it("hides badge when all member threads are idle and shows active running/needs-you counts cleanly", async () => {
    const synMate = makeMate({
      id: SYNMATE_ID,
      threadId: SYNMATE_THREAD,
      name: "SynMate",
      kind: "main",
      status: "idle",
      shape: "synara",
      color: "#17151d",
    });
    const leo = makeMate({
      id: LEO_ID,
      threadId: LEO_THREAD,
      name: "Leo",
      status: "waiting",
      shape: "clover",
      color: "#34c759",
    });

    const synMateIdleWorkers = Array.from({ length: 28 }, (_, i) => ThreadId.makeUnsafe(`w-${i}`));
    const leoWaitingWorker = ThreadId.makeUnsafe("leo-wait-1");
    const hubRunWorker1 = ThreadId.makeUnsafe("hw-run-1");
    const hubRunWorker2 = ThreadId.makeUnsafe("hw-run-2");
    const hubIdleWorker = ThreadId.makeUnsafe("hw-idle-1");
    const combinedRunWorker = ThreadId.makeUnsafe("cw-run-1");
    const combinedBothWorker = ThreadId.makeUnsafe("cw-both-1");
    const combinedWaitWorker = ThreadId.makeUnsafe("cw-wait-1");

    const summaries = [
      makeSummary({
        projectId: SYNMATE_ID,
        coordinatorThreadId: SYNMATE_THREAD,
        memberThreadIds: [SYNMATE_THREAD, ...synMateIdleWorkers],
        needsYouThreadIds: [],
      }),
      makeSummary({
        projectId: LEO_ID,
        coordinatorThreadId: LEO_THREAD,
        memberThreadIds: [LEO_THREAD, leoWaitingWorker],
        needsYouThreadIds: [leoWaitingWorker],
      }),
      makeSummary({
        projectId: HUB_ID,
        coordinatorThreadId: HUB_THREAD,
        coordinatorName: "Research Ops Coordinator",
        coordinatorStatus: "running",
        coordinatorIcon: "brain",
        coordinatorColor: "violet",
        memberThreadIds: [HUB_THREAD, hubRunWorker1, hubRunWorker2, hubIdleWorker],
        needsYouThreadIds: [],
      }),
      makeSummary({
        projectId: HUB_COMBINED_ID,
        coordinatorThreadId: HUB_COMBINED_THREAD,
        coordinatorName: "Release Ops",
        coordinatorStatus: "running",
        memberThreadIds: [
          HUB_COMBINED_THREAD,
          combinedRunWorker,
          combinedBothWorker,
          combinedWaitWorker,
        ],
        needsYouThreadIds: [combinedBothWorker, combinedWaitWorker],
      }),
    ];

    const sidebarThreadSummaryById: Record<string, SidebarThreadSummary> = {
      [hubRunWorker1]: makeSidebarThreadSummary({
        id: hubRunWorker1,
        projectId: HUB_ID,
        running: true,
      }),
      [hubRunWorker2]: makeSidebarThreadSummary({
        id: hubRunWorker2,
        projectId: HUB_ID,
        running: true,
      }),
      [hubIdleWorker]: makeSidebarThreadSummary({
        id: hubIdleWorker,
        projectId: HUB_ID,
      }),
      [combinedRunWorker]: makeSidebarThreadSummary({
        id: combinedRunWorker,
        projectId: HUB_COMBINED_ID,
        running: true,
      }),
      [combinedBothWorker]: makeSidebarThreadSummary({
        id: combinedBothWorker,
        projectId: HUB_COMBINED_ID,
        running: true,
        needsYou: true,
      }),
      [combinedWaitWorker]: makeSidebarThreadSummary({
        id: combinedWaitWorker,
        projectId: HUB_COMBINED_ID,
        needsYou: true,
      }),
    };
    for (const workerId of synMateIdleWorkers) {
      sidebarThreadSummaryById[workerId] = makeSidebarThreadSummary({
        id: workerId,
        projectId: SYNMATE_ID,
      });
    }

    harness.listSummaries.mockResolvedValue({ summaries });
    useMatesStore.setState((state) => ({
      ...state,
      status: "ready",
      data: { ...state.data, mates: [leo, synMate], messageState: true },
    }));
    useStore.setState((state) => ({
      ...state,
      sidebarThreadSummaryById,
    }));
    useProjectAgentSummariesStore.getState().setSummaries(summaries);

    const onOpenHubCoordinator = vi.fn();
    const onOpenMate = vi.fn();
    const onCreateHub = vi.fn();
    const onCreateMate = vi.fn();
    const onManageMates = vi.fn();

    await render(
      <TooltipProvider>
        <div className="w-[268px] bg-sidebar p-1.5">
          <SidebarOrchestratorsSection
            groupProjects={[
              { id: HUB_ID, name: "Research Ops Coordinator" },
              { id: HUB_COMBINED_ID, name: "Release Ops" },
            ]}
            activeThreadId={SYNMATE_THREAD}
            onOpenHubCoordinator={onOpenHubCoordinator}
            onOpenMate={onOpenMate}
            onCreateMate={onCreateMate}
            onManageMates={onManageMates}
            onCreateHub={onCreateHub}
          />
        </div>
      </TooltipProvider>,
    );

    const grid = page.getByTestId("sidebar-orchestrators-grid").element() as HTMLElement;
    expect(getComputedStyle(grid).display).toBe("grid");

    const synMateTile = page
      .getByTestId(`sidebar-orchestrator-${SYNMATE_ID}`)
      .element() as HTMLButtonElement;
    const leoTile = page
      .getByTestId(`sidebar-orchestrator-${LEO_ID}`)
      .element() as HTMLButtonElement;
    const hubTile = page
      .getByTestId(`sidebar-orchestrator-${HUB_ID}`)
      .element() as HTMLButtonElement;
    const combinedTile = page
      .getByTestId(`sidebar-orchestrator-${HUB_COMBINED_ID}`)
      .element() as HTMLButtonElement;

    expect(synMateTile.getAttribute("aria-current")).toBe("page");
    expect(synMateTile.getAttribute("data-active")).toBe("true");
    expect(synMateTile.getAttribute("aria-label")).toContain("28 threads");
    expect(leoTile.getAttribute("aria-current")).toBeNull();

    for (const tile of [synMateTile, leoTile, hubTile, combinedTile]) {
      const rect = tile.getBoundingClientRect();
      expect(rect.width).toBeGreaterThanOrEqual(64);
      expect(rect.height).toBeGreaterThanOrEqual(28);
    }
    expect(grid.scrollWidth).toBeLessThanOrEqual(grid.clientWidth + 1);

    await expect
      .element(page.getByTestId(`sidebar-orchestrator-count-${SYNMATE_ID}`))
      .not.toBeInTheDocument();
    expect(page.getByTestId(`sidebar-orchestrator-count-${LEO_ID}`).element().textContent).toBe(
      "1",
    );
    await expect
      .element(page.getByTestId(`sidebar-orchestrator-count-${HUB_ID}`))
      .not.toBeInTheDocument();
    expect(
      page.getByTestId(`sidebar-orchestrator-count-${HUB_COMBINED_ID}`).element().textContent,
    ).toBe("2");

    expect(
      page
        .getByTestId(`sidebar-orchestrator-count-${LEO_ID}`)
        .element()
        .getAttribute("data-status"),
    ).toBe("needsYou");
    expect(
      page
        .getByTestId(`sidebar-orchestrator-status-${HUB_ID}`)
        .element()
        .getAttribute("data-status"),
    ).toBe("working");

    await userEvent.click(leoTile);
    expect(onOpenHubCoordinator).toHaveBeenCalledWith(LEO_ID, LEO_THREAD);

    await userEvent.click(hubTile);
    expect(onOpenHubCoordinator).toHaveBeenCalledWith(HUB_ID, HUB_THREAD);
  });

  it("handles narrow 220px sidebar without overflow and supports context menus and create menu actions", async () => {
    const synMate = makeMate({
      id: SYNMATE_ID,
      threadId: SYNMATE_THREAD,
      name: "SynMate",
      kind: "main",
      status: "idle",
      shape: "synara",
      color: "#17151d",
    });
    const leo = makeMate({
      id: LEO_ID,
      threadId: LEO_THREAD,
      name: "Leo",
      status: "working",
      shape: "clover",
      color: "#34c759",
    });
    const summaries = [
      makeSummary({
        projectId: HUB_ID,
        coordinatorThreadId: HUB_THREAD,
        coordinatorName: "Very Long Orchestrator Name",
      }),
    ];
    harness.listSummaries.mockResolvedValue({ summaries });
    useMatesStore.setState((state) => ({
      ...state,
      status: "ready",
      data: { ...state.data, mates: [synMate, leo], messageState: true },
    }));
    useProjectAgentSummariesStore.getState().setSummaries(summaries);

    const onOpenHubCoordinator = vi.fn();
    const onOpenMate = vi.fn();
    const onEditMate = vi.fn();
    const onCreateMate = vi.fn();
    const onManageMates = vi.fn();
    const onCreateHub = vi.fn();
    const onProjectContextMenu = vi.fn();

    await render(
      <TooltipProvider>
        <div data-testid="narrow-sidebar" className="w-[220px] overflow-hidden bg-sidebar p-1.5">
          <SidebarOrchestratorsSection
            groupProjects={[{ id: HUB_ID, name: "Very Long Orchestrator Name" }]}
            activeThreadId={SYNMATE_THREAD}
            onOpenHubCoordinator={onOpenHubCoordinator}
            onOpenMate={onOpenMate}
            onEditMate={onEditMate}
            onCreateMate={onCreateMate}
            onManageMates={onManageMates}
            onCreateHub={onCreateHub}
            onProjectContextMenu={onProjectContextMenu}
          />
        </div>
      </TooltipProvider>,
    );

    const sidebar = page.getByTestId("narrow-sidebar").element() as HTMLElement;
    const grid = page.getByTestId("sidebar-orchestrators-grid").element() as HTMLElement;
    expect(grid.scrollWidth).toBeLessThanOrEqual(grid.clientWidth + 1);
    expect(sidebar.scrollWidth).toBeLessThanOrEqual(sidebar.clientWidth + 1);

    const hubTile = page.getByTestId(`sidebar-orchestrator-${HUB_ID}`).element() as HTMLElement;
    hubTile.dispatchEvent(
      new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 80, clientY: 90 }),
    );
    expect(onProjectContextMenu).toHaveBeenCalledWith(HUB_ID, { x: 80, y: 90 });

    harness.showContextMenu.mockResolvedValueOnce("edit");
    const leoTile = page.getByTestId(`sidebar-orchestrator-${LEO_ID}`).element() as HTMLElement;
    leoTile.dispatchEvent(
      new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 60, clientY: 70 }),
    );
    await vi.waitFor(() => {
      expect(harness.showContextMenu).toHaveBeenCalledTimes(1);
    });
    const menuItems = harness.showContextMenu.mock.calls[0]?.[0] ?? [];
    expect(menuItems.map((item) => item.id)).toEqual(["open", "edit", "stop", "manage"]);
    await vi.waitFor(() => {
      expect(onEditMate).toHaveBeenCalledWith(LEO_ID);
    });

    await userEvent.click(page.getByRole("button", { name: "New orchestrator" }));
    await userEvent.click(page.getByRole("menuitem", { name: /new hub/i }));
    expect(onCreateHub).toHaveBeenCalledTimes(1);
  });
});
