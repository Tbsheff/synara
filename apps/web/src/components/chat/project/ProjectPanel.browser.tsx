import "~/index.css";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ProjectAgentConfig, ProjectId, ProjectTaskId, ThreadId, TurnId } from "@synara/contracts";
import type {
  ProjectAgentOverview,
  ProjectAgentStreamEvent,
  ProjectAgentSummary,
} from "@synara/contracts";
import { page } from "vitest/browser";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-react";
import { deferred } from "~/lib/pullRequestReactQuery.testUtils";

import type { SidebarThreadSummary } from "~/types";

const PROJECT_ID = ProjectId.makeUnsafe("project-group-1");

const harness = vi.hoisted(() => {
  const projectAgentListeners = new Set<(event: unknown) => void>();
  const automationListeners = new Set<(event: unknown) => void>();
  const api = {
    projectAgent: {
      getOverview: vi.fn(),
      listSummaries: vi.fn(async () => ({ summaries: [] as ProjectAgentSummary[] })),
      listTasks: vi.fn(async () => ({
        tasks: [] as { id: ProjectTaskId; assignedThreadId: ThreadId }[],
      })),
      listActivity: vi.fn(async () => ({ activity: [], nextCursor: null })),
      listDocuments: vi.fn(async () => ({ documents: [] })),
      listThreadIndex: vi.fn(async () => ({ threads: [] })),
      subscribe: vi.fn(async () => undefined),
      unsubscribe: vi.fn(async () => undefined),
      onEvent: vi.fn((listener: (event: unknown) => void) => {
        projectAgentListeners.add(listener);
        return () => {
          projectAgentListeners.delete(listener);
        };
      }),
      configure: vi.fn(),
      readDocument: vi.fn(async (_input?: { logicalPath: string }) => ({
        head: {
          projectId: "project-group-1",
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
      writeDocument: vi.fn(async (input: { logicalPath: string; content: string }) => ({
        logicalPath: input.logicalPath,
        content: input.content,
        revision: 2,
      })),
      linkProject: vi.fn(),
      unlinkProject: vi.fn(),
    },
    automation: {
      list: vi.fn(async () => ({ definitions: [], runs: [] })),
      onEvent: vi.fn((listener: (event: unknown) => void) => {
        automationListeners.add(listener);
        return () => {
          automationListeners.delete(listener);
        };
      }),
    },
    orchestration: { dispatchCommand: vi.fn(async () => ({ sequence: 1 })) },
    server: { getConfig: vi.fn(async () => ({ cwd: "/srv" })) },
    provider: { listModels: vi.fn(async () => ({ models: [], source: "disabled" })) },
    contextMenu: { show: vi.fn(async () => null) },
    git: {},
    shell: {},
  };
  return { api, projectAgentListeners };
});

vi.mock("~/nativeApi", () => ({
  readNativeApi: () => harness.api,
  ensureNativeApi: () => harness.api,
}));

vi.mock("~/components/PluginLibrary", () => ({
  PluginLibrary: () => <div data-testid="plugin-library-stub">PluginLibrary stub</div>,
}));

import { makeProject } from "~/storeTestFixtures";
import { useHubViewStateStore } from "~/hubViewStateStore";
import { useStore } from "~/store";
import { useProjectAgentSummariesStore } from "./useProjectAgentSummaries";
import { clearProjectAgentCacheForTests } from "./useProjectAgent";

import { ProjectPanel } from "./ProjectPanel";

function overview(overrides: Partial<ProjectAgentOverview> = {}): ProjectAgentOverview {
  return {
    projectId: PROJECT_ID,
    configured: true,
    config: configPayload(),
    goal: null,
    digest: null,
    linkedProjectIds: [],
    blockers: [],
    recentOutcomes: [],
    coordinatorStatus: "idle",
    ...overrides,
  } as ProjectAgentOverview;
}

function configPayload(projectId: ProjectId = PROJECT_ID): ProjectAgentConfig {
  return ProjectAgentConfig.makeUnsafe({
    projectId,
    coordinatorThreadId: ThreadId.makeUnsafe("thread-coordinator"),
    coordinatorName: "alpha Coordinator",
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
}

function emitProjectAgentEvent(event: ProjectAgentStreamEvent) {
  harness.projectAgentListeners.forEach((listener) => listener(event));
}

function renderPanel(overrides: Partial<React.ComponentProps<typeof ProjectPanel>> = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <ProjectPanel
        open
        variant="docked"
        projectId={PROJECT_ID}
        projectName="alpha"
        workspacePath="/tmp/group"
        defaultModelSelection={{ provider: "codex", model: "gpt-5-codex" }}
        onOpenCoordinator={vi.fn()}
        onOpenThread={vi.fn()}
        onOpenLibrary={vi.fn()}
        onOpenThreadSplit={vi.fn()}
        onOpenAutomation={vi.fn()}
        onClose={vi.fn()}
        {...overrides}
      />
    </QueryClientProvider>,
  );
}

describe("ProjectPanel configured state", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearProjectAgentCacheForTests();
    harness.projectAgentListeners.clear();
    harness.api.projectAgent.getOverview.mockResolvedValue(
      overview({ configured: false, config: null, coordinatorStatus: "unconfigured" }),
    );
    useStore.setState({
      projects: [makeProject({ id: PROJECT_ID, kind: "group", name: "alpha", cwd: "/tmp/group" })],
      sidebarThreadSummaryById: {},
      threadIds: [],
    });
    useHubViewStateStore.setState(useHubViewStateStore.getInitialState(), true);
    useProjectAgentSummariesStore.setState({
      summariesByProjectId: new Map(),
      loaded: false,
    });
  });

  it("shows the configured state after the dialog saves while the panel is open", async () => {
    const saved = overview();
    harness.api.projectAgent.configure.mockImplementation(async () => {
      harness.api.projectAgent.getOverview.mockResolvedValue(saved);
      emitProjectAgentEvent({ type: "config-upserted", config: saved.config! });
      return saved;
    });
    await renderPanel();

    await expect
      .element(page.getByRole("button", { name: "Set up coordinator" }))
      .toBeInTheDocument();

    await page.getByRole("button", { name: "Set up coordinator" }).click();
    await expect.element(page.getByText("Set up your hub")).toBeInTheDocument();

    await page.getByRole("button", { name: "Create hub" }).click();
    await vi.waitFor(() => expect(harness.api.projectAgent.configure).toHaveBeenCalledOnce());

    await vi.waitFor(() => {
      expect(harness.api.projectAgent.listTasks).toHaveBeenCalled();
      expect(harness.api.projectAgent.listThreadIndex).toHaveBeenCalled();
    });
    await expect.element(page.getByRole("tab", { name: /^Threads/ })).toBeInTheDocument();
    await expect.element(page.getByRole("tab", { name: "Context" })).toBeInTheDocument();
    await expect.element(page.getByRole("button", { name: "Open alpha" })).toBeInTheDocument();
    await expect.element(page.getByText("Set up your hub")).not.toBeInTheDocument();
    await page.getByRole("tab", { name: "Context" }).click();

    const threadIndexCalls = harness.api.projectAgent.listThreadIndex.mock.calls.length;
    emitProjectAgentEvent({
      type: "task-upserted",
      task: {
        id: "task-1",
        projectId: PROJECT_ID,
        goalId: "goal-1",
        title: "write tests",
        description: null,
        acceptanceCriteria: null,
        status: "running",
        dependsOnTaskIds: [],
        assignedThreadId: "thread-worker-1",
        repairCount: 0,
        archivedAt: null,
        revision: 1,
        createdAt: "2026-09-01T00:00:00.000Z",
        updatedAt: "2026-09-01T00:00:00.000Z",
      } as never,
    });
    await vi.waitFor(() =>
      expect(harness.api.projectAgent.listThreadIndex).toHaveBeenCalledTimes(threadIndexCalls + 1),
    );

    await page.getByRole("button", { name: "Settings" }).click();
    await vi.waitFor(() => expect(document.body.textContent).toContain("General"));
    expect(document.body.textContent).toContain("alpha");
    expect(document.body.textContent).not.toContain("Set up your hub");
  });
});

const COORDINATOR_THREAD_ID = ThreadId.makeUnsafe("thread-coordinator");

function minutesAgo(minutes: number): string {
  return new Date(Date.now() - minutes * 60_000).toISOString();
}

function makeThreadSummary(
  id: ThreadId,
  overrides: Partial<SidebarThreadSummary> = {},
): SidebarThreadSummary {
  return {
    id,
    projectId: PROJECT_ID,
    title: "Worker thread",
    createdAt: minutesAgo(30),
    updatedAt: minutesAgo(5),
    latestUserMessageAt: null,
    archivedAt: null,
    session: null,
    latestTurn: null,
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    hasLiveTailWork: false,
    ...overrides,
  } as unknown as SidebarThreadSummary;
}

function runningSession(): NonNullable<SidebarThreadSummary["session"]> {
  return {
    provider: "codex",
    status: "running",
    orchestrationStatus: "running",
    createdAt: minutesAgo(30),
    updatedAt: minutesAgo(1),
  } as NonNullable<SidebarThreadSummary["session"]>;
}

function runningTurn(): NonNullable<SidebarThreadSummary["latestTurn"]> {
  return {
    turnId: TurnId.makeUnsafe("turn-1"),
    state: "running",
    requestedAt: minutesAgo(10),
    startedAt: minutesAgo(10),
    completedAt: null,
    assistantMessageId: null,
  };
}

function threadIndexEntries(ids: readonly ThreadId[]) {
  return {
    threads: ids.map((threadId) => ({
      projectId: PROJECT_ID,
      threadId,
      excluded: false,
      archived: false,
      summaryStatus: "skipped",
      lastUpdatedAt: null,
      lastSummarizedAt: null,
    })),
  } as unknown as Awaited<ReturnType<typeof harness.api.projectAgent.listThreadIndex>>;
}

function setSidebarSummaries(summaries: readonly SidebarThreadSummary[]) {
  useStore.setState({
    sidebarThreadSummaryById: Object.fromEntries(summaries.map((summary) => [summary.id, summary])),
    threadIds: summaries.map((summary) => summary.id),
  });
}

describe("ProjectPanel polished sections", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearProjectAgentCacheForTests();
    harness.projectAgentListeners.clear();
    harness.api.projectAgent.getOverview.mockResolvedValue(overview());
    harness.api.projectAgent.listThreadIndex.mockResolvedValue(threadIndexEntries([]));
    useStore.setState({
      projects: [makeProject({ id: PROJECT_ID, kind: "group", name: "alpha", cwd: "/tmp/group" })],
      sidebarThreadSummaryById: {},
      threadIds: [],
    });
    useHubViewStateStore.setState(useHubViewStateStore.getInitialState(), true);
    useProjectAgentSummariesStore.setState({
      summariesByProjectId: new Map(),
      loaded: false,
    });
  });

  it("opens only the assigned worker from a blocker", async () => {
    const id = ProjectTaskId.makeUnsafe("blocked-task");
    const assignedThreadId = ThreadId.makeUnsafe("blocked-worker");
    harness.api.projectAgent.listTasks.mockResolvedValueOnce({ tasks: [{ id, assignedThreadId }] });
    harness.api.projectAgent.getOverview.mockResolvedValue(
      overview({
        blockers: [
          { taskId: id, title: "Check release", reason: "Missing target" },
          {
            taskId: ProjectTaskId.makeUnsafe("unassigned"),
            title: "Prepare build",
            reason: "Needs a worker",
          },
        ],
      }),
    );
    const onOpenThread = vi.fn();
    await renderPanel({ onOpenThread });
    await expect.element(page.getByText("Needs a worker")).toBeVisible();
    await page.getByRole("button", { name: "Review thread", exact: true }).click();
    expect(onOpenThread).toHaveBeenCalledExactlyOnceWith(assignedThreadId);
    expect(document.body.textContent).not.toContain("No threads yet");
  });

  it("keeps memory and linked repositories together, separate from threads", async () => {
    await renderPanel();
    await page.getByRole("tab", { name: "Context" }).click();
    await expect.element(page.getByRole("region", { name: "Context" })).toBeInTheDocument();
    await expect.element(page.getByRole("button", { name: "Memory" })).toBeInTheDocument();
    await expect.element(page.getByRole("button", { name: "Library" })).toBeInTheDocument();
    await page.getByRole("tab", { name: /^Threads/ }).click();
    await page.getByRole("button", { name: /^Automations/ }).click();
    await expect.element(page.getByRole("region", { name: "Automations" })).toBeInTheDocument();
  });

  it("lists every hub thread by state in the Threads section, not an empty state", async () => {
    const idleOne = makeThreadSummary(ThreadId.makeUnsafe("thread-idle-1"), {
      title: "Draft the release guide",
    });
    const idleTwo = makeThreadSummary(ThreadId.makeUnsafe("thread-idle-2"), {
      title: "Review web changes",
    });
    const waiting = makeThreadSummary(ThreadId.makeUnsafe("thread-waiting"), {
      title: "Check iOS storage",
      hasPendingApprovals: true,
    });
    harness.api.projectAgent.listThreadIndex.mockResolvedValue(
      threadIndexEntries([idleOne.id, idleTwo.id, waiting.id]),
    );
    setSidebarSummaries([idleOne, idleTwo, waiting]);
    await renderPanel();

    await vi.waitFor(() => {
      expect(document.querySelector('[data-hub-thread-bucket="idle"]')?.textContent).toContain(
        "Idle",
      );
    });
    await vi.waitFor(() => {
      expect(document.body.textContent).toContain("Draft the release guide");
      expect(document.body.textContent).toContain("Review web changes");
      expect(document.body.textContent).toContain("Check iOS storage");
    });
    expect(document.body.textContent).not.toContain("No threads in progress or waiting on you.");
    expect(document.body.textContent).not.toContain("Other threads");
    await page.getByRole("tab", { name: "Context" }).click();
  });

  it("previews a reported result and opens Library from Overview", async () => {
    const worker = makeThreadSummary(ThreadId.makeUnsafe("result-worker"), {
      title: "Review the release",
    });
    const item = {
      id: "check",
      sourceThreadId: COORDINATOR_THREAD_ID,
      sourceMessageId: null,
      title: worker.title,
      workerThreadId: worker.id,
      state: "completed",
      resultSummary: "Smoke tests passed",
      progress: null,
      queueReason: null,
      revision: 1,
      createdAt: minutesAgo(5),
      updatedAt: minutesAgo(1),
    } as const;
    harness.api.projectAgent.getOverview.mockResolvedValue(overview({ hubWorkItems: [item] }));
    setSidebarSummaries([worker]);
    const onOpenThread = vi.fn();
    const onOpenLibrary = vi.fn();
    await renderPanel({ onOpenThread, onOpenLibrary, isCoordinatorThreadActive: true });
    await page.getByTestId("hub-threads-search").fill("smoke");
    await page.getByText("Smoke tests passed").click();
    expect(onOpenThread).toHaveBeenCalledExactlyOnceWith(worker.id);
    await page.getByRole("button", { name: "Library" }).click();
    expect(onOpenLibrary).toHaveBeenCalledOnce();
  });

  it("always shows Threads by state, with live threads under Working and no activity chart", async () => {
    const idle = makeThreadSummary(ThreadId.makeUnsafe("thread-idle-1"), { title: "Idle one" });
    const coordinator = makeThreadSummary(COORDINATOR_THREAD_ID, { title: "alpha Coordinator" });
    harness.api.projectAgent.listThreadIndex.mockResolvedValue(
      threadIndexEntries([idle.id, ThreadId.makeUnsafe("thread-working")]),
    );
    setSidebarSummaries([
      idle,
      makeThreadSummary(ThreadId.makeUnsafe("thread-working"), {
        title: "Working one",
        session: runningSession(),
        latestTurn: runningTurn(),
      }),
      coordinator,
    ]);
    await renderPanel();

    await expect.element(page.getByText("Working", { exact: true })).toBeInTheDocument();
    await vi.waitFor(() => {
      expect(document.body.textContent).toContain("Working one");
      expect(document.body.textContent).toContain("Idle one");
    });
    expect(document.querySelector('[role="img"][aria-label*="working now"]')).toBeNull();
  });

  it("moves a worker into and out of Waiting on you from live summaries while its overview stays unchanged", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
    const worker = makeThreadSummary(ThreadId.makeUnsafe("worker-recovery"), {
      title: "Recover login",
    });
    harness.api.projectAgent.getOverview.mockResolvedValue(overview({ workers: [] }));
    harness.api.projectAgent.listThreadIndex.mockResolvedValue(threadIndexEntries([worker.id]));
    const initialSummary: ProjectAgentSummary = {
      projectId: PROJECT_ID,
      configured: true,
      coordinatorThreadId: COORDINATOR_THREAD_ID,
      coordinatorName: "alpha Coordinator",
      coordinatorIcon: null,
      coordinatorColor: null,
      coordinatorStatus: "idle",
      revision: 1,
      memberThreadIds: [worker.id],
      needsYouThreadIds: [],
    };
    harness.api.projectAgent.listSummaries.mockResolvedValue({ summaries: [initialSummary] });
    setSidebarSummaries([worker]);
    const screen = await renderPanel();
    const workerSection = () =>
      [...document.querySelectorAll("section")].find((section) =>
        section.textContent?.includes(worker.title),
      );
    try {
      await vi.waitFor(() => expect(workerSection()?.textContent).toContain("Idle"));
      await new Promise((resolve) => window.setTimeout(resolve, 0));
      harness.api.projectAgent.listSummaries.mockResolvedValue({
        summaries: [{ ...initialSummary, needsYouThreadIds: [worker.id] }],
      });
      await vi.advanceTimersByTimeAsync(30_000);
      await vi.waitFor(() => expect(workerSection()?.textContent).toContain("Waiting on you"), {
        timeout: 1_000,
      });

      harness.api.projectAgent.listSummaries.mockResolvedValue({ summaries: [initialSummary] });
      await vi.advanceTimersByTimeAsync(30_000);
      await vi.waitFor(() => expect(workerSection()?.textContent).toContain("Idle"), {
        timeout: 1_000,
      });
      expect(harness.api.projectAgent.getOverview).toHaveBeenCalledOnce();
    } finally {
      await screen.unmount();
      Reflect.deleteProperty(document, "visibilityState");
      vi.useRealTimers();
      harness.api.projectAgent.listSummaries.mockResolvedValue({ summaries: [] });
    }
  });

  it("shows waiting badge on Threads tab, filters via search, and collapses Resolved with Reopen", async () => {
    const waiting = makeThreadSummary(ThreadId.makeUnsafe("thread-waiting-1"), {
      title: "Approve migration",
      hasPendingApprovals: true,
    });
    const review = makeThreadSummary(ThreadId.makeUnsafe("thread-review-1"), {
      title: "Polish dark mode",
      latestTurn: {
        turnId: TurnId.makeUnsafe("turn-review"),
        state: "completed",
        requestedAt: minutesAgo(12),
        startedAt: minutesAgo(12),
        completedAt: minutesAgo(2),
        assistantMessageId: null,
      },
      lastVisitedAt: minutesAgo(10),
    });
    const resolved = makeThreadSummary(ThreadId.makeUnsafe("thread-resolved-1"), {
      title: "Old finished task",
      archivedAt: minutesAgo(20),
    });
    harness.api.projectAgent.listThreadIndex.mockResolvedValue(
      threadIndexEntries([waiting.id, review.id, resolved.id]),
    );
    setSidebarSummaries([waiting, review, resolved]);
    await renderPanel();

    await expect.element(page.getByRole("tab", { name: /^Threads/ })).toHaveTextContent("2");
    await expect.element(page.getByTestId("hub-threads-waiting-badge")).toHaveTextContent("1");
    await expect.element(page.getByText("Ready for review", { exact: true })).toBeVisible();
    await expect.element(page.getByText("Polish dark mode")).toBeVisible();

    await page.getByRole("button", { name: /Resolved/ }).click();
    await expect.element(page.getByText("Old finished task")).toBeVisible();
    await expect.element(page.getByTestId("hub-thread-reopen")).toBeInTheDocument();

    await page.getByTestId("hub-threads-search").fill("dark mode");
    await expect.element(page.getByText("Polish dark mode")).toBeVisible();
    await expect.element(page.getByText("Approve migration")).not.toBeInTheDocument();
  });

  it("marks a thread resolved in one click and decrements the active Threads count", async () => {
    const working = makeThreadSummary(ThreadId.makeUnsafe("thread-resolve-me"), {
      title: "Fix worker completion summaries",
      branch: "synara/fix-worker-completion-summaries",
      session: runningSession(),
      latestTurn: runningTurn(),
    });
    const resolved = makeThreadSummary(ThreadId.makeUnsafe("thread-already-resolved"), {
      title: "Already finished",
      archivedAt: minutesAgo(30),
    });
    harness.api.projectAgent.listThreadIndex.mockResolvedValue(
      threadIndexEntries([working.id, resolved.id]),
    );
    setSidebarSummaries([working, resolved]);
    await renderPanel();

    const threadsTab = page.getByRole("tab", { name: /^Threads/ });
    await expect.element(threadsTab).toHaveTextContent("1");
    await expect.element(page.getByText("Fix worker completion summaries")).toBeVisible();

    await page.getByTestId("hub-thread-resolve").click();

    await vi.waitFor(() => {
      expect(harness.api.orchestration.dispatchCommand).toHaveBeenCalledWith(
        expect.objectContaining({
          type: "thread.archive",
          threadId: working.id,
        }),
      );
    });
    await expect.element(threadsTab).not.toHaveTextContent("1");
    await expect.element(page.getByRole("button", { name: /Resolved.*2/ })).toBeVisible();

    await page.getByRole("button", { name: /Resolved/ }).click();
    await expect.element(page.getByText("Fix worker completion summaries")).toBeVisible();
  });

  it("creates a new thread when clicking + in orchestrator mode from Threads or Context", async () => {
    const onCreateThread = vi.fn();
    const onOpenCoordinator = vi.fn();
    await renderPanel({
      variant: "pane",
      isCoordinatorThreadActive: true,
      onCreateThread,
      onOpenCoordinator,
    });

    await page.getByTestId("hub-panel-new-thread").click();
    expect(onCreateThread).toHaveBeenCalledTimes(1);
    expect(onOpenCoordinator).not.toHaveBeenCalled();

    await page.getByRole("tab", { name: "Context" }).click();
    await page.getByTestId("hub-panel-new-thread").click();
    expect(onCreateThread).toHaveBeenCalledTimes(2);
  });

  function makeDocumentRead(content: string, revision: number) {
    return {
      head: {
        projectId: PROJECT_ID,
        logicalPath: "instructions.md",
        revision,
        contentHash: `h-${revision}`,
        diskHash: `h-${revision}`,
        conflictPending: false,
        updatedAt: "2026-09-01T00:00:00.000Z",
      },
      document: { logicalPath: "instructions.md", content, revision },
      history: [],
    };
  }

  it("does not overwrite newer server instructions when focusing and blurring before a refresh finishes", async () => {
    const delayedRefresh = deferred<ReturnType<typeof makeDocumentRead>>();
    let reads = 0;
    harness.api.projectAgent.readDocument.mockImplementation((input?: { logicalPath: string }) => {
      if (input?.logicalPath !== "instructions.md") {
        return Promise.resolve(makeDocumentRead("", 1));
      }
      reads += 1;
      return reads === 1 ? Promise.resolve(makeDocumentRead("A", 1)) : delayedRefresh.promise;
    });

    await renderPanel();
    await page.getByRole("tab", { name: "Context" }).click();
    const textarea = page.getByRole("textbox", { name: "Instructions" });
    await expect.element(textarea).toHaveValue("A");

    await page.getByRole("tab", { name: /^Threads/ }).click();
    await page.getByRole("tab", { name: "Context" }).click();
    await vi.waitFor(() => expect(reads).toBe(2));

    (textarea.element() as HTMLTextAreaElement).focus();
    delayedRefresh.resolve(makeDocumentRead("B", 2));
    await delayedRefresh.promise;
    await new Promise((resolve) => setTimeout(resolve, 20));
    (textarea.element() as HTMLTextAreaElement).blur();
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(harness.api.projectAgent.writeDocument).not.toHaveBeenCalled();
    await expect.element(textarea).toHaveValue("B");
  });

  it("persists an undo back to original text while an earlier save is still in flight", async () => {
    const firstWrite = deferred<{ logicalPath: string; content: string; revision: number }>();
    const writes: Array<{ content: string; expectedRevision: number | undefined }> = [];
    harness.api.projectAgent.readDocument.mockImplementation(
      async (input?: { logicalPath: string }) =>
        input?.logicalPath === "instructions.md"
          ? makeDocumentRead("A", 1)
          : makeDocumentRead("", 1),
    );
    harness.api.projectAgent.writeDocument.mockImplementation(
      (input: { logicalPath: string; content: string; expectedRevision?: number }) => {
        writes.push({ content: input.content, expectedRevision: input.expectedRevision });
        if (writes.length === 1) return firstWrite.promise;
        return Promise.resolve({
          logicalPath: input.logicalPath,
          content: input.content,
          revision: (input.expectedRevision ?? 1) + 1,
        });
      },
    );

    await renderPanel();
    await page.getByRole("tab", { name: "Context" }).click();
    const textarea = page.getByRole("textbox", { name: "Instructions" });
    await expect.element(textarea).toHaveValue("A");

    await textarea.fill("B");
    (textarea.element() as HTMLTextAreaElement).blur();
    await vi.waitFor(() => expect(writes.length).toBe(1));
    expect(writes[0]).toEqual({ content: "B", expectedRevision: 1 });

    await textarea.fill("A");
    (textarea.element() as HTMLTextAreaElement).blur();
    firstWrite.resolve({ logicalPath: "instructions.md", content: "B", revision: 2 });

    await vi.waitFor(() => expect(writes.length).toBe(2));
    expect(writes[1]).toEqual({ content: "A", expectedRevision: 2 });
  });

  it("ignores a late read that resolves after a newer local save completed", async () => {
    const lateRead = deferred<ReturnType<typeof makeDocumentRead>>();
    let reads = 0;
    const writes: Array<{ content: string; expectedRevision: number | undefined }> = [];
    harness.api.projectAgent.readDocument.mockImplementation((input?: { logicalPath: string }) => {
      if (input?.logicalPath !== "instructions.md") {
        return Promise.resolve(makeDocumentRead("", 1));
      }
      reads += 1;
      return reads === 1 ? Promise.resolve(makeDocumentRead("A", 1)) : lateRead.promise;
    });
    harness.api.projectAgent.writeDocument.mockImplementation(
      async (input: { logicalPath: string; content: string; expectedRevision?: number }) => {
        writes.push({ content: input.content, expectedRevision: input.expectedRevision });
        return {
          logicalPath: input.logicalPath,
          content: input.content,
          revision: (input.expectedRevision ?? 1) + 1,
        };
      },
    );

    await renderPanel();
    await page.getByRole("tab", { name: "Context" }).click();
    const textarea = page.getByRole("textbox", { name: "Instructions" });
    await expect.element(textarea).toHaveValue("A");

    await page.getByRole("tab", { name: /^Threads/ }).click();
    await page.getByRole("tab", { name: "Context" }).click();
    await vi.waitFor(() => expect(reads).toBe(2));

    await textarea.fill("B");
    (textarea.element() as HTMLTextAreaElement).blur();
    await vi.waitFor(() => expect(writes.length).toBe(1));
    expect(writes[0]).toEqual({ content: "B", expectedRevision: 1 });

    lateRead.resolve(makeDocumentRead("A", 1));
    await lateRead.promise;
    await new Promise((resolve) => setTimeout(resolve, 20));
    await expect.element(textarea).toHaveValue("B");

    await textarea.fill("C");
    (textarea.element() as HTMLTextAreaElement).blur();
    await vi.waitFor(() => expect(writes.length).toBe(2));
    expect(writes[1]).toEqual({ content: "C", expectedRevision: 2 });
  });
});
