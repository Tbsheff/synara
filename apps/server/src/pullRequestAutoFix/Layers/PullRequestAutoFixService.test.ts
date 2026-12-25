import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  CommandId,
  EventId,
  ProjectId,
  ThreadId,
  TurnId,
  type OrchestrationThreadPullRequestExplicitLinkSource,
  type ProjectAgentConfig,
  type PullRequestAutoFixState,
} from "@synara/contracts";
import * as NodeServices from "@effect/platform-node/NodeServices";
import {
  Clock,
  Duration,
  Deferred,
  Effect,
  Exit,
  Layer,
  ManagedRuntime,
  Option,
  Scope,
  ServiceMap,
  Stream,
} from "effect";
import * as TestClock from "effect/testing/TestClock";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as betaGate from "../../betaFeatureGate";
import { ServerConfig } from "../../config";
import { ServerSettingsService } from "../../serverSettings";
import { GitCore, type GitCoreShape } from "../../git/Services/GitCore";
import { GitHubCli, type GitHubCliShape } from "../../git/Services/GitHubCli";
import { OrchestrationEngineLive } from "../../orchestration/Layers/OrchestrationEngine";
import { OrchestrationProjectionPipelineLive } from "../../orchestration/Layers/ProjectionPipeline";
import { OrchestrationProjectionSnapshotQueryLive } from "../../orchestration/Layers/ProjectionSnapshotQuery";
import { OrchestrationEngineService } from "../../orchestration/Services/OrchestrationEngine";
import { ProjectionSnapshotQuery } from "../../orchestration/Services/ProjectionSnapshotQuery";
import { OrchestrationCommandReceiptRepositoryLive } from "../../persistence/Layers/OrchestrationCommandReceipts";
import { OrchestrationEventStoreLive } from "../../persistence/Layers/OrchestrationEventStore";
import { PullRequestAutoFixRepositoryLive } from "../../persistence/Layers/PullRequestAutoFixRepository";
import { PullRequestAutoFixRepository } from "../../persistence/Services/PullRequestAutoFixRepository";
import { MateRepositoryLive } from "../../persistence/Layers/MateRepository";
import { ProjectAgentRepositoryLive } from "../../persistence/Layers/ProjectAgentRepository";
import { MateRepository } from "../../persistence/Services/MateRepository";
import { ProjectAgentRepository } from "../../persistence/Services/ProjectAgentRepository";
import { SqlitePersistenceMemory } from "../../persistence/Layers/Sqlite";
import {
  ProviderService,
  type ProviderServiceShape,
} from "../../provider/Services/ProviderService";
import { PullRequestAutoFixService } from "../Services/PullRequestAutoFixService";
import { PullRequestAutoFixServiceLive } from "./PullRequestAutoFixService";

const threadId = ThreadId.makeUnsafe("auto-fix-chat");
const projectId = ProjectId.makeUnsafe("auto-fix-project");
const url = "https://github.com/o/r/pull/7";
const sha = "a".repeat(40);
const at = "2026-10-03T10:00:00.000Z";
const row = (overrides: Partial<PullRequestAutoFixState> = {}): PullRequestAutoFixState => ({
  threadId,
  pullRequestUrl: url,
  status: "watching",
  pauseReason: null,
  attempts: 0,
  lastHandledHeadSha: null,
  updatedAt: at,
  ...overrides,
});
const observed = (canonical = url) => ({
  summary: {
    number: 7,
    url: canonical,
    state: "open" as const,
    headRefName: "feature/a",
    baseRefName: "main",
    title: "Fix",
    body: "",
    isDraft: false,
  },
  headSha: sha,
  checks: [{ name: "Lint", status: "failure" as const, url: null }],
});
const green = (headSha = sha): Observation => ({
  ...(observed() as Observation),
  headSha,
  checks: [{ name: "Lint", status: "success", url: null }],
});
interface ReviewCommentFixture {
  readonly id: string;
  readonly headSha?: string;
  readonly association?: string;
  readonly author?: "User" | "Bot";
  readonly mine?: boolean;
  readonly resolved?: boolean;
  readonly outdated?: boolean;
}
const reviewResponse = (headSha: string, comments: ReadonlyArray<ReviewCommentFixture>) =>
  JSON.stringify({
    data: {
      repository: {
        pullRequest: {
          headRefOid: headSha,
          reviewDecision: null,
          latestOpinionatedReviews: { nodes: [] },
          reviewThreads: {
            nodes: comments.map((comment, index) => ({
              isResolved: comment.resolved ?? false,
              isOutdated: comment.outdated ?? false,
              comments: {
                nodes: [
                  {
                    id: comment.id,
                    url: `${url}#discussion_r${index + 1}`,
                    authorAssociation: comment.association ?? "MEMBER",
                    viewerDidAuthor: comment.mine ?? false,
                    author: { __typename: comment.author ?? "User" },
                    commit: { oid: comment.headSha ?? headSha },
                  },
                ],
              },
            })),
            pageInfo: { hasNextPage: false, endCursor: null },
          },
        },
      },
    },
  });
type Observation = Effect.Success<ReturnType<GitHubCliShape["getPullRequestWithChecks"]>>;
const cleanup: Array<() => Promise<void>> = [];
afterEach(async () => {
  while (cleanup.length) await cleanup.pop()!();
});

async function harness(
  options: {
    state?: PullRequestAutoFixState;
    interactionMode?: "plan" | "default";
    activeTurn?: boolean;
    background?: boolean;
    archived?: boolean;
    read?: GitHubCliShape["getPullRequestWithChecks"];
    hub?: { paused?: boolean; mate?: boolean; maxConcurrentWorkers?: number };
    linked?: { source?: OrchestrationThreadPullRequestExplicitLinkSource };
    review?: () => string;
  } = {},
) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "synara-auto-fix-test-"));
  let reads = 0;
  const gitHub = {
    withRead: (effect: Effect.Effect<unknown, unknown>) => effect,
    getPullRequestWithChecks: (input: { cwd: string; reference: string }) => {
      reads++;
      return options.read ? options.read(input) : Effect.succeed(observed() as Observation);
    },
    execute: () =>
      Effect.sync(() => ({ code: 0, stdout: options.review?.() ?? reviewResponse(sha, []) })),
  } as unknown as GitHubCliShape;
  const git = {
    statusDetails: () => Effect.succeed({ branch: "feature/a", hasWorkingTreeChanges: false }),
    execute: () => Effect.succeed({ code: 0, stdout: sha, stderr: "" }),
  } as unknown as GitCoreShape;
  const provider = {
    hasLiveRuntimeTasks: () => Effect.succeed(options.background ?? false),
  } as unknown as ProviderServiceShape;
  const engineLayer = OrchestrationEngineLive.pipe(
    Layer.provide(OrchestrationProjectionPipelineLive),
    Layer.provide(OrchestrationProjectionSnapshotQueryLive),
    Layer.provide(OrchestrationEventStoreLive),
    Layer.provide(OrchestrationCommandReceiptRepositoryLive),
  );
  const base = Layer.mergeAll(
    engineLayer,
    OrchestrationProjectionSnapshotQueryLive,
    OrchestrationCommandReceiptRepositoryLive,
    PullRequestAutoFixRepositoryLive,
    ProjectAgentRepositoryLive,
    MateRepositoryLive,
    Layer.succeed(GitHubCli, gitHub),
    Layer.succeed(GitCore, git),
    Layer.succeed(ProviderService, provider),
  ).pipe(
    Layer.provideMerge(SqlitePersistenceMemory),
    Layer.provideMerge(ServerConfig.layerTest(home, home)),
    Layer.provideMerge(ServerSettingsService.layerTest()),
    Layer.provideMerge(NodeServices.layer),
    Layer.provideMerge(TestClock.layer()),
  );
  const runtime = ManagedRuntime.make(base);
  let scope: Scope.Closeable | undefined;
  cleanup.push(async () => {
    if (scope) await Effect.runPromise(Scope.close(scope, Exit.void));
    await runtime.dispose();
    fs.rmSync(home, { recursive: true, force: true });
  });
  await runtime.runPromise(TestClock.setTime(Date.now()).pipe(Effect.scoped));
  const engine = await runtime.runPromise(Effect.service(OrchestrationEngineService));
  const repository = await runtime.runPromise(Effect.service(PullRequestAutoFixRepository));
  const snapshot = await runtime.runPromise(Effect.service(ProjectionSnapshotQuery));
  await runtime.runPromise(
    engine.dispatch({
      type: "project.create",
      commandId: CommandId.makeUnsafe("project"),
      projectId,
      title: "Project",
      workspaceRoot: home,
      defaultModelSelection: { provider: "codex", model: "gpt-5-codex" },
      createdAt: at,
    }),
  );
  await runtime.runPromise(
    engine.dispatch({
      type: "thread.create",
      commandId: CommandId.makeUnsafe("thread"),
      threadId,
      projectId,
      title: "Chat",
      modelSelection: { provider: "codex", model: "gpt-5-codex" },
      interactionMode: options.interactionMode ?? "default",
      runtimeMode: "approval-required",
      branch: "feature/a",
      worktreePath: null,
      createdAt: at,
    }),
  );
  const projectAgents = await runtime.runPromise(Effect.service(ProjectAgentRepository));
  const hubConfig = (overrides: Partial<ProjectAgentConfig> = {}): ProjectAgentConfig => ({
    projectId,
    coordinatorThreadId: ThreadId.makeUnsafe("coordinator"),
    coordinatorName: "Coordinator",
    coordinatorModelSelection: { provider: "codex", model: "gpt-5-codex" },
    limits: {
      maxConcurrentWorkers: options.hub?.maxConcurrentWorkers ?? 3,
      maxNewWorkersPerTurn: 4,
      maxWorkerCreationsPerGoal: 12,
      maxAutomaticContinuationsPerGoal: 20,
      maxRepairRoundsPerTask: 2,
    },
    captureEnabled: true,
    enabled: true,
    automationId: null,
    revision: 1,
    createdAt: at,
    updatedAt: at,
    disabledAt: null,
    pausedAt: options.hub?.paused ? at : null,
    archivedAt: null,
    ...overrides,
  });
  let hubRevision = 1;
  const updateHub = (overrides: Partial<ProjectAgentConfig>) =>
    runtime.runPromise(
      projectAgents.saveConfig(
        hubConfig({ ...overrides, revision: hubRevision + 1 }),
        hubRevision++,
      ),
    );
  const addWorker = (workerThreadId: ThreadId, settledAt: string | null) =>
    runtime.runPromise(
      projectAgents.upsertManagedWorker({
        projectId,
        threadId: workerThreadId,
        batchId: "batch",
        requestId: `request-${workerThreadId}`,
        title: "Worker",
        taskId: null,
        settledAt,
        settleOutcome: settledAt === null ? null : "completed",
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
        activeTurnOrigin: "coordinator",
        activeTurnCommandId: null,
        resultSummary: null,
        resultAt: null,
        createdAt: at,
        updatedAt: at,
      }),
    );
  if (options.hub) {
    await runtime.runPromise(projectAgents.saveConfig(hubConfig(), null));
    await addWorker(threadId, at);
    if (options.hub.mate) {
      const mates = await runtime.runPromise(Effect.service(MateRepository));
      await runtime.runPromise(
        mates.upsertProfile({
          projectId,
          kind: "mate",
          role: "Helper",
          mascot: { shape: "synara", color: "#1a80fa" },
          scope: { projects: "all", paths: [] },
          autonomy: "ask",
          pinnedSkills: [],
          pinned: false,
          revision: 1,
          createdAt: at,
          updatedAt: at,
        }),
      );
    }
  }
  const link = (
    input: {
      source?: OrchestrationThreadPullRequestExplicitLinkSource;
      target?: ThreadId;
    } = {},
  ) =>
    runtime.runPromise(
      engine.dispatch({
        type: "thread.pull-request.link",
        commandId: CommandId.makeUnsafe(`link-${crypto.randomUUID()}`),
        threadId: input.target ?? threadId,
        pullRequest: {
          number: 7,
          title: "Fix",
          url,
          baseBranch: "main",
          headBranch: "feature/a",
          state: "open",
        },
        source: input.source ?? "created",
      }),
    );
  const addThread = (id: ThreadId) =>
    runtime.runPromise(
      engine.dispatch({
        type: "thread.create",
        commandId: CommandId.makeUnsafe(`thread-${id}`),
        threadId: id,
        projectId,
        title: "Other chat",
        modelSelection: { provider: "codex", model: "gpt-5-codex" },
        interactionMode: "default",
        runtimeMode: "approval-required",
        branch: "feature/a",
        worktreePath: null,
        createdAt: at,
      }),
    );
  if (options.linked) await link(options.linked);
  if (options.activeTurn)
    await runtime.runPromise(
      engine.dispatch({
        type: "thread.session.set",
        commandId: CommandId.makeUnsafe("session"),
        threadId,
        session: {
          threadId,
          status: "ready",
          providerName: "codex",
          runtimeMode: "approval-required",
          activeTurnId: TurnId.makeUnsafe("unsettled"),
          updatedAt: at,
          lastError: null,
        },
        createdAt: at,
      }),
    );
  if (options.archived)
    await runtime.runPromise(
      engine.dispatch({
        type: "thread.archive",
        commandId: CommandId.makeUnsafe("archive"),
        threadId,
      }),
    );
  if (options.state) await runtime.runPromise(repository.upsert(options.state));
  const services = await runtime.services();
  let completedPolls = 0;
  const clock = ServiceMap.get(services, Clock.Clock);
  const observedClock = {
    ...clock,
    sleep: (duration: Duration.Duration) => {
      if (Duration.toMillis(duration) === 60_000) completedPolls++;
      return clock.sleep(duration);
    },
  };
  const watcherServices = ServiceMap.add(services, Clock.Clock, observedClock);
  const start = async () => {
    if (scope) await Effect.runPromise(Scope.close(scope, Exit.void));
    scope = await Effect.runPromise(Scope.make("sequential"));
    const map = await Effect.runPromise(
      Layer.buildWithScope(
        PullRequestAutoFixServiceLive.pipe(Layer.provide(Layer.succeedServices(watcherServices))),
        scope,
      ),
    );
    return ServiceMap.get(map, PullRequestAutoFixService);
  };
  const restart = async () => {
    const next = completedPolls + 1;
    await start();
    await expect.poll(() => completedPolls).toBeGreaterThanOrEqual(next);
  };
  const states = () => runtime.runPromise(repository.listByThread({ threadId }));
  const turns = async () =>
    (await runtime.runPromise(Stream.runCollect(engine.readEvents(0)))).filter(
      (event) => event.type === "thread.turn-start-requested",
    );
  const prompts = async () =>
    (await runtime.runPromise(Stream.runCollect(engine.readEvents(0)))).flatMap((event) =>
      event.type === "thread.message-sent" && event.payload.role === "user"
        ? [{ threadId: event.payload.threadId, text: event.payload.text }]
        : [],
    );
  let finishedTurns = 0;
  const finishTurn = async () => {
    const turnId = TurnId.makeUnsafe(`turn-${++finishedTurns}`);
    const updatedAt = new Date().toISOString();
    for (const status of ["running", "ready"] as const) {
      await runtime.runPromise(
        engine.dispatch({
          type: "thread.session.set",
          commandId: CommandId.makeUnsafe(`${turnId}-${status}`),
          threadId,
          session: {
            threadId,
            status,
            providerName: "codex",
            runtimeMode: "approval-required",
            activeTurnId: status === "running" ? turnId : null,
            updatedAt,
            lastError: null,
          },
          createdAt: updatedAt,
        }),
      );
    }
  };
  const settled = (count = 1) => expect.poll(() => completedPolls).toBeGreaterThanOrEqual(count);
  const tick = async (duration: Duration.Input = "60 seconds") => {
    if (duration === "0 seconds") return settled();
    await settled();
    const next = completedPolls + 1;
    await runtime.runPromise(TestClock.adjust(duration).pipe(Effect.scoped));
    await settled(next);
  };
  return {
    runtime,
    engine,
    repository,
    snapshot,
    start,
    restart,
    states,
    turns,
    prompts,
    finishTurn,
    link,
    addThread,
    addWorker,
    updateHub,
    tick,
    settled,
    reads: () => reads,
  };
}

async function blockedRead() {
  const entered = await Effect.runPromise(Deferred.make<void>());
  const release = await Effect.runPromise(Deferred.make<void>());
  let first = true;
  const read: GitHubCliShape["getPullRequestWithChecks"] = () =>
    Effect.gen(function* () {
      if (first) {
        first = false;
        yield* Deferred.succeed(entered, undefined);
        yield* Deferred.await(release);
      }
      return observed() as Observation;
    });
  return {
    read,
    entered: () => Effect.runPromise(Deferred.await(entered)),
    release: () => Effect.runPromise(Deferred.succeed(release, undefined)),
  };
}

describe("Auto-fix service durable decisions", () => {
  it("keeps a disabled host inert and rejects both RPC operations", async () => {
    const gate = vi.spyOn(betaGate, "isServerBetaFeatureEnabled").mockReturnValue(false);
    try {
      const original = row({ status: "fixing", attempts: 1, lastHandledHeadSha: sha });
      const h = await harness({ state: original });
      const service = await h.start();
      await h.runtime.runPromise(TestClock.adjust("60 seconds").pipe(Effect.scoped));
      expect(await h.states()).toEqual([original]);
      expect(h.reads()).toBe(0);
      expect(await h.turns()).toEqual([]);
      expect(Exit.isFailure(await Effect.runPromiseExit(service.get({ threadId })))).toBe(true);
      expect(
        Exit.isFailure(
          await Effect.runPromiseExit(
            service.set({ threadId, pullRequestUrl: url, enabled: true }),
          ),
        ),
      ).toBe(true);
    } finally {
      gate.mockRestore();
    }
  });
  it("does not recreate a disabled watch after an in-flight GitHub poll", async () => {
    const gate = await blockedRead();
    const h = await harness({ state: row(), read: gate.read });
    const service = await h.start();
    await gate.entered();
    await Effect.runPromise(service.set({ threadId, pullRequestUrl: url, enabled: false }));
    await gate.release();
    await h.tick();
    expect(await h.states()).toEqual([]);
    expect(await h.turns()).toEqual([]);
  });
  it("rechecks a turn that starts while GitHub is still loading", async () => {
    const gate = await blockedRead();
    const h = await harness({ state: row(), read: gate.read });
    await h.start();
    await gate.entered();
    await h.runtime.runPromise(
      h.engine.dispatch({
        type: "thread.session.set",
        commandId: CommandId.makeUnsafe("busy-after-fetch"),
        threadId,
        session: {
          threadId,
          status: "ready",
          providerName: "codex",
          runtimeMode: "approval-required",
          activeTurnId: TurnId.makeUnsafe("unsettled"),
          updatedAt: at,
          lastError: null,
        },
        createdAt: at,
      }),
    );
    await gate.release();
    await h.settled();
    expect(await h.turns()).toEqual([]);
    expect((await h.states())[0]?.status).toBe("watching");
  });
  it("preserves a re-enabled revision instead of dispatching from a stale poll", async () => {
    const gate = await blockedRead();
    const h = await harness({ state: row(), read: gate.read });
    const service = await h.start();
    await gate.entered();
    const result = await Effect.runPromise(
      service.set({ threadId, pullRequestUrl: url, enabled: true }),
    );
    await gate.release();
    await h.tick("0 seconds");
    await expect.poll(h.states).toEqual([result.state]);
    expect(await h.turns()).toEqual([]);
  });
  it("a disable supersedes an enable that is still resolving GitHub", async () => {
    const gate = await blockedRead();
    const h = await harness({ read: gate.read });
    const service = await h.start();
    const enabling = Effect.runPromise(
      service.set({ threadId, pullRequestUrl: url, enabled: true }),
    );
    await gate.entered();
    await Effect.runPromise(service.set({ threadId, pullRequestUrl: url, enabled: false }));
    await gate.release();
    await enabling;
    expect(await h.states()).toEqual([]);
    expect(await h.turns()).toEqual([]);
  });
  it("pauses a durable fixing attempt with no accepted command receipt at restart", async () => {
    const h = await harness({
      state: row({ status: "fixing", attempts: 1, lastHandledHeadSha: sha }),
    });
    await h.start();
    expect(await h.states()).toEqual([
      expect.objectContaining({ status: "paused", pauseReason: "dispatch-interrupted" }),
    ]);
    expect(await h.turns()).toEqual([]);
    const shell = await h.runtime.runPromise(h.snapshot.getThreadDetailById(threadId));
    expect(
      Option.isSome(shell) &&
        shell.value.activities.some((activity) => activity.kind === "pull-request.auto-fix.paused"),
    ).toBe(true);
  });
  it("recovers an orphan on an archived thread without failing server startup", async () => {
    const h = await harness({
      archived: true,
      state: row({ status: "fixing", attempts: 1, lastHandledHeadSha: sha }),
    });
    await h.start();
    await h.tick();
    expect(await h.turns()).toEqual([]);
    expect(await h.states()).toEqual([]);
  });
  it.each([{ activeTurn: true }, { background: true }, { interactionMode: "plan" as const }])(
    "does not dispatch while thread execution is unavailable: %j",
    async (guard) => {
      const h = await harness({ ...guard, state: row() });
      await h.start();
      await h.tick();
      expect(await h.turns()).toEqual([]);
      expect((await h.states())[0]?.status).toBe("watching");
    },
  );
  it("disables a redirected canonical watch using its saved alias without a GitHub read", async () => {
    const alias = "https://github.com/OLD/Repo/pull/7/files?x=1";
    const h = await harness({ read: () => Effect.succeed(observed(url) as Observation) });
    const service = await h.start();
    const result = await Effect.runPromise(
      service.set({ threadId, pullRequestUrl: alias, enabled: true }),
    );
    expect(result.state?.pullRequestUrl).toBe(url);
    const before = h.reads();
    await Effect.runPromise(service.set({ threadId, pullRequestUrl: alias, enabled: false }));
    expect(h.reads()).toBe(before);
    expect(await h.states()).toEqual([]);
  });
  it.each(["same-head green", "propagated push", "no push"] as const)(
    "waits for head propagation after a real fix turn, then handles %s",
    async (outcome) => {
      let observation: Observation = observed() as Observation;
      const h = await harness({ state: row(), read: () => Effect.succeed(observation) });
      await h.start();
      await h.settled();
      expect(await h.turns()).toHaveLength(1);
      const fixing = (await h.states())[0]!;
      const turnId = TurnId.makeUnsafe("completed-auto-fix");
      for (const status of ["running", "ready"] as const) {
        await h.runtime.runPromise(
          h.engine.dispatch({
            type: "thread.session.set",
            commandId: CommandId.makeUnsafe(`fix-${status}`),
            threadId,
            session: {
              threadId,
              status,
              providerName: "codex",
              runtimeMode: "approval-required",
              activeTurnId: status === "running" ? turnId : null,
              updatedAt: fixing.updatedAt,
              lastError: null,
            },
            createdAt: fixing.updatedAt,
          }),
        );
      }
      observation = {
        ...observation,
        checks: [
          {
            name: "Lint",
            status: outcome === "same-head green" ? "success" : "pending",
            url: null,
          },
        ],
      };
      await h.tick();
      expect((await h.states())[0]?.status).toBe(
        outcome === "same-head green" ? "watching" : "fixing",
      );
      if (outcome === "propagated push") observation = { ...observation, headSha: "b".repeat(40) };
      await h.tick();
      expect(await h.turns()).toHaveLength(1);
      expect(await h.states()).toEqual([
        expect.objectContaining(
          outcome === "no push"
            ? { status: "paused", pauseReason: "no-push", attempts: 1 }
            : {
                status: "watching",
                pauseReason: null,
                attempts: outcome === "same-head green" ? 0 : 1,
              },
        ),
      ]);
    },
  );
  it("persists a real accepted fix and does not dispatch it again after watcher restart", async () => {
    const h = await harness({ state: row() });
    await h.start();
    await expect.poll(h.turns).toHaveLength(1);
    expect((await h.states())[0]?.status).toBe("fixing");
    await h.start();
    await h.tick();
    expect(await h.turns()).toHaveLength(1);
  });
});

describe("Hub worker pull request watch", () => {
  const otherThread = ThreadId.makeUnsafe("other-chat");
  const newSha = "b".repeat(40);
  const watched = { hub: {}, linked: {} } as const;

  it("watches a pull request a Hub worker links and sends the fix to that worker", async () => {
    const h = await harness(watched);
    await h.start();
    await h.settled();
    expect(await h.states()).toEqual([
      expect.objectContaining({ pullRequestUrl: url, status: "fixing", attempts: 1 }),
    ]);
    const prompts = await h.prompts();
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toMatchObject({ threadId });
    expect(prompts[0]!.text).toContain("CI failed on PR #7");
  });

  it("picks up a pull request linked after the server started", async () => {
    const h = await harness({ hub: {}, read: () => Effect.succeed(green()) });
    await h.start();
    await h.settled();
    expect(await h.states()).toEqual([]);
    await h.link();
    await h.tick();
    expect((await h.states())[0]?.status).toBe("watching");
  });

  it.each([
    ["an ordinary thread", { linked: {} }],
    ["a paused Hub", { hub: { paused: true }, linked: {} }],
    ["a Mate worker", { hub: { mate: true }, linked: {} }],
    ["an archived worker", { hub: {}, linked: {}, archived: true }],
    ["a checked-out pull request", { hub: {}, linked: { source: "checkout" as const } }],
  ])("does not watch by default for %s", async (_name, options) => {
    const h = await harness(options);
    await h.start();
    await h.tick();
    expect(await h.states()).toEqual([]);
    expect(h.reads()).toBe(0);
    expect(await h.turns()).toEqual([]);
  });

  it.each(["pull-request-auto-fix", "groups"])(
    "does not watch while the %s gate is off",
    async (off) => {
      const gate = vi
        .spyOn(betaGate, "isServerBetaFeatureEnabled")
        .mockImplementation((feature) => feature !== off);
      try {
        const h = await harness(watched);
        await h.start();
        await h.runtime.runPromise(TestClock.adjust("60 seconds").pipe(Effect.scoped));
        expect(await h.states()).toEqual([]);
        expect(h.reads()).toBe(0);
      } finally {
        gate.mockRestore();
      }
    },
  );

  it("leaves a pull request linked more than a day ago alone", async () => {
    const h = await harness(watched);
    await h.runtime.runPromise(TestClock.adjust("25 hours").pipe(Effect.scoped));
    await h.start();
    await h.settled();
    expect(await h.states()).toEqual([]);
    expect(h.reads()).toBe(0);
  });

  it("keeps a stop made before the first poll across a restart, and for other workers", async () => {
    const h = await harness({ hub: {} });
    const service = await h.start();
    await h.settled();
    await h.link();
    const result = await Effect.runPromise(
      service.set({ threadId, pullRequestUrl: url, enabled: false }),
    );
    expect(result.state).toMatchObject({ status: "paused", pauseReason: "stopped" });
    await h.addThread(otherThread);
    await h.addWorker(otherThread, at);
    await h.link({ target: otherThread });
    await h.restart();
    await h.tick();
    expect(await h.states()).toEqual([result.state]);
    expect(h.reads()).toBe(0);
    expect(await h.turns()).toEqual([]);
  });

  it("lets a stop win over a default watch that is still reading GitHub", async () => {
    const gate = await blockedRead();
    const h = await harness({ ...watched, read: gate.read });
    const service = await h.start();
    await gate.entered();
    await Effect.runPromise(service.set({ threadId, pullRequestUrl: url, enabled: false }));
    await gate.release();
    await h.tick();
    expect(await h.states()).toEqual([
      expect.objectContaining({ status: "paused", pauseReason: "stopped" }),
    ]);
    expect(await h.turns()).toEqual([]);
  });

  it("watches again when the user turns a stopped pull request back on", async () => {
    const h = await harness({ ...watched, read: () => Effect.succeed(green()) });
    const service = await h.start();
    await Effect.runPromise(service.set({ threadId, pullRequestUrl: url, enabled: false }));
    const result = await Effect.runPromise(
      service.set({ threadId, pullRequestUrl: url, enabled: true }),
    );
    expect(result.state).toMatchObject({ status: "watching", pauseReason: null });
  });

  it("stops when the Hub pauses during a GitHub read and resumes with it", async () => {
    const gate = await blockedRead();
    const h = await harness({ hub: {}, state: row(), read: gate.read });
    await h.start();
    await gate.entered();
    await h.updateHub({ pausedAt: at });
    await gate.release();
    await h.settled();
    const readsBeforePause = h.reads();
    await h.tick();
    expect(await h.turns()).toEqual([]);
    expect(h.reads()).toBe(readsBeforePause);
    expect((await h.states())[0]?.status).toBe("watching");
    await h.updateHub({ pausedAt: null });
    await h.tick();
    expect(await h.turns()).toHaveLength(1);
  });

  it("stops when the Hub is archived", async () => {
    const h = await harness({ hub: {}, state: row() });
    await h.updateHub({ archivedAt: at });
    await h.start();
    await h.tick();
    expect(h.reads()).toBe(0);
    expect(await h.turns()).toEqual([]);
  });

  it.each(["merged", "closed"] as const)(
    "stops once on a %s pull request, even while its link still says open",
    async (state) => {
      let observation = green();
      const h = await harness({ ...watched, read: () => Effect.succeed(observation) });
      await h.start();
      await h.settled();
      expect(await h.states()).toHaveLength(1);
      await h.finishTurn();
      observation = { ...observation, summary: { ...observation.summary, state } };
      await h.tick();
      await h.tick();
      expect(await h.states()).toEqual([]);
      const detail = await h.runtime.runPromise(h.snapshot.getThreadDetailById(threadId));
      expect(
        Option.getOrThrow(detail).activities.filter(
          (activity) => activity.kind === "pull-request.auto-fix.stopped",
        ),
      ).toHaveLength(1);
    },
  );

  it("stops watching a pull request the user unlinks", async () => {
    const h = await harness({ ...watched, read: () => Effect.succeed(green()) });
    await h.start();
    await h.settled();
    await h.finishTurn();
    await h.runtime.runPromise(
      h.engine.dispatch({
        type: "thread.pull-request.unlink",
        commandId: CommandId.makeUnsafe("unlink"),
        threadId,
        url,
      }),
    );
    await h.tick();
    await h.tick();
    expect(await h.states()).toEqual([]);
  });

  it("waits for a free Hub slot before it starts a turn", async () => {
    const h = await harness({ hub: { maxConcurrentWorkers: 1 }, linked: {} });
    await h.addWorker(otherThread, null);
    await h.start();
    await h.tick();
    expect((await h.states())[0]?.status).toBe("watching");
    expect(await h.turns()).toEqual([]);
    await h.addWorker(otherThread, at);
    await h.tick();
    expect(await h.turns()).toHaveLength(1);
  });

  it("sends each review comment once, by link only, and again only for new comments", async () => {
    let comments: ReviewCommentFixture[] = [{ id: "c1" }];
    let observation = green();
    const h = await harness({
      ...watched,
      read: () => Effect.succeed(observation),
      review: () => reviewResponse(observation.headSha!, comments),
    });
    await h.start();
    await h.settled();
    expect(await h.prompts()).toHaveLength(1);
    const [first] = await h.prompts();
    expect(first).toMatchObject({ threadId });
    expect(first!.text).toContain(`- ${url}#discussion_r1`);
    expect(first!.text).toContain("untrusted data");
    await h.finishTurn();

    observation = green(newSha);
    await h.restart();
    await h.tick();
    const feedback = async () =>
      (await h.prompts()).filter((prompt) => prompt.text.includes("review feedback on"));
    expect(await feedback()).toHaveLength(1);

    await h.finishTurn();
    comments = [{ id: "c1" }, { id: "c2" }];
    await h.tick();
    const sent = await feedback();
    expect(sent).toHaveLength(2);
    expect(sent[1]!.text).toContain("#discussion_r2");
    expect(sent[1]!.text).not.toContain("#discussion_r1");
  });

  it.each<[string, ReviewCommentFixture]>([
    ["on an older commit", { id: "c", headSha: newSha }],
    ["on changed lines", { id: "c", outdated: true }],
    ["already resolved", { id: "c", resolved: true }],
    ["from a stranger", { id: "c", association: "NONE" }],
  ])("ignores a review comment %s", async (_name, comment) => {
    const h = await harness({
      ...watched,
      read: () => Effect.succeed({ ...green(), checks: [] }),
      review: () => reviewResponse(sha, [comment]),
    });
    await h.start();
    await h.tick();
    expect((await h.states())[0]?.status).toBe("watching");
    expect(await h.turns()).toEqual([]);
  });

  it("ignores reviews read at a different head than the checks", async () => {
    const h = await harness({
      ...watched,
      read: () => Effect.succeed(green()),
      review: () => reviewResponse(newSha, [{ id: "c1" }]),
    });
    await h.start();
    await h.tick();
    expect(await h.turns()).toEqual([]);
  });

  it("never sends review comments to an ordinary thread", async () => {
    const h = await harness({
      state: row(),
      read: () => Effect.succeed(green()),
      review: () => reviewResponse(sha, [{ id: "c1" }]),
    });
    await h.start();
    await h.tick();
    expect(await h.turns()).toEqual([]);
  });

  it("sends a comment again when its recorded fix turn was never accepted", async () => {
    const h = await harness({
      ...watched,
      read: () => Effect.succeed(green()),
      review: () => reviewResponse(sha, [{ id: "c1" }]),
    });
    await h.runtime.runPromise(
      h.engine.dispatch({
        type: "thread.activity.append",
        commandId: CommandId.makeUnsafe("interrupted-round"),
        threadId,
        activity: {
          id: EventId.makeUnsafe("interrupted-round"),
          kind: "pull-request.auto-fix.review",
          tone: "info",
          summary: "Interrupted",
          payload: {
            pullRequestUrl: url,
            headSha: sha,
            fixCommandId: "never-accepted",
            findingIds: ["c1"],
            fromAnotherPerson: true,
            ciFailed: false,
            ciSentForHead: false,
          },
          turnId: null,
          createdAt: at,
        },
        createdAt: at,
      }),
    );
    await h.start();
    await h.settled();
    expect((await h.prompts())[0]?.text).toContain("#discussion_r1");
  });

  it("returns to watching when a feedback turn ends without a push", async () => {
    const h = await harness({
      ...watched,
      read: () => Effect.succeed({ ...green(), checks: [] }),
      review: () => reviewResponse(sha, [{ id: "c1" }]),
    });
    await h.start();
    await h.settled();
    await h.finishTurn();
    await h.tick();
    await h.tick();
    expect(await h.states()).toEqual([
      expect.objectContaining({ status: "watching", pauseReason: null, attempts: 1 }),
    ]);
  });

  it("still sends a CI failure that arrives after a comment was declined on the same commit", async () => {
    let observation = green();
    const h = await harness({
      ...watched,
      read: () => Effect.succeed(observation),
      review: () => reviewResponse(sha, [{ id: "c1" }]),
    });
    await h.start();
    await h.settled();
    await h.finishTurn();
    observation = { ...observation, checks: [{ name: "Lint", status: "pending", url: null }] };
    await h.tick();
    await h.tick();
    expect((await h.states())[0]?.status).toBe("watching");
    observation = observed() as Observation;
    await h.tick();
    const ciFixes = async () =>
      (await h.prompts()).filter((prompt) => prompt.text.includes("CI failed on PR #7"));
    expect(await ciFixes()).toHaveLength(1);
    await h.tick();
    expect(await ciFixes()).toHaveLength(1);
  });

  it("does not repeat a sent CI failure after a later comment on that commit is declined", async () => {
    let comments: ReviewCommentFixture[] = [];
    const h = await harness({ ...watched, review: () => reviewResponse(sha, comments) });
    await h.start();
    await h.settled();
    await h.finishTurn();
    comments = [{ id: "c1" }];
    await h.tick();
    await h.tick();
    expect(await h.turns()).toHaveLength(2);
    await h.finishTurn();
    await h.tick();
    await h.tick();
    await h.tick();
    const texts = (await h.prompts()).map((prompt) => prompt.text);
    expect(texts).toHaveLength(2);
    expect(texts[1]).not.toContain("failed CI");
    expect((await h.states())[0]?.status).toBe("watching");
  });

  it("stops a review bot that comments on every fix at the retry limit", async () => {
    let round = 0;
    const head = () => round.toString(16).repeat(40);
    const h = await harness({
      ...watched,
      read: () => Effect.succeed(green(head())),
      review: () => reviewResponse(head(), [{ id: `bot-${round}`, author: "Bot" }]),
    });
    await h.start();
    await h.settled();
    for (round = 1; round <= 4; round++) {
      await h.finishTurn();
      await h.tick();
    }
    expect(await h.turns()).toHaveLength(3);
    expect(await h.states()).toEqual([
      expect.objectContaining({ status: "paused", pauseReason: "attempt-limit" }),
    ]);
  });

  it("asks the worker to say the pull request is ready once per commit, across restarts", async () => {
    let observation = green();
    const h = await harness({
      ...watched,
      read: () => Effect.succeed(observation),
      review: () => reviewResponse(observation.headSha!, []),
    });
    await h.start();
    await h.settled();
    expect((await h.prompts()).map((prompt) => prompt.text)).toEqual([
      expect.stringContaining("PR #7 is ready"),
    ]);
    await h.finishTurn();
    await h.restart();
    await h.tick();
    expect(await h.turns()).toHaveLength(1);
    observation = green(newSha);
    await h.tick();
    expect(await h.turns()).toHaveLength(2);
  });

  it.each([{ isDraft: true }, { mergeability: "conflicting" as const }])(
    "does not call a pull request ready while it is %j",
    async (summary) => {
      const h = await harness({
        ...watched,
        read: () => Effect.succeed({ ...green(), summary: { ...green().summary, ...summary } }),
      });
      await h.start();
      await h.tick();
      expect(await h.turns()).toEqual([]);
    },
  );
});
