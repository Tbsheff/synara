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
import { useProjectAgentSummariesStore } from "./chat/project/useProjectAgentSummaries";
import { SidebarOrchestratorsSection } from "./SidebarOrchestratorsSection";
import { TooltipProvider } from "./ui/tooltip";

const SYNMATE_ID = ProjectId.makeUnsafe("mate-synmate");
const SYNMATE_THREAD = ThreadId.makeUnsafe("thread-synmate");
const LEO_ID = ProjectId.makeUnsafe("mate-leo");
const LEO_THREAD = ThreadId.makeUnsafe("thread-leo");
const HUB_ID = ProjectId.makeUnsafe("hub-research");
const HUB_THREAD = ThreadId.makeUnsafe("thread-hub-research");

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

  it("renders orchestrators in a responsive tile grid with large avatars, badges, active selection, and click activation", async () => {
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

    const summaries = [
      makeSummary({
        projectId: SYNMATE_ID,
        coordinatorThreadId: SYNMATE_THREAD,
        memberThreadIds: [
          SYNMATE_THREAD,
          ...Array.from({ length: 28 }, (_, i) => ThreadId.makeUnsafe(`w-${i}`)),
        ],
      }),
      makeSummary({
        projectId: HUB_ID,
        coordinatorThreadId: HUB_THREAD,
        coordinatorName: "Research Ops Coordinator",
        coordinatorStatus: "running",
        coordinatorIcon: "brain",
        coordinatorColor: "violet",
        memberThreadIds: [HUB_THREAD, ThreadId.makeUnsafe("hw-1"), ThreadId.makeUnsafe("hw-2")],
      }),
    ];
    harness.listSummaries.mockResolvedValue({ summaries });
    useMatesStore.setState((state) => ({
      ...state,
      status: "ready",
      data: { ...state.data, mates: [leo, synMate], messageState: true },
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
            groupProjects={[{ id: HUB_ID, name: "Research Ops Coordinator" }]}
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

    expect(synMateTile.getAttribute("aria-current")).toBe("page");
    expect(synMateTile.getAttribute("data-active")).toBe("true");
    expect(leoTile.getAttribute("aria-current")).toBeNull();

    for (const tile of [synMateTile, leoTile, hubTile]) {
      const rect = tile.getBoundingClientRect();
      expect(rect.width).toBeGreaterThanOrEqual(64);
      expect(rect.height).toBeGreaterThanOrEqual(72);
    }
    expect(grid.scrollWidth).toBeLessThanOrEqual(grid.clientWidth + 1);

    expect(page.getByTestId(`sidebar-orchestrator-count-${SYNMATE_ID}`).element().textContent).toBe(
      "28",
    );
    expect(page.getByTestId(`sidebar-orchestrator-count-${HUB_ID}`).element().textContent).toBe(
      "2",
    );
    await expect
      .element(page.getByTestId(`sidebar-orchestrator-count-${LEO_ID}`))
      .not.toBeInTheDocument();

    expect(
      page
        .getByTestId(`sidebar-orchestrator-status-${LEO_ID}`)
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
