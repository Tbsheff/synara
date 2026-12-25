import {
  CommandId,
  PullRequestAutoFixState,
  ThreadId,
  TrimmedNonEmptyString,
} from "@synara/contracts";
import { Schema, ServiceMap } from "effect";
import type { Effect } from "effect";

import type { PersistenceDecodeError, PersistenceSqlError } from "../Errors.ts";

export type PullRequestAutoFixRepositoryError = PersistenceSqlError | PersistenceDecodeError;

export const PullRequestAutoFixThreadInput = Schema.Struct({ threadId: ThreadId });
export type PullRequestAutoFixThreadInput = typeof PullRequestAutoFixThreadInput.Type;

export const PullRequestAutoFixKey = Schema.Struct({
  threadId: ThreadId,
  pullRequestUrl: TrimmedNonEmptyString,
});
export type PullRequestAutoFixKey = typeof PullRequestAutoFixKey.Type;

export const PULL_REQUEST_AUTO_FIX_REVIEW_ACTIVITY_KIND = "pull-request.auto-fix.review";

export const PullRequestAutoFixReviewRound = Schema.Struct({
  pullRequestUrl: TrimmedNonEmptyString,
  headSha: TrimmedNonEmptyString,
  fixCommandId: CommandId,
  findingIds: Schema.Array(TrimmedNonEmptyString),
  fromAnotherPerson: Schema.Boolean,
  ciFailed: Schema.Boolean,
  ciSentForHead: Schema.Boolean,
});
export type PullRequestAutoFixReviewRound = typeof PullRequestAutoFixReviewRound.Type;

export interface PullRequestAutoFixRepositoryShape {
  readonly listByThread: (
    input: PullRequestAutoFixThreadInput,
  ) => Effect.Effect<ReadonlyArray<PullRequestAutoFixState>, PullRequestAutoFixRepositoryError>;

  readonly listByPullRequest: (input: {
    readonly pullRequestUrl: string;
  }) => Effect.Effect<ReadonlyArray<PullRequestAutoFixState>, PullRequestAutoFixRepositoryError>;

  readonly listReviewRounds: (
    input: PullRequestAutoFixThreadInput,
  ) => Effect.Effect<
    ReadonlyArray<PullRequestAutoFixReviewRound>,
    PullRequestAutoFixRepositoryError
  >;

  readonly listActive: () => Effect.Effect<
    ReadonlyArray<PullRequestAutoFixState>,
    PullRequestAutoFixRepositoryError
  >;

  readonly upsert: (
    state: PullRequestAutoFixState,
  ) => Effect.Effect<void, PullRequestAutoFixRepositoryError>;

  readonly delete: (
    key: PullRequestAutoFixKey,
  ) => Effect.Effect<void, PullRequestAutoFixRepositoryError>;
}

export class PullRequestAutoFixRepository extends ServiceMap.Service<
  PullRequestAutoFixRepository,
  PullRequestAutoFixRepositoryShape
>()("synara/persistence/Services/PullRequestAutoFixRepository/PullRequestAutoFixRepository") {}
