import "../index.css";

import {
  COMPUTER_WS_METHODS,
  DEVICE_WS_METHODS,
  MessageId,
  ORCHESTRATION_WS_METHODS,
  type Mate,
  type MatesUpdateInput,
  type OrchestrationReadModel,
  type ProjectAgentConfigureInput,
  type ProjectAgentOverview,
  ProjectId,
  type ServerConfig,
  type ServerSettingsView,
  ThreadId,
  TurnId,
  WS_METHODS,
  type WsWelcomePayload,
} from "@synara/contracts";
import { RouterProvider, createMemoryHistory } from "@tanstack/react-router";
import { ws } from "msw";
import { setupWorker } from "msw/browser";
import { page } from "vitest/browser";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-react";

import { APP_SETTINGS_STORAGE_KEY } from "../appSettingsStorage";
import { useComposerDraftStore } from "../composerDraftStore";
import { useMatesStore } from "../mates/matesStore";
import { makeMate } from "../mates/matesTestFixtures";
import { getRouter } from "../router";
import { useStore } from "../store";
import {
  createBrowserTestServerConfig,
  createBrowserTestServerSettings,
  createFullscreenTestHost,
} from "../test/browserHarness";
import {
  createShellSnapshotFromReadModel,
  flattenEffectRpcRequestPayload,
  readEffectRpcClientMessage,
  sendEffectRpcChunk,
  sendEffectRpcExit,
} from "../test/effectRpcWebSocketMock";
import { resetWsNativeApiForTest } from "../wsNativeApi";
import { useProjectAgentSummariesStore } from "./chat/project/useProjectAgentSummaries";
import "./ChatView";
import { INFINITY_ANNOUNCEMENT_STORAGE_KEY } from "./infinity/InfinityAnnouncement";

const HUB_PROJECT_ID = ProjectId.makeUnsafe("mate-d844d9d2407c9d79ef2a3d9a");
const COORDINATOR_THREAD_ID = ThreadId.makeUnsafe("386b97dd-da86-451c-ab64-d28f9fc1059e");
const CLAUDE_HUB_INSTANCE_ID = "claudeAgent_6cc673dd-926e-468a-9788-72f6343f623a";
const CODEX_HUB_INSTANCE_ID = "codex_43e71af2-26ae-4144-be19-94651a621969";
const NOW_ISO = "2026-12-17T17:35:00.000Z";

interface CoordinatorPickerFixture {
  snapshot: OrchestrationReadModel;
  serverConfig: ServerConfig;
  serverSettings: ServerSettingsView;
  welcome: WsWelcomePayload;
  overview: ProjectAgentOverview;
  mates: Mate[];
  mateUpdates: MatesUpdateInput[];
  configureCalls: ProjectAgentConfigureInput[];
}

let fixture: CoordinatorPickerFixture;
const wsLink = ws.link(/ws(s)?:\/\/.*/);

function createOverview(projectId: ProjectId, coordinatorThreadId: ThreadId): ProjectAgentOverview {
  return {
    projectId,
    configured: true,
    config: {
      projectId,
      coordinatorThreadId,
      coordinatorName: "SynMate",
      coordinatorModelSelection: {
        provider: "antigravity",
        model: "gemini-4-neon",
      },
      limits: {
        maxConcurrentWorkers: 8,
        maxNewWorkersPerTurn: 8,
        maxWorkerCreationsPerGoal: 40,
        maxAutomaticContinuationsPerGoal: 20,
        maxRepairRoundsPerTask: 2,
      },
      captureEnabled: true,
      enabled: true,
      automationId: null,
      revision: 1,
      createdAt: NOW_ISO,
      updatedAt: NOW_ISO,
      disabledAt: null,
    },
    linkedProjectIds: [],
    goal: null,
    digest: null,
    blockers: [],
    recentOutcomes: [],
    coordinatorStatus: "idle",
  };
}

function createFixture(options: {
  includeMateInStore: boolean;
  sessionStatus?: "ready" | "running";
}): CoordinatorPickerFixture {
  const sessionStatus = options.sessionStatus ?? "ready";
  const baseConfig = createBrowserTestServerConfig(NOW_ISO);
  const baseSettings = createBrowserTestServerSettings(NOW_ISO);
  const serverConfig: ServerConfig = {
    ...baseConfig,
    providers: [
      {
        provider: "antigravity",
        instanceId: "antigravity",
        driver: "antigravity",
        displayName: "Antigravity",
        enabled: true,
        status: "ready",
        available: true,
        authStatus: "authenticated",
        checkedAt: NOW_ISO,
      },
      {
        provider: "claudeAgent",
        instanceId: "claudeAgent",
        driver: "claudeAgent",
        displayName: "Claude",
        enabled: false,
        status: "warning",
        available: false,
        authStatus: "unknown",
        checkedAt: NOW_ISO,
      },
      {
        provider: "claudeAgent",
        instanceId: CLAUDE_HUB_INSTANCE_ID,
        driver: "claudeAgent",
        displayName: "claude-hub",
        enabled: true,
        status: "ready",
        available: true,
        authStatus: "authenticated",
        checkedAt: NOW_ISO,
      },
      {
        provider: "codex",
        instanceId: "codex",
        driver: "codex",
        displayName: "Codex",
        enabled: false,
        status: "warning",
        available: false,
        authStatus: "unknown",
        checkedAt: NOW_ISO,
      },
      {
        provider: "codex",
        instanceId: CODEX_HUB_INSTANCE_ID,
        driver: "codex",
        displayName: "codex-hub",
        enabled: true,
        status: "ready",
        available: true,
        authStatus: "authenticated",
        checkedAt: NOW_ISO,
      },
    ],
  };
  const serverSettings: ServerSettingsView = {
    ...baseSettings,
    providers: {
      ...baseSettings.providers,
      claudeAgent: {
        ...baseSettings.providers.claudeAgent,
        enabled: true,
      },
      codex: {
        ...baseSettings.providers.codex,
        enabled: true,
      },
      antigravity: {
        ...baseSettings.providers.antigravity,
        enabled: true,
      },
    },
    providerInstances: {
      claudeAgent: {
        driver: "claudeAgent",
        enabled: false,
      },
      [CLAUDE_HUB_INSTANCE_ID]: {
        driver: "claudeAgent",
        displayName: "claude-hub",
        enabled: true,
      },
      codex: {
        driver: "codex",
        enabled: false,
      },
      [CODEX_HUB_INSTANCE_ID]: {
        driver: "codex",
        displayName: "codex-hub",
        enabled: true,
      },
    },
  };
  const snapshot: OrchestrationReadModel = {
    snapshotSequence: 1,
    spaces: [],
    updatedAt: NOW_ISO,
    projects: [
      {
        id: HUB_PROJECT_ID,
        kind: "group",
        title: "SynMate",
        workspaceRoot:
          "/Users/tester/.synara/userdata/project-context/mate-d844d9d2407c9d79ef2a3d9a",
        defaultModelSelection: {
          provider: "antigravity",
          model: "gemini-4-neon",
        },
        scripts: [],
        createdAt: NOW_ISO,
        updatedAt: NOW_ISO,
        deletedAt: null,
      },
    ],
    threads: [
      {
        id: COORDINATOR_THREAD_ID,
        projectId: HUB_PROJECT_ID,
        title: "SynMate",
        modelSelection: {
          provider: "antigravity",
          model: "gemini-4-neon",
        },
        runtimeMode: "full-access",
        interactionMode: "default",
        envMode: "local",
        branch: null,
        worktreePath: null,
        handoff: null,
        latestTurn: {
          turnId: TurnId.makeUnsafe("turn-1"),
          state: sessionStatus === "running" ? "running" : "completed",
          requestedAt: NOW_ISO,
          startedAt: NOW_ISO,
          completedAt: sessionStatus === "running" ? null : NOW_ISO,
          assistantMessageId: MessageId.makeUnsafe("msg-assistant-1"),
        },
        createdAt: NOW_ISO,
        updatedAt: NOW_ISO,
        archivedAt: null,
        deletedAt: null,
        messages: [
          {
            id: MessageId.makeUnsafe("msg-user-1"),
            role: "user",
            text: "check model picker",
            attachments: [],
            turnId: TurnId.makeUnsafe("turn-1"),
            streaming: false,
            source: "native",
            createdAt: NOW_ISO,
            updatedAt: NOW_ISO,
          },
          {
            id: MessageId.makeUnsafe("msg-assistant-1"),
            role: "assistant",
            text: "Ready.",
            attachments: [],
            turnId: TurnId.makeUnsafe("turn-1"),
            streaming: false,
            source: "native",
            createdAt: NOW_ISO,
            updatedAt: NOW_ISO,
          },
        ],
        proposedPlans: [],
        activities: [],
        checkpoints: [],
        session: {
          threadId: COORDINATOR_THREAD_ID,
          status: sessionStatus,
          providerName: "antigravity",
          providerInstanceId: "antigravity",
          runtimeMode: "full-access",
          activeTurnId: sessionStatus === "running" ? TurnId.makeUnsafe("turn-1") : null,
          lastError: null,
          updatedAt: NOW_ISO,
        },
      },
    ],
  };
  const overview = createOverview(HUB_PROJECT_ID, COORDINATOR_THREAD_ID);
  const mates = options.includeMateInStore
    ? [
        makeMate({
          id: HUB_PROJECT_ID,
          threadId: COORDINATOR_THREAD_ID,
          name: "SynMate",
          modelSelection: {
            provider: "antigravity",
            model: "gemini-4-neon",
          },
        }),
      ]
    : [];
  return {
    snapshot,
    serverConfig,
    serverSettings,
    welcome: {
      cwd: "/Users/tester",
      projectName: "SynMate",
    },
    overview,
    mates,
    mateUpdates: [],
    configureCalls: [],
  };
}

const NOOP_SUBSCRIBE_METHODS = new Set<string>([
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
  WS_METHODS.subscribeProjectAgentEvents,
  DEVICE_WS_METHODS.subscribeEvents,
  COMPUTER_WS_METHODS.subscribeEvents,
]);

const STATIC_RPC_RESULTS: Record<string, unknown> = {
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
  [DEVICE_WS_METHODS.getThreadState]: { attachedDeviceUdid: null, devices: [] },
  [COMPUTER_WS_METHODS.getStatus]: { available: false, reason: "test" },
};

function handleProjectAgentConfigure(body: Record<string, unknown>): ProjectAgentOverview {
  const input = body as unknown as ProjectAgentConfigureInput;
  fixture.configureCalls.push(input);
  fixture.overview = {
    ...fixture.overview,
    config: {
      ...fixture.overview.config!,
      coordinatorModelSelection: input.coordinatorModelSelection,
      revision: fixture.overview.config!.revision + 1,
    },
  };
  return fixture.overview;
}

function handleMatesUpdate(body: Record<string, unknown>): Mate {
  const input = body as unknown as MatesUpdateInput;
  fixture.mateUpdates.push(input);
  const current =
    fixture.mates.find((entry) => entry.id === input.id) ?? makeMate({ id: input.id });
  const updated: Mate = {
    ...current,
    ...(input.modelSelection ? { modelSelection: input.modelSelection } : {}),
    revision: current.revision + 1,
  };
  fixture.mates = fixture.mates.map((entry) => (entry.id === updated.id ? updated : entry));
  return updated;
}

const DYNAMIC_RPC_HANDLERS: Record<string, (body: Record<string, unknown>) => unknown> = {
  [ORCHESTRATION_WS_METHODS.getShellSnapshot]: () =>
    createShellSnapshotFromReadModel(fixture.snapshot),
  [ORCHESTRATION_WS_METHODS.getSnapshot]: () => fixture.snapshot,
  [WS_METHODS.serverGetConfig]: () => fixture.serverConfig,
  [WS_METHODS.serverGetSettings]: () => fixture.serverSettings,
  [WS_METHODS.projectAgentListSummaries]: () => ({
    summaries: [
      {
        projectId: fixture.overview.projectId,
        configured: true,
        coordinatorName: fixture.overview.config!.coordinatorName,
        coordinatorThreadId: fixture.overview.config!.coordinatorThreadId,
        coordinatorIcon: null,
        coordinatorColor: null,
        coordinatorStatus: "idle",
        revision: fixture.overview.config!.revision,
        pausedAt: null,
        archivedAt: null,
        memberThreadIds: [],
        needsYouThreadIds: [],
        linkedProjectIds: [],
        hasGoal: false,
      },
    ],
  }),
  [WS_METHODS.projectAgentGetOverview]: () => fixture.overview,
  [WS_METHODS.projectAgentConfigure]: handleProjectAgentConfigure,
  [WS_METHODS.matesList]: () => ({
    mates: fixture.mates,
    settings: useMatesStore.getInitialState().data.settings,
    delegations: [],
    tasks: [],
    reactions: [],
  }),
  [WS_METHODS.matesUpdate]: handleMatesUpdate,
};

function resolveRpc(tag: string, body: Record<string, unknown>): unknown {
  const dynamicHandler = DYNAMIC_RPC_HANDLERS[tag];
  if (dynamicHandler) return dynamicHandler(body);
  return STATIC_RPC_RESULTS[tag] ?? {};
}

function handleStreamSubscription(
  client: Parameters<typeof sendEffectRpcChunk>[0],
  requestId: string,
  method: string,
  body: Record<string, unknown>,
): boolean {
  if (method === WS_METHODS.subscribeServerLifecycle) {
    sendEffectRpcChunk(client, requestId, { type: "welcome", payload: fixture.welcome });
    return true;
  }
  if (method === WS_METHODS.subscribeServerConfig) {
    sendEffectRpcChunk(client, requestId, { type: "snapshot", config: fixture.serverConfig });
    if (body.includeInitialSettings === true) {
      sendEffectRpcChunk(client, requestId, {
        type: "settingsUpdated",
        payload: { settings: fixture.serverSettings },
      });
    }
    return true;
  }
  if (method === ORCHESTRATION_WS_METHODS.subscribeShell) {
    sendEffectRpcChunk(client, requestId, {
      kind: "snapshot",
      snapshot: createShellSnapshotFromReadModel(fixture.snapshot),
    });
    return true;
  }
  if (method === ORCHESTRATION_WS_METHODS.subscribeThread && typeof body.threadId === "string") {
    const thread = fixture.snapshot.threads.find((entry) => entry.id === body.threadId);
    if (thread) {
      sendEffectRpcChunk(client, requestId, {
        kind: "snapshot",
        snapshot: { snapshotSequence: fixture.snapshot.snapshotSequence, thread },
      });
    }
    return true;
  }
  return NOOP_SUBSCRIBE_METHODS.has(method);
}

const worker = setupWorker(
  wsLink.addEventListener("connection", ({ client }) => {
    client.addEventListener("message", (event) => {
      if (typeof event.data !== "string") return;
      const parsed = readEffectRpcClientMessage(client, event.data);
      if (parsed.kind !== "request") return;
      const body = flattenEffectRpcRequestPayload(parsed.request.tag, parsed.request.payload) as {
        _tag: string;
        [key: string]: unknown;
      };
      if (handleStreamSubscription(client, parsed.request.id, body._tag, body)) return;
      sendEffectRpcExit(client, parsed.request.id, resolveRpc(body._tag, body));
    });
  }),
);

async function mountCoordinatorRoute() {
  await page.viewport(1200, 900);
  const router = getRouter(createMemoryHistory({ initialEntries: [`/${COORDINATOR_THREAD_ID}`] }));
  await Promise.all([
    router.loadRouteChunk(router.routesById["/_chat"]),
    router.loadRouteChunk(router.routesById["/_chat/$threadId"]),
    import("./chat/SplitChatSurface"),
  ]);
  const host = createFullscreenTestHost();
  const screen = await render(<RouterProvider router={router} />, { container: host });
  await vi.waitFor(
    () => {
      expect(host.querySelector('[data-testid="composer-editor"]')).not.toBeNull();
    },
    { timeout: 15_000 },
  );
  return {
    cleanup: async () => {
      await screen.unmount();
      host.remove();
      await router.options.context.queryClient.cancelQueries();
      router.options.context.queryClient.clear();
    },
  };
}

describe("ChatView coordinator composer model picker", () => {
  beforeAll(async () => {
    await worker.start({ onUnhandledRequest: "bypass", quiet: true });
  });

  afterAll(async () => {
    await worker.stop();
  });

  beforeEach(async () => {
    localStorage.clear();
    localStorage.removeItem(APP_SETTINGS_STORAGE_KEY);
    localStorage.setItem(INFINITY_ANNOUNCEMENT_STORAGE_KEY, JSON.stringify({ acknowledged: true }));
    useComposerDraftStore.setState(useComposerDraftStore.getInitialState(), true);
    useMatesStore.setState(useMatesStore.getInitialState(), true);
    useProjectAgentSummariesStore.setState(useProjectAgentSummariesStore.getInitialState(), true);
    useStore.setState(useStore.getInitialState(), true);
    await resetWsNativeApiForTest();
  });

  afterEach(async () => {
    useComposerDraftStore.setState(useComposerDraftStore.getInitialState(), true);
    useMatesStore.setState(useMatesStore.getInitialState(), true);
    useProjectAgentSummariesStore.setState(useProjectAgentSummariesStore.getInitialState(), true);
    useStore.setState(useStore.getInitialState(), true);
    await resetWsNativeApiForTest();
  });

  it("shows custom claude-hub in a Mate coordinator chat without mateEngine prop and persists via mates.update", async () => {
    fixture = createFixture({ includeMateInStore: true });
    useProjectAgentSummariesStore.getState().applyOverview(fixture.overview);
    useMatesStore.setState({
      ...useMatesStore.getInitialState(),
      status: "ready",
      data: {
        ...useMatesStore.getInitialState().data,
        mates: fixture.mates,
      },
    });
    const mounted = await mountCoordinatorRoute();
    try {
      const trigger = page.getByRole("button", { name: "Change model and reasoning" });
      await expect.element(trigger).toBeVisible();
      await trigger.click();

      const claudeHubTab = page.getByRole("tab", { name: "claude-hub", exact: true });
      await expect.element(claudeHubTab).toBeVisible();
      await expect.element(page.getByRole("tab", { name: "codex-hub", exact: true })).toBeVisible();
      await expect
        .element(page.getByRole("tab", { name: "Antigravity", exact: true }))
        .toBeVisible();

      await claudeHubTab.click();
      await page.getByRole("menuitem", { name: /Claude Sonnet 4\.6/u }).click();

      await vi.waitFor(
        () => {
          expect(fixture.mateUpdates).toHaveLength(1);
        },
        { timeout: 5_000 },
      );
      expect(fixture.mateUpdates[0]).toEqual(
        expect.objectContaining({
          id: HUB_PROJECT_ID,
          modelSelection: expect.objectContaining({
            provider: "claudeAgent",
            model: "claude-sonnet-4-6",
            instanceId: CLAUDE_HUB_INSTANCE_ID,
          }),
        }),
      );
    } finally {
      await mounted.cleanup();
    }
  });

  it("shows custom claude-hub in a Hub coordinator chat even when useMatesStore is empty and persists via projectAgent.configure", async () => {
    fixture = createFixture({ includeMateInStore: false, sessionStatus: "running" });
    useProjectAgentSummariesStore.getState().applyOverview(fixture.overview);
    const mounted = await mountCoordinatorRoute();
    try {
      const trigger = page.getByRole("button", { name: "Change model and reasoning" });
      await expect.element(trigger).toBeVisible();
      await trigger.click();
      await page.getByRole("menuitem", { name: "More models" }).click();

      const claudeHubTab = page.getByRole("tab", { name: "claude-hub", exact: true });
      await expect.element(claudeHubTab).toBeVisible();
      await claudeHubTab.click();
      await page.getByRole("menuitem", { name: /Claude Sonnet 4\.6/u }).click();

      await vi.waitFor(
        () => {
          expect(fixture.configureCalls).toHaveLength(1);
        },
        { timeout: 5_000 },
      );
      expect(fixture.configureCalls[0]).toEqual(
        expect.objectContaining({
          projectId: HUB_PROJECT_ID,
          coordinatorName: "SynMate",
          coordinatorModelSelection: expect.objectContaining({
            provider: "claudeAgent",
            model: "claude-sonnet-4-6",
            instanceId: CLAUDE_HUB_INSTANCE_ID,
          }),
        }),
      );
    } finally {
      await mounted.cleanup();
    }
  });
});
