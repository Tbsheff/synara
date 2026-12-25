import { Schema } from "effect";

import {
  IsoDateTime,
  NonNegativeInt,
  ProjectId,
  ThreadId,
  TrimmedNonEmptyString,
  TurnId,
} from "./baseSchemas";

export const HUB_MESSAGE_MAX_CHARS = 8_000;
export const HUB_MESSAGE_MAX_AUTOMATIC = 6;
export const HUB_MESSAGE_MAX_PENDING = 5;
export const HUB_MESSAGE_ACTIVITY_KIND = "synara.hub-message";

export const HubMessageId = TrimmedNonEmptyString.check(Schema.isMaxLength(128));
export type HubMessageId = typeof HubMessageId.Type;

export const HubMessageStatus = Schema.Literals([
  "pending",
  "approved",
  "delivered",
  "denied",
  "blocked",
  "undeliverable",
]);
export type HubMessageStatus = typeof HubMessageStatus.Type;

export const HubMessageApprovalSource = Schema.Literals(["once", "always", "pair", "reply"]);
export type HubMessageApprovalSource = typeof HubMessageApprovalSource.Type;

export const HubMessageAskReason = Schema.Literals(["first", "loop-limit"]);
export type HubMessageAskReason = typeof HubMessageAskReason.Type;

export const HubMessageFailure = Schema.Literals([
  "paused",
  "archived",
  "deleted",
  "unavailable",
  "sender-unavailable",
  "messaging-off",
  "rejected",
]);
export type HubMessageFailure = typeof HubMessageFailure.Type;

export const HubMessage = Schema.Struct({
  id: HubMessageId,
  sourceProjectId: ProjectId,
  sourceHubName: TrimmedNonEmptyString,
  targetProjectId: ProjectId,
  targetHubName: TrimmedNonEmptyString,
  text: TrimmedNonEmptyString.check(Schema.isMaxLength(HUB_MESSAGE_MAX_CHARS)),
  replyToId: Schema.NullOr(HubMessageId),
  status: HubMessageStatus,
  askReason: HubMessageAskReason,
  failure: Schema.NullOr(HubMessageFailure),
  createdAt: IsoDateTime,
});
export type HubMessage = typeof HubMessage.Type;

export const HubMessageRecord = Schema.Struct({
  ...HubMessage.fields,
  sourceThreadId: ThreadId,
  sourceTurnId: Schema.NullOr(TurnId),
  fingerprint: TrimmedNonEmptyString,
  approval: Schema.NullOr(HubMessageApprovalSource),
  humanRound: Schema.String,
  attempt: NonNegativeInt,
  resolvedAt: Schema.NullOr(IsoDateTime),
});
export type HubMessageRecord = typeof HubMessageRecord.Type;

export const HubMessageDecision = Schema.Literals(["allow-once", "always-allow", "deny"]);
export type HubMessageDecision = typeof HubMessageDecision.Type;

export const HubMessagingProjectInput = Schema.Struct({ projectId: ProjectId });
export type HubMessagingProjectInput = typeof HubMessagingProjectInput.Type;

export const HubMessagingListPendingResult = Schema.Struct({ messages: Schema.Array(HubMessage) });
export type HubMessagingListPendingResult = typeof HubMessagingListPendingResult.Type;

export const HubMessagingResolveInput = Schema.Struct({
  messageId: HubMessageId,
  decision: HubMessageDecision,
});
export type HubMessagingResolveInput = typeof HubMessagingResolveInput.Type;

export const HubMessagingSettings = Schema.Struct({
  projectId: ProjectId,
  enabled: Schema.Boolean,
});
export type HubMessagingSettings = typeof HubMessagingSettings.Type;

export function hubMessageView(record: HubMessageRecord): HubMessage {
  return {
    id: record.id,
    sourceProjectId: record.sourceProjectId,
    sourceHubName: record.sourceHubName,
    targetProjectId: record.targetProjectId,
    targetHubName: record.targetHubName,
    text: record.text,
    replyToId: record.replyToId,
    status: record.status,
    askReason: record.askReason,
    failure: record.failure,
    createdAt: record.createdAt,
  };
}
