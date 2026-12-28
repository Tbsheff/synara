import "~/index.css";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ProjectAgentConfig, ProjectId, ProjectTaskId, ThreadId, TurnId } from "@synara/contracts";
import type {
  LibraryEntry,
  ProjectAgentOverview,
  ProjectAgentStreamEvent,
  ProjectAgentSummary,
} from "@synara/contracts";
import { page, userEvent } from "vitest/browser";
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
      updateTask: vi.fn(),
      library: {
        list: vi.fn(async (_input: { query?: string }) => ({
          root: "/tmp/group",
          entries: [] as LibraryEntry[],
          nextCursor: null as number | null,
        })),
        delete: vi.fn(async (_input: { projectId: ProjectId; relativePath: string }) => ({})),
        status: vi.fn(async () => ({
          root: "/tmp/group",
          remoteConfigured: false,
          lastPushAt: null,
          lastPushError: null,
        })),
      },
    },
    projects: {
      readFile: vi.fn(async (input: { relativePath: string }) => ({
        relativePath: input.relativePath,
        contents: "# Launch plan\n\nShip the parser first.\n",
        truncated: false,
        version: "1",
        encoding: "utf8",
        lineEnding: "lf",
      })),
      onFileChange: vi.fn(() => () => undefined),
    },
    pullRequests: {
      landing: vi.fn(async (_input: { repository: string; numbers: readonly number[] }) => ({
        landing: [] as { number: number; reason: "merge-queue" | "auto-merge" }[],
      })),
    },
    automation: {
      list: vi.fn(async () => ({ definitions: [] as unknown[], runs: [] })),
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
    contextMenu: {
      show: vi.fn(async (_items: readonly { id: string }[]) => null as string | null),
    },
    dialogs: { confirm: vi.fn(async (_message: string) => false) },
    git: { readWorkingTreeDiff: vi.fn(async () => ({ patch: "", truncated: false })) },
    shell: { openExternal: vi.fn(async () => undefined) },
  };
  return { api, projectAgentListeners };
});

vi.mock("~/nativeApi", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/nativeApi")>()),
  readNativeApi: () => harness.api,
  ensureNativeApi: () => harness.api,
  onNativeApiServerCapabilitiesChange: () => () => undefined,
  readNativeApiServerCapability: () => false,
}));

vi.mock("~/components/PluginLibrary", () => ({
  PluginLibrary: () => <div data-testid="plugin-library-stub">PluginLibrary stub</div>,
}));

import { toastManager } from "~/components/ui/toast";
import { makeProject, makeState, makeThread } from "~/storeTestFixtures";
import { useHubArtifactSeenStore } from "~/hubArtifactSeenStore";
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

function panelProps(): React.ComponentProps<typeof ProjectPanel> {
  return {
    open: true,
    variant: "docked",
    projectId: PROJECT_ID,
    projectName: "alpha",
    workspacePath: "/tmp/group",
    defaultModelSelection: { provider: "codex", model: "gpt-5-codex" },
    onOpenCoordinator: vi.fn(),
    onOpenThread: vi.fn(),
    onOpenThreadSplit: vi.fn(),
    onOpenAutomation: vi.fn(),
    onClose: vi.fn(),
  };
}

function renderPanel(overrides: Partial<React.ComponentProps<typeof ProjectPanel>> = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <ProjectPanel {...panelProps()} {...overrides} />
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
    useHubArtifactSeenStore.setState(useHubArtifactSeenStore.getInitialState(), true);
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

    await page.getByRole("button", { name: "View options" }).click();
    await page.getByRole("menuitem", { name: "Hub settings" }).click();
    await vi.waitFor(() => expect(document.body.textContent).toContain("General"));
    await expect.element(page.getByRole("textbox", { name: "Hub name" })).toHaveValue("alpha");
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

function dispatchedCommands(type: string) {
  return (harness.api.orchestration.dispatchCommand.mock.calls as unknown[][])
    .map(([command]) => command as { type: string; threadId: ThreadId })
    .filter((command) => command.type === type);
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
      threadShellById: {},
    });
    useHubViewStateStore.setState(useHubViewStateStore.getInitialState(), true);
    useHubArtifactSeenStore.setState(useHubArtifactSeenStore.getInitialState(), true);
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

  it("shows the Library in Context with the hub documents in its table", async () => {
    await renderPanel();
    await page.getByRole("tab", { name: "Context" }).click();
    await expect.element(page.getByRole("region", { name: "Context" })).toBeInTheDocument();
    const library = page.getByTestId("hub-context-library");
    await expect.element(library.getByRole("button", { name: "Edit instructions" })).toBeVisible();
    for (const name of [/^Memory/, /^Decisions/, /^Playbook/]) {
      await expect.element(library.getByRole("button", { name })).toBeVisible();
    }
    await library.getByRole("button", { name: "New", exact: true }).click();
    await expect
      .element(page.getByRole("menuitem", { name: "Link repository" }))
      .toBeInTheDocument();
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

  it("previews a reported result and finds it by search", async () => {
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
    await renderPanel({ onOpenThread, isCoordinatorThreadActive: true });
    await page.getByTestId("hub-threads-search").fill("smoke");
    await page.getByText("Smoke tests passed").click();
    expect(onOpenThread).toHaveBeenCalledExactlyOnceWith(worker.id);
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

  it("shows waiting badge on Threads tab, filters via search, and collapses Resolved", async () => {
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
    await expect.element(page.getByTestId("hub-threads-waiting-badge")).not.toBeInTheDocument();
    await page.getByRole("tab", { name: "Context" }).click();
    await expect.element(page.getByTestId("hub-threads-waiting-badge")).toHaveTextContent("1");
    await page.getByRole("tab", { name: /^Threads/ }).click();
    await expect.element(page.getByText("Ready for review", { exact: true })).toBeVisible();
    await expect.element(page.getByText("Polish dark mode")).toBeVisible();

    await page.getByRole("button", { name: /Resolved/ }).click();
    await expect.element(page.getByText("Old finished task")).toBeVisible();

    await page.getByTestId("hub-threads-search").fill("dark mode");
    await expect.element(page.getByText("Polish dark mode")).toBeVisible();
    await expect.element(page.getByText("Approve migration")).not.toBeInTheDocument();
  });

  it("resolves a thread from its row menu and lowers the Threads count", async () => {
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

    await page.getByRole("button", { name: /^Fix worker completion summaries/ }).hover();
    await page.getByTestId("hub-thread-menu").click();
    await page.getByRole("menuitem", { name: "Resolve" }).click();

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

  it("deletes a thread with Backspace in its menu only after the user confirms", async () => {
    const target = makeThreadSummary(ThreadId.makeUnsafe("thread-delete"), { title: "Delete me" });
    const other = makeThreadSummary(ThreadId.makeUnsafe("thread-keep"), { title: "Keep me" });
    setSidebarSummaries([target, other]);
    useStore.setState({
      threadShellById:
        makeState(makeThread({ id: target.id, projectId: PROJECT_ID })).threadShellById ?? {},
    });
    await renderPanel();

    const openMenu = async () => {
      await page.getByRole("button", { name: /^Delete me/ }).click({ button: "right" });
      await expect.element(page.getByRole("menuitem", { name: "Delete" })).toBeVisible();
    };
    await openMenu();
    await userEvent.keyboard("{Backspace}");
    await vi.waitFor(() => expect(harness.api.dialogs.confirm).toHaveBeenCalledOnce());
    expect(harness.api.dialogs.confirm.mock.calls[0]![0]).toContain("Delete me");
    await expect.element(page.getByRole("menu")).not.toBeInTheDocument();
    expect(dispatchedCommands("thread.delete")).toEqual([]);

    harness.api.dialogs.confirm.mockResolvedValueOnce(true);
    await openMenu();
    await userEvent.keyboard("{Backspace}");
    await vi.waitFor(() => expect(dispatchedCommands("thread.delete")).toHaveLength(1));
    expect(dispatchedCommands("thread.delete")[0]!.threadId).toBe(target.id);
  });

  it("resolves exactly the selected threads and leaves selection", async () => {
    const threads = ["One", "Two", "Three"].map((title) =>
      makeThreadSummary(ThreadId.makeUnsafe(`thread-${title}`), { title: `Task ${title}` }),
    );
    setSidebarSummaries(threads);
    await renderPanel();

    await page.getByRole("checkbox", { name: "Select Task One" }).click();
    await page.getByRole("checkbox", { name: "Select Task Three" }).click();
    await expect.element(page.getByRole("status")).toHaveTextContent("2 selected");
    await page.getByRole("button", { name: "Resolve", exact: true }).click();

    await vi.waitFor(() =>
      expect(
        dispatchedCommands("thread.archive")
          .map((command) => command.threadId)
          .toSorted(),
      ).toEqual([threads[0]!.id, threads[2]!.id].toSorted()),
    );
    await expect.element(page.getByTestId("hub-threads-search")).toBeVisible();
  });

  it("runs a row menu shortcut once instead of moving the menu highlight", async () => {
    const worker = makeThreadSummary(ThreadId.makeUnsafe("thread-pin"), { title: "Pin me" });
    setSidebarSummaries([worker]);
    await renderPanel();
    const bucket = () =>
      document.querySelector("[data-hub-thread-bucket]")?.getAttribute("data-hub-thread-bucket");

    await page.getByRole("button", { name: /^Pin me/ }).click({ button: "right" });
    await expect.element(page.getByRole("menuitem", { name: "Pin" })).toBeVisible();
    await userEvent.keyboard("p");
    await vi.waitFor(() => expect(bucket()).toBe("pinned"));
    await expect.element(page.getByRole("menu")).not.toBeInTheDocument();

    await page.getByRole("button", { name: /^Pin me/ }).click({ button: "right" });
    await expect.element(page.getByRole("menuitem", { name: "Rename" })).toBeVisible();
    await userEvent.keyboard("r");
    await expect.element(page.getByRole("dialog")).toBeVisible();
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

    await page.getByTestId("hub-panel-add-menu").click();
    await page.getByTestId("hub-panel-new-thread").click();
    expect(onCreateThread).toHaveBeenCalledTimes(1);
    expect(onOpenCoordinator).not.toHaveBeenCalled();

    await page.getByRole("tab", { name: "Context" }).click();
    await page.getByTestId("hub-panel-add-menu").click();
    await page.getByTestId("hub-panel-new-thread").click();
    expect(onCreateThread).toHaveBeenCalledTimes(2);
  });

  const threadIds = () =>
    [...document.querySelectorAll('[data-hub-thread-bucket="idle"] button[aria-labelledby]')].map(
      (button) => button.querySelector("span[id]")?.textContent,
    );

  it("collapses a long group behind Show more with the hidden count", async () => {
    const workers = Array.from({ length: 8 }, (_, index) =>
      makeThreadSummary(ThreadId.makeUnsafe(`thread-long-${index}`), {
        title: `Task ${index}`,
        updatedAt: minutesAgo(index + 1),
      }),
    );
    setSidebarSummaries(workers);
    await renderPanel();

    const showMore = page.getByTestId("hub-threads-show-more");
    await expect.element(showMore).toHaveTextContent("Show more· 3");
    await expect.element(showMore).toHaveAttribute("aria-expanded", "false");
    expect(threadIds()).toEqual(["Task 0", "Task 1", "Task 2", "Task 3", "Task 4"]);

    (showMore.element() as HTMLElement).focus();
    await userEvent.keyboard("{Enter}");
    await expect.element(page.getByText("Task 7")).toBeVisible();
    expect(threadIds()).toHaveLength(8);

    await showMore.click();
    await expect.element(page.getByText("Task 7")).not.toBeInTheDocument();
  });

  it("reopens an archived worker of a linked project, whose task is also closed", async () => {
    const linkedProjectId = ProjectId.makeUnsafe("linked-project");
    const worker = makeThreadSummary(ThreadId.makeUnsafe("linked-worker"), {
      title: "Upgrade the client",
      projectId: linkedProjectId,
      archivedAt: minutesAgo(3),
    });
    const task = {
      id: ProjectTaskId.makeUnsafe("linked-task"),
      projectId: PROJECT_ID,
      status: "done",
      revision: 1,
      assignedThreadId: worker.id,
    };
    harness.api.projectAgent.listTasks.mockResolvedValueOnce({ tasks: [task] });
    harness.api.projectAgent.updateTask.mockResolvedValue({ ...task, status: "ready" });
    setSidebarSummaries([worker]);
    await renderPanel();

    await page.getByRole("button", { name: /Resolved/ }).click();
    await page.getByRole("button", { name: /^Upgrade the client/ }).click({ button: "right" });
    await expect.element(page.getByRole("menuitem", { name: "Reopen" })).toBeVisible();
    await expect.element(page.getByRole("menuitem", { name: "Resolve" })).not.toBeInTheDocument();
    await page.getByRole("menuitem", { name: "Reopen" }).click();

    await vi.waitFor(() => {
      expect(harness.api.projectAgent.updateTask).toHaveBeenCalledWith(
        expect.objectContaining({ taskId: task.id, status: "ready", archived: false }),
      );
      expect(harness.api.orchestration.dispatchCommand).toHaveBeenCalledWith(
        expect.objectContaining({ type: "thread.unarchive", threadId: worker.id }),
      );
    });
  });

  it("undoes a resolved task with the revision that resolving saved", async () => {
    const worker = makeThreadSummary(ThreadId.makeUnsafe("task-worker"), { title: "Write docs" });
    const task = {
      id: ProjectTaskId.makeUnsafe("undo-task"),
      projectId: PROJECT_ID,
      status: "review",
      revision: 4,
      assignedThreadId: worker.id,
    };
    harness.api.projectAgent.listTasks.mockResolvedValueOnce({ tasks: [task] });
    harness.api.projectAgent.updateTask.mockResolvedValue(task);
    const addToast = vi.spyOn(toastManager, "add");
    setSidebarSummaries([worker]);
    await renderPanel();

    await page.getByRole("button", { name: /^Write docs/ }).hover();
    await page.getByTestId("hub-thread-menu").click();
    await page.getByRole("menuitem", { name: "Resolve" }).click();
    await vi.waitFor(() => expect(addToast).toHaveBeenCalledOnce());
    await addToast.mock.calls[0]![0].data!.archiveUndo!.onUndo();

    expect(harness.api.projectAgent.updateTask.mock.calls.map(([input]) => input)).toEqual([
      expect.objectContaining({ status: "done", expectedRevision: 4 }),
      expect.objectContaining({ status: "ready", expectedRevision: 5 }),
    ]);
    addToast.mockRestore();
  });

  it("nests the pull request under its row and moves the row to Landing when GitHub says so", async () => {
    const pullRequest = {
      number: 12,
      title: "Add retries",
      url: "https://github.com/acme/demo/pull/12",
      baseBranch: "main",
      headBranch: "feat/retries",
      state: "open" as const,
      isDraft: false,
      mergeability: "mergeable" as const,
    };
    const worker = makeThreadSummary(ThreadId.makeUnsafe("thread-pr"), {
      title: "Add retries to the client",
      branch: "feat/retries",
      lastKnownPr: pullRequest,
      latestTurn: { ...runningTurn(), state: "completed", completedAt: minutesAgo(2) },
      lastVisitedAt: minutesAgo(9),
    });
    const landing = deferred<Awaited<ReturnType<typeof harness.api.pullRequests.landing>>>();
    harness.api.pullRequests.landing.mockReturnValueOnce(landing.promise);
    setSidebarSummaries([worker]);
    const onOpenPullRequest = vi.fn();
    const onOpenThread = vi.fn();
    await renderPanel({ onOpenPullRequest, onOpenThread });

    const bucket = () =>
      document.querySelector("[data-hub-thread-bucket]")?.getAttribute("data-hub-thread-bucket");
    await expect.element(page.getByRole("link", { name: /#12/ })).toBeVisible();
    expect(bucket()).toBe("review");

    landing.resolve({ landing: [{ number: 12, reason: "merge-queue" }] });
    await expect.element(page.getByText("Queued to merge")).toBeVisible();
    expect(bucket()).toBe("landing");
    expect(harness.api.pullRequests.landing).toHaveBeenCalledWith({
      repository: "acme/demo",
      numbers: [12],
    });

    await page.getByRole("link", { name: /#12/ }).click();
    expect(onOpenPullRequest).toHaveBeenCalledExactlyOnceWith(pullRequest.url);
    expect(onOpenThread).not.toHaveBeenCalled();
  });

  it("opens Scheduled tasks as its own view from the + menu and returns to threads", async () => {
    harness.api.automation.list.mockResolvedValue({
      definitions: [
        {
          id: "nightly",
          projectId: PROJECT_ID,
          sourceThreadId: null,
          targetThreadId: null,
          name: "Nightly checks",
          schedule: { type: "manual" },
          enabled: true,
          archivedAt: null,
          nextRunAt: null,
        },
      ],
      runs: [],
    });
    setSidebarSummaries([makeThreadSummary(ThreadId.makeUnsafe("thread-1"), { title: "One" })]);
    const onOpenAutomation = vi.fn();
    await renderPanel({ onOpenAutomation });
    await expect.element(page.getByText("One", { exact: true })).toBeVisible();

    await page.getByTestId("hub-panel-add-menu").click();
    await page.getByTestId("hub-panel-open-scheduled").click();
    const tab = page.getByRole("tab", { name: "Scheduled" });
    await expect.element(tab).toHaveAttribute("aria-selected", "true");
    const view = page.getByRole("tabpanel", { name: "Scheduled" });
    await view.getByText("Nightly checks").click();
    expect(onOpenAutomation).toHaveBeenCalledExactlyOnceWith("nightly");

    await page.getByRole("button", { name: "Close Scheduled" }).click();
    await expect.element(tab).not.toBeInTheDocument();
    await expect.element(page.getByText("One", { exact: true })).toBeVisible();
    harness.api.automation.list.mockResolvedValue({ definitions: [], runs: [] });
  });

  it("reaches Scheduled tasks from a row when the dock owns the tab bar", async () => {
    const queryClient = new QueryClient();
    await render(
      <QueryClientProvider client={queryClient}>
        <div className="relative flex h-[600px] w-[420px] flex-col">
          <ProjectPanel {...panelProps()} variant="pane" hideHeader />
        </div>
      </QueryClientProvider>,
    );
    await page.getByTestId("hub-panel-scheduled-row").click();
    await expect
      .element(page.getByText(/^Ask the coordinator to put recurring work on a schedule/))
      .toBeVisible();
    await page.getByRole("button", { name: "Back to threads" }).click();
    await expect.element(page.getByTestId("hub-panel-scheduled-row")).toBeVisible();
  });

  const artifact = (name: string, modifiedAt: string): LibraryEntry => ({
    name,
    relativePath: `Artifacts/thread-1/${name}`,
    kind: "file",
    sizeBytes: 64,
    modifiedAt,
  });
  const listArtifacts = (entries: LibraryEntry[]) =>
    harness.api.projectAgent.library.list.mockImplementation(async (input) => ({
      root: "/tmp/group",
      entries: input.query ? entries : [],
      nextCursor: null,
    }));

  it("hides the Artifacts strip while there are no artifacts", async () => {
    listArtifacts([]);
    setSidebarSummaries([makeThreadSummary(ThreadId.makeUnsafe("thread-1"), { title: "One" })]);
    await renderPanel();
    await vi.waitFor(() => expect(harness.api.projectAgent.library.list).toHaveBeenCalled());
    await expect.element(page.getByText("One", { exact: true })).toBeVisible();
    await expect.element(page.getByTestId("hub-artifacts-strip")).not.toBeInTheDocument();
  });

  it("previews recent artifacts, marks later files New until opened, and returns to threads", async () => {
    const known = artifact("known.md", minutesAgo(60));
    listArtifacts([known]);
    const worker = makeThreadSummary(ThreadId.makeUnsafe("thread-1"), { title: "One" });
    setSidebarSummaries([worker]);
    await renderPanel();
    const strip = page.getByTestId("hub-artifacts-strip");
    await expect.element(strip.getByText("known.md")).toBeInTheDocument();
    await expect.element(page.getByTestId("hub-artifact-new")).not.toBeInTheDocument();

    listArtifacts([known, artifact("plan.md", minutesAgo(1))]);
    setSidebarSummaries([
      {
        ...worker,
        latestTurn: { ...runningTurn(), state: "completed", completedAt: minutesAgo(0) },
      },
    ]);
    const fresh = page.getByRole("button", { name: "Open plan.md, new" });
    await expect.element(fresh).toBeVisible();
    expect(page.getByTestId("hub-artifact").elements()[0]).toBe(fresh.element());

    await fresh.click();
    await expect.element(page.getByRole("heading", { name: "Launch plan" })).toBeVisible();
    await page.getByRole("button", { name: "Back to threads" }).click();
    await expect.element(strip.getByRole("button", { name: "Open plan.md" })).toBeVisible();
    await expect.element(page.getByTestId("hub-artifact-new")).not.toBeInTheDocument();
    listArtifacts([]);
  });

  it("deletes an artifact only after the user confirms", async () => {
    listArtifacts([artifact("plan.md", minutesAgo(1))]);
    setSidebarSummaries([makeThreadSummary(ThreadId.makeUnsafe("thread-1"), { title: "One" })]);
    await renderPanel();
    const deleteFromMenu = async () => {
      await page.getByRole("button", { name: "Actions for plan.md" }).click();
      await page.getByRole("menuitem", { name: "Delete" }).click();
    };

    await deleteFromMenu();
    await vi.waitFor(() => expect(harness.api.dialogs.confirm).toHaveBeenCalledOnce());
    await expect.element(page.getByRole("menu")).not.toBeInTheDocument();
    expect(harness.api.projectAgent.library.delete).not.toHaveBeenCalled();

    harness.api.dialogs.confirm.mockResolvedValueOnce(true);
    await deleteFromMenu();
    await vi.waitFor(() =>
      expect(harness.api.projectAgent.library.delete).toHaveBeenCalledExactlyOnceWith({
        projectId: PROJECT_ID,
        relativePath: "Artifacts/thread-1/plan.md",
      }),
    );
    listArtifacts([]);
  });

  const INITIAL_INSTRUCTION_READS = ["instructions card", "settings editor"].length;

  async function openInstructionsEditor() {
    await page.getByRole("tab", { name: "Context" }).click();
    await page.getByRole("button", { name: "Edit instructions" }).click();
    return page.getByRole("textbox", { name: "Hub instructions" });
  }

  async function reopenInstructionsEditor() {
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => page.getByRole("dialog").query()).toBeNull();
    await page.getByRole("button", { name: "Edit instructions" }).click();
  }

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
      return reads <= INITIAL_INSTRUCTION_READS
        ? Promise.resolve(makeDocumentRead("A", 1))
        : delayedRefresh.promise;
    });

    await renderPanel();
    const textarea = await openInstructionsEditor();
    await expect.element(textarea).toHaveValue("A");

    await reopenInstructionsEditor();
    await vi.waitFor(() => expect(reads).toBe(INITIAL_INSTRUCTION_READS + 1));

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
    const textarea = await openInstructionsEditor();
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
      return reads <= INITIAL_INSTRUCTION_READS
        ? Promise.resolve(makeDocumentRead("A", 1))
        : lateRead.promise;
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
    const textarea = await openInstructionsEditor();
    await expect.element(textarea).toHaveValue("A");

    await reopenInstructionsEditor();
    await vi.waitFor(() => expect(reads).toBe(INITIAL_INSTRUCTION_READS + 1));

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

  it("follows instructions that were saved outside this editor", async () => {
    let saved = makeDocumentRead("A", 1);
    harness.api.projectAgent.readDocument.mockImplementation((input?: { logicalPath: string }) =>
      Promise.resolve(input?.logicalPath === "instructions.md" ? saved : makeDocumentRead("", 1)),
    );
    await renderPanel();
    const textarea = await openInstructionsEditor();
    await expect.element(textarea).toHaveValue("A");

    saved = makeDocumentRead("Saved from the card", 2);
    for (const notify of harness.projectAgentListeners) {
      notify({ type: "document-head-updated", head: saved.head });
    }

    await expect.element(textarea).toHaveValue("Saved from the card");
  });

  it("cycles across waiting threads from the badge and navigates rows and search with the keyboard", async () => {
    const olderWaiting = makeThreadSummary(ThreadId.makeUnsafe("thread-wait-old"), {
      title: "Approve migration",
      hasPendingApprovals: true,
      updatedAt: minutesAgo(10),
    });
    const newerWaiting = makeThreadSummary(ThreadId.makeUnsafe("thread-wait-new"), {
      title: "Renew signing cert",
      hasPendingApprovals: true,
      updatedAt: minutesAgo(1),
    });
    const idle = makeThreadSummary(ThreadId.makeUnsafe("thread-idle-kbd"), {
      title: "Audit focus order",
      updatedAt: minutesAgo(20),
    });
    harness.api.projectAgent.listThreadIndex.mockResolvedValue(
      threadIndexEntries([olderWaiting.id, newerWaiting.id, idle.id]),
    );
    setSidebarSummaries([olderWaiting, newerWaiting, idle]);
    const onOpenThread = vi.fn();
    await renderPanel({ activeThreadId: newerWaiting.id, onOpenThread });

    await page.getByRole("tab", { name: "Context" }).click();
    await page.getByTestId("hub-threads-waiting-badge").click();
    expect(onOpenThread).toHaveBeenCalledExactlyOnceWith(olderWaiting.id);
    await page.getByRole("tab", { name: /^Threads/ }).click();

    const firstRow = page
      .getByRole("button", { name: /^Renew signing cert/ })
      .element() as HTMLElement;
    firstRow.focus();
    await userEvent.keyboard("{ArrowDown}");
    expect(document.activeElement?.textContent).toContain("Approve migration");
    await userEvent.keyboard("{ArrowUp}");
    expect(document.activeElement?.textContent).toContain("Renew signing cert");

    await userEvent.keyboard("/");
    const search = page.getByTestId("hub-threads-search");
    expect(document.activeElement).toBe(search.element());
    await search.fill("audit");
    await expect.element(search).toHaveValue("audit");
    await userEvent.keyboard("/");
    await expect.element(search).toHaveValue("audit/");
    await userEvent.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(search.element());

    const outerEscape = vi.fn();
    const onOuterKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) outerEscape();
    };
    window.addEventListener("keydown", onOuterKeyDown);
    try {
      await userEvent.keyboard("{Escape}");
      await expect.element(search).toHaveValue("");
      expect(outerEscape).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener("keydown", onOuterKeyDown);
    }
  });
});
