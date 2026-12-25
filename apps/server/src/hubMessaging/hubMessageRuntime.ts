import {
  CommandId,
  EventId,
  HUB_MESSAGE_ACTIVITY_KIND,
  type HubMessageRecord,
  type HubMessageStatus,
  MessageId,
  type OrchestrationCommand,
  type OrchestrationThreadShell,
} from "@synara/contracts";
import { threadHasInFlightTurn } from "@synara/shared/groupThreadState";
import { Clock, Effect, Option, Semaphore } from "effect";

import type { OrchestrationEngineShape } from "../orchestration/Services/OrchestrationEngine";
import type { ProjectionSnapshotQueryShape } from "../orchestration/Services/ProjectionSnapshotQuery";
import type { HubMessageRepositoryShape } from "../persistence/Services/HubMessageRepository";
import type { OrchestrationCommandReceiptRepositoryShape } from "../persistence/Services/OrchestrationCommandReceipts";
import { describeHubMessageFailure, type HubDirectory, hubMessageBlock } from "./hubDirectory";
import { renderHubMessage, renderNotDelivered } from "./hubMessagePrompt";

export const HUB_MESSAGE_RETRY_MS = 60_000;
const MAX_REJECTED_ATTEMPTS = 5;
const MAX_NOTICE_ATTEMPTS = 10;

const activitySummary: Record<
  Exclude<HubMessageStatus, "approved">,
  (message: HubMessageRecord) => string
> = {
  pending: ({ targetHubName }) => `Asked to message ${targetHubName}`,
  delivered: ({ targetHubName }) => `Sent a message to ${targetHubName}`,
  denied: ({ targetHubName }) => `Message to ${targetHubName} denied`,
  blocked: ({ targetHubName }) => `Message to ${targetHubName} not sent: hub messages are off`,
  undeliverable: (message) =>
    `Message to ${message.targetHubName} not sent: ${describeHubMessageFailure(
      message.targetHubName,
      message.failure ?? "unavailable",
    )}`,
};

export function makeHubMessageRuntime(deps: {
  readonly repository: HubMessageRepositoryShape;
  readonly directory: HubDirectory;
  readonly snapshotQuery: Pick<
    ProjectionSnapshotQueryShape,
    "getProjectShellsByIds" | "getThreadShellById"
  >;
  readonly orchestrationEngine: Pick<OrchestrationEngineShape, "dispatch">;
  readonly commandReceipts:
    | Pick<OrchestrationCommandReceiptRepositoryShape, "getByCommandId">
    | undefined;
}) {
  const { repository, directory, snapshotQuery, orchestrationEngine } = deps;
  const retryAt = new Map<string, number>();
  const deliveryLock = Semaphore.makeUnsafe(1);

  const commandIdFor = (message: HubMessageRecord) =>
    CommandId.makeUnsafe(`hub-message:${message.id}:${message.attempt}`);

  const wasAccepted = (commandId: CommandId) =>
    Effect.gen(function* () {
      if (!deps.commandReceipts) return false;
      const receipt = yield* deps.commandReceipts.getByCommandId({ commandId });
      return Option.isSome(receipt) && receipt.value.status === "accepted";
    });

  const dispatchOnce = (command: OrchestrationCommand) =>
    orchestrationEngine.dispatch(command).pipe(
      Effect.as(true),
      Effect.catchTags({
        OrchestrationCommandIdentityCollisionError: () => wasAccepted(command.commandId),
        OrchestrationCommandInvariantError: () => Effect.succeed(false),
        OrchestrationCommandPreviouslyRejectedError: () => Effect.succeed(false),
      }),
    );

  const startCoordinatorTurn = (input: {
    readonly coordinator: OrchestrationThreadShell;
    readonly commandId: CommandId;
    readonly text: string;
  }) =>
    Effect.gen(function* () {
      if (yield* wasAccepted(input.commandId)) return true;
      const nowMs = yield* Clock.currentTimeMillis;
      return yield* dispatchOnce({
        type: "thread.turn.start",
        commandId: input.commandId,
        threadId: input.coordinator.id,
        dispatchOrigin: "agent",
        dispatchMode: "queue",
        runtimeMode: input.coordinator.runtimeMode,
        interactionMode: input.coordinator.interactionMode,
        message: {
          messageId: MessageId.makeUnsafe(`${input.commandId}:message`),
          role: "user",
          text: input.text,
          attachments: [],
        },
        createdAt: new Date(nowMs).toISOString(),
      });
    });

  const isWaitingToRetry = (messageId: string) =>
    Clock.currentTimeMillis.pipe(Effect.map((nowMs) => nowMs < (retryAt.get(messageId) ?? 0)));

  const retryLater = (messageId: string) =>
    Effect.gen(function* () {
      retryAt.set(messageId, (yield* Clock.currentTimeMillis) + HUB_MESSAGE_RETRY_MS);
      return yield* repository.recordRejectedAttempt(messageId);
    });

  const tellSenderWhyNotDelivered = (message: HubMessageRecord, sender: OrchestrationThreadShell) =>
    Effect.gen(function* () {
      const hub = yield* directory.find(message.sourceProjectId);
      if (hub?.failure !== null || message.failure === null) return true;
      return yield* startCoordinatorTurn({
        coordinator: sender,
        commandId: CommandId.makeUnsafe(
          `hub-message:${message.id}:not-delivered:${message.attempt}`,
        ),
        text: renderNotDelivered(message, message.failure),
      });
    });

  const announce = (message: HubMessageRecord) =>
    Effect.gen(function* () {
      if (message.status === "approved" || (yield* isWaitingToRetry(message.id))) return;
      const eventKey = `hub-message:${message.id}:${message.status}`;
      const createdAt = message.resolvedAt ?? message.createdAt;
      const sender = Option.getOrNull(
        yield* snapshotQuery.getThreadShellById(message.sourceThreadId),
      );
      if (sender !== null) {
        yield* dispatchOnce({
          type: "thread.activity.append",
          commandId: CommandId.makeUnsafe(eventKey),
          threadId: message.sourceThreadId,
          activity: {
            id: EventId.makeUnsafe(eventKey),
            kind: HUB_MESSAGE_ACTIVITY_KIND,
            tone: message.status === "undeliverable" ? "error" : "info",
            summary: activitySummary[message.status](message),
            payload: { messageId: message.id, status: message.status },
            turnId: message.sourceTurnId,
            createdAt,
          },
          createdAt,
        });
        const isTold =
          message.status !== "undeliverable" || (yield* tellSenderWhyNotDelivered(message, sender));
        if (!isTold && message.attempt < MAX_NOTICE_ATTEMPTS) {
          yield* retryLater(message.id);
          return;
        }
      }
      retryAt.delete(message.id);
      yield* repository.markAnnounced(message);
    });

  const deliver = (messageId: string) =>
    Effect.gen(function* () {
      const message = yield* repository.get(messageId);
      if (message?.status !== "approved") return message;
      if (yield* wasAccepted(commandIdFor(message))) {
        return yield* repository.settle({ messageId, failure: null });
      }
      const failure = yield* hubMessageBlock(directory, message);
      if (failure !== null) return yield* repository.settle({ messageId, failure });
      if (yield* isWaitingToRetry(messageId)) return message;

      const target = yield* directory.find(message.targetProjectId);
      const coordinator = target
        ? Option.getOrNull(yield* snapshotQuery.getThreadShellById(target.coordinatorThreadId))
        : null;
      if (
        coordinator === null ||
        threadHasInFlightTurn(coordinator) ||
        coordinator.hasPendingApprovals ||
        coordinator.hasPendingUserInput ||
        coordinator.claudeCacheReview != null ||
        coordinator.usageLimitRecovery != null
      ) {
        return message;
      }
      const afterChecks = yield* repository.get(messageId);
      if (afterChecks?.status !== "approved") return afterChecks;

      const isAccepted = yield* startCoordinatorTurn({
        coordinator,
        commandId: commandIdFor(message),
        text: renderHubMessage(message),
      });
      if (isAccepted) return yield* repository.settle({ messageId, failure: null });
      if (message.attempt + 1 >= MAX_REJECTED_ATTEMPTS) {
        return yield* repository.settle({ messageId, failure: "rejected" });
      }
      return yield* retryLater(messageId);
    });

  const settleAndAnnounce = (messageId: string) =>
    deliveryLock
      .withPermit(deliver(messageId))
      .pipe(
        Effect.tap((message) =>
          message && message.status !== "approved" ? announce(message) : Effect.void,
        ),
      );

  const forgetDeletedHubs = Effect.gen(function* () {
    const known = yield* repository.knownProjectIds();
    if (known.length === 0) return;
    const existing = new Set(
      (yield* snapshotQuery.getProjectShellsByIds(known)).map((project) => project.id),
    );
    for (const projectId of known) {
      if (!existing.has(projectId)) yield* repository.forgetDeletedHub(projectId);
    }
  });

  const pass = Effect.gen(function* () {
    yield* forgetDeletedHubs;
    const approved = yield* repository.listApproved();
    for (const message of approved) {
      yield* settleAndAnnounce(message.id).pipe(
        Effect.catch((error) =>
          Effect.logWarning("hub message delivery will retry", { messageId: message.id, error }),
        ),
      );
    }
    const unannounced = yield* repository.listUnannounced();
    for (const message of unannounced) {
      yield* announce(message).pipe(
        Effect.catch((error) =>
          Effect.logWarning("hub message status will be posted again", {
            messageId: message.id,
            error,
          }),
        ),
      );
    }
    return approved.length > 0 || unannounced.length > 0;
  }).pipe(
    Effect.catch((error) =>
      Effect.logWarning("hub message scan failed", { error }).pipe(Effect.as(true)),
    ),
  );

  return { announce, deliver: settleAndAnnounce, pass };
}

export type HubMessageRuntime = ReturnType<typeof makeHubMessageRuntime>;
