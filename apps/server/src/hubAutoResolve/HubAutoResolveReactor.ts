import {
  CommandId,
  type OrchestrationThreadShell,
  type ProjectAgentConfig,
  type ProjectTask,
  type ThreadId,
} from "@synara/contracts";
import { isSidechatThread } from "@synara/shared/sidechatThread";
import { collectSubagentDescendants } from "@synara/shared/threadHierarchy";
import { Cause, Clock, Duration, Effect, Layer, Option, Schedule } from "effect";

import { OrchestrationEngineService } from "../orchestration/Services/OrchestrationEngine.ts";
import { ProjectionSnapshotQuery } from "../orchestration/Services/ProjectionSnapshotQuery.ts";
import { AutomationRepository } from "../persistence/Services/AutomationRepository.ts";
import { HubWorkRepository } from "../persistence/Services/HubWorkRepository.ts";
import { MateRepository } from "../persistence/Services/MateRepository.ts";
import { ProjectAgentRepository } from "../persistence/Services/ProjectAgentRepository.ts";
import { ProjectionTurnRepository } from "../persistence/Services/ProjectionTurns.ts";
import { QueuedTurnPromotionRepository } from "../persistence/Services/QueuedTurnPromotions.ts";
import { isServerGroupsEnabled } from "../projectAgent/groupsBetaGate.ts";
import { ProjectAgentService } from "../projectAgent/Services/ProjectAgentService.ts";
import { listRetentionProtectedThreadIds } from "../threadRetention.ts";
import { decideHubAutoResolve, HUB_AUTO_RESOLVE_AFTER_MS } from "./hubAutoResolveDecision.ts";

export const HUB_AUTO_RESOLVE_INTERVAL = Duration.hours(1);
export const RESTART_RECOVERY_GRACE_PERIOD = Duration.minutes(5);

const LIVE_WORK_STATES: ReadonlySet<string> = new Set(["queued", "starting", "working", "waiting"]);

const logFailure = (message: string, annotations: Record<string, string>) =>
  Effect.catchCause((cause: Cause.Cause<unknown>) =>
    Cause.hasInterruptsOnly(cause)
      ? Effect.interrupt
      : Effect.logWarning(message, { ...annotations, cause: Cause.pretty(cause) }),
  );

export const makeHubAutoResolvePass = Effect.gen(function* () {
  const engine = yield* OrchestrationEngineService;
  const snapshotQuery = yield* ProjectionSnapshotQuery;
  const projectAgent = yield* ProjectAgentService;
  const repository = yield* ProjectAgentRepository;
  const hubWork = yield* HubWorkRepository;
  const automations = yield* AutomationRepository;
  const mates = yield* MateRepository;
  const turns = yield* ProjectionTurnRepository;
  const queuedTurns = yield* QueuedTurnPromotionRepository;

  const archiveTaskWithoutAcceptingItsWork = (config: ProjectAgentConfig, task: ProjectTask) =>
    projectAgent.updateTask(
      {
        requestId: `hub-auto-resolve:${task.id}:${task.revision}`,
        projectId: config.projectId,
        taskId: task.id,
        expectedRevision: task.revision,
        archived: true,
      },
      {
        kind: "coordinator",
        threadId: config.coordinatorThreadId,
        projectId: config.projectId,
      },
    );

  const archiveThread = (threadId: ThreadId, lastActivityMs: number) =>
    engine.dispatch({
      type: "thread.archive",
      commandId: CommandId.makeUnsafe(`server:hub-auto-resolve:${threadId}:${lastActivityMs}`),
      threadId,
    });

  const resolveHub = (
    config: ProjectAgentConfig,
    threads: readonly OrchestrationThreadShell[],
    excludedThreadIds: ReadonlySet<ThreadId>,
  ) =>
    Effect.gen(function* () {
      const { projectId } = config;
      const tasks = yield* repository.listTasks({ projectId, includeArchived: true, limit: 500 });
      const workers = yield* repository.listManagedWorkers(projectId);
      const work = yield* hubWork.list(projectId);
      const taskByThreadId = new Map(tasks.map((task) => [task.assignedThreadId, task] as const));
      const workerByThreadId = new Map(workers.map((worker) => [worker.threadId, worker] as const));
      const neededByQueuedWork = new Set(
        work.flatMap((record) => (record.state === "queued" ? (record.dependencyIds ?? []) : [])),
      );
      const liveWorkThreadIds = work
        .filter(
          (record) =>
            record.slotHeld ||
            LIVE_WORK_STATES.has(record.state) ||
            neededByQueuedWork.has(record.id),
        )
        .flatMap((record) => (record.workerThreadId ? [record.workerThreadId] : []));

      const resolveThread = (threadId: ThreadId) =>
        Effect.gen(function* () {
          const subagentIds = collectSubagentDescendants(threads, threadId).map(({ id }) => id);
          const pendingTurn = yield* turns.getPendingTurnStartByThreadId({ threadId });
          const queuedThreadIds = new Set<string>([
            ...liveWorkThreadIds,
            ...(yield* queuedTurns.listPendingThreadIds),
            ...(Option.isSome(pendingTurn) ? [threadId] : []),
          ]);
          const family = yield* snapshotQuery.getThreadShellsByIds([threadId, ...subagentIds], {
            includeLatestMessageActivity: true,
          });
          const thread = family.find((entry) => entry.id === threadId);
          if (!thread) return;
          const task = taskByThreadId.get(threadId) ?? null;
          const decision = decideHubAutoResolve({
            thread,
            subagents: family.filter((entry) => entry.id !== threadId),
            task,
            needsYou: workerByThreadId.get(threadId)?.needsYou === true,
            queuedThreadIds,
            nowMs: yield* Clock.currentTimeMillis,
          });
          if (!decision.resolve) return;

          if (task) yield* archiveTaskWithoutAcceptingItsWork(config, task);
          else yield* archiveThread(threadId, decision.lastActivityMs);
          yield* Effect.logInfo("resolved a quiet hub thread", { projectId, threadId });
        });

      const cutoffMs = (yield* Clock.currentTimeMillis) - HUB_AUTO_RESOLVE_AFTER_MS;
      const quietWorkers = threads.filter(
        (thread) =>
          (thread.projectId === projectId ||
            taskByThreadId.has(thread.id) ||
            workerByThreadId.has(thread.id)) &&
          !excludedThreadIds.has(thread.id) &&
          thread.archivedAt == null &&
          thread.isPinned !== true &&
          thread.parentThreadId == null &&
          !isSidechatThread(thread) &&
          Date.parse(thread.updatedAt) <= cutoffMs,
      );
      yield* Effect.forEach(
        quietWorkers,
        ({ id: threadId }) =>
          resolveThread(threadId).pipe(
            logFailure("failed to resolve a quiet hub thread", { projectId, threadId }),
          ),
        { discard: true },
      );
    });

  return Effect.gen(function* () {
    if (!isServerGroupsEnabled()) return;
    const configs = yield* repository.listConfigs();
    const mateProjectIds = new Set((yield* mates.listProfiles()).map((mate) => mate.projectId));
    const activeConfigs = configs.filter(
      (config) =>
        config.enabled &&
        config.pausedAt == null &&
        config.archivedAt == null &&
        !mateProjectIds.has(config.projectId),
    );
    if (activeConfigs.length === 0) return;

    const { projects, threads } = yield* snapshotQuery.getShellSnapshot();
    const hubProjectIds = new Set(
      projects.filter((project) => project.kind === "group").map((project) => project.id),
    );
    const excludedThreadIds = new Set<ThreadId>([
      ...(yield* listRetentionProtectedThreadIds(automations)),
      ...configs.map((config) => config.coordinatorThreadId),
      ...threads.filter((thread) => mateProjectIds.has(thread.projectId)).map(({ id }) => id),
    ]);
    yield* Effect.forEach(
      activeConfigs.filter((config) => hubProjectIds.has(config.projectId)),
      (config) =>
        resolveHub(config, threads, excludedThreadIds).pipe(
          logFailure("failed to check a hub for quiet threads", { projectId: config.projectId }),
        ),
      { discard: true },
    );
  }).pipe(logFailure("hub auto-resolve pass failed", {}));
});

export const HubAutoResolveReactorLive = Layer.effectDiscard(
  Effect.gen(function* () {
    const pass = yield* makeHubAutoResolvePass;
    yield* pass.pipe(
      Effect.repeat(Schedule.spaced(HUB_AUTO_RESOLVE_INTERVAL)),
      Effect.delay(RESTART_RECOVERY_GRACE_PERIOD),
      Effect.forkScoped,
    );
  }),
);
