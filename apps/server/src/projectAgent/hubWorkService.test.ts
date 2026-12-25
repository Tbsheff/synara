import { assert, it } from "@effect/vitest";
import {
  CommandId,
  MessageId,
  ProjectId,
  ThreadId,
  TurnId,
  type OrchestrationThreadShell,
} from "@synara/contracts";
import { Effect, Exit, Layer, Option } from "effect";
import * as SqlClient from "effect/unstable/sql/SqlClient";

import { stableGatewayDigest } from "../agentGateway/creationUtils";
import { OrchestrationCommandReceiptRepositoryLive } from "../persistence/Layers/OrchestrationCommandReceipts";
import { ProjectionThreadMessageRepositoryLive } from "../persistence/Layers/ProjectionThreadMessages";
import { OrchestrationCommandReceiptRepository } from "../persistence/Services/OrchestrationCommandReceipts";
import { ProjectionThreadMessageRepository } from "../persistence/Services/ProjectionThreadMessages";
import { ProjectAgentServiceError } from "./Errors";
import { HubWorkRepositoryLive } from "../persistence/Layers/HubWorkRepository";
import { ProjectAgentRepositoryLive } from "../persistence/Layers/ProjectAgentRepository";
import { SqlitePersistenceMemory } from "../persistence/Layers/Sqlite";
import { HubWorkRepository } from "../persistence/Services/HubWorkRepository";
import { ProjectAgentRepository } from "../persistence/Services/ProjectAgentRepository";
import { makeHubWorkService } from "./hubWorkService";

const tests = it.layer(
  Layer.mergeAll(
    HubWorkRepositoryLive,
    ProjectAgentRepositoryLive,
    OrchestrationCommandReceiptRepositoryLive,
    ProjectionThreadMessageRepositoryLive,
  ).pipe(Layer.provideMerge(SqlitePersistenceMemory)),
);
const now = "2026-10-02T10:00:00.000Z";
const at = (minute: number) => `2026-10-02T10:${String(minute).padStart(2, "0")}:00.000Z`;
function harness(name: string) {
  return Effect.gen(function* () {
    const repository = yield* HubWorkRepository;
    const commandReceipts = yield* OrchestrationCommandReceiptRepository;
    const messages = yield* ProjectionThreadMessageRepository;
    const projectAgentRepository = yield* ProjectAgentRepository;
    const projectId = ProjectId.makeUnsafe(name);
    const coordinator = ThreadId.makeUnsafe(`${name}:coordinator`);
    const workerId = ThreadId.makeUnsafe(`${name}:worker`);
    yield* projectAgentRepository.saveConfig(
      {
        projectId,
        coordinatorThreadId: coordinator,
        coordinatorName: "Hub",
        coordinatorModelSelection: { provider: "codex", model: "fixture" },
        limits: {
          maxConcurrentWorkers: 1,
          maxNewWorkersPerTurn: 8,
          maxWorkerCreationsPerGoal: 40,
          maxAutomaticContinuationsPerGoal: 20,
          maxRepairRoundsPerTask: 2,
        },
        captureEnabled: true,
        enabled: true,
        automationId: null,
        revision: 1,
        createdAt: now,
        updatedAt: now,
        disabledAt: null,
        pausedAt: null,
        archivedAt: null,
      },
      null,
    );
    const sourceMessages = [1, 2].map((index) => ({
      threadId: coordinator,
      messageId: MessageId.makeUnsafe(`${name}:source:${index}`),
      turnId: TurnId.makeUnsafe(`${name}:turn`),
      text: `Original ${index}`,
      attachments: [],
      createdAt: now,
      updatedAt: now,
    }));
    let shells: OrchestrationThreadShell[] = [];
    let pending: string[] = [];
    let notificationsFail = false;
    const dependencies = {
      repository,
      projectAgentRepository,
      projectAgentService: {
        resolvePrincipalForThread: (threadId) =>
          Effect.succeed(
            threadId === coordinator
              ? { kind: "coordinator", threadId, projectId }
              : { kind: "worker", threadId, projectId, taskId: null },
          ),
        assertCallerMayCreateThreadInProject: () => Effect.void,
        notifyWorkItemChanged: () =>
          Effect.suspend(() =>
            notificationsFail
              ? Effect.fail(new ProjectAgentServiceError({ message: "Notification unavailable" }))
              : Effect.void,
          ),
      },
      snapshotQuery: { getThreadShellsByIds: () => Effect.succeed(shells) },
      queuedTurnPromotions: {
        get listPendingThreadIds() {
          return Effect.sync(() => pending);
        },
      },
      commandReceipts,
      messages,
    } satisfies Parameters<typeof makeHubWorkService>[0] & { readonly messages: typeof messages };
    const service = makeHubWorkService(dependencies);
    const input = {
      callerThreadId: coordinator,
      requestId: "request",
      sourceMessages,
      tasks: sourceMessages.map((source, index) => ({
        spec: {
          prompt: `Task ${index}`,
          contextMessageIds: [source.messageId],
          target: { provider: "codex" as const, model: "fixture" },
        },
      })),
    };
    return {
      service,
      repository,
      projectId,
      coordinator,
      workerId,
      input,
      messages,
      commandReceipts,
      projectAgentRepository,
      failNotifications: () => {
        notificationsFail = true;
      },
      setLimits: (maxNewWorkersPerTurn: number) =>
        Effect.gen(function* () {
          const current = yield* projectAgentRepository.getConfig(projectId);
          if (Option.isNone(current)) throw new Error("Missing test hub");
          yield* projectAgentRepository.saveConfig(
            {
              ...current.value,
              limits: { ...current.value.limits, maxNewWorkersPerTurn },
              revision: current.value.revision + 1,
            },
            current.value.revision,
          );
        }),
      restart: () => makeHubWorkService(dependencies),
      setShells: (value: OrchestrationThreadShell[]) => {
        shells = value;
      },
      setPending: (value: string[]) => {
        pending = value;
      },
    };
  });
}

tests("Hub work provenance, ownership and lifecycle", (it) => {
  it.effect("routes the durable task ID to its assigned worker only", () =>
    Effect.gen(function* () {
      const h = yield* harness("route");
      const foreign = yield* harness("foreign");
      const id = (yield* h.service.submit(h.input)).items[0]!.id;
      assert.isTrue(
        Exit.isFailure(yield* Effect.exit(h.service.resolveFollowupTarget(h.coordinator, id))),
      );
      yield* h.service.claimNext(h.projectId);
      yield* h.service.attachWorker({ workItemId: id, workerThreadId: h.workerId });
      assert.equal(yield* h.restart().resolveFollowupTarget(h.coordinator, id), h.workerId);
      assert.isTrue(
        Exit.isFailure(yield* Effect.exit(h.service.resolveFollowupTarget(h.workerId, id))),
      );
      assert.isTrue(
        Exit.isFailure(
          yield* Effect.exit(foreign.service.resolveFollowupTarget(foreign.coordinator, id)),
        ),
      );
      yield* h.service.setState({ workItemId: id, state: "idle" });
      yield* h.service.cancel({ workItemId: id }, { kind: "user" });
      assert.isTrue(
        Exit.isFailure(yield* Effect.exit(h.service.resolveFollowupTarget(h.coordinator, id))),
      );
    }),
  );
  it.effect("releases dependent work only for a matching result after the worker settles", () =>
    Effect.gen(function* () {
      const h = yield* harness("outcome");
      const spec = h.input.tasks[0]!.spec;
      yield* h.service.submit({
        ...h.input,
        tasks: [
          { spec: { ...spec, taskKey: "build" } },
          { spec: { ...spec, taskKey: "verify", dependsOn: ["build"] } },
        ],
      });
      const claimed = yield* h.service.claimNext(h.projectId);
      const workItemId = claimed!.id;
      yield* h.service.attachWorker({ workItemId, workerThreadId: h.workerId });
      const turnId = TurnId.makeUnsafe("build-turn");
      const report = {
        callerThreadId: h.workerId,
        workItemId,
        steps: [],
        summary: "Built",
        result: { turnId, outcome: "completed" as const },
      };
      yield* h.service.updateProgress({
        ...report,
        expectedRevision: 0,
        result: { ...report.result, turnId: TurnId.makeUnsafe("stale") },
      });
      h.setShells([
        {
          id: h.workerId,
          archivedAt: null,
          session: null,
          latestTurn: {
            turnId,
            state: "completed",
            requestedAt: claimed!.admittedAt,
            startedAt: claimed!.admittedAt,
            completedAt: claimed!.admittedAt,
          },
        } as unknown as OrchestrationThreadShell,
      ]);
      yield* h.service.reconcile(h.projectId);
      assert.equal((yield* h.repository.get(workItemId))?.state, "idle");
      assert.isNull(yield* h.service.claimNext(h.projectId));
      yield* h.service.updateProgress({ ...report, expectedRevision: 1 });
      h.setPending([h.workerId]);
      yield* h.service.reconcile(h.projectId);
      assert.isNull(yield* h.service.claimNext(h.projectId));
      h.setPending([]);
      yield* h.restart().reconcile(h.projectId);
      assert.equal((yield* h.repository.get(workItemId))?.resultSummary, "Built");
      assert.equal((yield* h.service.claimNext(h.projectId))?.taskKey, "verify");
    }),
  );
  it.effect(
    "releases dependents after a crash, an auto-fix turn and an archive of the finished task",
    () =>
      Effect.gen(function* () {
        const h = yield* harness("prerequisite");
        const spec = h.input.tasks[0]!.spec;
        yield* h.service.submit({
          ...h.input,
          tasks: [
            { spec: { ...spec, taskKey: "build" } },
            { spec: { ...spec, taskKey: "verify", dependsOn: ["build"] } },
          ],
        });
        const build = (yield* h.service.claimNext(h.projectId))!;
        yield* h.service.attachWorker({ workItemId: build.id, workerThreadId: h.workerId });
        const stateOf = (taskKey: string) =>
          h.repository
            .list(h.projectId)
            .pipe(Effect.map((all) => all.find((item) => item.taskKey === taskKey)?.state));
        const show = (state: "error" | "completed", minute: number, extra: object = {}) => {
          const requestedAt = new Date(
            Date.parse(build.admittedAt!) + minute * 60_000,
          ).toISOString();
          h.setShells([
            {
              id: h.workerId,
              archivedAt: null,
              session: null,
              latestTurn: {
                turnId: TurnId.makeUnsafe(`turn-${minute}`),
                state,
                requestedAt,
                startedAt: requestedAt,
                completedAt: requestedAt,
                ...extra,
              },
            } as unknown as OrchestrationThreadShell,
          ]);
          return h.service
            .reconcile(h.projectId)
            .pipe(Effect.andThen(h.service.reconcile(h.projectId)));
        };

        yield* show("error", 1);
        assert.equal(yield* stateOf("build"), "failed");
        assert.equal(yield* stateOf("verify"), "queued");

        yield* h.service.updateProgress({
          callerThreadId: h.workerId,
          workItemId: build.id,
          expectedRevision: 0,
          steps: [],
          summary: "Built",
          result: { turnId: TurnId.makeUnsafe("turn-2"), outcome: "completed" },
        });
        yield* show("completed", 2);
        assert.equal(yield* stateOf("build"), "completed");

        yield* show("completed", 3, {
          pendingMessageId: `pull-request-auto-fix:${h.workerId}:message:1`,
        });
        assert.equal(yield* stateOf("build"), "completed");

        h.setShells([
          {
            id: h.workerId,
            archivedAt: now,
            session: null,
            latestTurn: null,
          } as unknown as OrchestrationThreadShell,
        ]);
        yield* h.service.reconcile(h.projectId);
        assert.equal(yield* stateOf("build"), "completed");
        assert.equal((yield* h.service.claimNext(h.projectId))?.taskKey, "verify");
      }),
  );
  it.effect("lets a successful follow-up clear an earlier worker failure", () =>
    Effect.gen(function* () {
      const h = yield* harness("recovered");
      const workItemId = (yield* h.service.submit(h.input)).items[0]!.id;
      yield* h.service.claimNext(h.projectId);
      yield* h.service.attachWorker({ workItemId, workerThreadId: h.workerId });
      const showTurn = (turnId: string, minute: number) =>
        h.setShells([
          {
            id: h.workerId,
            archivedAt: null,
            session: null,
            latestTurn: {
              turnId: TurnId.makeUnsafe(turnId),
              state: "completed",
              requestedAt: at(minute),
              startedAt: at(minute),
              completedAt: at(minute + 1),
              assistantMessageId: null,
            },
          } as unknown as OrchestrationThreadShell,
        ]);
      yield* h.repository.get(workItemId).pipe(
        Effect.flatMap((record) =>
          h.repository.save({
            record: { ...record!, admittedAt: at(1), revision: record!.revision + 1 },
            expectedRevision: record!.revision,
          }),
        ),
      );
      yield* h.projectAgentRepository.upsertManagedWorker({
        projectId: h.projectId,
        threadId: h.workerId,
        batchId: "batch",
        requestId: "batch",
        title: "Worker",
        taskId: null,
        settledAt: at(12),
        settleOutcome: "failed",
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
        createdAt: at(1),
        updatedAt: at(12),
      });
      showTurn("broken-turn", 10);
      yield* h.service.reconcile(h.projectId);
      const failed = yield* h.repository.get(workItemId);
      assert.equal(failed?.state, "failed");
      assert.include(failed?.resultSummary, "Worker failed");
      assert.equal(yield* h.service.resolveFollowupTarget(h.coordinator, workItemId), h.workerId);

      yield* h.service.updateProgress({
        callerThreadId: h.workerId,
        workItemId,
        expectedRevision: 0,
        steps: [],
        summary: "Fixed",
        result: { turnId: TurnId.makeUnsafe("fixed-turn"), outcome: "completed" },
      });
      showTurn("fixed-turn", 20);
      yield* h.service.reconcile(h.projectId);
      const recovered = yield* h.repository.get(workItemId);
      assert.equal(recovered?.state, "completed");
      assert.equal(recovered?.resultSummary, "Fixed");
    }),
  );
  it.effect("holds dependencies across restarts and lets independent work pass", () =>
    Effect.gen(function* () {
      const h = yield* harness("chain");
      const spec = h.input.tasks[0]!.spec;
      const plan = {
        ...h.input,
        tasks: [
          { spec: { ...spec, taskKey: "build" } },
          { spec: { ...spec, taskKey: "verify", dependsOn: ["BUILD"] } },
          { spec: { ...spec, taskKey: "docs" } },
        ],
      };
      const first = yield* h.service.submit(plan);
      const restarted = h.restart();
      assert.equal((yield* restarted.submit(plan)).replayed, true);
      const build = yield* restarted.claimNext(h.projectId);
      assert.deepEqual(first.items[1]?.dependencyIds, [build!.id]);
      yield* restarted.setState({ workItemId: build!.id, state: "idle" });
      const docs = yield* restarted.claimNext(h.projectId);
      assert.equal(docs?.taskKey, "docs");
      yield* restarted.setState({ workItemId: docs!.id, state: "completed" });
      assert.isNull(yield* restarted.claimNext(h.projectId));
      yield* restarted.setState({ workItemId: build!.id, state: "completed" });
      assert.equal((yield* restarted.claimNext(h.projectId))?.taskKey, "verify");
    }),
  );
  it.effect("rejects cycles and propagates cancellation and failure without claiming slots", () =>
    Effect.gen(function* () {
      for (const state of ["cancelled", "failed"] as const) {
        const h = yield* harness("chain-" + state);
        const spec = h.input.tasks[0]!.spec;
        const tasks = [
          { spec: { ...spec, taskKey: "build" } },
          { spec: { ...spec, taskKey: "verify", dependsOn: ["build"] } },
          { spec: { ...spec, taskKey: "publish", dependsOn: ["verify"] } },
        ];
        assert.isTrue(
          Exit.isFailure(
            yield* Effect.exit(h.service.submit({ ...h.input, tasks: tasks.toReversed() })),
          ),
        );
        assert.deepEqual(yield* h.repository.list(h.projectId), []);
        const result = yield* h.service.submit({ ...h.input, tasks });
        const workItemId = result.items[0]!.id;
        if (state === "cancelled") yield* h.service.cancel({ workItemId }, { kind: "user" });
        else yield* h.service.setState({ workItemId, state });
        assert.isNull(yield* h.service.claimNext(h.projectId));
        yield* h.restart().reconcile(h.projectId);
        const records = yield* h.repository.list(h.projectId);
        assert.deepEqual(
          records.map((record) => record.state),
          [state, "failed", "failed"],
        );
        assert.include(records[1]!.resultSummary!, state);
        assert.isTrue(records.every((record) => !record.slotHeld));
      }
    }),
  );
  it.effect(
    "freezes the original per-task messages and rejects changed plans and foreign progress writers",
    () =>
      Effect.gen(function* () {
        const h = yield* harness("provenance");
        const result = yield* h.service.submit(h.input);
        assert.deepEqual(
          result.items.map((item) => item.sourceMessages.map((source) => source.text)),
          [["Original 1"], ["Original 2"]],
        );
        assert.equal(
          (yield* h.service.submit({ ...h.input, requestId: "next-wake" })).replayed,
          true,
        );
        assert.equal(
          Exit.isFailure(
            yield* Effect.exit(
              h.service.submit({
                ...h.input,
                tasks: [
                  { ...h.input.tasks[0]!, spec: { ...h.input.tasks[0]!.spec, prompt: "Changed" } },
                ],
              }),
            ),
          ),
          true,
        );
        const claimed = yield* h.service.claimNext(h.projectId);
        yield* h.service.attachWorker({ workItemId: claimed!.id, workerThreadId: h.workerId });
        const update = {
          workItemId: claimed!.id,
          expectedRevision: 0,
          steps: [{ id: "check", text: "Verify original request", status: "completed" as const }],
        };
        assert.equal(
          Exit.isFailure(
            yield* Effect.exit(
              h.service.updateProgress({
                ...update,
                callerThreadId: ThreadId.makeUnsafe("different-worker"),
              }),
            ),
          ),
          true,
        );
        const saved = yield* h.service.updateProgress({ ...update, callerThreadId: h.workerId });
        assert.equal(saved.progress?.revision, 1);
        assert.equal(
          Exit.isFailure(
            yield* Effect.exit(h.service.updateProgress({ ...update, callerThreadId: h.workerId })),
          ),
          true,
        );
      }),
  );

  it.effect("freezes one worker per task key across retries, wakes and restarts", () =>
    Effect.gen(function* () {
      const h = yield* harness("keyed-routing");
      const keyed = {
        callerThreadId: h.coordinator,
        callerTurnId: TurnId.makeUnsafe(`${h.projectId}:turn:1`),
        requestId: "keyed-request",
        sourceMessages: h.input.sourceMessages,
        tasks: [
          {
            spec: { ...h.input.tasks[0]!.spec, taskKey: "Alpha", routingReason: "Ship the fix" },
          },
          {
            spec: { ...h.input.tasks[1]!.spec, taskKey: "beta", routingReason: "Add the test" },
          },
        ],
      };
      const first = yield* h.service.submit(keyed);
      assert.equal(first.replayed, false);
      assert.deepEqual(
        first.items.map((item) => item.taskKey),
        ["alpha", "beta"],
      );
      assert.deepEqual(
        first.items.map((item) => item.routingReason),
        ["Ship the fix", "Add the test"],
      );
      assert.equal(first.items[0]!.creationSpec.taskKey, "alpha");
      const ids = first.items.map((item) => item.id);

      const wake = yield* h.service.submit({
        ...keyed,
        callerTurnId: TurnId.makeUnsafe(`${h.projectId}:turn:2`),
        requestId: "later-wake",
      });
      assert.equal(wake.replayed, true);
      assert.deepEqual(
        wake.items.map((item) => item.id),
        ids,
      );

      const restarted = yield* h.restart().submit({
        ...keyed,
        callerTurnId: TurnId.makeUnsafe(`${h.projectId}:turn:3`),
        requestId: "after-restart",
      });
      assert.equal(restarted.replayed, true);
      assert.deepEqual(
        (yield* h.repository.list(h.projectId)).map((item) => item.id),
        ids,
      );

      assert.equal(
        Exit.isFailure(
          yield* Effect.exit(
            h.service.submit({
              ...keyed,
              requestId: "changed-plan",
              tasks: [
                {
                  spec: { ...h.input.tasks[0]!.spec, prompt: "Changed", taskKey: "alpha" },
                },
              ],
            }),
          ),
        ),
        true,
      );
      assert.equal(
        (yield* h.service.submit({
          ...keyed,
          requestId: "refined-reason",
          tasks: [
            {
              spec: { ...h.input.tasks[0]!.spec, taskKey: "alpha", routingReason: "Fix bug" },
            },
          ],
        })).replayed,
        true,
      );
      assert.equal(
        Exit.isFailure(
          yield* Effect.exit(
            h.service.submit({
              ...keyed,
              requestId: "unusable-key",
              tasks: [{ spec: { ...h.input.tasks[0]!.spec, taskKey: "not a key" } }],
            }),
          ),
        ),
        true,
      );
      assert.equal(
        Exit.isFailure(
          yield* Effect.exit(
            h.service.submit({
              ...keyed,
              requestId: "duplicate-key",
              tasks: [
                { spec: { ...h.input.tasks[0]!.spec, taskKey: "gamma" } },
                { spec: { ...h.input.tasks[1]!.spec, taskKey: "GAMMA" } },
              ],
            }),
          ),
        ),
        true,
      );
      assert.equal((yield* h.repository.list(h.projectId)).length, 2);
    }),
  );

  it.effect("adds a new task from the same original message without reworking frozen tasks", () =>
    Effect.gen(function* () {
      const h = yield* harness("appended-routing");
      const submit = (keys: readonly string[], requestId: string) =>
        h.service.submit({
          callerThreadId: h.coordinator,
          requestId,
          sourceMessages: h.input.sourceMessages,
          tasks: keys.map((taskKey, index) => ({
            spec: { ...h.input.tasks[index]!.spec, taskKey },
          })),
        });
      const first = yield* submit(["alpha"], "plan-one");
      const claimed = yield* h.service.claimNext(h.projectId);
      yield* h.service.attachWorker({ workItemId: claimed!.id, workerThreadId: h.workerId });
      const extended = yield* submit(["alpha", "gamma"], "plan-two");
      assert.equal(extended.replayed, false);
      assert.equal(extended.items.length, 2);
      assert.deepEqual(
        extended.items.map((item) => item.id),
        [first.items[0]!.id, extended.items[1]!.id],
      );
      const frozen = (yield* h.repository.get(first.items[0]!.id))!;
      assert.equal(frozen.workerThreadId, h.workerId);
      assert.equal(frozen.taskIndex, 0);
      assert.equal((yield* h.repository.get(extended.items[1]!.id))?.taskIndex, 1);
      const originalReplay = yield* submit(["alpha"], "plan-one");
      assert.deepEqual(
        originalReplay.items.map((item) => item.id),
        [first.items[0]!.id],
      );
      yield* h.service.setState({ workItemId: frozen.id, state: "completed" });
      assert.equal((yield* h.service.claimNext(h.projectId))?.id, extended.items[1]?.id);
    }),
  );

  it.effect("replays an unkeyed request persisted before keyed routing", () =>
    Effect.gen(function* () {
      const h = yield* harness("legacy-routing");
      const initial = yield* h.service.submit(h.input);
      const legacyFingerprint = stableGatewayDigest(
        {
          sourceMessages: h.input.sourceMessages,
          tasks: h.input.tasks,
        },
        64,
      );
      for (const item of initial.items) {
        const { taskKey: _key, taskFingerprint: _fingerprint, ...record } = item;
        yield* h.repository.save({
          record: {
            ...record,
            fingerprint: legacyFingerprint,
            revision: item.revision + 1,
          },
          expectedRevision: item.revision,
        });
      }
      const sql = yield* SqlClient.SqlClient;
      yield* sql`UPDATE project_agent_work_requests SET fingerprint = ${legacyFingerprint}
        WHERE project_id = ${h.projectId} AND request_id = ${h.input.requestId}`;
      const replay = yield* h.restart().submit(h.input);
      assert.equal(replay.replayed, true);
      assert.deepEqual(
        replay.items.map((record) => record.id),
        initial.items.map((record) => record.id),
      );
    }),
  );

  it.effect("verifies a replay before refusing a saturated per-turn cap", () =>
    Effect.gen(function* () {
      const h = yield* harness("cap-replay");
      const plan = {
        callerThreadId: h.coordinator,
        requestId: "cap-plan",
        sourceMessages: h.input.sourceMessages,
        tasks: [0, 1].map((index) => ({
          spec: { ...h.input.tasks[index]!.spec, taskKey: `task-${index}` },
        })),
      };
      yield* h.setLimits(2);
      const first = yield* h.service.submit(plan);
      assert.equal(first.items.length, 2);
      yield* h.setLimits(1);
      const replayed = yield* h.service.submit({ ...plan, requestId: "cap-replay" });
      assert.equal(replayed.replayed, true);
      assert.deepEqual(
        replayed.items.map((item) => item.id),
        first.items.map((item) => item.id),
      );
      assert.equal(
        Exit.isFailure(
          yield* Effect.exit(
            h.service.submit({
              ...plan,
              requestId: "cap-overflow",
              tasks: [
                ...plan.tasks,
                { spec: { ...plan.tasks[0]!.spec, taskKey: "task-2" } },
                { spec: { ...plan.tasks[1]!.spec, taskKey: "task-3" } },
              ],
            }),
          ),
        ),
        true,
      );
      const extended = yield* h.service.submit({
        ...plan,
        requestId: "cap-extended",
        tasks: [...plan.tasks, { spec: { ...plan.tasks[0]!.spec, taskKey: "task-2" } }],
      });
      assert.equal(extended.items.length, 3);
      assert.equal((yield* h.repository.list(h.projectId)).length, 3);
    }),
  );

  it.effect(
    "replays followup admission and recovers a crash without freeing an already active slot",
    () =>
      Effect.gen(function* () {
        const h = yield* harness("followup-service");
        yield* h.service.submit(h.input);
        const claimed = yield* h.service.claimNext(h.projectId);
        yield* h.service.attachWorker({ workItemId: claimed!.id, workerThreadId: h.workerId });
        const command = {
          threadId: h.workerId,
          commandId: "followup-command",
          messageId: "followup-message",
        };
        const admission = yield* h.service.admitFollowup(command);
        const replay = yield* h.service.admitFollowup(command);
        assert.equal(replay?.revision, admission?.revision);
        assert.equal(replay?.admittedAt, admission?.admittedAt);
        yield* h.service.admitFollowup({ ...command, commandId: "another" });
        const pending = yield* h.repository.get(claimed!.id);
        assert.equal(pending?.admissionCommandId, "followup-command");
        yield* h.restart().recoverFollowupAdmissions(h.projectId);
        const restored = yield* h.repository.get(claimed!.id);
        assert.equal(restored?.state, "working");
        assert.equal(restored?.slotHeld, true);
        yield* h.service.setState({ workItemId: claimed!.id, state: "idle" });
        const idleAdmission = yield* h.service.admitFollowup({
          ...command,
          commandId: "idle-command",
        });
        assert.equal(
          Exit.isFailure(
            yield* Effect.exit(h.service.admitFollowup({ ...command, commandId: "idle-another" })),
          ),
          true,
        );
        yield* h.service.updateProgress({
          callerThreadId: h.workerId,
          workItemId: claimed!.id,
          expectedRevision: 0,
          steps: [],
        });
        yield* h.service.releaseFailedFollowup({
          workItemId: claimed!.id,
          admittedAt: idleAdmission!.admittedAt,
          commandId: idleAdmission!.admissionCommandId!,
          expectedRevision: idleAdmission!.revision,
        });
        assert.equal((yield* h.repository.get(claimed!.id))?.slotHeld, false);
        assert.equal(
          (yield* h.service.claimNext(h.projectId))?.id,
          (yield* h.repository.list(h.projectId))[1]!.id,
        );
      }),
  );

  it.effect(
    "keeps capacity for queued turns, releases it on settlement, and preserves cancellation",
    () =>
      Effect.gen(function* () {
        const h = yield* harness("reconcile-service");
        yield* h.service.submit(h.input);
        const claimed = yield* h.service.claimNext(h.projectId);
        yield* h.service.attachWorker({ workItemId: claimed!.id, workerThreadId: h.workerId });
        const shell = {
          id: h.workerId,
          archivedAt: null,
          session: null,
          latestTurn: {
            turnId: TurnId.makeUnsafe("completed"),
            state: "completed",
            requestedAt: "2099-01-01T00:00:00.000Z",
            startedAt: now,
            completedAt: now,
            assistantMessageId: null,
          },
          hasPendingApprovals: false,
          hasPendingUserInput: false,
        } as unknown as OrchestrationThreadShell;
        h.setShells([shell]);
        h.setPending([h.workerId]);
        yield* h.service.reconcile(h.projectId);
        assert.equal((yield* h.repository.get(claimed!.id))?.slotHeld, true);
        h.setPending([]);
        yield* h.service.reconcile(h.projectId);
        assert.equal((yield* h.repository.get(claimed!.id))?.state, "idle");
        assert.equal((yield* h.repository.get(claimed!.id))?.slotHeld, false);
        yield* h.service.cancel({ workItemId: claimed!.id }, { kind: "user" });
        h.setShells([]);
        yield* h.service.reconcile(h.projectId);
        assert.equal((yield* h.repository.get(claimed!.id))?.state, "cancelled");
      }),
  );
  it.effect("keeps queued work durable while a hub is paused or its repository is unlinked", () =>
    Effect.gen(function* () {
      const h = yield* harness("queue-reasons");
      const target = ProjectId.makeUnsafe("unlinked-repository");
      yield* h.service.submit({
        ...h.input,
        tasks: [{ spec: { ...h.input.tasks[0]!.spec, projectId: target } }],
      });
      yield* h.service.reconcile(h.projectId);
      let item = (yield* h.repository.list(h.projectId))[0]!;
      assert.equal(item.queueReason, "Link this repository before starting");
      assert.equal(yield* h.service.claimNext(h.projectId), null);
      const configRepository = yield* ProjectAgentRepository;
      const current = yield* configRepository.getConfig(h.projectId);
      if (Option.isNone(current)) throw new Error("Missing test hub");
      yield* configRepository.saveConfig(
        { ...current.value, pausedAt: now, revision: current.value.revision + 1 },
        current.value.revision,
      );
      yield* h.service.reconcile(h.projectId);
      item = (yield* h.repository.list(h.projectId))[0]!;
      assert.equal(item.queueReason, "Resume this hub before starting work");
      assert.equal(item.state, "queued");
      assert.equal(item.workerThreadId, null);
    }),
  );
  it.effect("releases a native-steered worker when the same provider turn settles", () =>
    Effect.gen(function* () {
      const h = yield* harness("native-steer-settled");
      yield* h.service.submit(h.input);
      const claimed = yield* h.service.claimNext(h.projectId);
      yield* h.service.attachWorker({ workItemId: claimed!.id, workerThreadId: h.workerId });
      const commandId = CommandId.makeUnsafe("native-steer:send");
      const messageId = MessageId.makeUnsafe("native-steer:message");
      const turnId = TurnId.makeUnsafe("original-provider-turn");
      const admission = yield* h.service.admitFollowup({
        threadId: h.workerId,
        commandId,
        messageId,
      });
      const completedAt = new Date(Date.parse(admission!.admittedAt!) + 1_000).toISOString();
      yield* h.commandReceipts.insert({
        commandId,
        aggregateKind: "thread",
        aggregateId: h.workerId,
        acceptedAt: admission!.admittedAt!,
        resultSequence: 1,
        status: "accepted",
        error: null,
        fingerprintVersion: 1,
        commandFingerprint: "a".repeat(64),
      });
      yield* h.messages.upsert({
        threadId: h.workerId,
        messageId,
        turnId: null,
        role: "user",
        text: "Native steer continuation",
        startsNewTurn: false,
        isStreaming: false,
        source: "native",
        createdAt: admission!.admittedAt!,
        updatedAt: admission!.admittedAt!,
      });
      h.setShells([
        {
          id: h.workerId,
          archivedAt: null,
          session: null,
          latestTurn: {
            turnId,
            state: "completed",
            requestedAt: now,
            startedAt: now,
            completedAt,
            assistantMessageId: null,
          },
        } as unknown as OrchestrationThreadShell,
      ]);
      yield* h.service.reconcile(h.projectId);
      const settled = yield* h.repository.get(claimed!.id);
      assert.equal(settled?.slotHeld, false);
      assert.equal(settled?.state, "idle");
      assert.isNotNull(yield* h.service.claimNext(h.projectId));
    }),
  );

  it.effect("holds the worker slot while a second follow-up is still dispatching", () =>
    Effect.gen(function* () {
      const h = yield* harness("overlapping-steers");
      yield* h.service.submit(h.input);
      const claimed = yield* h.service.claimNext(h.projectId);
      yield* h.service.attachWorker({ workItemId: claimed!.id, workerThreadId: h.workerId });
      const commandId = CommandId.makeUnsafe("first-steer:send");
      const messageId = MessageId.makeUnsafe("first-steer:message");
      const first = yield* h.service.admitFollowup({ threadId: h.workerId, commandId, messageId });
      const next = {
        threadId: h.workerId,
        commandId: CommandId.makeUnsafe("second-steer:send"),
        messageId: MessageId.makeUnsafe("second-steer:message"),
      };
      const second = yield* h.service.admitFollowup(next);
      yield* h.commandReceipts.insert({
        commandId,
        aggregateKind: "thread",
        aggregateId: h.workerId,
        acceptedAt: first!.admittedAt!,
        resultSequence: 1,
        status: "accepted",
        error: null,
        fingerprintVersion: 1,
        commandFingerprint: "a".repeat(64),
      });
      yield* h.messages.upsert({
        threadId: h.workerId,
        messageId,
        turnId: null,
        role: "user",
        text: "First steer",
        startsNewTurn: false,
        isStreaming: false,
        source: "native",
        createdAt: first!.admittedAt!,
        updatedAt: first!.admittedAt!,
      });
      h.setShells([
        {
          id: h.workerId,
          archivedAt: null,
          session: null,
          latestTurn: {
            turnId: TurnId.makeUnsafe("original-provider-turn"),
            state: "completed",
            requestedAt: now,
            startedAt: now,
            completedAt: new Date(Date.parse(first!.admittedAt!) + 1_000).toISOString(),
            assistantMessageId: null,
          },
        } as unknown as OrchestrationThreadShell,
      ]);
      yield* h.service.reconcile(h.projectId);
      assert.isNull(yield* h.service.claimNext(h.projectId));
      assert.isNotNull(second);
      assert.equal((yield* h.service.admitFollowup(next))?.admittedAt, second?.admittedAt);

      yield* h.service.releaseFailedFollowup({
        workItemId: claimed!.id,
        commandId: next.commandId,
        admittedAt: second!.admittedAt,
        expectedRevision: second!.revision,
      });
      yield* h.service.reconcile(h.projectId);
      assert.isNotNull(yield* h.service.claimNext(h.projectId));
    }),
  );

  it.effect("does not roll back another admission when the command identity differs", () =>
    Effect.gen(function* () {
      const h = yield* harness("mismatched-rollback");
      yield* h.service.submit(h.input);
      const claimed = yield* h.service.claimNext(h.projectId);
      yield* h.service.attachWorker({ workItemId: claimed!.id, workerThreadId: h.workerId });
      yield* h.service.setState({ workItemId: claimed!.id, state: "idle" });
      const admission = yield* h.service.admitFollowup({
        threadId: h.workerId,
        commandId: "live-command",
        messageId: "live-message",
      });
      yield* h.service.releaseFailedFollowup({
        workItemId: claimed!.id,
        commandId: "stale-command",
        admittedAt: admission!.admittedAt,
        expectedRevision: admission!.revision,
      });
      const current = yield* h.repository.get(claimed!.id);
      assert.equal(current?.state, "starting");
      assert.equal(current?.slotHeld, true);
      assert.equal(current?.admissionCommandId, "live-command");
    }),
  );

  it.effect("returns durable followup admission when its notification fails", () =>
    Effect.gen(function* () {
      const h = yield* harness("notification-admission");
      yield* h.service.submit(h.input);
      const claimed = yield* h.service.claimNext(h.projectId);
      yield* h.service.attachWorker({ workItemId: claimed!.id, workerThreadId: h.workerId });
      yield* h.service.setState({ workItemId: claimed!.id, state: "idle" });
      h.failNotifications();
      const result = yield* Effect.exit(
        h.service.admitFollowup({
          threadId: h.workerId,
          commandId: "notification-command",
          messageId: "notification-message",
        }),
      );
      assert.equal(Exit.isSuccess(result), true);
      const current = yield* h.repository.get(claimed!.id);
      assert.equal(current?.admissionCommandId, "notification-command");
      assert.equal(current?.slotHeld, true);
    }),
  );
  it.effect("releases admission when provider startup fails without creating a new turn", () =>
    Effect.gen(function* () {
      for (const status of ["error", "stopped"] as const) {
        const h = yield* harness(`startup-${status}`);
        yield* h.service.submit(h.input);
        const claimed = yield* h.service.claimNext(h.projectId);
        yield* h.service.attachWorker({ workItemId: claimed!.id, workerThreadId: h.workerId });
        yield* h.service.setState({ workItemId: claimed!.id, state: "idle" });
        const commandId = CommandId.makeUnsafe(`startup-${status}:command`);
        const messageId = MessageId.makeUnsafe(`startup-${status}:message`);
        const admission = yield* h.service.admitFollowup({
          threadId: h.workerId,
          commandId,
          messageId,
        });
        yield* h.commandReceipts.insert({
          commandId,
          aggregateKind: "thread",
          aggregateId: h.workerId,
          acceptedAt: admission!.admittedAt!,
          resultSequence: 1,
          status: "accepted",
          error: null,
          fingerprintVersion: 1,
          commandFingerprint: "b".repeat(64),
        });
        yield* h.messages.upsert({
          threadId: h.workerId,
          messageId,
          turnId: null,
          role: "user",
          text: "Start a new turn",
          startsNewTurn: true,
          isStreaming: false,
          source: "native",
          createdAt: admission!.admittedAt!,
          updatedAt: admission!.admittedAt!,
        });
        h.setShells([
          {
            id: h.workerId,
            archivedAt: null,
            session: {
              status,
              updatedAt: admission!.admittedAt!,
              activeTurnId: null,
              lastError: "Provider startup failed",
            },
            latestTurn: {
              turnId: TurnId.makeUnsafe("old-turn"),
              state: "completed",
              requestedAt: now,
              startedAt: now,
              completedAt: now,
              assistantMessageId: null,
            },
          } as unknown as OrchestrationThreadShell,
        ]);
        yield* h.service.reconcile(h.projectId);
        const failed = yield* h.repository.get(claimed!.id);
        assert.equal(failed?.slotHeld, false);
        assert.equal(failed?.state, status === "error" ? "failed" : "idle");
        assert.isNotNull(yield* h.service.claimNext(h.projectId));
      }
    }),
  );

  it.effect("counts manual work on a cancelled task without rearming its delegation", () =>
    Effect.gen(function* () {
      const h = yield* harness("cancelled-manual-capacity");
      yield* h.service.submit(h.input);
      const claimed = yield* h.service.claimNext(h.projectId);
      yield* h.service.attachWorker({ workItemId: claimed!.id, workerThreadId: h.workerId });
      yield* h.service.setState({ workItemId: claimed!.id, state: "idle" });
      const outdatedStop = yield* Effect.flip(
        h.service.cancel({ workItemId: claimed!.id, queuedOnly: true }, { kind: "user" }),
      );
      assert.strictEqual(outdatedStop.code, "conflict");
      yield* h.service.cancel({ workItemId: claimed!.id }, { kind: "user" });
      const shell = {
        id: h.workerId,
        archivedAt: null,
        session: null,
        latestTurn: {
          turnId: TurnId.makeUnsafe("manual-turn"),
          state: "running",
          requestedAt: now,
          startedAt: now,
          completedAt: null,
          assistantMessageId: null,
        },
      } as unknown as OrchestrationThreadShell;
      h.setShells([shell]);
      yield* h.service.reconcile(h.projectId);
      const active = yield* h.repository.get(claimed!.id);
      assert.equal(active?.state, "cancelled");
      assert.equal(active?.slotHeld, true);
      assert.equal(yield* h.service.claimNext(h.projectId), null);
      assert.equal(
        Exit.isFailure(
          yield* Effect.exit(
            h.service.admitFollowup({
              threadId: h.workerId,
              commandId: "must-not-rearm",
              messageId: "must-not-rearm-message",
            }),
          ),
        ),
        true,
      );
      h.setShells([
        { ...shell, latestTurn: { ...shell.latestTurn!, state: "completed", completedAt: now } },
      ]);
      yield* h.service.reconcile(h.projectId);
      assert.equal((yield* h.repository.get(claimed!.id))?.state, "cancelled");
      assert.equal((yield* h.repository.get(claimed!.id))?.slotHeld, false);
      assert.isNotNull(yield* h.service.claimNext(h.projectId));
    }),
  );

  it.effect("never rolls back a followup whose command already has an accepted receipt", () =>
    Effect.gen(function* () {
      const h = yield* harness("accepted-admission");
      yield* h.service.submit(h.input);
      const claimed = yield* h.service.claimNext(h.projectId);
      yield* h.service.attachWorker({ workItemId: claimed!.id, workerThreadId: h.workerId });
      const commandId = CommandId.makeUnsafe("accepted-admission:command");
      const admission = yield* h.service.admitFollowup({
        threadId: h.workerId,
        commandId,
        messageId: "accepted-admission:message",
      });
      yield* h.commandReceipts.insert({
        commandId,
        aggregateKind: "thread",
        aggregateId: h.workerId,
        acceptedAt: admission!.admittedAt!,
        resultSequence: 1,
        status: "accepted",
        error: null,
        fingerprintVersion: 1,
        commandFingerprint: "c".repeat(64),
      });
      yield* h.service.releaseFailedFollowup({
        workItemId: admission!.id,
        commandId,
        admittedAt: admission!.admittedAt,
        expectedRevision: admission!.revision,
      });
      const current = yield* h.repository.get(admission!.id);
      assert.equal(current?.state, "starting");
      assert.equal(current?.slotHeld, true);
      assert.equal(current?.admissionCommandId, commandId);
    }),
  );
});
