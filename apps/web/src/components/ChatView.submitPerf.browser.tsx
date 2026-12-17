import "../index.css";

import {
  CommandId,
  COMPUTER_WS_METHODS,
  DEVICE_WS_METHODS,
  EventId,
  MessageId,
  ORCHESTRATION_WS_METHODS,
  type OrchestrationEvent,
  type OrchestrationReadModel,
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
import React, { Profiler, type ProfilerOnRenderCallback } from "react";
import { page, userEvent } from "vitest/browser";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-react";

import { APP_SETTINGS_STORAGE_KEY } from "../appSettingsStorage";
import { useComposerDraftStore } from "../composerDraftStore";
import { useThreadDispatchStore } from "../lib/chatDispatchStore";
import { getRouter } from "../router";
import { useStore } from "../store";
import { getThreadFromState } from "../threadDerivation";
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
  type EffectRpcWebSocketClient,
} from "../test/effectRpcWebSocketMock";
import { resetWsNativeApiForTest } from "../wsNativeApi";
import "./ChatView";

const THREAD_ID = ThreadId.makeUnsafe("thread-submit-perf");
const PROJECT_ID = ProjectId.makeUnsafe("project-submit-perf");
const NOW_ISO = "2026-03-04T12:00:00.000Z";
const BASE_TIME_MS = Date.parse(NOW_ISO);

function isoAt(offsetSeconds: number): string {
  return new Date(BASE_TIME_MS + offsetSeconds * 1000).toISOString();
}

interface SubmitPerfFixture {
  snapshot: OrchestrationReadModel;
  serverConfig: ServerConfig;
  serverSettings: ServerSettingsView;
  welcome: WsWelcomePayload;
  turnStartDelayMs: number;
  rejectNextTurnStart: boolean;
  onTurnStart?: (input: {
    threadId: ThreadId;
    messageId: MessageId;
    text: string;
    createdAt: string;
  }) => void;
}

let fixture: SubmitPerfFixture;
let threadStream: { client: EffectRpcWebSocketClient; requestId: string } | null = null;
const wsLink = ws.link(/ws(s)?:\/\/.*/);

function createPopulatedSnapshot(messageCount: number): OrchestrationReadModel {
  const messages: OrchestrationReadModel["threads"][number]["messages"] = Array.from(
    { length: messageCount },
    (_, index) => {
      const turnId = TurnId.makeUnsafe(`turn-${Math.floor(index / 2)}`);
      if (index % 2 === 0) {
        return {
          id: MessageId.makeUnsafe(`msg-user-${index}`),
          role: "user" as const,
          text: `User prompt #${index}: inspect the module boundaries and summarize the latency profile for step ${index}.`,
          attachments: [],
          turnId,
          streaming: false,
          source: "native" as const,
          createdAt: isoAt(index * 10),
          updatedAt: isoAt(index * 10),
        };
      }
      return {
        id: MessageId.makeUnsafe(`msg-assistant-${index}`),
        role: "assistant" as const,
        text: [
          `Assistant reply #${index}: analyzed the submit hot path for turn ${Math.floor(index / 2)}.`,
          "",
          "- Checked optimistic message reconciliation and row caching.",
          "- Verified composer state reset and scroll stability.",
          "",
          "```ts",
          `export function step${index}(ms: number) { return Math.max(0, ms); }`,
          "```",
        ].join("\n"),
        attachments: [],
        turnId,
        streaming: false,
        source: "native" as const,
        createdAt: isoAt(index * 10 + 3),
        updatedAt: isoAt(index * 10 + 5),
      };
    },
  );

  return {
    snapshotSequence: 100,
    spaces: [],
    projects: [
      {
        id: PROJECT_ID,
        kind: "project",
        title: "Perf Project",
        workspaceRoot: "/repo/project",
        defaultModelSelection: { provider: "codex", model: "gpt-5.4" },
        scripts: [],
        createdAt: NOW_ISO,
        updatedAt: NOW_ISO,
        deletedAt: null,
      },
    ],
    threads: [
      {
        id: THREAD_ID,
        projectId: PROJECT_ID,
        title: "Submit Performance Thread",
        modelSelection: { provider: "codex", model: "gpt-5.4" },
        interactionMode: "default",
        runtimeMode: "full-access",
        envMode: "local",
        branch: "main",
        worktreePath: null,
        handoff: null,
        latestTurn: {
          turnId: TurnId.makeUnsafe(`turn-${Math.floor((messageCount - 1) / 2)}`),
          state: "completed",
          requestedAt: isoAt(messageCount * 10),
          startedAt: isoAt(messageCount * 10),
          completedAt: isoAt(messageCount * 10 + 5),
          assistantMessageId: MessageId.makeUnsafe(`msg-assistant-${messageCount - 1}`),
        },
        createdAt: NOW_ISO,
        updatedAt: isoAt(messageCount * 10 + 5),
        archivedAt: null,
        deletedAt: null,
        messages,
        proposedPlans: [],
        activities: [],
        checkpoints: [],
        session: {
          threadId: THREAD_ID,
          status: "ready",
          providerName: "codex",
          runtimeMode: "full-access",
          activeTurnId: null,
          lastError: null,
          updatedAt: isoAt(messageCount * 10 + 5),
        },
      },
    ],
    updatedAt: isoAt(messageCount * 10 + 5),
  };
}

function createFixture(messageCount = 60): SubmitPerfFixture {
  return {
    snapshot: createPopulatedSnapshot(messageCount),
    serverConfig: createBrowserTestServerConfig(NOW_ISO),
    serverSettings: createBrowserTestServerSettings(NOW_ISO),
    welcome: {
      cwd: "/repo/project",
      projectName: "Perf Project",
    },
    turnStartDelayMs: 60,
    rejectNextTurnStart: false,
  };
}

function pushServerEvent(event: Omit<OrchestrationEvent, "sequence">): void {
  if (!threadStream) return;
  const nextSeq = fixture.snapshot.snapshotSequence + 1;
  fixture.snapshot = {
    ...fixture.snapshot,
    snapshotSequence: nextSeq,
  };
  sendEffectRpcChunk(threadStream.client, threadStream.requestId, {
    kind: "event",
    event: { ...event, sequence: nextSeq } as OrchestrationEvent,
  });
}

function pushServerMessageAck(input: {
  threadId: ThreadId;
  messageId: MessageId;
  text: string;
  createdAt: string;
  turnId: TurnId;
}): void {
  pushServerEvent({
    eventId: EventId.makeUnsafe(`evt-msg-${input.messageId}`),
    aggregateKind: "thread",
    aggregateId: input.threadId,
    occurredAt: input.createdAt,
    commandId: CommandId.makeUnsafe(`cmd-msg-${input.messageId}`),
    causationEventId: null,
    correlationId: null,
    metadata: {},
    type: "thread.message-sent",
    payload: {
      threadId: input.threadId,
      messageId: input.messageId,
      role: "user",
      text: input.text,
      turnId: input.turnId,
      streaming: false,
      createdAt: input.createdAt,
      updatedAt: input.createdAt,
    },
  });
  pushServerEvent({
    eventId: EventId.makeUnsafe(`evt-sess-run-${input.messageId}`),
    aggregateKind: "thread",
    aggregateId: input.threadId,
    occurredAt: input.createdAt,
    commandId: CommandId.makeUnsafe(`cmd-sess-run-${input.messageId}`),
    causationEventId: null,
    correlationId: null,
    metadata: {},
    type: "thread.session-set",
    payload: {
      threadId: input.threadId,
      session: {
        threadId: input.threadId,
        status: "running",
        providerName: "codex",
        runtimeMode: "full-access",
        activeTurnId: input.turnId,
        lastError: null,
        updatedAt: input.createdAt,
      },
    },
  });
}

function pushServerTurnIdle(threadId: ThreadId, tag: string): void {
  const nowIso = new Date().toISOString();
  pushServerEvent({
    eventId: EventId.makeUnsafe(`evt-sess-idle-${tag}`),
    aggregateKind: "thread",
    aggregateId: threadId,
    occurredAt: nowIso,
    commandId: CommandId.makeUnsafe(`cmd-sess-idle-${tag}`),
    causationEventId: null,
    correlationId: null,
    metadata: {},
    type: "thread.session-set",
    payload: {
      threadId,
      session: {
        threadId,
        status: "ready",
        providerName: "codex",
        runtimeMode: "full-access",
        activeTurnId: null,
        lastError: null,
        updatedAt: nowIso,
      },
    },
  });
}

function resolveSimpleRpc(tag: string): unknown {
  if (tag === ORCHESTRATION_WS_METHODS.getShellSnapshot) {
    return createShellSnapshotFromReadModel(fixture.snapshot);
  }
  if (tag === ORCHESTRATION_WS_METHODS.getSnapshot) {
    return fixture.snapshot;
  }
  if (tag === WS_METHODS.serverGetConfig) return fixture.serverConfig;
  if (tag === WS_METHODS.serverGetSettings) return fixture.serverSettings;
  if (tag === WS_METHODS.accountStatus) return { state: "signed-out" };
  if (tag === WS_METHODS.serverListMcpConnectorProposals) return [];
  if (tag === WS_METHODS.providerListModels) {
    return { models: [], source: "unsupported", cached: false };
  }
  if (tag === WS_METHODS.projectsListDevServers) return { servers: [] };
  if (tag === WS_METHODS.automationList) return { definitions: [], runs: [] };
  if (tag === WS_METHODS.todoList) return { todos: [] };
  if (tag === WS_METHODS.githubInboxList) {
    return {
      viewer: null,
      items: [],
      errors: [],
      repositoryBatches: [],
      rateLimit: null,
      reviewRequestedCount: 0,
      reviewRequestedCountIncomplete: false,
    };
  }
  if (tag === WS_METHODS.gitListBranches) {
    return {
      isRepo: true,
      hasOriginRemote: true,
      branches: [{ name: "main", current: true, isDefault: true, worktreePath: null }],
    };
  }
  if (tag === WS_METHODS.gitStatus) {
    return {
      branch: "main",
      hasWorkingTreeChanges: false,
      workingTree: { files: [], insertions: 0, deletions: 0 },
      hasUpstream: true,
      upstreamBranch: null,
      aheadCount: 0,
      behindCount: 0,
      pr: null,
    };
  }
  if (tag === WS_METHODS.projectsSearchEntries) return { entries: [], truncated: false };
  if (tag === WS_METHODS.projectAgentListTasks) return { tasks: [], nextCursor: null };
  if (tag === WS_METHODS.projectAgentListActivity) return { activity: [], nextCursor: null };
  if (tag === WS_METHODS.projectAgentListDocuments) return { documents: [] };
  if (tag === WS_METHODS.projectAgentListThreadIndex) return { threads: [] };
  if (tag === WS_METHODS.projectAgentListSummaries) return { summaries: [] };
  if (tag === DEVICE_WS_METHODS.getThreadState) {
    return { attachedDeviceUdid: null, devices: [] };
  }
  if (tag === COMPUTER_WS_METHODS.getStatus) {
    return { available: false, reason: "test" };
  }
  return {};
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
      const method = body._tag;

      if (method === WS_METHODS.subscribeServerLifecycle) {
        sendEffectRpcChunk(client, parsed.request.id, {
          type: "welcome",
          payload: fixture.welcome,
        });
        return;
      }
      if (method === WS_METHODS.subscribeServerConfig) {
        sendEffectRpcChunk(client, parsed.request.id, {
          type: "snapshot",
          config: fixture.serverConfig,
        });
        if (body.includeInitialSettings === true) {
          sendEffectRpcChunk(client, parsed.request.id, {
            type: "settingsUpdated",
            payload: { settings: fixture.serverSettings },
          });
        }
        return;
      }
      if (method === ORCHESTRATION_WS_METHODS.subscribeShell) {
        sendEffectRpcChunk(client, parsed.request.id, {
          kind: "snapshot",
          snapshot: createShellSnapshotFromReadModel(fixture.snapshot),
        });
        return;
      }
      if (
        method === ORCHESTRATION_WS_METHODS.subscribeThread &&
        typeof body.threadId === "string"
      ) {
        const thread = fixture.snapshot.threads.find((t) => t.id === body.threadId);
        if (!thread) return;
        threadStream = { client, requestId: parsed.request.id };
        sendEffectRpcChunk(client, parsed.request.id, {
          kind: "snapshot",
          snapshot: {
            snapshotSequence: fixture.snapshot.snapshotSequence,
            thread,
          },
        });
        return;
      }
      if (
        method === WS_METHODS.subscribeServerProviderStatuses ||
        method === WS_METHODS.subscribeServerSettings ||
        method === WS_METHODS.subscribeServerKeepAwake ||
        method === WS_METHODS.subscribeTerminalEvents ||
        method === WS_METHODS.subscribeOrchestrationDomainEvents ||
        method === WS_METHODS.subscribeProjectDevServerEvents ||
        method === WS_METHODS.subscribeAutomationEvents ||
        method === WS_METHODS.subscribeTodoEvents ||
        method === WS_METHODS.subscribeMatesEvents ||
        method === WS_METHODS.subscribeInboxRecapsEvents ||
        method === WS_METHODS.subscribeProjectAgentEvents ||
        method === DEVICE_WS_METHODS.subscribeEvents ||
        method === COMPUTER_WS_METHODS.subscribeEvents
      ) {
        return;
      }

      if (method === ORCHESTRATION_WS_METHODS.dispatchCommand) {
        const rawCommand =
          typeof body.command === "object" && body.command !== null ? body.command : body;
        const command = rawCommand as {
          type?: string;
          threadId?: ThreadId;
          createdAt?: string;
          message?: { messageId: MessageId; text: string };
        };
        if (command?.type === "thread.turn.start") {
          const delay = fixture.turnStartDelayMs;
          const shouldReject = fixture.rejectNextTurnStart;
          fixture.rejectNextTurnStart = false;
          window.setTimeout(() => {
            if (shouldReject) {
              client.send(
                JSON.stringify({
                  _tag: "Exit",
                  requestId: parsed.request.id,
                  exit: {
                    _tag: "Failure",
                    cause: [
                      {
                        _tag: "Fail",
                        error: { _tag: "ServerError", message: "Simulated turn.start failure" },
                      },
                    ],
                  },
                }),
              );
              return;
            }
            sendEffectRpcExit(client, parsed.request.id, {
              sequence: fixture.snapshot.snapshotSequence + 1,
            });
            if (command.threadId && command.message) {
              fixture.onTurnStart?.({
                threadId: command.threadId,
                messageId: command.message.messageId,
                text: command.message.text,
                createdAt: command.createdAt ?? new Date().toISOString(),
              });
            }
          }, delay);
          return;
        }
        sendEffectRpcExit(client, parsed.request.id, {
          sequence: fixture.snapshot.snapshotSequence + 1,
        });
        return;
      }

      sendEffectRpcExit(client, parsed.request.id, resolveSimpleRpc(method));
    });
  }),
);

async function nextFrame(): Promise<number> {
  return new Promise((resolve) => window.requestAnimationFrame((ts) => resolve(ts)));
}

describe("ChatView message submission benchmark & reconciliation", () => {
  beforeAll(async () => {
    await worker.start({ onUnhandledRequest: "bypass", quiet: true });
  });

  afterAll(async () => {
    await worker.stop();
  });

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem(
      APP_SETTINGS_STORAGE_KEY,
      JSON.stringify({ anchorSentMessagesToTop: false }),
    );
    useStore.setState(useStore.getInitialState(), true);
    useComposerDraftStore.setState(useComposerDraftStore.getInitialState(), true);
    useThreadDispatchStore.setState(useThreadDispatchStore.getInitialState(), true);
    resetWsNativeApiForTest();
    threadStream = null;
    fixture = createFixture(60);
  });

  afterEach(() => {
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  it("benchmarks Enter submit on a 60-message thread and verifies zero remounts and preserved focus", async () => {
    await page.viewport(1200, 900);
    const commits: Array<{
      phase: string;
      actualDuration: number;
      baseDuration: number;
      startTime: number;
      commitTime: number;
    }> = [];
    const onRender: ProfilerOnRenderCallback = (
      _id,
      phase,
      actualDuration,
      baseDuration,
      startTime,
      commitTime,
    ) => {
      commits.push({ phase, actualDuration, baseDuration, startTime, commitTime });
    };

    const router = getRouter(createMemoryHistory({ initialEntries: [`/${THREAD_ID}`] }));
    await Promise.all([
      router.loadRouteChunk(router.routesById["/_chat"]),
      router.loadRouteChunk(router.routesById["/_chat/$threadId"]),
      import("./chat/SplitChatSurface"),
    ]);

    const host = createFullscreenTestHost();
    const screen = await render(
      <Profiler id="submit-perf-root" onRender={onRender}>
        <RouterProvider router={router} />
      </Profiler>,
      { container: host },
    );

    try {
      await vi.waitFor(
        () => {
          expect(host.querySelector('[data-testid="composer-editor"]')).not.toBeNull();
          expect(host.querySelector('[data-message-id="msg-assistant-59"]')).not.toBeNull();
        },
        { timeout: 15_000 },
      );

      for (let i = 0; i < 6; i += 1) await nextFrame();

      const editor = host.querySelector<HTMLElement>('[data-testid="composer-editor"]')!;
      const runSingleSubmit = async (iteration: number) => {
        const promptText = `Benchmark message #${iteration} — verify instant optimistic submit`;
        editor.focus();
        await userEvent.keyboard(promptText);
        await vi.waitFor(() => {
          expect(editor.textContent?.trim()).toBe(promptText);
        });
        for (let i = 0; i < 3; i += 1) await nextFrame();

        const existingNodesBefore = new Map<string, HTMLElement>();
        for (const el of host.querySelectorAll<HTMLElement>("[data-message-id]")) {
          const id = el.getAttribute("data-message-id");
          if (id) existingNodesBefore.set(id, el);
        }

        const commitCountBeforeSubmit = commits.length;
        let sentMessageId: MessageId | null = null;
        let ackResolve: (() => void) | null = null;
        const ackDispatched = new Promise<void>((resolve) => {
          ackResolve = resolve;
        });

        let enterTs = 0;
        fixture.onTurnStart = (payload) => {
          sentMessageId = payload.messageId;
          pushServerMessageAck({
            ...payload,
            turnId: TurnId.makeUnsafe(`turn-bench-${iteration}`),
          });
          ackResolve?.();
        };

        const frameDeltas: number[] = [];
        let trackingFrames = true;
        let lastFrameTs = performance.now();
        const trackFrame = (now: number) => {
          frameDeltas.push(now - lastFrameTs);
          lastFrameTs = now;
          if (trackingFrames) {
            window.requestAnimationFrame(trackFrame);
          }
        };
        window.requestAnimationFrame(trackFrame);

        let composerClearedDomMs = -1;
        let composerClearedPaintMs = -1;
        let messagePaintedDomMs = -1;
        let messagePaintedFrameMs = -1;
        let sentElementAtOptimistic: HTMLElement | null = null;

        const observer = new MutationObserver(() => {
          const now = performance.now();
          if (composerClearedDomMs < 0 && (editor.textContent?.trim() ?? "") === "") {
            composerClearedDomMs = now - enterTs;
            window.requestAnimationFrame((paintTs) => {
              if (composerClearedPaintMs < 0) {
                composerClearedPaintMs = Math.max(composerClearedDomMs, paintTs - enterTs);
              }
            });
          }
          if (messagePaintedDomMs < 0) {
            const candidate = Array.from(
              host.querySelectorAll<HTMLElement>('[data-message-role="user"]'),
            ).find((el) => el.textContent?.includes(promptText));
            if (candidate) {
              sentElementAtOptimistic = candidate;
              messagePaintedDomMs = now - enterTs;
              window.requestAnimationFrame((paintTs) => {
                if (messagePaintedFrameMs < 0) {
                  messagePaintedFrameMs = Math.max(messagePaintedDomMs, paintTs - enterTs);
                }
              });
            }
          }
        });
        observer.observe(host, { childList: true, subtree: true, characterData: true });

        enterTs = performance.now();
        editor.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "Enter",
            code: "Enter",
            bubbles: true,
            cancelable: true,
          }),
        );
        const syncDispatchMs = performance.now() - enterTs;

        await vi.waitFor(
          () => {
            expect(messagePaintedFrameMs).toBeGreaterThanOrEqual(0);
            expect(composerClearedPaintMs).toBeGreaterThanOrEqual(0);
          },
          { timeout: 5_000 },
        );

        const focusAfterOptimistic = document.activeElement === editor;
        const submitCommits = commits.slice(commitCountBeforeSubmit);

        await Promise.race([
          ackDispatched,
          new Promise<never>((_, reject) =>
            window.setTimeout(
              () => reject(new Error("Timed out waiting for turn.start ack")),
              10_000,
            ),
          ),
        ]);
        for (let i = 0; i < 4; i += 1) await nextFrame();
        await new Promise((r) => window.setTimeout(r, 280));
        for (let i = 0; i < 2; i += 1) await nextFrame();

        trackingFrames = false;
        observer.disconnect();

        const allCommits = commits.slice(commitCountBeforeSubmit);
        const ackCommits = allCommits.slice(submitCommits.length);
        const focusAfterAck = document.activeElement === editor;

        const matchingSentNodes = host.querySelectorAll<HTMLElement>(
          `[data-message-id="${sentMessageId}"]`,
        );
        const sentRemounted =
          sentElementAtOptimistic === null ||
          matchingSentNodes.length !== 1 ||
          matchingSentNodes[0] !== sentElementAtOptimistic;

        let existingRemounts = 0;
        for (const [id, beforeEl] of existingNodesBefore) {
          const afterEl = host.querySelector<HTMLElement>(`[data-message-id="${id}"]`);
          if (afterEl && afterEl !== beforeEl) {
            existingRemounts += 1;
          }
        }

        const droppedFrames = frameDeltas.filter((delta) => delta > 16.7).length;
        const maxFrameMs = frameDeltas.reduce((max, delta) => Math.max(max, delta), 0);
        const submitScriptMs = submitCommits.reduce((sum, c) => sum + c.actualDuration, 0);
        const totalScriptMs = allCommits.reduce((sum, c) => sum + c.actualDuration, 0);

        pushServerTurnIdle(THREAD_ID, `bench-${iteration}`);
        await vi.waitFor(() => {
          const thread = getThreadFromState(useStore.getState(), THREAD_ID);
          expect(thread?.session?.status).toBe("ready");
        });
        for (let i = 0; i < 3; i += 1) await nextFrame();

        return {
          iteration,
          syncDispatchMs,
          composerClearedDomMs,
          composerClearedPaintMs,
          messagePaintedDomMs,
          messagePaintedFrameMs,
          submitScriptMs,
          totalScriptMs,
          submitCommits: submitCommits.length,
          ackCommits: ackCommits.length,
          totalCommits: allCommits.length,
          sentRemounted,
          sentDomCount: matchingSentNodes.length,
          existingRemounts,
          droppedFrames,
          maxFrameMs,
          focusAfterOptimistic,
          focusAfterAck,
        };
      };

      const runs = [];
      for (let i = 1; i <= 3; i += 1) {
        runs.push(await runSingleSubmit(i));
      }

      for (const run of runs) {
        expect(run.composerClearedDomMs).toBeGreaterThanOrEqual(0);
        expect(run.messagePaintedDomMs).toBeGreaterThanOrEqual(0);
        expect(run.sentDomCount).toBe(1);
        expect(run.sentRemounted).toBe(false);
        expect(run.existingRemounts).toBe(0);
        expect(run.focusAfterOptimistic).toBe(true);
        expect(run.focusAfterAck).toBe(true);
      }
    } finally {
      await screen.unmount();
      host.remove();
      await router.options.context.queryClient.cancelQueries();
      router.options.context.queryClient.clear();
    }
  });

  it("rolls back optimistic message and restores composer prompt on send error, then succeeds on retry", async () => {
    await page.viewport(1200, 900);
    fixture.turnStartDelayMs = 40;
    fixture.rejectNextTurnStart = true;

    const router = getRouter(createMemoryHistory({ initialEntries: [`/${THREAD_ID}`] }));
    await Promise.all([
      router.loadRouteChunk(router.routesById["/_chat"]),
      router.loadRouteChunk(router.routesById["/_chat/$threadId"]),
      import("./chat/SplitChatSurface"),
    ]);

    const host = createFullscreenTestHost();
    const screen = await render(<RouterProvider router={router} />, { container: host });

    try {
      await vi.waitFor(
        () => {
          expect(host.querySelector('[data-testid="composer-editor"]')).not.toBeNull();
          expect(host.querySelector('[data-message-id="msg-assistant-59"]')).not.toBeNull();
        },
        { timeout: 15_000 },
      );

      for (let i = 0; i < 4; i += 1) await nextFrame();
      const editor = host.querySelector<HTMLElement>('[data-testid="composer-editor"]')!;
      const retryPrompt = "Retryable message after network rejection";
      editor.focus();
      await userEvent.keyboard(retryPrompt);
      await vi.waitFor(() => {
        expect(editor.textContent?.trim()).toBe(retryPrompt);
      });

      editor.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Enter",
          code: "Enter",
          bubbles: true,
          cancelable: true,
        }),
      );

      await vi.waitFor(() => {
        expect(editor.textContent?.trim()).toBe("");
        const optimistic = Array.from(
          host.querySelectorAll<HTMLElement>('[data-message-role="user"]'),
        ).find((el) => el.textContent?.includes(retryPrompt));
        expect(optimistic).toBeDefined();
      });

      await vi.waitFor(
        () => {
          expect(editor.textContent?.trim()).toBe(retryPrompt);
          const stillShown = Array.from(
            host.querySelectorAll<HTMLElement>('[data-message-role="user"]'),
          ).find((el) => el.textContent?.includes(retryPrompt));
          expect(stillShown).toBeUndefined();
        },
        { timeout: 5_000 },
      );

      let ackedMessageId: MessageId | null = null;
      fixture.onTurnStart = (payload) => {
        ackedMessageId = payload.messageId;
        pushServerMessageAck({
          ...payload,
          turnId: TurnId.makeUnsafe("turn-retry-ok"),
        });
      };

      editor.focus();
      editor.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Enter",
          code: "Enter",
          bubbles: true,
          cancelable: true,
        }),
      );

      await vi.waitFor(
        () => {
          expect(editor.textContent?.trim()).toBe("");
          expect(ackedMessageId).not.toBeNull();
          expect(host.querySelectorAll(`[data-message-id="${ackedMessageId}"]`).length).toBe(1);
        },
        { timeout: 5_000 },
      );
    } finally {
      await screen.unmount();
      host.remove();
      await router.options.context.queryClient.cancelQueries();
      router.options.context.queryClient.clear();
    }
  });

  it("opens the composer model picker without remounting the trigger or transcript rows", async () => {
    await page.viewport(1200, 900);
    const router = getRouter(createMemoryHistory({ initialEntries: [`/${THREAD_ID}`] }));
    await Promise.all([
      router.loadRouteChunk(router.routesById["/_chat"]),
      router.loadRouteChunk(router.routesById["/_chat/$threadId"]),
      import("./chat/SplitChatSurface"),
    ]);

    const host = createFullscreenTestHost();
    const screen = await render(<RouterProvider router={router} />, { container: host });

    try {
      await vi.waitFor(
        () => {
          expect(host.querySelector('[data-testid="composer-editor"]')).not.toBeNull();
          expect(host.querySelector('[data-message-id="msg-assistant-59"]')).not.toBeNull();
        },
        { timeout: 15_000 },
      );
      for (let i = 0; i < 6; i += 1) await nextFrame();

      const trigger = page.getByRole("button", { name: "Change model and reasoning" });
      await expect.element(trigger).toBeVisible();
      const triggerElBefore = trigger.element();
      const messageElBefore = host.querySelector<HTMLElement>(
        '[data-message-id="msg-assistant-59"]',
      );

      await trigger.click();
      await vi.waitFor(() => {
        expect(document.querySelector("[data-model-picker-popup]")).not.toBeNull();
      });
      for (let i = 0; i < 4; i += 1) await nextFrame();

      expect(trigger.element()).toBe(triggerElBefore);
      expect(host.querySelector<HTMLElement>('[data-message-id="msg-assistant-59"]')).toBe(
        messageElBefore,
      );

      await userEvent.keyboard("{Escape}");
      await vi.waitFor(() => {
        expect(document.querySelector("[data-model-picker-popup]")).toBeNull();
      });
      expect(trigger.element()).toBe(triggerElBefore);
    } finally {
      await screen.unmount();
      host.remove();
      await router.options.context.queryClient.cancelQueries();
      router.options.context.queryClient.clear();
    }
  });
});
