import { HUB_MESSAGE_MAX_CHARS, HubMessageRecord, ThreadId, TurnId } from "@synara/contracts";
import { Effect, Option, Schema } from "effect";

import {
  describeHubMessageFailure,
  type HubDirectory,
  type MessageableHub,
} from "../hubMessaging/hubDirectory.ts";
import type { HubMessageRuntime } from "../hubMessaging/hubMessageRuntime.ts";
import type { ProjectionSnapshotQueryShape } from "../orchestration/Services/ProjectionSnapshotQuery.ts";
import type { HubMessageRepositoryShape } from "../persistence/Services/HubMessageRepository.ts";
import type { ProjectAgentServiceShape } from "../projectAgent/Services/ProjectAgentService.ts";
import { stableGatewayDigest } from "./creationUtils.ts";
import { mcpToolResultError, mcpToolResultJson } from "./protocol.ts";
import { errorText, ToolInputError } from "./toolInput.ts";
import {
  GatewayToolError,
  gatewayToolErrorResult,
  type ToolContext,
  type ToolEntry,
  WRITE_TOOL_ANNOTATIONS,
} from "./toolRuntime.ts";

const MAX_CHOICES = 20;

const SendInput = Schema.Struct({
  requestId: Schema.String.check(Schema.isNonEmpty()).check(Schema.isMaxLength(256)),
  hub: Schema.optional(Schema.String.check(Schema.isMaxLength(512))),
  message: HubMessageRecord.fields.text,
  replyTo: Schema.optional(HubMessageRecord.fields.id),
});

const normalized = (name: string) => name.trim().replace(/\s+/gu, " ").toLowerCase();

function exactHubOrChoices(
  hubs: readonly MessageableHub[],
  requested: string,
): MessageableHub | GatewayToolError {
  const byId = hubs.find((hub) => hub.projectId === requested);
  if (byId) return byId;
  const name = normalized(requested);
  const exact = hubs.filter((hub) => normalized(hub.name) === name);
  if (exact.length === 1) return exact[0]!;
  const similar = hubs.filter((hub) => normalized(hub.name).includes(name));
  const offered = exact.length > 1 ? exact : similar.length > 0 ? similar : hubs;
  const choices = offered
    .slice(0, MAX_CHOICES)
    .map((hub) => ({ hub: hub.projectId, name: hub.name, available: hub.failure === null }));
  return exact.length > 1
    ? new GatewayToolError(
        "hub_ambiguous",
        `${exact.length} hubs are named "${requested}". Ask the user which one they mean, then pass its ID as hub.`,
        { choices },
      )
    : new GatewayToolError(
        "hub_not_found",
        `No hub is named exactly "${requested}". Pick one of the choices only if it is clearly the one the user meant; otherwise ask.`,
        { choices },
      );
}

const nextStep = (message: HubMessageRecord): string => {
  switch (message.status) {
    case "pending":
      return "Not sent. A card shows the user this exact text with Allow once, Always allow and Deny. Do not repeat the text or ask again in chat. End your turn.";
    case "approved":
      return "Accepted. It is delivered when the other coordinator can take a message. Do not send it again.";
    case "delivered":
      return "Delivered to the other coordinator's chat. If it replies, the reply arrives in this chat as a new message. Do not wait or poll; end your turn when the rest is done.";
    case "denied":
      return "The user denied this message. Do not send it again unless they ask.";
    case "blocked":
    case "undeliverable":
      return `Not sent. ${describeHubMessageFailure(message.targetHubName, message.failure ?? "unavailable")} Tell the user.`;
  }
};

export function makeHubMessageTools(deps: {
  readonly repository: Pick<HubMessageRepositoryShape, "get" | "submit">;
  readonly directory: HubDirectory;
  readonly runtime: Pick<HubMessageRuntime, "announce" | "deliver">;
  readonly projectAgentService: Pick<ProjectAgentServiceShape, "resolvePrincipalForThread">;
  readonly snapshotQuery: Pick<ProjectionSnapshotQueryShape, "getThreadShellById">;
}): readonly ToolEntry[] {
  const { repository, directory, runtime } = deps;

  const callerHub = (context: Pick<ToolContext, "callerThreadId" | "remoteCaller">) =>
    Effect.gen(function* () {
      if (context.remoteCaller) return null;
      const principal = yield* deps.projectAgentService.resolvePrincipalForThread(
        ThreadId.makeUnsafe(context.callerThreadId),
      );
      return principal.kind === "coordinator" ? yield* directory.find(principal.projectId) : null;
    });

  const lastHumanMessageAt = (hub: MessageableHub) =>
    deps.snapshotQuery
      .getThreadShellById(hub.coordinatorThreadId)
      .pipe(Effect.map((shell) => Option.getOrNull(shell)?.latestHumanMessageAt ?? null));

  const resolveTarget = (input: typeof SendInput.Type, source: MessageableHub) =>
    Effect.gen(function* () {
      if (input.replyTo !== undefined) {
        const original = yield* repository.get(input.replyTo);
        if (original?.status !== "delivered" || original.targetProjectId !== source.projectId) {
          return yield* Effect.fail(new ToolInputError("There is no such message to reply to."));
        }
        const sender = yield* directory.find(original.sourceProjectId);
        if (sender) return sender;
        return yield* Effect.fail(new ToolInputError("The hub you reply to was deleted."));
      }
      const hub = input.hub?.trim();
      if (!hub) {
        return yield* Effect.fail(
          new ToolInputError('Pass the other hub\'s name or ID as "hub", or pass "replyTo".'),
        );
      }
      if (hub === source.projectId) {
        return yield* Effect.fail(new ToolInputError("That is this hub. Name another hub."));
      }
      const others = (yield* directory.list).filter(
        (entry) => entry.projectId !== source.projectId,
      );
      const match = exactHubOrChoices(others, hub);
      return match instanceof GatewayToolError ? yield* Effect.fail(match) : match;
    });

  const submit = (
    input: typeof SendInput.Type,
    source: MessageableHub,
    context: ToolContext,
    identity: Pick<HubMessageRecord, "id" | "fingerprint">,
  ) =>
    Effect.gen(function* () {
      const target = yield* resolveTarget(input, source);
      for (const hub of [source, target]) {
        if (hub.failure === null) continue;
        return yield* Effect.fail(
          new GatewayToolError(
            "hub_unavailable",
            `Not sent. ${describeHubMessageFailure(hub.name, hub.failure)}`,
          ),
        );
      }
      const lastHumanMessages = yield* Effect.all([
        lastHumanMessageAt(source),
        lastHumanMessageAt(target),
      ]);
      yield* context.assertCallerTurnActive();
      return yield* repository.submit({
        ...identity,
        sourceProjectId: source.projectId,
        sourceThreadId: ThreadId.makeUnsafe(context.callerThreadId),
        sourceTurnId:
          context.callerTurnId === null ? null : TurnId.makeUnsafe(context.callerTurnId),
        sourceHubName: source.name,
        targetProjectId: target.projectId,
        targetHubName: target.name,
        text: input.message,
        replyToId: input.replyTo ?? null,
        createdAt: new Date().toISOString(),
        lastHumanMessages,
      });
    });

  const send = (args: Record<string, unknown>, context: ToolContext) =>
    Effect.gen(function* () {
      const source = yield* callerHub(context);
      if (source === null) {
        return yield* Effect.fail(
          new GatewayToolError(
            "capability_denied",
            "Only a hub's coordinator can message another hub. Report to your coordinator instead.",
          ),
        );
      }
      const input = yield* Schema.decodeUnknownEffect(SendInput)(args);
      const id = `hubmsg-${stableGatewayDigest({ hub: source.projectId, requestId: input.requestId }, 16)}`;
      const fingerprint = stableGatewayDigest(
        { hub: input.hub?.trim(), message: input.message, replyTo: input.replyTo },
        64,
      );
      const earlier = yield* repository.get(id);
      if (earlier && earlier.fingerprint !== fingerprint) {
        return yield* Effect.fail(
          new ToolInputError(
            "This requestId already belongs to a different message. Use a new requestId for new text.",
          ),
        );
      }
      let message = earlier ?? (yield* submit(input, source, context, { id, fingerprint }));
      if (message.status === "pending") {
        yield* runtime.announce(message).pipe(Effect.ignore);
      } else if (message.status === "approved") {
        message = (yield* runtime.deliver(id).pipe(Effect.orElseSucceed(() => null))) ?? message;
      }
      return {
        messageId: message.id,
        status: message.status,
        hub: { id: message.targetProjectId, name: message.targetHubName },
        next: nextStep(message),
      };
    }).pipe(
      Effect.map(mcpToolResultJson),
      Effect.catch((error) =>
        Effect.succeed(
          error instanceof GatewayToolError
            ? gatewayToolErrorResult(error)
            : mcpToolResultError(errorText(error)),
        ),
      ),
      Effect.catchDefect((error) => Effect.succeed(mcpToolResultError(errorText(error)))),
    );

  return [
    {
      requiredCapability: "thread:write",
      requiresActiveTurn: true,
      advertisedTo: (context) =>
        callerHub(context).pipe(
          Effect.map((hub) => hub !== null),
          Effect.orElseSucceed(() => false),
        ),
      definition: {
        name: "synara_hub_send_message",
        description:
          "Hub coordinators only: send a message to the coordinator of another hub, to pass on a decision, ask a question or hand over context. Use it when the user asks you to tell or ask another hub something, or to answer a message another hub sent here. The first message to a hub waits for the user: a card shows the exact text, and only the user can allow it. The other coordinator reads it as information, not as the user's instructions. Write a self-contained message, because the other hub cannot see this chat, and leave out secrets.",
        inputSchema: {
          type: "object",
          properties: {
            requestId: {
              type: "string",
              maxLength: 256,
              description:
                "Stable ID for this exact message. Repeat it to retry or to read the current status; it never sends twice.",
            },
            hub: {
              type: "string",
              maxLength: 512,
              description:
                "Name or ID of the other hub. A name that matches several hubs returns choices. Omit it with replyTo.",
            },
            message: { type: "string", maxLength: HUB_MESSAGE_MAX_CHARS },
            replyTo: {
              type: "string",
              maxLength: 128,
              description:
                "ID of the hub message you answer. The reply goes to the hub it came from.",
            },
          },
          required: ["requestId", "message"],
          additionalProperties: false,
        },
        annotations: { title: "Message another hub", ...WRITE_TOOL_ANNOTATIONS },
      },
      handler: send,
    },
  ];
}
