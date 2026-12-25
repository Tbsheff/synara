import { createHash } from "node:crypto";

import {
  CommandId,
  type HubMoveThreadInput,
  type HubMoveThreadResult,
  MessageId,
  type OrchestrationMessage,
  type OrchestrationThread,
  ProjectActivityId,
  type ProjectId,
  type ThreadHandoffImportedMessage,
  ThreadId,
} from "@synara/contracts";
import { threadHasInFlightTurn } from "@synara/shared/groupThreadState";
import { isOrdinaryProjectRow } from "@synara/shared/projectContainers";
import { isSidechatThread } from "@synara/shared/sidechatThread";
import { importedUserMessageText } from "@synara/shared/threadTranscript";
import { Effect, Option, Semaphore } from "effect";

import type { ServerConfigShape } from "../config";
import type { OrchestrationEngineShape } from "../orchestration/Services/OrchestrationEngine";
import type { ProjectionSnapshotQueryShape } from "../orchestration/Services/ProjectionSnapshotQuery";
import type { MateRepositoryShape } from "../persistence/Services/MateRepository";
import type { ProjectAgentRepositoryShape } from "../persistence/Services/ProjectAgentRepository";
import type { ProjectionTurnRepositoryShape } from "../persistence/Services/ProjectionTurns";
import type { QueuedTurnPromotionRepositoryShape } from "../persistence/Services/QueuedTurnPromotions";
import { ProjectAgentServiceError } from "../projectAgent/Errors";
import type { ProjectAgentServiceShape } from "../projectAgent/Services/ProjectAgentService";

const COPY_ID_PREFIX = "hub-move-";
const RECEIPT_OPERATION = "hub-move";
const WORKER_TITLE_MAX_CHARS = 240;

export interface HubMoveDependencies {
  readonly engine: Pick<OrchestrationEngineShape, "dispatch">;
  readonly snapshots: Pick<
    ProjectionSnapshotQueryShape,
    "getCommandReadModel" | "getProjectShellById" | "getThreadDetailForExportById"
  >;
  readonly turns: Pick<ProjectionTurnRepositoryShape, "getPendingTurnStartByThreadId">;
  readonly queuedTurns: Pick<QueuedTurnPromotionRepositoryShape, "listPendingThreadIds">;
  readonly projectAgent: Pick<
    ProjectAgentServiceShape,
    "linkProject" | "resolvePrincipalForThread"
  >;
  readonly repository: Pick<
    ProjectAgentRepositoryShape,
    | "appendActivity"
    | "findManagedWorkerByThread"
    | "getConfig"
    | "getReceipt"
    | "listSummaries"
    | "saveReceipt"
    | "upsertManagedWorker"
    | "upsertThreadIndex"
  >;
  readonly mates: Pick<MateRepositoryShape, "getProfile">;
  readonly paths: Pick<ServerConfigShape, "homeDir" | "chatWorkspaceRoot">;
}

const refuse = (
  message: string,
  code: NonNullable<ProjectAgentServiceError["code"]> = "conflict",
) => Effect.fail(new ProjectAgentServiceError({ message, code }));

const orFail = (message: string) =>
  Effect.mapError(
    (cause: unknown) => new ProjectAgentServiceError({ message, code: "invalid", cause }),
  );

const newCommandId = () => CommandId.makeUnsafe(crypto.randomUUID());

type CopyableMessage = OrchestrationMessage & { readonly role: "user" | "assistant" };

const copyableMessages = (thread: OrchestrationThread) =>
  thread.messages.filter(
    (message): message is CopyableMessage =>
      (message.role === "user" || message.role === "assistant") && !message.streaming,
  );

const toImportedMessage = (message: CopyableMessage): ThreadHandoffImportedMessage => ({
  messageId: MessageId.makeUnsafe(crypto.randomUUID()),
  role: message.role,
  text: message.role === "user" ? importedUserMessageText(message.text, message.id) : message.text,
  ...(message.attachments ? { attachments: message.attachments } : {}),
  createdAt: message.createdAt,
  updatedAt: message.updatedAt,
});

function retryStableCopyThreadId(
  input: HubMoveThreadInput,
  lastMessageId: string,
  generation: number,
) {
  const digest = createHash("sha256")
    .update(JSON.stringify([input.sourceThreadId, input.hubProjectId, lastMessageId, generation]))
    .digest("hex")
    .slice(0, 32);
  return ThreadId.makeUnsafe(`${COPY_ID_PREFIX}${digest}`);
}

export function makeMoveThreadToHub(deps: HubMoveDependencies) {
  const { engine, projectAgent, repository, snapshots } = deps;
  const oneMoveAtATime = Effect.runSync(Semaphore.make(1));

  const loadThread = (threadId: ThreadId) =>
    snapshots
      .getThreadDetailForExportById(threadId)
      .pipe(orFail("Could not read the chat."), Effect.map(Option.getOrNull));

  const assertIdle = (thread: OrchestrationThread) =>
    Effect.gen(function* () {
      const pendingStart = yield* deps.turns
        .getPendingTurnStartByThreadId({ threadId: thread.id })
        .pipe(orFail("Could not check whether the chat is running."));
      if (
        threadHasInFlightTurn(thread) ||
        thread.hasPendingApprovals === true ||
        thread.hasPendingUserInput === true ||
        Option.isSome(pendingStart)
      ) {
        return yield* refuse("This chat is still running. Stop it or let it finish, then move it.");
      }
      const queuedThreadIds = yield* deps.queuedTurns.listPendingThreadIds.pipe(
        orFail("Could not check whether the chat has queued messages."),
      );
      if (thread.usageLimitRecovery != null || queuedThreadIds.includes(thread.id)) {
        return yield* refuse(
          "This chat has work waiting to continue. Let it finish or cancel it, then move it.",
        );
      }
    });

  const assertHubAcceptsThreads = (hubProjectId: ProjectId) =>
    Effect.gen(function* () {
      const mate = yield* deps.mates
        .getProfile(hubProjectId)
        .pipe(orFail("Could not read the hub."));
      if (mate) return yield* refuse("Chats can only move to a hub.", "forbidden");
      const config = yield* repository
        .getConfig(hubProjectId)
        .pipe(orFail("Could not read the hub."), Effect.map(Option.getOrNull));
      if (!config) return yield* refuse("Set up this hub before you move a chat.", "unconfigured");
      if (config.archivedAt != null) return yield* refuse("Unarchive this hub first.");
      if (config.pausedAt != null) return yield* refuse("Resume this hub first.");
    });

  const assertMovable = (source: OrchestrationThread) =>
    Effect.gen(function* () {
      if (source.parentThreadId || isSidechatThread(source)) {
        return yield* refuse("Only a main chat can move to a hub.", "invalid");
      }
      const project = yield* snapshots
        .getProjectShellById(source.projectId)
        .pipe(orFail("Could not read the chat's project."), Effect.map(Option.getOrNull));
      if (!project) return yield* refuse("The chat's project was not found.", "not-found");
      const principal = yield* projectAgent.resolvePrincipalForThread(source.id);
      const hubs = yield* repository.listSummaries().pipe(orFail("Could not read your hubs."));
      if (
        principal.kind !== "unmanaged" ||
        hubs.some((hub) => hub.memberThreadIds.includes(source.id))
      ) {
        return yield* refuse("This chat is already in a hub.");
      }
      const ordinary = isOrdinaryProjectRow({
        projectTitle: project.title,
        projectWorkspaceRoot: project.workspaceRoot,
        projectKind: project.kind,
        paths: deps.paths,
      });
      if (!ordinary) {
        return yield* refuse(
          "Only a chat in a repository can move. Use Continue in the hub instead.",
          "invalid",
        );
      }
    });

  const isComplete = (hubProjectId: ProjectId, workerThreadId: ThreadId) =>
    repository
      .getReceipt({ requestId: workerThreadId, projectId: hubProjectId })
      .pipe(orFail("Could not read the earlier move."), Effect.map(Option.isSome));

  const discardOutdatedCopies = (sourceThreadId: ThreadId, keep: ThreadId) =>
    Effect.gen(function* () {
      const model = yield* snapshots
        .getCommandReadModel()
        .pipe(orFail("Could not look for an earlier move."));
      const copies = model.threads.filter(
        (thread) =>
          thread.id !== keep &&
          thread.deletedAt === null &&
          thread.forkSourceThreadId === sourceThreadId &&
          thread.id.startsWith(COPY_ID_PREFIX),
      );
      for (const { id } of copies) {
        const hubs = yield* repository.listSummaries().pipe(orFail("Could not read your hubs."));
        const completions = yield* Effect.forEach(hubs, (hub) => isComplete(hub.projectId, id));
        if (completions.includes(true)) continue;
        const copy = yield* loadThread(id);
        if (!copy || copy.latestTurn || copy.messages.some((m) => m.source === "native")) continue;
        const worker = yield* repository
          .findManagedWorkerByThread(id)
          .pipe(orFail("Could not read the earlier move."), Effect.map(Option.getOrNull));
        if (worker) {
          yield* repository
            .upsertThreadIndex({
              projectId: worker.projectId,
              threadId: id,
              excluded: true,
              archived: true,
              summaryStatus: "pending",
              lastUpdatedAt: new Date().toISOString(),
              lastSummarizedAt: null,
            })
            .pipe(orFail("Could not remove the earlier copy."));
        }
        yield* engine
          .dispatch({ type: "thread.delete", commandId: newCommandId(), threadId: id })
          .pipe(orFail("Could not remove the earlier copy."));
      }
    });

  const createCopy = (source: OrchestrationThread, workerThreadId: ThreadId) =>
    engine
      .dispatch({
        type: "thread.fork.create",
        commandId: newCommandId(),
        threadId: workerThreadId,
        sourceThreadId: source.id,
        projectId: source.projectId,
        title: source.title,
        modelSelection: source.modelSelection,
        runtimeMode: source.runtimeMode,
        interactionMode: source.interactionMode,
        envMode: source.envMode,
        branch: source.branch,
        worktreePath: source.worktreePath,
        workingDirectory: source.workingDirectory ?? null,
        associatedWorktreePath: source.associatedWorktreePath ?? null,
        associatedWorktreeBranch: source.associatedWorktreeBranch ?? null,
        associatedWorktreeRef: source.associatedWorktreeRef ?? null,
        createBranchFlowCompleted: source.createBranchFlowCompleted ?? false,
        sidechatSourceThreadId: null,
        importedMessages: copyableMessages(source).map(toImportedMessage),
        createdAt: new Date().toISOString(),
      })
      .pipe(orFail("Could not copy the chat."));

  const registerWorker = (
    source: OrchestrationThread,
    hubProjectId: ProjectId,
    workerThreadId: ThreadId,
  ) =>
    Effect.gen(function* () {
      const existing = yield* repository
        .findManagedWorkerByThread(workerThreadId)
        .pipe(orFail("Could not read the hub's threads."));
      if (Option.isSome(existing)) return;
      const now = new Date().toISOString();
      const settledOnArrivalSoHealthChecksSkipIt = {
        settledAt: now,
        settleOutcome: "completed" as const,
      };
      const title = source.title.slice(0, WORKER_TITLE_MAX_CHARS);
      yield* repository
        .upsertThreadIndex({
          projectId: hubProjectId,
          threadId: workerThreadId,
          excluded: false,
          archived: false,
          summaryStatus: "pending",
          lastUpdatedAt: now,
          lastSummarizedAt: null,
        })
        .pipe(orFail("Could not add the chat to the hub."));
      yield* repository
        .upsertManagedWorker({
          projectId: hubProjectId,
          threadId: workerThreadId,
          batchId: workerThreadId,
          requestId: workerThreadId,
          title,
          taskId: null,
          ...settledOnArrivalSoHealthChecksSkipIt,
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
          createdAt: now,
          updatedAt: now,
        })
        .pipe(orFail("Could not add the chat to the hub."));
      yield* repository
        .appendActivity({
          id: ProjectActivityId.makeUnsafe(crypto.randomUUID()),
          projectId: hubProjectId,
          kind: "config-updated",
          actorKind: "user",
          actorThreadId: null,
          goalId: null,
          taskId: null,
          source: null,
          summary: `Moved a chat into the hub: ${title}`,
          createdAt: now,
        })
        .pipe(orFail("Could not record the move."));
    });

  const resolveCopy = (input: HubMoveThreadInput, source: OrchestrationThread) =>
    Effect.gen(function* () {
      const lastMessageId = copyableMessages(source).at(-1)?.id;
      if (lastMessageId === undefined) {
        return yield* refuse("This chat has no messages to move.", "invalid");
      }
      const model = yield* snapshots
        .getCommandReadModel()
        .pipe(orFail("Could not look for an earlier move."));
      const known = new Map(model.threads.map((thread) => [thread.id, thread]));
      let generation = 0;
      let id = retryStableCopyThreadId(input, lastMessageId, generation);
      while (known.get(id)?.deletedAt)
        id = retryStableCopyThreadId(input, lastMessageId, ++generation);
      return { workerThreadId: id, lastMessageId, exists: known.has(id) };
    });

  type CopyTarget = Effect.Success<ReturnType<typeof resolveCopy>>;

  const copyIntoHub = (
    source: OrchestrationThread,
    hubProjectId: ProjectId,
    { workerThreadId, exists }: CopyTarget,
  ) =>
    Effect.gen(function* () {
      yield* projectAgent.linkProject(
        {
          requestId: crypto.randomUUID(),
          projectId: hubProjectId,
          linkedProjectId: source.projectId,
        },
        { kind: "user" },
      );
      if (!exists) yield* createCopy(source, workerThreadId);
      const copy = yield* loadThread(workerThreadId);
      if (!copy) return yield* refuse("The copy of this chat was not saved.", "invalid");
      for (const { pullRequest, source: linkSource, dismissedAt } of source.pullRequests ?? []) {
        const alreadyCopied = copy.pullRequests?.some(
          (link) => link.pullRequest.url === pullRequest.url,
        );
        if (dismissedAt != null || alreadyCopied) continue;
        yield* engine
          .dispatch({
            type: "thread.pull-request.link",
            commandId: newCommandId(),
            threadId: workerThreadId,
            pullRequest,
            source:
              linkSource === "discovered" || linkSource === "legacy" ? "checkout" : linkSource,
          })
          .pipe(orFail("Could not copy the chat's pull requests."));
      }
      if (copy.title !== source.title) {
        yield* engine
          .dispatch({
            type: "thread.meta.update",
            commandId: newCommandId(),
            threadId: workerThreadId,
            title: source.title,
            ...(source.lastKnownPr ? { lastKnownPr: source.lastKnownPr } : {}),
          })
          .pipe(orFail("Could not name the copied chat."));
      }
      yield* registerWorker(source, hubProjectId, workerThreadId);
    });

  const archiveUnchanged = (sourceThreadId: ThreadId, lastMessageId: string) =>
    Effect.gen(function* () {
      const latest = yield* loadThread(sourceThreadId);
      if (!latest) return yield* refuse("Chat not found.", "not-found");
      yield* assertIdle(latest);
      if (copyableMessages(latest).at(-1)?.id !== lastMessageId) {
        return yield* refuse("This chat changed during the move. Try again.");
      }
      yield* engine
        .dispatch({ type: "thread.archive", commandId: newCommandId(), threadId: sourceThreadId })
        .pipe(orFail("The chat is in the hub, but the original was not archived. Try again."));
    });

  const assertArchivedByThisMove = ({ workerThreadId, exists }: CopyTarget) =>
    Effect.gen(function* () {
      const worker = yield* repository
        .findManagedWorkerByThread(workerThreadId)
        .pipe(orFail("Could not read the hub's threads."));
      if (!exists || Option.isNone(worker)) {
        return yield* refuse("Unarchive this chat before you move it.");
      }
    });

  const move = (input: HubMoveThreadInput) =>
    Effect.gen(function* () {
      const source = yield* loadThread(input.sourceThreadId);
      if (!source || source.deletedAt) return yield* refuse("Chat not found.", "not-found");
      const target = yield* resolveCopy(input, source);
      if (source.archivedAt) {
        yield* assertArchivedByThisMove(target);
      } else {
        yield* assertHubAcceptsThreads(input.hubProjectId);
        yield* assertMovable(source);
        yield* assertIdle(source);
        yield* discardOutdatedCopies(source.id, target.workerThreadId);
        yield* copyIntoHub(source, input.hubProjectId, target);
        yield* archiveUnchanged(source.id, target.lastMessageId);
      }
      const result: HubMoveThreadResult = { ...input, workerThreadId: target.workerThreadId };
      yield* repository
        .saveReceipt({
          requestId: target.workerThreadId,
          projectId: input.hubProjectId,
          operation: RECEIPT_OPERATION,
          resultJson: JSON.stringify(result),
          createdAt: new Date().toISOString(),
        })
        .pipe(orFail("Could not confirm the move."));
      return result;
    });

  return (input: HubMoveThreadInput) => oneMoveAtATime.withPermits(1)(move(input));
}
