import type {
  HubMessageDecision,
  HubMessageFailure,
  HubMessageId,
  HubMessageRecord,
  HubMessagingSettings,
  ProjectId,
} from "@synara/contracts";
import { type Effect, type Queue, Schema, ServiceMap } from "effect";

export class HubMessageRepositoryError extends Schema.TaggedErrorClass<HubMessageRepositoryError>()(
  "HubMessageRepositoryError",
  {
    message: Schema.String,
    code: Schema.Literals(["storage", "conflict", "not-found", "unavailable", "limit"]),
    cause: Schema.optional(Schema.Defect),
  },
) {}

export type HubMessageDraft = Pick<
  HubMessageRecord,
  | "id"
  | "sourceProjectId"
  | "sourceThreadId"
  | "sourceTurnId"
  | "sourceHubName"
  | "targetProjectId"
  | "targetHubName"
  | "text"
  | "replyToId"
  | "fingerprint"
  | "createdAt"
> & {
  readonly lastHumanMessages: readonly (string | null)[];
};

export interface HubMessageRepositoryShape {
  readonly wake: Queue.Queue<void>;
  readonly get: (
    messageId: HubMessageId,
  ) => Effect.Effect<HubMessageRecord | null, HubMessageRepositoryError>;
  readonly submit: (
    draft: HubMessageDraft,
  ) => Effect.Effect<HubMessageRecord, HubMessageRepositoryError>;
  readonly listPending: (
    sourceProjectId: ProjectId,
  ) => Effect.Effect<readonly HubMessageRecord[], HubMessageRepositoryError>;
  readonly resolve: (input: {
    readonly messageId: HubMessageId;
    readonly decision: HubMessageDecision;
    readonly failure: HubMessageFailure | null;
  }) => Effect.Effect<HubMessageRecord, HubMessageRepositoryError>;
  readonly listApproved: () => Effect.Effect<
    readonly HubMessageRecord[],
    HubMessageRepositoryError
  >;
  readonly settle: (input: {
    readonly messageId: HubMessageId;
    readonly failure: HubMessageFailure | null;
  }) => Effect.Effect<HubMessageRecord, HubMessageRepositoryError>;
  readonly recordRejectedAttempt: (
    messageId: HubMessageId,
  ) => Effect.Effect<HubMessageRecord, HubMessageRepositoryError>;
  readonly listUnannounced: () => Effect.Effect<
    readonly HubMessageRecord[],
    HubMessageRepositoryError
  >;
  readonly markAnnounced: (
    message: Pick<HubMessageRecord, "id" | "status">,
  ) => Effect.Effect<void, HubMessageRepositoryError>;
  readonly getSettings: (
    projectId: ProjectId,
  ) => Effect.Effect<HubMessagingSettings, HubMessageRepositoryError>;
  readonly updateSettings: (
    settings: HubMessagingSettings,
  ) => Effect.Effect<HubMessagingSettings, HubMessageRepositoryError>;
  readonly knownProjectIds: () => Effect.Effect<readonly ProjectId[], HubMessageRepositoryError>;
  readonly forgetDeletedHub: (
    projectId: ProjectId,
  ) => Effect.Effect<void, HubMessageRepositoryError>;
}

export class HubMessageRepository extends ServiceMap.Service<
  HubMessageRepository,
  HubMessageRepositoryShape
>()("synara/persistence/Services/HubMessageRepository") {}
