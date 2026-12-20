import "~/index.css";

import {
  ProjectAgentConfig,
  ProjectGoalId,
  ProjectId,
  ProjectTask,
  ProjectTaskId,
  ThreadId,
  type ProjectDocumentHead,
  type ProjectThreadIndexEntry,
  type ProjectAgentOverview,
  type ProjectAgentStreamEvent,
} from "@synara/contracts";
import { deferred } from "~/lib/pullRequestReactQuery.testUtils";
import { page } from "vitest/browser";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-react";

const PROJECT_ID = ProjectId.makeUnsafe("project-group-1");

const harness = vi.hoisted(() => {
  const listeners = new Set<(event: unknown) => void>();
  return {
    listeners,
    api: {
      projectAgent: {
        getOverview: vi.fn(),

        listTasks: vi.fn(async (_input?: { cursor?: string }) => ({
          tasks: [] as ProjectTask[],
          nextCursor: null as string | null,
        })),
        listActivity: vi.fn(async () => ({ activity: [], nextCursor: null })),
        listDocuments: vi.fn(async () => ({ documents: [] as ProjectDocumentHead[] })),
        listThreadIndex: vi.fn(async () => ({ threads: [] as ProjectThreadIndexEntry[] })),
        readDocument: vi.fn(),
        subscribe: vi.fn(async () => undefined),
        unsubscribe: vi.fn(async () => undefined),
        onEvent: vi.fn((listener: (event: unknown) => void) => {
          listeners.add(listener);
          return () => {
            listeners.delete(listener);
          };
        }),
      },
    },
  };
});

vi.mock("~/nativeApi", () => ({
  readNativeApi: () => harness.api,
  ensureNativeApi: () => harness.api,
}));

import {
  clearProjectAgentCacheForTests,
  prefetchProjectAgent,
  readCachedProjectAgentDocument,
  useProjectAgent,
} from "./useProjectAgent";

function overview(overrides: Partial<ProjectAgentOverview> = {}): ProjectAgentOverview {
  return {
    projectId: PROJECT_ID,
    configured: false,
    config: null,
    goal: null,
    digest: null,
    linkedProjectIds: [],
    blockers: [],
    recentOutcomes: [],
    coordinatorStatus: "unconfigured",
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
  harness.listeners.forEach((listener) => listener(event));
}

function Probe({
  enabled = true,
  projectId = PROJECT_ID,
}: {
  enabled?: boolean;
  projectId?: ProjectId;
}) {
  const agent = useProjectAgent({ projectId, enabled });
  return (
    <output data-testid="agent-probe">
      {JSON.stringify({
        configured: agent.overview?.configured ?? null,
        tasks: agent.tasks.length,
        threads: agent.threads.length,
        revisions: agent.documents.map((doc) => doc.revision),
        error: agent.error,
      })}
    </output>
  );
}

function workerIndex(): { threads: ProjectThreadIndexEntry[] } {
  return {
    threads: [
      {
        projectId: PROJECT_ID,
        threadId: ThreadId.makeUnsafe("worker-a"),
        excluded: false,
        archived: false,
        summaryStatus: "pending",
        lastUpdatedAt: null,
        lastSummarizedAt: null,
      },
    ],
  };
}

describe("useProjectAgent", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearProjectAgentCacheForTests();
    harness.listeners.clear();
    harness.api.projectAgent.getOverview.mockResolvedValue(overview());
  });

  it("drops the previous Hub index before a failed switch can expose a foreign worker", async () => {
    const other = ProjectId.makeUnsafe("hub-b");
    const api = harness.api.projectAgent;
    api.getOverview.mockResolvedValueOnce(overview({ configured: true, config: configPayload() }));
    api.listThreadIndex.mockResolvedValueOnce(workerIndex());
    const screen = await render(<Probe />);
    const output = page.getByTestId("agent-probe");
    await expect.element(output).toHaveTextContent('"threads":1');
    api.getOverview.mockResolvedValueOnce(
      overview({ projectId: other, configured: true, config: configPayload(other) }),
    );
    api.listTasks.mockRejectedValueOnce(new Error("offline"));
    api.listThreadIndex.mockRejectedValueOnce(new Error("no index"));
    await screen.rerender(<Probe projectId={other} />);
    await expect.element(output).toHaveTextContent("offline");
    await expect.element(output).toHaveTextContent('"threads":0');
    await screen.unmount();
  });

  it("ignores an earlier visit after A to B to A and keeps successful sections on retry", async () => {
    const api = harness.api.projectAgent;
    const delayed = deferred<{ threads: ProjectThreadIndexEntry[] }>();
    const other = ProjectId.makeUnsafe("hub-b");
    api.getOverview.mockResolvedValue(overview({ configured: true, config: configPayload() }));
    api.listThreadIndex.mockReturnValueOnce(delayed.promise);
    const screen = await render(<Probe />);
    const output = page.getByTestId("agent-probe");
    await vi.waitFor(() => expect(api.listThreadIndex).toHaveBeenCalledOnce());
    api.getOverview.mockResolvedValueOnce(overview({ projectId: other }));
    await screen.rerender(<Probe projectId={other} />);
    await expect.element(output).toHaveTextContent('"configured":false');
    api.listTasks.mockRejectedValueOnce(new Error("tasks unavailable"));
    api.listThreadIndex.mockResolvedValueOnce(workerIndex());
    await screen.rerender(<Probe />);
    await expect.element(output).toHaveTextContent("tasks unavailable");
    delayed.resolve({ threads: [] });
    await delayed.promise;
    await new Promise((resolve) => requestAnimationFrame(resolve));
    await expect.element(output).toHaveTextContent('"threads":1');
    await screen.unmount();
    expect(harness.listeners.size).toBe(0);
  });

  it("keeps the newest revision per document when a listing races streamed edits", async () => {
    const api = harness.api.projectAgent;
    const pending = deferred<{ documents: ProjectDocumentHead[] }>();
    const head = (logicalPath: string, revision: number): ProjectDocumentHead => ({
      projectId: PROJECT_ID,
      logicalPath,
      revision,
      contentHash: "hash",
      diskHash: null,
      conflictPending: false,
      updatedAt: "2026-09-01T00:00:00.000Z",
    });
    api.getOverview.mockResolvedValueOnce(overview({ configured: true, config: configPayload() }));
    api.listDocuments.mockReturnValueOnce(pending.promise);
    const screen = await render(<Probe />);
    await vi.waitFor(() => expect(api.listDocuments).toHaveBeenCalledOnce());
    for (const [path, revision] of [
      ["instructions.md", 3],
      ["decisions.md", 1],
      ["instructions.md", 2],
    ] as const) {
      emitProjectAgentEvent({ type: "document-head-updated", head: head(path, revision) });
    }
    const output = page.getByTestId("agent-probe");
    await expect.element(output).toHaveTextContent('"revisions":[3,1]');
    pending.resolve({ documents: [head("instructions.md", 2), head("decisions.md", 4)] });
    await expect.element(output).toHaveTextContent('"revisions":[3,4]');
    await screen.unmount();
  });

  it("derives configured and loads the lists on the first config-upserted", async () => {
    harness.api.projectAgent.getOverview
      .mockResolvedValueOnce(overview())
      .mockResolvedValue(
        overview({ configured: true, config: configPayload(), coordinatorStatus: "idle" }),
      );
    await render(<Probe />);
    await vi.waitFor(() => expect(harness.api.projectAgent.getOverview).toHaveBeenCalledOnce());

    emitProjectAgentEvent({ type: "config-upserted", config: configPayload() });

    await expect.element(page.getByTestId("agent-probe")).toHaveTextContent('"configured":true');
    await vi.waitFor(() => {
      expect(harness.api.projectAgent.listTasks).toHaveBeenCalledOnce();
      expect(harness.api.projectAgent.listThreadIndex).toHaveBeenCalledOnce();
      expect(harness.api.projectAgent.listActivity).toHaveBeenCalledOnce();
      expect(harness.api.projectAgent.listDocuments).toHaveBeenCalledOnce();
    });
    expect(harness.api.projectAgent.getOverview).toHaveBeenCalledTimes(2);
  });

  it("refreshes only the thread index on later config and task upserts", async () => {
    harness.api.projectAgent.getOverview.mockResolvedValue(
      overview({ configured: true, config: configPayload(), coordinatorStatus: "idle" }),
    );
    await render(<Probe />);
    await vi.waitFor(() => expect(harness.api.projectAgent.listTasks).toHaveBeenCalledOnce());
    expect(harness.api.projectAgent.listThreadIndex).toHaveBeenCalledOnce();

    emitProjectAgentEvent({ type: "config-upserted", config: configPayload() });
    await vi.waitFor(() =>
      expect(harness.api.projectAgent.listThreadIndex).toHaveBeenCalledTimes(2),
    );
    expect(harness.api.projectAgent.listTasks).toHaveBeenCalledOnce();

    const task = ProjectTask.makeUnsafe({
      id: ProjectTaskId.makeUnsafe("task-1"),
      projectId: PROJECT_ID,
      goalId: ProjectGoalId.makeUnsafe("goal-1"),
      title: "write tests",
      description: null,
      acceptanceCriteria: null,
      status: "running",
      dependsOnTaskIds: [],
      assignedThreadId: ThreadId.makeUnsafe("thread-worker-1"),
      repairCount: 0,
      archivedAt: null,
      revision: 1,
      createdAt: "2026-09-01T00:00:00.000Z",
      updatedAt: "2026-09-01T00:00:00.000Z",
    });
    emitProjectAgentEvent({ type: "task-upserted", task });
    await vi.waitFor(() =>
      expect(harness.api.projectAgent.listThreadIndex).toHaveBeenCalledTimes(3),
    );
    await expect.element(page.getByTestId("agent-probe")).toHaveTextContent('"tasks":1');
  });

  it("keeps the first instance subscribed when a second instance unmounts", async () => {
    const first = await render(<Probe />);
    const second = await render(<Probe />);
    await vi.waitFor(() => expect(harness.api.projectAgent.subscribe).toHaveBeenCalledTimes(2));
    const listenersBefore = harness.listeners.size;
    expect(listenersBefore).toBe(2);

    await second.unmount();
    expect(harness.api.projectAgent.unsubscribe).toHaveBeenCalledTimes(1);
    expect(harness.listeners.size).toBe(1);

    harness.api.projectAgent.getOverview.mockResolvedValue(
      overview({ configured: true, config: configPayload(), coordinatorStatus: "idle" }),
    );
    emitProjectAgentEvent({ type: "config-upserted", config: configPayload() });
    await expect.element(page.getByTestId("agent-probe")).toHaveTextContent('"configured":true');

    await first.unmount();
    expect(harness.api.projectAgent.unsubscribe).toHaveBeenCalledTimes(2);
    expect(harness.listeners.size).toBe(0);
  });

  it("keeps a task-list error visible after a stream snapshot arrives", async () => {
    const api = harness.api.projectAgent;
    const configuredOverview = overview({
      configured: true,
      config: configPayload(),
      coordinatorStatus: "idle",
    });
    api.getOverview.mockResolvedValue(configuredOverview);
    api.listTasks.mockRejectedValueOnce(new Error("task list failed"));

    const screen = await render(<Probe />);
    const output = page.getByTestId("agent-probe");
    await expect.element(output).toHaveTextContent('"error":"task list failed"');

    emitProjectAgentEvent({ type: "snapshot", overview: configuredOverview });
    await new Promise((resolve) => requestAnimationFrame(resolve));
    await expect.element(output).toHaveTextContent('"error":"task list failed"');

    await screen.unmount();
  });

  it("paginates through all task pages so assignments beyond the first 50 rows load", async () => {
    const api = harness.api.projectAgent;
    api.getOverview.mockResolvedValue(
      overview({ configured: true, config: configPayload(), coordinatorStatus: "idle" }),
    );
    const allTasks = Array.from({ length: 51 }, (_, index) =>
      ProjectTask.makeUnsafe({
        id: ProjectTaskId.makeUnsafe(`task-${index}`),
        projectId: PROJECT_ID,
        goalId: ProjectGoalId.makeUnsafe("goal-1"),
        title: `Task ${index}`,
        description: null,
        acceptanceCriteria: null,
        status: "ready",
        dependsOnTaskIds: [],
        assignedThreadId: ThreadId.makeUnsafe(`worker-${index}`),
        repairCount: 0,
        archivedAt: null,
        revision: 1,
        createdAt: "2026-09-01T00:00:00.000Z",
        updatedAt: "2026-09-01T00:00:00.000Z",
      }),
    );
    api.listTasks.mockImplementation(async (input?: { cursor?: string }) =>
      input?.cursor
        ? { tasks: allTasks.slice(50), nextCursor: null }
        : { tasks: allTasks.slice(0, 50), nextCursor: "page-2" },
    );

    const screen = await render(<Probe />);
    const output = page.getByTestId("agent-probe");
    await expect.element(output).toHaveTextContent('"tasks":51');
    expect(api.listTasks).toHaveBeenCalledTimes(2);
    await screen.unmount();
  });

  it("does not let a delayed unconfigured hover prefetch overwrite a newly configured cache entry", async () => {
    const delayedPrefetch = deferred<ProjectAgentOverview>();
    const configuredOverview = overview({
      configured: true,
      config: ProjectAgentConfig.makeUnsafe({ ...configPayload(), revision: 2 }),
      coordinatorStatus: "idle",
    });
    harness.api.projectAgent.getOverview
      .mockReturnValueOnce(delayedPrefetch.promise)
      .mockResolvedValue(configuredOverview);

    prefetchProjectAgent(PROJECT_ID);
    const first = await render(<Probe />);
    await expect.element(page.getByTestId("agent-probe")).toHaveTextContent('"configured":true');
    await first.unmount();

    delayedPrefetch.resolve(overview({ configured: false, config: null }));
    await delayedPrefetch.promise;
    await new Promise((resolve) => setTimeout(resolve, 20));

    harness.api.projectAgent.getOverview.mockReturnValue(new Promise(() => {}));
    const remount = await render(<Probe />);
    await expect.element(page.getByTestId("agent-probe")).toHaveTextContent('"configured":true');
    await remount.unmount();
  });

  it("keeps the newer document revision in cache when overlapping reads resolve out of order", async () => {
    const slowRead = deferred<{
      head: ProjectDocumentHead;
      document: { logicalPath: string; content: string; revision: number };
      history: [];
    }>();
    const makeDoc = (content: string, revision: number) => ({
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
      history: [] as [],
    });
    harness.api.projectAgent.getOverview.mockResolvedValue(
      overview({ configured: true, config: configPayload(), coordinatorStatus: "idle" }),
    );
    harness.api.projectAgent.readDocument
      .mockReturnValueOnce(slowRead.promise)
      .mockResolvedValueOnce(makeDoc("B", 2));

    let readDoc!: (logicalPath: string) => Promise<unknown>;
    function DocProbe() {
      const agent = useProjectAgent({ projectId: PROJECT_ID, enabled: true });
      readDoc = agent.readDocument;
      return (
        <output data-testid="doc-probe">{agent.overview?.configured ? "ready" : "loading"}</output>
      );
    }

    const screen = await render(<DocProbe />);
    await expect.element(page.getByTestId("doc-probe")).toHaveTextContent("ready");

    const first = readDoc("instructions.md");
    await readDoc("instructions.md");
    expect(readCachedProjectAgentDocument(PROJECT_ID, "instructions.md")?.document.revision).toBe(
      2,
    );

    slowRead.resolve(makeDoc("A", 1));
    await first;
    expect(readCachedProjectAgentDocument(PROJECT_ID, "instructions.md")?.document.revision).toBe(
      2,
    );
    await screen.unmount();
  });

  it("reloads tasks when a reconnect snapshot arrives after offline task updates", async () => {
    const taskAtRevision = (revision: number) =>
      ProjectTask.makeUnsafe({
        id: ProjectTaskId.makeUnsafe("task-offline"),
        projectId: PROJECT_ID,
        goalId: ProjectGoalId.makeUnsafe("goal-1"),
        title: "offline updated task",
        description: null,
        acceptanceCriteria: null,
        status: "ready",
        dependsOnTaskIds: [],
        assignedThreadId: ThreadId.makeUnsafe("thread-worker-1"),
        repairCount: 0,
        archivedAt: null,
        revision,
        createdAt: "2026-09-01T00:00:00.000Z",
        updatedAt: "2026-09-01T00:00:00.000Z",
      });
    const configuredOverview = overview({
      configured: true,
      config: configPayload(),
      coordinatorStatus: "idle",
    });
    harness.api.projectAgent.getOverview.mockResolvedValue(configuredOverview);
    harness.api.projectAgent.listTasks
      .mockResolvedValueOnce({ tasks: [taskAtRevision(1)], nextCursor: null })
      .mockResolvedValueOnce({ tasks: [taskAtRevision(2)], nextCursor: null });

    function TaskRevisionProbe() {
      const agent = useProjectAgent({ projectId: PROJECT_ID, enabled: true });
      return (
        <output data-testid="task-rev-probe">
          {JSON.stringify(agent.tasks.map((task) => task.revision))}
        </output>
      );
    }

    const screen = await render(<TaskRevisionProbe />);
    const output = page.getByTestId("task-rev-probe");
    await expect.element(output).toHaveTextContent("[1]");

    emitProjectAgentEvent({ type: "snapshot", overview: configuredOverview });
    await expect.element(output).toHaveTextContent("[2]");
    await screen.unmount();
  });
});
