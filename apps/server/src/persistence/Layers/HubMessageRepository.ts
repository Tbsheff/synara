import {
  HUB_MESSAGE_MAX_AUTOMATIC,
  HUB_MESSAGE_MAX_PENDING,
  type HubMessageApprovalSource,
  type HubMessageId,
  HubMessageRecord,
  type HubMessageStatus,
  ProjectId,
} from "@synara/contracts";
import { Effect, Layer, Queue, Schema } from "effect";
import * as SqlClient from "effect/unstable/sql/SqlClient";

import {
  HubMessageRepository,
  HubMessageRepositoryError,
  type HubMessageRepositoryShape,
} from "../Services/HubMessageRepository";

const decodeMessage = Schema.decodeUnknownEffect(HubMessageRecord);
const decodeMessages = Schema.decodeUnknownEffect(Schema.Array(HubMessageRecord));

const failWith = (code: HubMessageRepositoryError["code"], message: string) =>
  Effect.fail(new HubMessageRepositoryError({ code, message }));
const storageError = (cause: unknown) =>
  cause instanceof HubMessageRepositoryError
    ? cause
    : new HubMessageRepositoryError({
        message: "Could not save the hub message.",
        code: "storage",
        cause,
      });

const DECISION_OUTCOME = {
  "allow-once": { status: "approved", approval: "once" },
  "always-allow": { status: "approved", approval: "always" },
  deny: { status: "denied", approval: null },
} as const;

const pairOf = (left: ProjectId, right: ProjectId) =>
  left < right ? ([left, right] as const) : ([right, left] as const);

const count = (rows: readonly { readonly total: number }[]) => rows[0]?.total ?? 0;

export const makeHubMessageRepository = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const wake = yield* Queue.sliding<void>(1);

  const columns = sql.literal(`
    message_id AS "id",
    source_project_id AS "sourceProjectId",
    source_thread_id AS "sourceThreadId",
    source_turn_id AS "sourceTurnId",
    source_hub_name AS "sourceHubName",
    target_project_id AS "targetProjectId",
    target_hub_name AS "targetHubName",
    text,
    reply_to_id AS "replyToId",
    fingerprint,
    status,
    ask_reason AS "askReason",
    approval,
    failure,
    human_round AS "humanRound",
    attempt,
    created_at AS "createdAt",
    resolved_at AS "resolvedAt"
  `);

  const read = (messageId: HubMessageId) =>
    sql`SELECT ${columns} FROM hub_messages WHERE message_id = ${messageId}`.pipe(
      Effect.flatMap((rows) => (rows[0] ? decodeMessage(rows[0]) : Effect.succeed(null))),
    );
  const requireMessage = (messageId: HubMessageId) =>
    read(messageId).pipe(
      Effect.flatMap((message) =>
        message
          ? Effect.succeed(message)
          : failWith("not-found", "This hub message no longer exists."),
      ),
    );
  const write = (
    current: HubMessageRecord,
    change: Partial<
      Pick<HubMessageRecord, "status" | "approval" | "failure" | "attempt" | "resolvedAt">
    >,
  ) => {
    const next = { ...current, ...change };
    return sql`
      UPDATE hub_messages SET status = ${next.status}, approval = ${next.approval},
        failure = ${next.failure}, attempt = ${next.attempt}, resolved_at = ${next.resolvedAt}
      WHERE message_id = ${next.id}
    `.pipe(Effect.as(next));
  };
  const isEnabled = (projectId: ProjectId) =>
    sql<{ readonly enabled: number }>`
      SELECT enabled FROM hub_messaging_settings WHERE project_id = ${projectId}
    `.pipe(Effect.map((rows) => rows[0]?.enabled !== 0));

  const standingApproval = (
    draft: Pick<HubMessageRecord, "sourceProjectId" | "targetProjectId" | "replyToId">,
  ): Effect.Effect<HubMessageApprovalSource | null, unknown> =>
    Effect.gen(function* () {
      const [first, second] = pairOf(draft.sourceProjectId, draft.targetProjectId);
      const grants = yield* sql`
        SELECT 1 FROM hub_message_pairs
        WHERE first_project_id = ${first} AND second_project_id = ${second}
      `;
      if (grants.length > 0) return "pair";
      if (draft.replyToId === null) return null;
      const original = yield* read(draft.replyToId);
      if (original?.approval !== "once" && original?.approval !== "always") return null;
      const replies = yield* sql<{ readonly total: number }>`
        SELECT COUNT(*) AS total FROM hub_messages
        WHERE reply_to_id = ${draft.replyToId} AND status IN ('approved', 'delivered')
      `;
      return count(replies) === 0 ? "reply" : null;
    });

  const repository: HubMessageRepositoryShape = {
    wake,

    get: (messageId) => read(messageId).pipe(Effect.mapError(storageError)),

    submit: ({ lastHumanMessages, ...draft }) =>
      sql
        .withTransaction(
          Effect.gen(function* () {
            const existing = yield* read(draft.id);
            if (existing) {
              return existing.fingerprint === draft.fingerprint
                ? existing
                : yield* failWith(
                    "conflict",
                    "This request ID already belongs to a different hub message.",
                  );
            }
            for (const [projectId, name] of [
              [draft.sourceProjectId, draft.sourceHubName],
              [draft.targetProjectId, draft.targetHubName],
            ] as const) {
              if (!(yield* isEnabled(projectId))) {
                return yield* failWith(
                  "unavailable",
                  `Messages between hubs are turned off for "${name}". The user can turn them on in that hub's settings.`,
                );
              }
            }
            if (draft.replyToId !== null) {
              const original = yield* read(draft.replyToId);
              if (
                original?.status !== "delivered" ||
                original.sourceProjectId !== draft.targetProjectId ||
                original.targetProjectId !== draft.sourceProjectId
              ) {
                return yield* failWith("not-found", "There is no such message to reply to.");
              }
            }

            const isSamePair = sql`(
              (source_project_id = ${draft.sourceProjectId} AND target_project_id = ${draft.targetProjectId})
              OR (source_project_id = ${draft.targetProjectId} AND target_project_id = ${draft.sourceProjectId})
            )`;
            const clicks = yield* sql<{ readonly id: string }>`
              SELECT message_id AS id FROM hub_messages
              WHERE ${isSamePair} AND approval IN ('once', 'always')
              ORDER BY resolved_at DESC, rowid DESC LIMIT 1
            `;
            const humanRound = JSON.stringify([
              ...lastHumanMessages.map((at) => at ?? "").toSorted(),
              clicks[0]?.id ?? "",
            ]);
            const automatic = yield* sql<{ readonly total: number }>`
              SELECT COUNT(*) AS total FROM hub_messages
              WHERE ${isSamePair} AND human_round = ${humanRound}
                AND approval IN ('pair', 'reply') AND status IN ('approved', 'delivered')
            `;
            const standing = yield* standingApproval(draft);
            const isLooping = standing !== null && count(automatic) >= HUB_MESSAGE_MAX_AUTOMATIC;
            const approval = isLooping ? null : standing;
            if (approval === null) {
              const pending = yield* sql<{ readonly total: number }>`
                SELECT COUNT(*) AS total FROM hub_messages
                WHERE source_project_id = ${draft.sourceProjectId} AND status = 'pending'
              `;
              if (count(pending) >= HUB_MESSAGE_MAX_PENDING) {
                return yield* failWith(
                  "limit",
                  `${HUB_MESSAGE_MAX_PENDING} messages already wait for the user's answer. End your turn and let the user answer them.`,
                );
              }
            }
            const record: HubMessageRecord = {
              ...draft,
              status: approval === null ? "pending" : "approved",
              askReason: isLooping ? "loop-limit" : "first",
              approval,
              failure: null,
              humanRound,
              attempt: 0,
              resolvedAt: approval === null ? null : draft.createdAt,
            };
            yield* sql`
              INSERT INTO hub_messages (
                message_id, source_project_id, source_thread_id, source_turn_id, source_hub_name,
                target_project_id, target_hub_name, text, reply_to_id, fingerprint, status,
                ask_reason, approval, failure, human_round, attempt, created_at, resolved_at
              ) VALUES (
                ${record.id}, ${record.sourceProjectId}, ${record.sourceThreadId},
                ${record.sourceTurnId}, ${record.sourceHubName}, ${record.targetProjectId},
                ${record.targetHubName}, ${record.text}, ${record.replyToId}, ${record.fingerprint},
                ${record.status}, ${record.askReason}, ${record.approval}, ${record.failure},
                ${record.humanRound}, ${record.attempt}, ${record.createdAt}, ${record.resolvedAt}
              )
            `;
            return record;
          }),
        )
        .pipe(Effect.mapError(storageError)),

    listPending: (sourceProjectId) =>
      sql`
        SELECT ${columns} FROM hub_messages
        WHERE source_project_id = ${sourceProjectId} AND status = 'pending'
        ORDER BY created_at, rowid
      `.pipe(Effect.flatMap(decodeMessages), Effect.mapError(storageError)),

    resolve: ({ messageId, decision, failure }) =>
      sql
        .withTransaction(
          Effect.gen(function* () {
            const current = yield* requireMessage(messageId);
            const outcome = DECISION_OUTCOME[decision];
            if (current.status !== "pending") {
              const isSameAnswer =
                outcome.approval === null
                  ? current.status === "denied"
                  : current.approval === outcome.approval;
              return isSameAnswer
                ? current
                : yield* failWith("conflict", "This message was already answered.");
            }
            const resolvedAt = new Date().toISOString();
            if (outcome.status === "approved" && failure !== null) {
              return yield* write(current, {
                status: "undeliverable",
                approval: outcome.approval,
                failure,
                resolvedAt,
              });
            }
            if (outcome.approval === "always") {
              const [first, second] = pairOf(current.sourceProjectId, current.targetProjectId);
              yield* sql`
                INSERT OR IGNORE INTO hub_message_pairs (first_project_id, second_project_id, created_at)
                VALUES (${first}, ${second}, ${resolvedAt})
              `;
            }
            return yield* write(current, { ...outcome, resolvedAt });
          }),
        )
        .pipe(
          Effect.tap(() => Queue.offer(wake, undefined)),
          Effect.mapError(storageError),
        ),

    listApproved: () =>
      sql`
        SELECT ${columns} FROM hub_messages WHERE status = 'approved' ORDER BY created_at, rowid
      `.pipe(Effect.flatMap(decodeMessages), Effect.mapError(storageError)),

    settle: ({ messageId, failure }) =>
      sql
        .withTransaction(
          Effect.gen(function* () {
            const current = yield* requireMessage(messageId);
            const wasSentWhileBlocking = failure === null && current.status === "blocked";
            if (current.status !== "approved" && !wasSentWhileBlocking) return current;
            const status: HubMessageStatus = failure === null ? "delivered" : "undeliverable";
            return yield* write(current, { status, failure });
          }),
        )
        .pipe(Effect.mapError(storageError)),

    recordRejectedAttempt: (messageId) =>
      sql
        .withTransaction(
          Effect.gen(function* () {
            const current = yield* requireMessage(messageId);
            return yield* write(current, { attempt: current.attempt + 1 });
          }),
        )
        .pipe(Effect.mapError(storageError)),

    listUnannounced: () =>
      sql`
        SELECT ${columns} FROM hub_messages
        WHERE announced_status IS NOT status AND status != 'approved'
        ORDER BY created_at, rowid
      `.pipe(Effect.flatMap(decodeMessages), Effect.mapError(storageError)),

    markAnnounced: ({ id, status }) =>
      sql`UPDATE hub_messages SET announced_status = ${status} WHERE message_id = ${id}`.pipe(
        Effect.asVoid,
        Effect.mapError(storageError),
      ),

    getSettings: (projectId) =>
      isEnabled(projectId).pipe(
        Effect.map((enabled) => ({ projectId, enabled })),
        Effect.mapError(storageError),
      ),

    updateSettings: (settings) =>
      sql
        .withTransaction(
          Effect.gen(function* () {
            const { projectId, enabled } = settings;
            yield* sql`
              INSERT INTO hub_messaging_settings (project_id, enabled)
              VALUES (${projectId}, ${enabled ? 1 : 0})
              ON CONFLICT (project_id) DO UPDATE SET enabled = excluded.enabled
            `;
            if (!enabled) {
              yield* sql`
                DELETE FROM hub_message_pairs
                WHERE first_project_id = ${projectId} OR second_project_id = ${projectId}
              `;
              yield* sql`
                UPDATE hub_messages SET status = 'blocked', failure = 'messaging-off'
                WHERE status IN ('pending', 'approved')
                  AND (source_project_id = ${projectId} OR target_project_id = ${projectId})
              `;
              yield* sql`
                UPDATE hub_messages SET approval = NULL
                WHERE source_project_id = ${projectId} OR target_project_id = ${projectId}
              `;
            }
            return settings;
          }),
        )
        .pipe(
          Effect.tap(() => Queue.offer(wake, undefined)),
          Effect.mapError(storageError),
        ),

    knownProjectIds: () =>
      sql<{ readonly projectId: string }>`
        SELECT source_project_id AS "projectId" FROM hub_messages
        UNION SELECT target_project_id FROM hub_messages
        UNION SELECT first_project_id FROM hub_message_pairs
        UNION SELECT second_project_id FROM hub_message_pairs
        UNION SELECT project_id FROM hub_messaging_settings
      `.pipe(
        Effect.map((rows) => rows.map((row) => ProjectId.makeUnsafe(row.projectId))),
        Effect.mapError(storageError),
      ),

    forgetDeletedHub: (projectId) =>
      sql
        .withTransaction(
          Effect.gen(function* () {
            yield* sql`
              UPDATE hub_messages SET status = 'undeliverable', failure = 'deleted'
              WHERE target_project_id = ${projectId} AND status IN ('pending', 'approved')
            `;
            yield* sql`DELETE FROM hub_messages WHERE source_project_id = ${projectId}`;
            yield* sql`
              DELETE FROM hub_message_pairs
              WHERE first_project_id = ${projectId} OR second_project_id = ${projectId}
            `;
            yield* sql`DELETE FROM hub_messaging_settings WHERE project_id = ${projectId}`;
          }),
        )
        .pipe(Effect.mapError(storageError)),
  };
  return repository;
});

export const HubMessageRepositoryLive = Layer.effect(
  HubMessageRepository,
  makeHubMessageRepository,
);
