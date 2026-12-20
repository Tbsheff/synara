import "~/index.css";

import { ProjectGoalId, ProjectId, ProjectTask, ProjectTaskId, ThreadId } from "@synara/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";

import { useHubViewStateStore } from "~/hubViewStateStore";
import { useStore } from "~/store";
import type { SidebarThreadSummary } from "~/types";

import { buildGroupThreadRows } from "./groupOverview.logic";
import { GroupThreadsSection } from "./GroupOverview";
import type { useProjectAgent } from "./useProjectAgent";

const PROJECT_ID = ProjectId.makeUnsafe("project-group-overview");

const harness = vi.hoisted(() => ({
  showContextMenu: vi.fn(
    async (_items: ReadonlyArray<{ id: string }>, _position?: { x: number; y: number }) => null,
  ),
}));

vi.mock("~/nativeApi", () => ({
  readNativeApi: () => ({
    contextMenu: { show: harness.showContextMenu },
    orchestration: { dispatchCommand: vi.fn(async () => ({ sequence: 1 })) },
  }),
  ensureNativeApi: () => ({
    contextMenu: { show: harness.showContextMenu },
    orchestration: { dispatchCommand: vi.fn(async () => ({ sequence: 1 })) },
  }),
}));

function makeThread(
  id: string,
  overrides: Partial<SidebarThreadSummary> = {},
): SidebarThreadSummary {
  return {
    id: ThreadId.makeUnsafe(id),
    projectId: PROJECT_ID,
    title: `Worker ${id}`,
    modelSelection: { provider: "codex", model: "gpt-5.4" },
    interactionMode: "default",
    branch: null,
    worktreePath: null,
    session: null,
    archivedAt: null,
    createdAt: new Date(2027, 0, 1, 20, 0, 0).toISOString(),
    updatedAt: new Date(2027, 0, 1, 20, 0, 0).toISOString(),
    latestTurn: null,
    latestUserMessageAt: null,
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    hasActionableProposedPlan: false,
    hasLiveTailWork: false,
    pendingBackgroundWorkCount: 0,
    ...overrides,
  };
}

const stubAgent = {
  updateTaskStatus: vi.fn(async () => true),
} as unknown as ReturnType<typeof useProjectAgent>;

describe("GroupThreadsSection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    useStore.setState(useStore.getInitialState(), true);
    useHubViewStateStore.setState(useHubViewStateStore.getInitialState(), true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    useStore.setState(useStore.getInitialState(), true);
    useHubViewStateStore.setState(useHubViewStateStore.getInitialState(), true);
    window.localStorage.clear();
  });

  it("recomputes date buckets from Today to Yesterday across local midnight with unchanged rows", async () => {
    let nowMs = new Date(2027, 0, 1, 23, 59, 0).getTime();
    vi.spyOn(Date, "now").mockImplementation(() => nowMs);

    useHubViewStateStore.getState().setThreadsGroupBy(PROJECT_ID, "date");
    useHubViewStateStore.getState().setThreadsSortBy(PROJECT_ID, "created");

    const rows = buildGroupThreadRows({
      threads: [makeThread("midnight-worker")],
      taskByThreadId: new Map(),
      indexArchivedThreadIds: new Set(),
      pullRequests: new Map(),
      projectNameById: new Map(),
      groupProjectId: PROJECT_ID,
      groupProjectName: "Hub",
    });

    const rendered = await render(
      <GroupThreadsSection
        projectId={PROJECT_ID}
        rows={rows}
        agent={stubAgent}
        onOpenThread={vi.fn()}
        onOpenThreadSplit={vi.fn()}
      />,
    );

    expect(rendered.container.querySelector('[data-hub-thread-bucket="today"]')).not.toBeNull();
    expect(rendered.container.querySelector('[data-hub-thread-bucket="yesterday"]')).toBeNull();

    nowMs = new Date(2027, 0, 2, 0, 1, 0).getTime();
    await rendered.rerender(
      <GroupThreadsSection
        projectId={PROJECT_ID}
        rows={rows}
        agent={stubAgent}
        onOpenThread={vi.fn()}
        onOpenThreadSplit={vi.fn()}
      />,
    );

    expect(rendered.container.querySelector('[data-hub-thread-bucket="today"]')).toBeNull();
    expect(rendered.container.querySelector('[data-hub-thread-bucket="yesterday"]')).not.toBeNull();
    await rendered.unmount();
  });

  it("omits Complete for blocked tasks and Reopen for unarchived merged-PR rows in the context menu", async () => {
    const blockedThread = makeThread("blocked-worker", { title: "Blocked worker" });
    const mergedThread = makeThread("merged-worker", { title: "Merged worker" });
    const blockedTask = ProjectTask.makeUnsafe({
      id: ProjectTaskId.makeUnsafe("task-blocked"),
      projectId: PROJECT_ID,
      goalId: ProjectGoalId.makeUnsafe("goal-1"),
      title: "Blocked task",
      description: null,
      acceptanceCriteria: null,
      status: "blocked",
      dependsOnTaskIds: [],
      assignedThreadId: blockedThread.id,
      repairCount: 0,
      archivedAt: null,
      revision: 1,
      createdAt: "2027-01-01T10:00:00.000Z",
      updatedAt: "2027-01-01T10:00:00.000Z",
    });
    const rows = buildGroupThreadRows({
      threads: [blockedThread, mergedThread],
      taskByThreadId: new Map([[blockedThread.id, blockedTask]]),
      indexArchivedThreadIds: new Set(),
      pullRequests: new Map([
        [
          mergedThread.id,
          {
            number: 12,
            title: "Merged PR",
            url: "https://github.com/acme/demo/pull/12",
            baseBranch: "main",
            headBranch: "feat/done",
            state: "merged",
            isDraft: false,
            mergeability: "mergeable",
            additions: 1,
            deletions: 1,
            changedFiles: 1,
          },
        ],
      ]),
      projectNameById: new Map(),
      groupProjectId: PROJECT_ID,
      groupProjectName: "Hub",
    });

    useHubViewStateStore.getState().setBucketExpanded(PROJECT_ID, "resolved", true);
    const rendered = await render(
      <GroupThreadsSection
        projectId={PROJECT_ID}
        rows={rows}
        agent={stubAgent}
        onOpenThread={vi.fn()}
        onOpenThreadSplit={vi.fn()}
      />,
    );

    expect(rendered.container.querySelector('[data-testid="hub-thread-resolve"]')).toBeNull();
    expect(rendered.container.querySelector('[data-testid="hub-thread-reopen"]')).toBeNull();

    const blockedRowButton = page.getByRole("button", { name: "Blocked worker", exact: true });
    await blockedRowButton.click({ button: "right" });
    await vi.waitFor(() => expect(harness.showContextMenu).toHaveBeenCalledTimes(1));
    const blockedMenuItems = (harness.showContextMenu.mock.calls[0]?.[0] ?? []) as Array<{
      id: string;
    }>;
    expect(blockedMenuItems.map((item) => item.id)).not.toContain("resolve");

    const mergedRowButton = page.getByRole("button", { name: /^Merged worker/ });
    await mergedRowButton.click({ button: "right" });
    await vi.waitFor(() => expect(harness.showContextMenu).toHaveBeenCalledTimes(2));
    const mergedMenuItems = (harness.showContextMenu.mock.calls[1]?.[0] ?? []) as Array<{
      id: string;
    }>;
    expect(mergedMenuItems.map((item) => item.id)).not.toContain("reopen");

    await rendered.unmount();
  });
});
