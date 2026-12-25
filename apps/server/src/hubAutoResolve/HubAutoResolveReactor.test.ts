import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import * as NodeServices from "@effect/platform-node/NodeServices";
import {
  CommandId,
  type HubWorkRecord,
  MessageId,
  type OrchestrationCommand,
  type ProjectAgentConfig,
  ProjectGoalId,
  ProjectId,
  type ProjectManagedWorker,
  type ProjectTask,
  ProjectTaskId,
  ThreadId,
} from "@synara/contracts";
import { Effect, Layer, ManagedRuntime, Option, Stream } from "effect";
import { TestClock } from "effect/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ServerConfig } from "../config.ts";
import { OrchestrationEngineService } from "../orchestration/Services/OrchestrationEngine.ts";
import { ProjectionSnapshotQuery } from "../orchestration/Services/ProjectionSnapshotQuery.ts";
import { makeSqlitePersistenceLive } from "../persistence/Layers/Sqlite.ts";
import { AutomationRepository } from "../persistence/Services/AutomationRepository.ts";
import { HubWorkRepository } from "../persistence/Services/HubWorkRepository.ts";
import { MateRepository } from "../persistence/Services/MateRepository.ts";
import { ProjectAgentRepository } from "../persistence/Services/ProjectAgentRepository.ts";
import { ProjectionTurnRepository } from "../persistence/Services/ProjectionTurns.ts";
import { QueuedTurnPromotionRepository } from "../persistence/Services/QueuedTurnPromotions.ts";
import { ProjectAgentService } from "../projectAgent/Services/ProjectAgentService.ts";
import { makeServerProviderLayer, makeServerRuntimeServicesLayer } from "../serverLayers.ts";
import { ServerSettingsService } from "../serverSettings.ts";
import {
  HUB_AUTO_RESOLVE_INTERVAL,
  HubAutoResolveReactorLive,
  makeHubAutoResolvePass,
  RESTART_RECOVERY_GRACE_PERIOD,
} from "./HubAutoResolveReactor.ts";
import { HUB_AUTO_RESOLVE_AFTER_MS } from "./hubAutoResolveDecision.ts";

const START_MS = Date.parse("2026-03-01T10:00:00.000Z");
const HOUR_MS = 60 * 60 * 1_000;
const modelSelection = { provider: "codex", model: "gpt-5.5" } as const;
const hubId = ProjectId.makeUnsafe("hub");
const coordinatorId = ThreadId.makeUnsafe("coordinator");
const workerId = ThreadId.makeUnsafe("worker");
const isoNow = () => new Date().toISOString();

function makeRuntime(root: string) {
  const configLayer = ServerConfig.layerTest(root, path.join(root, "home"), {
    homeDir: root,
    chatWorkspaceRoot: path.join(root, "chats"),
    studioWorkspaceRoot: path.join(root, "studio"),
    groupsWorkspaceRoot: path.join(root, "groups"),
  }).pipe(Layer.provide(NodeServices.layer));
  return ManagedRuntime.make(
    Layer.empty.pipe(
      Layer.provideMerge(makeServerRuntimeServicesLayer()),
      Layer.provideMerge(makeServerProviderLayer()),
      Layer.provideMerge(makeSqlitePersistenceLive(path.join(root, "state.sqlite"))),
      Layer.provideMerge(configLayer),
      Layer.provideMerge(NodeServices.layer),
      Layer.provideMerge(ServerSettingsService.layerTest()),
    ),
  );
}

type TestRuntime = ReturnType<typeof makeRuntime>;
type TestServices = ManagedRuntime.ManagedRuntime.Services<TestRuntime>;

describe("hub auto-resolve pass", () => {
  let root: string;
  let runtime: TestRuntime;
  let commandCount = 0;

  const run = <A, E>(effect: Effect.Effect<A, E, TestServices>) => runtime.runPromise(effect);
  const pass = () => run(Effect.flatten(makeHubAutoResolvePass));
  const advance = (ms: number) => vi.setSystemTime(Date.now() + ms);
  const dispatch = (command: Record<string, unknown>) =>
    run(
      Effect.gen(function* () {
        yield* (yield* OrchestrationEngineService).dispatch({
          commandId: CommandId.makeUnsafe(`test:${commandCount++}`),
          ...command,
        } as OrchestrationCommand);
      }),
    );
  const createProject = (projectId: ProjectId, kind: "group" | "project" = "group") =>
    dispatch({
      type: "project.create",
      projectId,
      kind,
      title: projectId,
      workspaceRoot: path.join(root, kind === "group" ? "groups" : "code", projectId),
      createdAt: isoNow(),
    });
  const createThread = (
    threadId: ThreadId,
    projectId: ProjectId = hubId,
    patch: Record<string, unknown> = {},
  ) =>
    dispatch({
      type: "thread.create",
      threadId,
      projectId,
      title: threadId,
      modelSelection,
      runtimeMode: "full-access",
      interactionMode: "default",
      branch: null,
      worktreePath: null,
      createdAt: isoNow(),
      ...patch,
    });
  const saveConfig = (patch: Partial<ProjectAgentConfig> = {}) =>
    run(
      Effect.gen(function* () {
        const repository = yield* ProjectAgentRepository;
        const projectId = patch.projectId ?? hubId;
        const current = Option.getOrNull(yield* repository.getConfig(projectId));
        yield* repository.saveConfig(
          {
            projectId,
            coordinatorThreadId: coordinatorId,
            coordinatorName: "Coordinator",
            coordinatorModelSelection: modelSelection,
            limits: {
              maxConcurrentWorkers: 2,
              maxNewWorkersPerTurn: 2,
              maxWorkerCreationsPerGoal: 8,
              maxAutomaticContinuationsPerGoal: 8,
              maxRepairRoundsPerTask: 2,
            },
            captureEnabled: true,
            enabled: true,
            automationId: null,
            createdAt: isoNow(),
            disabledAt: null,
            ...current,
            ...patch,
            revision: current ? current.revision + 1 : 0,
            updatedAt: isoNow(),
          },
          current?.revision ?? null,
        );
      }),
    );
  const saveWorker = (threadId: ThreadId, patch: Partial<ProjectManagedWorker> = {}) =>
    run(
      Effect.gen(function* () {
        yield* (yield* ProjectAgentRepository).upsertManagedWorker({
          projectId: hubId,
          threadId,
          batchId: "batch",
          requestId: "request",
          title: threadId,
          taskId: null,
          settledAt: null,
          settleOutcome: null,
          waitingSince: null,
          stuckKind: null,
          stuckSince: null,
          taskPrompt: null,
          recoveryEpisode: null,
          recoveryStep: 0,
          nudgeAt: null,
          recoveriesUsed: 0,
          needsYou: false,
          needsYouAt: null,
          activeTurnOrigin: null,
          activeTurnCommandId: null,
          resultSummary: null,
          resultAt: null,
          createdAt: isoNow(),
          updatedAt: isoNow(),
          ...patch,
        });
      }),
    );
  const createTask = () =>
    run(
      Effect.gen(function* () {
        const repository = yield* ProjectAgentRepository;
        const goalId = ProjectGoalId.makeUnsafe("goal");
        const limits = Option.getOrThrow(yield* repository.getConfig(hubId)).limits;
        yield* repository.saveGoal(
          {
            id: goalId,
            projectId: hubId,
            objective: "Goal",
            authorizationSource: "user",
            scopeVersion: 1,
            acceptanceCriteria: null,
            limits,
            status: "active",
            continuationCount: 0,
            workerCreationCount: 0,
            authorizedAt: isoNow(),
            revision: 0,
            createdAt: isoNow(),
            updatedAt: isoNow(),
          },
          null,
        );
        yield* repository.saveTask(
          {
            id: ProjectTaskId.makeUnsafe("task"),
            projectId: hubId,
            goalId,
            title: "Task",
            description: null,
            acceptanceCriteria: null,
            status: "review",
            dependsOnTaskIds: [],
            assignedThreadId: workerId,
            repairCount: 0,
            archivedAt: null,
            revision: 0,
            createdAt: isoNow(),
            updatedAt: isoNow(),
          },
          null,
        );
      }),
    );
  const readTask = (): Promise<ProjectTask> =>
    run(
      Effect.gen(function* () {
        const repository = yield* ProjectAgentRepository;
        return Option.getOrThrow(yield* repository.getTask(ProjectTaskId.makeUnsafe("task")));
      }),
    );
  const archiveEvents = (threadId: ThreadId = workerId) =>
    run(
      Effect.gen(function* () {
        const engine = yield* OrchestrationEngineService;
        const events = yield* Stream.runCollect(
          engine.readThreadEvents(threadId, 0, ["thread.archived"]),
        );
        return events.length;
      }),
    );
  const isArchived = (threadId: ThreadId = workerId) =>
    run(
      Effect.gen(function* () {
        const query = yield* ProjectionSnapshotQuery;
        const [thread] = yield* query.getThreadShellsByIds([threadId]);
        return thread?.archivedAt != null;
      }),
    );

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: START_MS });
    root = await mkdtemp(path.join(os.tmpdir(), "synara-hub-auto-resolve-"));
    runtime = makeRuntime(root);
    await run(
      Effect.gen(function* () {
        yield* (yield* ServerSettingsService).start;
      }),
    );
    await createProject(hubId);
    await createThread(coordinatorId);
    await createThread(workerId);
    await saveConfig();
  });

  afterEach(async () => {
    await runtime.dispose();
    vi.useRealTimers();
    await rm(root, { recursive: true, force: true });
  });

  it("resolves a worker at seven days, not before, and leaves the coordinator open", async () => {
    advance(HUB_AUTO_RESOLVE_AFTER_MS - 1);
    await pass();
    expect(await isArchived()).toBe(false);

    advance(1);
    await pass();
    expect(await isArchived()).toBe(true);
    expect(await isArchived(coordinatorId)).toBe(false);
  });

  it("keeps a pinned worker open", async () => {
    await dispatch({ type: "thread.meta.update", threadId: workerId, isPinned: true });
    advance(HUB_AUTO_RESOLVE_AFTER_MS);
    await pass();
    expect(await isArchived()).toBe(false);
  });

  it("sends one archive command across repeated passes and a server restart", async () => {
    advance(HUB_AUTO_RESOLVE_AFTER_MS);
    await pass();
    await pass();
    await runtime.dispose();
    runtime = makeRuntime(root);
    advance(HOUR_MS);
    await pass();

    expect(await isArchived()).toBe(true);
    expect(await archiveEvents()).toBe(1);
  });

  it("starts the seven days again after the user reopens the thread", async () => {
    advance(HUB_AUTO_RESOLVE_AFTER_MS);
    await pass();
    advance(HOUR_MS);
    await dispatch({ type: "thread.unarchive", threadId: workerId });
    await pass();
    advance(HUB_AUTO_RESOLVE_AFTER_MS - 1);
    await pass();
    expect(await isArchived()).toBe(false);

    advance(1);
    await pass();
    expect(await isArchived()).toBe(true);
    expect(await archiveEvents()).toBe(2);
  });

  it("archives an assigned task without accepting it, and restarts the clock on reopen", async () => {
    await createTask();
    advance(HUB_AUTO_RESOLVE_AFTER_MS);
    await pass();
    await pass();
    const resolved = await readTask();
    expect(resolved).toMatchObject({ status: "review", revision: 1 });
    expect(resolved.archivedAt).not.toBeNull();
    expect(await archiveEvents()).toBe(0);

    advance(HOUR_MS);
    await run(
      Effect.gen(function* () {
        yield* (yield* ProjectAgentService).updateTask(
          {
            requestId: "user-reopen",
            projectId: hubId,
            taskId: resolved.id,
            expectedRevision: resolved.revision,
            status: "ready",
            archived: false,
          },
          { kind: "user" },
        );
      }),
    );
    advance(HUB_AUTO_RESOLVE_AFTER_MS - 1);
    await pass();
    expect(await readTask()).toMatchObject({ archivedAt: null, revision: 2 });

    advance(1);
    await pass();
    expect((await readTask()).archivedAt).not.toBeNull();
  });

  it.each<[string, Partial<ProjectAgentConfig>]>([
    ["paused", { pausedAt: "2026-03-01T10:00:00.000Z" }],
    ["archived", { archivedAt: "2026-03-01T10:00:00.000Z" }],
    ["disabled", { enabled: false }],
  ])("skips workers in a %s hub", async (_name, patch) => {
    await saveConfig(patch);
    advance(HUB_AUTO_RESOLVE_AFTER_MS);
    await pass();
    expect(await isArchived()).toBe(false);

    await saveConfig({ enabled: true, pausedAt: null, archivedAt: null });
    await pass();
    expect(await isArchived()).toBe(true);
  });

  it("skips Mates", async () => {
    await run(
      Effect.gen(function* () {
        yield* (yield* MateRepository).upsertProfile({
          projectId: hubId,
          kind: "main",
          role: "Mate",
          mascot: { shape: "circle", color: "#1a80fa" },
          scope: { projects: "all", paths: [] },
          autonomy: "auto",
          pinnedSkills: [],
          pinned: false,
          revision: 0,
          createdAt: isoNow(),
          updatedAt: isoNow(),
        });
      }),
    );
    advance(HUB_AUTO_RESOLVE_AFTER_MS);
    await pass();
    expect(await isArchived()).toBe(false);

    await run(
      Effect.gen(function* () {
        yield* (yield* MateRepository).deleteProfile(hubId);
      }),
    );
    await pass();
    expect(await isArchived()).toBe(true);
  });

  it("resolves a managed worker in a linked project but no other chat there", async () => {
    const appId = ProjectId.makeUnsafe("app");
    const linkedWorkerId = ThreadId.makeUnsafe("linked-worker");
    const ordinaryChatId = ThreadId.makeUnsafe("ordinary-chat");
    await createProject(appId, "project");
    await createThread(linkedWorkerId, appId);
    await createThread(ordinaryChatId, appId);
    await saveWorker(linkedWorkerId);
    advance(HUB_AUTO_RESOLVE_AFTER_MS);
    await pass();
    expect(await isArchived(linkedWorkerId)).toBe(true);
    expect(await isArchived(ordinaryChatId)).toBe(false);
  });

  it("skips a worker that needs the user", async () => {
    await saveWorker(workerId, { needsYou: true, needsYouAt: isoNow() });
    advance(HUB_AUTO_RESOLVE_AFTER_MS);
    await pass();
    expect(await isArchived()).toBe(false);

    await saveWorker(workerId);
    await pass();
    expect(await isArchived()).toBe(true);
  });

  it.each(["queued", "starting", "working", "waiting"] as const)(
    "skips a thread whose hub work is %s",
    async (state) => {
      const record: HubWorkRecord = {
        id: "work",
        projectId: hubId,
        targetProjectId: hubId,
        sourceThreadId: coordinatorId,
        sourceMessageId: null,
        sourceMessages: [],
        title: "Work",
        workerThreadId: workerId,
        state,
        queueReason: null,
        resultSummary: null,
        progress: null,
        revision: 0,
        createdAt: isoNow(),
        updatedAt: isoNow(),
        requestId: "work-request",
        scopeKey: "work-scope",
        fingerprint: "work-fingerprint",
        taskIndex: 0,
        creationSpec: { prompt: "Work", target: modelSelection },
        slotHeld: false,
        admittedAt: null,
        admissionCommandId: null,
        admissionMessageId: null,
        admissionPreviousState: null,
        admissionPreviousSlotHeld: false,
      };
      await run(
        Effect.gen(function* () {
          yield* (yield* HubWorkRepository).submit({
            projectId: hubId,
            requestId: record.requestId,
            scopeKey: record.scopeKey,
            fingerprint: record.fingerprint,
            records: [record],
          });
        }),
      );
      advance(HUB_AUTO_RESOLVE_AFTER_MS);
      await pass();
      expect(await isArchived()).toBe(false);

      await run(
        Effect.gen(function* () {
          yield* (yield* HubWorkRepository).save({
            record: { ...record, state: "completed", revision: 1 },
            expectedRevision: 0,
          });
        }),
      );
      await pass();
      expect(await isArchived()).toBe(true);
    },
  );

  it("skips a thread with a queued message", async () => {
    await run(
      Effect.gen(function* () {
        yield* (yield* QueuedTurnPromotionRepository).enqueue({
          queuedEventSequence: 1,
          threadId: workerId,
          messageId: "queued-message",
          dispatchMode: "queue",
          createdAt: isoNow(),
        });
      }),
    );
    advance(HUB_AUTO_RESOLVE_AFTER_MS);
    await pass();
    expect(await isArchived()).toBe(false);

    await run(
      Effect.gen(function* () {
        yield* (yield* QueuedTurnPromotionRepository).cancelThread({
          threadId: workerId,
          updatedAt: isoNow(),
        });
      }),
    );
    await pass();
    expect(await isArchived()).toBe(true);
  });

  it("skips a thread whose turn was requested but never started", async () => {
    await run(
      Effect.gen(function* () {
        yield* (yield* ProjectionTurnRepository).replacePendingTurnStart({
          threadId: workerId,
          messageId: MessageId.makeUnsafe("pending-message"),
          sourceProposedPlanThreadId: null,
          sourceProposedPlanId: null,
          requestedAt: isoNow(),
        });
      }),
    );
    advance(HUB_AUTO_RESOLVE_AFTER_MS);
    await pass();
    expect(await isArchived()).toBe(false);

    await run(
      Effect.gen(function* () {
        yield* (yield* ProjectionTurnRepository).deletePendingTurnStartByThreadId({
          threadId: workerId,
        });
      }),
    );
    await pass();
    expect(await isArchived()).toBe(true);
  });

  it("skips an open pull request until a week after it is unlinked", async () => {
    await dispatch({
      type: "thread.meta.update",
      threadId: workerId,
      lastKnownPr: {
        number: 7,
        title: "Change",
        url: "https://github.com/example/repo/pull/7",
        baseBranch: "main",
        headBranch: "change",
        state: "open",
      },
    });
    advance(HUB_AUTO_RESOLVE_AFTER_MS);
    await pass();
    expect(await isArchived()).toBe(false);

    await dispatch({
      type: "thread.pull-request.unlink",
      threadId: workerId,
      url: "https://github.com/example/repo/pull/7",
    });
    advance(HUB_AUTO_RESOLVE_AFTER_MS);
    await pass();
    expect(await isArchived()).toBe(true);
  });
});

describe("HubAutoResolveReactorLive", () => {
  it("waits for restart recovery, then checks every hour and survives a failed check", async () => {
    let checks = 0;
    const repository = {
      listConfigs: () =>
        Effect.suspend(() => {
          checks += 1;
          return checks === 1 ? Effect.die("database is busy") : Effect.succeed([]);
        }),
    } as unknown as ProjectAgentRepository["Service"];
    const unused = Layer.mergeAll(
      Layer.succeed(OrchestrationEngineService, {} as OrchestrationEngineService["Service"]),
      Layer.succeed(ProjectionSnapshotQuery, {} as ProjectionSnapshotQuery["Service"]),
      Layer.succeed(ProjectAgentService, {} as ProjectAgentService["Service"]),
      Layer.succeed(AutomationRepository, {} as AutomationRepository["Service"]),
      Layer.succeed(HubWorkRepository, {} as HubWorkRepository["Service"]),
      Layer.succeed(ProjectionTurnRepository, {} as ProjectionTurnRepository["Service"]),
      Layer.succeed(QueuedTurnPromotionRepository, {} as QueuedTurnPromotionRepository["Service"]),
      Layer.succeed(MateRepository, {
        listProfiles: () => Effect.succeed([]),
      } as unknown as MateRepository["Service"]),
    );
    const reactor = HubAutoResolveReactorLive.pipe(
      Layer.provide(Layer.succeed(ProjectAgentRepository, repository)),
      Layer.provide(unused),
    );

    await Effect.runPromise(
      Effect.gen(function* () {
        yield* Layer.build(reactor);
        yield* TestClock.adjust("4 minutes");
        expect(checks).toBe(0);
        yield* TestClock.adjust(RESTART_RECOVERY_GRACE_PERIOD);
        expect(checks).toBe(1);
        yield* TestClock.adjust(HUB_AUTO_RESOLVE_INTERVAL);
        expect(checks).toBe(2);
      }).pipe(Effect.scoped, Effect.provide(TestClock.layer())),
    );
  });
});
