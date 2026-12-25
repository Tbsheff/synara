import * as NodeServices from "@effect/platform-node/NodeServices";
import {
  CommandId,
  DEFAULT_PROJECT_AGENT_LIMITS,
  DEFAULT_PROVIDER_INTERACTION_MODE,
  MessageId,
  type OrchestrationCommand,
  ProjectId,
  ThreadId,
} from "@synara/contracts";
import { Effect, Layer, ManagedRuntime, Option } from "effect";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { ServerConfig } from "../config";
import { OrchestrationEngineLive } from "../orchestration/Layers/OrchestrationEngine";
import { OrchestrationProjectionPipelineLive } from "../orchestration/Layers/ProjectionPipeline";
import { OrchestrationProjectionSnapshotQueryLive } from "../orchestration/Layers/ProjectionSnapshotQuery";
import { OrchestrationEngineService } from "../orchestration/Services/OrchestrationEngine";
import { ProjectionSnapshotQuery } from "../orchestration/Services/ProjectionSnapshotQuery";
import { PersistenceSqlError } from "../persistence/Errors";
import { MateRepositoryLive } from "../persistence/Layers/MateRepository";
import { OrchestrationCommandReceiptRepositoryLive } from "../persistence/Layers/OrchestrationCommandReceipts";
import { OrchestrationEventStoreLive } from "../persistence/Layers/OrchestrationEventStore";
import { ProjectAgentRepositoryLive } from "../persistence/Layers/ProjectAgentRepository";
import { ProjectionTurnRepositoryLive } from "../persistence/Layers/ProjectionTurns";
import { ProviderRuntimeEventRepositoryLive } from "../persistence/Layers/ProviderRuntimeEvents";
import { SqlitePersistenceMemory } from "../persistence/Layers/Sqlite";
import { MateRepository } from "../persistence/Services/MateRepository";
import { ProjectAgentRepository } from "../persistence/Services/ProjectAgentRepository";
import { ProjectionTurnRepository } from "../persistence/Services/ProjectionTurns";
import { ServerSettingsService } from "../serverSettings";
import { type HubMoveDependencies, makeMoveThreadToHub } from "./moveThreadToHub";

const REPO = ProjectId.makeUnsafe("repo");
const CHATS = ProjectId.makeUnsafe("chats");
const HUB = ProjectId.makeUnsafe("hub");
const SOURCE = ThreadId.makeUnsafe("source");
const COORDINATOR = ThreadId.makeUnsafe("coordinator");
const model = { provider: "codex" as const, model: "gpt-5-codex" };
const at = "2026-12-01T00:00:00.000Z";
const commandId = () => CommandId.makeUnsafe(crypto.randomUUID());

async function createSystem() {
  const runtime = ManagedRuntime.make(
    OrchestrationEngineLive.pipe(
      Layer.provideMerge(OrchestrationProjectionPipelineLive),
      Layer.provideMerge(OrchestrationProjectionSnapshotQueryLive),
      Layer.provideMerge(
        Layer.mergeAll(
          OrchestrationEventStoreLive,
          OrchestrationCommandReceiptRepositoryLive,
          ProviderRuntimeEventRepositoryLive,
          ProjectAgentRepositoryLive,
          ProjectionTurnRepositoryLive,
          MateRepositoryLive,
        ),
      ),
      Layer.provideMerge(SqlitePersistenceMemory),
      Layer.provide(ServerSettingsService.layerTest()),
      Layer.provideMerge(ServerConfig.layerTest(process.cwd(), { prefix: "synara-hub-move-" })),
      Layer.provideMerge(NodeServices.layer),
    ),
  );
  const run = <A, E>(effect: Effect.Effect<A, E>) => runtime.runPromise(effect);
  const [engine, snapshots, turns, repository, mates, paths] = await Promise.all([
    runtime.runPromise(Effect.service(OrchestrationEngineService)),
    runtime.runPromise(Effect.service(ProjectionSnapshotQuery)),
    runtime.runPromise(Effect.service(ProjectionTurnRepository)),
    runtime.runPromise(Effect.service(ProjectAgentRepository)),
    runtime.runPromise(Effect.service(MateRepository)),
    runtime.runPromise(Effect.service(ServerConfig)),
  ]);
  const dispatch = (command: OrchestrationCommand) => run(engine.dispatch(command));
  const deps: HubMoveDependencies = {
    engine,
    snapshots,
    turns,
    queuedTurns: { listPendingThreadIds: Effect.succeed([]) },
    repository,
    mates,
    paths,
    projectAgent: {
      linkProject: (input) =>
        repository
          .linkProject({
            projectId: input.projectId,
            linkedProjectId: input.linkedProjectId,
            createdAt: at,
          })
          .pipe(Effect.orDie, Effect.as({} as never)),
      resolvePrincipalForThread: (threadId) =>
        repository.findManagedWorkerByThread(threadId).pipe(
          Effect.orDie,
          Effect.map((worker) =>
            Option.isSome(worker)
              ? { kind: "worker", threadId, projectId: worker.value.projectId, taskId: null }
              : { kind: "unmanaged", threadId, projectId: REPO },
          ),
        ),
    },
  };
  return { runtime, run, dispatch, deps, repository, snapshots };
}

type System = Awaited<ReturnType<typeof createSystem>>;
let system: System;

const createProject = (projectId: ProjectId, kind: "project" | "chat" | "group") =>
  system.dispatch({
    type: "project.create",
    commandId: commandId(),
    projectId,
    kind,
    title: projectId,
    workspaceRoot: `/tmp/hub-move/${projectId}`,
    createdAt: at,
  });

const createThread = (threadId: ThreadId, projectId: ProjectId) =>
  system.dispatch({
    type: "thread.create",
    commandId: commandId(),
    threadId,
    projectId,
    title: "Fix the login page",
    modelSelection: model,
    interactionMode: DEFAULT_PROVIDER_INTERACTION_MODE,
    runtimeMode: "approval-required",
    envMode: "worktree",
    branch: "fix/login",
    worktreePath: "/tmp/hub-move/worktree",
    createdAt: at,
    isPinned: false,
    parentThreadId: null,
    subagentAgentId: null,
    subagentNickname: null,
    subagentRole: null,
    lastKnownPr: null,
    createBranchFlowCompleted: false,
  });

const addMessages = (threadId: ThreadId, ...texts: string[]) =>
  system.dispatch({
    type: "thread.messages.import",
    commandId: commandId(),
    threadId,
    messages: texts.map((text, index) => ({
      messageId: MessageId.makeUnsafe(crypto.randomUUID()),
      role: index % 2 === 0 ? ("user" as const) : ("assistant" as const),
      text,
      createdAt: at,
      updatedAt: at,
    })),
    createdAt: at,
  });

const move = (deps: Partial<HubMoveDependencies> = {}) =>
  system.run(
    makeMoveThreadToHub({ ...system.deps, ...deps })({
      hubProjectId: HUB,
      sourceThreadId: SOURCE,
    }),
  );

const thread = async (id: ThreadId) =>
  Option.getOrNull(await system.run(system.snapshots.getThreadDetailForExportById(id)));

const copies = async () =>
  (await system.run(system.snapshots.getShellSnapshot())).threads.filter(
    (entry) => entry.forkSourceThreadId === SOURCE,
  );

const workers = () => system.run(system.repository.listManagedWorkers(HUB));

const sqlFailure = Effect.fail(new PersistenceSqlError({ operation: "test", detail: "disk full" }));

beforeEach(async () => {
  system = await createSystem();
  await createProject(REPO, "project");
  await createProject(CHATS, "chat");
  await createProject(HUB, "group");
  await createThread(SOURCE, REPO);
  await addMessages(SOURCE, "The login page is blank", "I found the cause");
  await system.run(
    system.repository.saveConfig(
      {
        projectId: HUB,
        enabled: true,
        coordinatorThreadId: COORDINATOR,
        coordinatorName: "Atlas",
        coordinatorModelSelection: model,
        limits: DEFAULT_PROJECT_AGENT_LIMITS,
        captureEnabled: true,
        automationId: null,
        revision: 1,
        createdAt: at,
        updatedAt: at,
        disabledAt: null,
        pausedAt: null,
        archivedAt: null,
      },
      null,
    ),
  );
});

afterEach(async () => {
  await system.runtime.dispose();
});

describe("moveThreadToHub", () => {
  it("copies the conversation and checkout, registers a settled worker and archives the original", async () => {
    const { workerThreadId } = await move();

    const copy = await thread(workerThreadId);
    expect(copy).toMatchObject({
      projectId: REPO,
      title: "Fix the login page",
      branch: "fix/login",
      worktreePath: "/tmp/hub-move/worktree",
      forkSourceThreadId: SOURCE,
    });
    expect(copy?.messages.map((message) => message.text)).toEqual([
      "The login page is blank",
      "I found the cause",
    ]);
    expect(await workers()).toMatchObject([
      { threadId: workerThreadId, settleOutcome: "completed", needsYou: false },
    ]);
    const [summary] = await system.run(system.repository.listSummaries());
    expect(summary?.memberThreadIds).toEqual([workerThreadId]);
    expect(summary?.linkedProjectIds).toEqual([REPO]);
    const source = await thread(SOURCE);
    expect(source?.archivedAt).not.toBeNull();
    expect(source?.deletedAt).toBeNull();
    expect(source?.messages).toHaveLength(2);
  });

  it.each([
    [
      "registering the worker",
      () => ({
        repository: { ...system.repository, upsertManagedWorker: () => sqlFailure },
      }),
    ],
    [
      "archiving the original",
      () => ({
        engine: {
          dispatch: ((command: OrchestrationCommand) =>
            command.type === "thread.archive"
              ? sqlFailure
              : system.deps.engine.dispatch(command)) as HubMoveDependencies["engine"]["dispatch"],
        },
      }),
    ],
    [
      "saving the receipt",
      () => ({ repository: { ...system.repository, saveReceipt: () => sqlFailure } }),
    ],
  ])("a retry after a failure %s keeps one copy and one worker", async (step, broken) => {
    const before = await thread(SOURCE);
    await expect(move(broken())).rejects.toThrow();
    const failed = await thread(SOURCE);
    if (step !== "saving the receipt") expect(failed).toEqual(before);
    expect(failed?.messages).toEqual(before?.messages);
    expect(failed?.deletedAt).toBeNull();

    const { workerThreadId } = await move();
    expect((await copies()).map((entry) => entry.id)).toEqual([workerThreadId]);
    expect((await workers()).map((worker) => worker.threadId)).toEqual([workerThreadId]);
    expect((await thread(SOURCE))?.archivedAt).not.toBeNull();

    expect((await move()).workerThreadId).toBe(workerThreadId);
    expect(await copies()).toHaveLength(1);
  });

  it("replaces an unfinished copy when the original moved on before the retry", async () => {
    await expect(
      move({ repository: { ...system.repository, upsertManagedWorker: () => sqlFailure } }),
    ).rejects.toThrow();
    await addMessages(SOURCE, "One more thing");

    const { workerThreadId } = await move();

    expect((await copies()).map((entry) => entry.id)).toEqual([workerThreadId]);
    expect((await thread(workerThreadId))?.messages.at(-1)?.text).toBe("One more thing");
  });

  it("makes a fresh copy when the first one was deleted", async () => {
    const first = await move();
    await system.dispatch({
      type: "thread.delete",
      commandId: commandId(),
      threadId: first.workerThreadId,
    });
    await system.dispatch({
      type: "thread.unarchive",
      commandId: commandId(),
      threadId: SOURCE,
    });

    const second = await move();

    expect(second.workerThreadId).not.toBe(first.workerThreadId);
    expect((await copies()).map((entry) => entry.id)).toEqual([second.workerThreadId]);
  });

  it("refuses a running chat and leaves it alone", async () => {
    await system.dispatch({
      type: "thread.session.set",
      commandId: commandId(),
      threadId: SOURCE,
      session: {
        threadId: SOURCE,
        status: "running",
        providerName: "codex",
        runtimeMode: "approval-required",
        activeTurnId: null,
        lastError: null,
        updatedAt: at,
      },
      createdAt: at,
    } as OrchestrationCommand);

    await expect(move()).rejects.toThrow("still running");
    expect(await copies()).toEqual([]);
    expect((await thread(SOURCE))?.archivedAt).toBeNull();
  });

  it("refuses a chat with a queued message, because archiving would drop it", async () => {
    await expect(
      move({ queuedTurns: { listPendingThreadIds: Effect.succeed([SOURCE]) } }),
    ).rejects.toThrow("work waiting to continue");
    expect(await copies()).toEqual([]);
    expect((await thread(SOURCE))?.archivedAt).toBeNull();
  });

  it("keeps every linked pull request and who linked it", async () => {
    for (const [number, source] of [
      [1, "created"],
      [2, "checkout"],
    ] as const) {
      await system.dispatch({
        type: "thread.pull-request.link",
        commandId: commandId(),
        threadId: SOURCE,
        source,
        pullRequest: {
          number,
          title: `Change ${number}`,
          url: `https://github.com/example/app/pull/${number}`,
          baseBranch: "main",
          headBranch: `change-${number}`,
          state: "open",
        },
      });
    }

    const { workerThreadId } = await move();

    expect(
      (await thread(workerThreadId))?.pullRequests?.map((link) => [
        link.pullRequest.number,
        link.source,
      ]),
    ).toEqual([
      [1, "created"],
      [2, "checkout"],
    ]);
  });

  it("refuses a chat that already belongs to a hub", async () => {
    const { workerThreadId } = await move();
    await expect(
      system.run(
        makeMoveThreadToHub(system.deps)({ hubProjectId: HUB, sourceThreadId: workerThreadId }),
      ),
    ).rejects.toThrow("already in a hub");
  });

  it("refuses a chat with no repository", async () => {
    const chat = ThreadId.makeUnsafe("loose-chat");
    await createThread(chat, CHATS);
    await addMessages(chat, "Plan a trip");
    await expect(
      system.run(makeMoveThreadToHub(system.deps)({ hubProjectId: HUB, sourceThreadId: chat })),
    ).rejects.toThrow("Only a chat in a repository");
  });
});
