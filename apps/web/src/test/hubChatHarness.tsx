import {
  ApprovalRequestId,
  COMPUTER_WS_METHODS,
  DEVICE_WS_METHODS,
  EventId,
  MessageId,
  ORCHESTRATION_WS_METHODS,
  ProjectId,
  ThreadId,
  TurnId,
  WS_METHODS,
  type ClientOrchestrationCommand,
  type HubWorkItem,
  type OrchestrationReadModel,
  type ProjectAgentOverview,
} from "@synara/contracts";
import { RouterProvider, createMemoryHistory } from "@tanstack/react-router";
import { ws } from "msw";
import { setupWorker } from "msw/browser";
import { page } from "vitest/browser";
import { expect, vi } from "vitest";
import { render } from "vitest-browser-react";

import { INFINITY_ANNOUNCEMENT_STORAGE_KEY } from "../components/infinity/InfinityAnnouncement";
import { useProjectAgentSummariesStore } from "../components/chat/project/useProjectAgentSummaries";
import { useComposerDraftStore } from "../composerDraftStore";
import { restartMatesLiveSync, useMatesStore } from "../mates/matesStore";
import { getRouter } from "../router";
import { useStore } from "../store";
import { resetRetainedThreadDetailSubscriptionsForTests } from "../threadDetailSubscriptionRetention";
import { resetWsNativeApiForTest } from "../wsNativeApi";
import {
  createBrowserTestServerConfig,
  createBrowserTestServerSettings,
  createFullscreenTestHost,
} from "./browserHarness";
import {
  createShellSnapshotFromReadModel,
  flattenEffectRpcRequestPayload,
  readEffectRpcClientMessage,
  sendEffectRpcChunk,
  sendEffectRpcExit,
} from "./effectRpcWebSocketMock";

export const HUB_ID = ProjectId.makeUnsafe("hub-project");
export const REPOSITORY_ID = ProjectId.makeUnsafe("repository-web");
export const OTHER_REPOSITORY_ID = ProjectId.makeUnsafe("repository-api");
export const COORDINATOR_ID = ThreadId.makeUnsafe("hub-coordinator");
export const WORKER_ID = ThreadId.makeUnsafe("hub-worker");
export const QUESTION_ID = ApprovalRequestId.makeUnsafe("worker-question");
const NOW = "2026-10-02T12:00:00.000Z";
const MODEL = { provider: "codex", model: "gpt-5-codex" } as const;

type ReadThread = OrchestrationReadModel["threads"][number];
type ReadMessage = ReadThread["messages"][number];
type RpcClient = Parameters<typeof sendEffectRpcChunk>[0];
type Command<T extends ClientOrchestrationCommand["type"]> = Extract<
  ClientOrchestrationCommand,
  { type: T }
>;

export function hubMessage(id: string, role: "user" | "assistant", text: string): ReadMessage {
  return {
    id: MessageId.makeUnsafe(id),
    role,
    text,
    attachments: [],
    turnId: role === "assistant" ? TurnId.makeUnsafe(`turn-${id}`) : null,
    streaming: false,
    source: "native",
    createdAt: NOW,
    updatedAt: NOW,
  };
}

function thread(id: ThreadId, title: string, messages: ReadMessage[]): ReadThread {
  return {
    id,
    projectId: HUB_ID,
    title,
    modelSelection: MODEL,
    runtimeMode: "approval-required",
    interactionMode: "default",
    envMode: "local",
    branch: null,
    worktreePath: null,
    handoff: null,
    latestTurn: null,
    createdAt: NOW,
    updatedAt: NOW,
    archivedAt: null,
    deletedAt: null,
    messages,
    proposedPlans: [],
    activities: [],
    checkpoints: [],
    session: {
      threadId: id,
      status: "ready",
      providerName: "codex",
      providerInstanceId: "codex",
      runtimeMode: "approval-required",
      activeTurnId: null,
      lastError: null,
      updatedAt: NOW,
    },
  };
}

export function workerQuestionThread(): ReadThread {
  return {
    ...thread(WORKER_ID, "Repair the sign-in redirect", [
      hubMessage("worker-request", "user", "Repair the redirect."),
    ]),
    hasPendingUserInput: true,
    activities: [
      {
        id: EventId.makeUnsafe("question-requested"),
        createdAt: NOW,
        kind: "user-input.requested",
        summary: "Question",
        tone: "info",
        turnId: null,
        payload: {
          requestId: QUESTION_ID,
          lifecycleGeneration: "generation-1",
          questions: [
            {
              id: "release",
              header: "Release",
              question: "Ship the redirect fix on its own?",
              options: [
                {
                  label: "Ship it alone (Recommended)",
                  description: "Opens one small pull request today.",
                },
                { label: "Hold", description: "Waits for the wider sign-in update." },
              ],
            },
          ],
        },
      },
    ],
  };
}

const NOOP_STREAMS = new Set<string>([
  WS_METHODS.subscribeServerProviderStatuses,
  WS_METHODS.subscribeServerSettings,
  WS_METHODS.subscribeServerKeepAwake,
  WS_METHODS.subscribeTerminalEvents,
  WS_METHODS.subscribeOrchestrationDomainEvents,
  WS_METHODS.subscribeProjectDevServerEvents,
  WS_METHODS.subscribeAutomationEvents,
  WS_METHODS.subscribeTodoEvents,
  WS_METHODS.subscribeMatesEvents,
  WS_METHODS.subscribeInboxRecapsEvents,
  DEVICE_WS_METHODS.subscribeEvents,
  COMPUTER_WS_METHODS.subscribeEvents,
]);

const STATIC_RESULTS: Record<string, unknown> = {
  [WS_METHODS.accountStatus]: { state: "signed-out" },
  [WS_METHODS.serverListMcpConnectorProposals]: [],
  [WS_METHODS.providerListModels]: { models: [], source: "unsupported", cached: false },
  [WS_METHODS.projectsListDevServers]: { servers: [] },
  [WS_METHODS.automationList]: { definitions: [], runs: [] },
  [WS_METHODS.todoList]: { todos: [] },
  [WS_METHODS.githubInboxList]: {
    viewer: null,
    items: [],
    errors: [],
    repositoryBatches: [],
    rateLimit: null,
    reviewRequestedCount: 0,
    reviewRequestedCountIncomplete: false,
  },
  [WS_METHODS.projectsSearchEntries]: { entries: [], truncated: false },
  [WS_METHODS.projectAgentListTasks]: { tasks: [], nextCursor: null },
  [WS_METHODS.projectAgentListActivity]: { activity: [], nextCursor: null },
  [WS_METHODS.projectAgentListDocuments]: { documents: [] },
  [WS_METHODS.projectAgentListThreadIndex]: { threads: [] },
  [WS_METHODS.matesList]: {
    mates: [],
    settings: useMatesStore.getInitialState().data.settings,
    delegations: [],
    tasks: [],
    reactions: [],
  },
  [DEVICE_WS_METHODS.getThreadState]: { attachedDeviceUdid: null, devices: [] },
  [COMPUTER_WS_METHODS.getStatus]: { available: false, reason: "test" },
};

export function createHubServer(input: {
  readonly messages: ReadMessage[];
  readonly worker?: ReadThread;
}) {
  let sequence = 1;
  let threads: ReadThread[] = [
    thread(COORDINATOR_ID, "Website hub", input.messages),
    ...(input.worker ? [input.worker] : []),
  ];
  let linkedProjectIds: ProjectId[] = [REPOSITORY_ID];
  let workItems: HubWorkItem[] = [];
  const starts: Command<"thread.turn.start">[] = [];
  const answers: Command<"thread.user-input.respond">[] = [];
  const links: ProjectId[] = [];
  const streams = new Map<string, { client: RpcClient; requestId: string }>();

  const snapshot = (): OrchestrationReadModel => ({
    snapshotSequence: sequence,
    spaces: [],
    updatedAt: NOW,
    projects: [
      { id: HUB_ID, kind: "group" as const, title: "Website hub" },
      { id: REPOSITORY_ID, kind: "project" as const, title: "web-app" },
      { id: OTHER_REPOSITORY_ID, kind: "project" as const, title: "api-server" },
    ].map((project) => ({
      ...project,
      workspaceRoot: `/repo/${project.title.replace(" ", "-")}`,
      defaultModelSelection: MODEL,
      scripts: [],
      createdAt: NOW,
      updatedAt: NOW,
      deletedAt: null,
    })),
    threads,
  });
  const overview = (): ProjectAgentOverview => ({
    projectId: HUB_ID,
    configured: true,
    config: {
      projectId: HUB_ID,
      coordinatorThreadId: COORDINATOR_ID,
      coordinatorName: "Website hub",
      coordinatorModelSelection: MODEL,
      limits: {
        maxConcurrentWorkers: 3,
        maxNewWorkersPerTurn: 8,
        maxWorkerCreationsPerGoal: 40,
        maxAutomaticContinuationsPerGoal: 20,
        maxRepairRoundsPerTask: 2,
      },
      captureEnabled: true,
      enabled: true,
      automationId: null,
      revision: 1,
      createdAt: NOW,
      updatedAt: NOW,
      disabledAt: null,
    },
    linkedProjectIds,
    hubWorkItems: workItems,
    goal: null,
    digest: null,
    blockers: [],
    recentOutcomes: [],
    coordinatorStatus: "idle",
  });

  const publish = () => {
    sequence += 1;
    const current = snapshot();
    for (const [key, { client, requestId }] of streams) {
      if (key === "shell") {
        sendEffectRpcChunk(client, requestId, {
          kind: "snapshot",
          snapshot: createShellSnapshotFromReadModel(current),
        });
        continue;
      }
      const detail = threads.find((entry) => `thread:${entry.id}` === key);
      if (detail)
        sendEffectRpcChunk(client, requestId, {
          kind: "snapshot",
          snapshot: { snapshotSequence: sequence, thread: detail },
        });
    }
  };
  const updateThread = (id: ThreadId, change: (current: ReadThread) => ReadThread) => {
    threads = threads.map((entry) => (entry.id === id ? change(entry) : entry));
    publish();
  };

  const dispatch = (command: ClientOrchestrationCommand) => {
    if (command.type === "thread.turn.start") {
      starts.push(command);
      updateThread(command.threadId, (current) => ({
        ...current,
        messages: [
          ...current.messages,
          hubMessage(command.message.messageId, "user", command.message.text),
        ],
      }));
    }
    if (command.type === "thread.user-input.respond") {
      answers.push(command);
      updateThread(command.threadId, (current) => ({
        ...current,
        hasPendingUserInput: false,
        activities: [
          ...current.activities,
          {
            id: EventId.makeUnsafe("question-resolved"),
            createdAt: "2026-10-02T12:01:00.000Z",
            kind: "user-input.resolved",
            summary: "Answered",
            tone: "info",
            turnId: null,
            payload: {
              requestId: command.requestId,
              lifecycleGeneration: command.lifecycleGeneration ?? null,
              answers: Object.fromEntries(Object.entries(command.answers)),
            },
          },
        ],
      }));
    }
    return { sequence };
  };

  const resolve = (tag: string, body: Record<string, unknown>): unknown => {
    switch (tag) {
      case ORCHESTRATION_WS_METHODS.getShellSnapshot:
        return createShellSnapshotFromReadModel(snapshot());
      case ORCHESTRATION_WS_METHODS.getSnapshot:
        return snapshot();
      case ORCHESTRATION_WS_METHODS.dispatchCommand:
        return dispatch(body as unknown as ClientOrchestrationCommand);
      case WS_METHODS.serverGetConfig:
        return createBrowserTestServerConfig(NOW);
      case WS_METHODS.serverGetSettings:
        return createBrowserTestServerSettings(NOW);
      case WS_METHODS.projectAgentListSummaries:
        return {
          summaries: [
            {
              projectId: HUB_ID,
              configured: true,
              coordinatorName: "Website hub",
              coordinatorThreadId: COORDINATOR_ID,
              coordinatorIcon: null,
              coordinatorColor: null,
              coordinatorStatus: "idle",
              revision: 1,
              memberThreadIds: input.worker ? [WORKER_ID] : [],
              needsYouThreadIds: [],
              linkedProjectIds,
              hasGoal: true,
              instructionsConfigured: true,
            },
          ],
        };
      case WS_METHODS.projectAgentGetOverview:
        return overview();
      case WS_METHODS.projectAgentLinkProject: {
        const linked = body.linkedProjectId as ProjectId;
        links.push(linked);
        linkedProjectIds = [...linkedProjectIds, linked];
        return overview();
      }
      default:
        return STATIC_RESULTS[tag] ?? {};
    }
  };

  const subscribe = (client: RpcClient, requestId: string, body: Record<string, unknown>) => {
    const tag = body._tag as string;
    if (tag === WS_METHODS.subscribeServerLifecycle) {
      sendEffectRpcChunk(client, requestId, {
        type: "welcome",
        payload: { cwd: "/repo", projectName: "Website hub" },
      });
      return true;
    }
    if (tag === WS_METHODS.subscribeServerConfig) {
      sendEffectRpcChunk(client, requestId, {
        type: "snapshot",
        config: createBrowserTestServerConfig(NOW),
      });
      return true;
    }
    if (tag === WS_METHODS.subscribeProjectAgentEvents) {
      streams.set("hub", { client, requestId });
      return true;
    }
    if (tag === ORCHESTRATION_WS_METHODS.subscribeShell) {
      streams.set("shell", { client, requestId });
      sendEffectRpcChunk(client, requestId, {
        kind: "snapshot",
        snapshot: createShellSnapshotFromReadModel(snapshot()),
      });
      return true;
    }
    if (tag === ORCHESTRATION_WS_METHODS.subscribeThread) {
      streams.set(`thread:${String(body.threadId)}`, { client, requestId });
      const detail = threads.find((entry) => entry.id === body.threadId);
      if (detail)
        sendEffectRpcChunk(client, requestId, {
          kind: "snapshot",
          snapshot: { snapshotSequence: sequence, thread: detail },
        });
      return true;
    }
    return NOOP_STREAMS.has(tag);
  };

  return {
    starts,
    answers,
    links,
    resolve,
    subscribe,
    addWorkItem: (item: Partial<HubWorkItem> & Pick<HubWorkItem, "title" | "sourceMessageId">) => {
      const workItem: HubWorkItem = {
        id: `work-${workItems.length + 1}`,
        sourceThreadId: COORDINATOR_ID,
        workerThreadId: WORKER_ID,
        state: "working",
        queueReason: null,
        resultSummary: null,
        progress: null,
        revision: 0,
        createdAt: NOW,
        updatedAt: NOW,
        ...item,
      };
      workItems = [...workItems, workItem];
      const stream = streams.get("hub");
      if (stream)
        sendEffectRpcChunk(stream.client, stream.requestId, {
          type: "work-item-upserted",
          projectId: HUB_ID,
          workItem,
        });
    },
  };
}

export type HubServer = ReturnType<typeof createHubServer>;

let server: HubServer;

export const hubServerWorker = setupWorker(
  ws.link(/ws(s)?:\/\/.*/).addEventListener("connection", ({ client }) => {
    client.addEventListener("message", (event) => {
      if (typeof event.data !== "string") return;
      const parsed = readEffectRpcClientMessage(client, event.data);
      if (parsed.kind !== "request") return;
      const { id, tag, payload } = parsed.request;
      const body = flattenEffectRpcRequestPayload(tag, payload);
      if (server.subscribe(client, id, body)) return;
      sendEffectRpcExit(client, id, server.resolve(tag, body));
    });
  }),
);

export async function resetHubClient() {
  localStorage.clear();
  localStorage.setItem(INFINITY_ANNOUNCEMENT_STORAGE_KEY, JSON.stringify({ acknowledged: true }));
  useComposerDraftStore.setState(useComposerDraftStore.getInitialState(), true);
  useMatesStore.setState(useMatesStore.getInitialState(), true);
  useProjectAgentSummariesStore.setState(useProjectAgentSummariesStore.getInitialState(), true);
  resetRetainedThreadDetailSubscriptionsForTests();
  useStore.setState(useStore.getInitialState(), true);
  await resetWsNativeApiForTest();
}

let closeOpenChat: (() => Promise<void>) | null = null;

export async function closeHubChat() {
  const close = closeOpenChat;
  closeOpenChat = null;
  await close?.();
  await resetHubClient();
}

const hubChatRouter = () =>
  getRouter(createMemoryHistory({ initialEntries: [`/${COORDINATOR_ID}`] }));

export async function loadHubChatCode() {
  const router = hubChatRouter();
  await Promise.all([
    router.loadRouteChunk(router.routesById["/_chat"]),
    router.loadRouteChunk(router.routesById["/_chat/$threadId"]),
    import("../components/chat/SplitChatSurface"),
  ]);
}

export async function openHubChat(
  next: HubServer,
  viewport: readonly [number, number] = [1200, 900],
) {
  server = next;
  await page.viewport(...viewport);
  restartMatesLiveSync();
  const router = hubChatRouter();
  const host = createFullscreenTestHost();
  const screen = await render(<RouterProvider router={router} />, { container: host });
  closeOpenChat = async () => {
    await screen.unmount();
    host.remove();
    await router.options.context.queryClient.cancelQueries();
    router.options.context.queryClient.clear();
  };
  await vi.waitFor(
    () => expect(host.querySelector('[data-testid="composer-editor"]')).not.toBeNull(),
    { timeout: 15_000 },
  );
}
