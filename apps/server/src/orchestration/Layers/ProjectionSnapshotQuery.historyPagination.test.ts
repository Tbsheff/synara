import {
  MessageId,
  ThreadId,
  TurnId,
  type OrchestrationThreadHistoryCursor,
} from "@synara/contracts";
import { assert, it } from "@effect/vitest";
import { Effect, Layer, Option } from "effect";
import * as SqlClient from "effect/unstable/sql/SqlClient";

import { SqlitePersistenceMemory } from "../../persistence/Layers/Sqlite.ts";
import { ORCHESTRATION_PROJECTOR_NAMES } from "./ProjectionPipeline.ts";
import { OrchestrationProjectionSnapshotQueryLive } from "./ProjectionSnapshotQuery.ts";
import { ProjectionSnapshotQuery } from "../Services/ProjectionSnapshotQuery.ts";
import { ServerSettingsService } from "../../serverSettings.ts";

const makeTimestamp = (offsetSec: number) =>
  new Date(Date.UTC(2026, 10, 1, 0, 0, 0) + offsetSec * 1000).toISOString();

const layer = it.layer(
  OrchestrationProjectionSnapshotQueryLive.pipe(
    Layer.provideMerge(SqlitePersistenceMemory),
    Layer.provideMerge(ServerSettingsService.layerTest()),
  ),
);

const seedThread = (
  sql: SqlClient.SqlClient,
  threadId: string,
  turns: number,
  options: { readonly nullSequenceTurns?: number } = {},
) =>
  Effect.gen(function* () {
    const projectId = `project-${threadId}`;
    const model = '{"provider":"codex","model":"gpt-5-codex"}';
    const baseAt = makeTimestamp(0);

    yield* sql`INSERT OR REPLACE INTO projection_projects
      (project_id, title, workspace_root, default_model_selection_json, scripts_json, created_at, updated_at)
      VALUES (${projectId}, 'Pagination', '/tmp/pagination', ${model}, '[]', ${baseAt}, ${baseAt})`;
    yield* sql`INSERT OR REPLACE INTO projection_threads
      (thread_id, project_id, title, model_selection_json, latest_turn_id, created_at, updated_at)
      VALUES (${threadId}, ${projectId}, 'Pagination thread', ${model}, ${`turn-${turns}`}, ${baseAt}, ${makeTimestamp(turns * 10)})`;

    for (const [idx, projector] of Object.values(ORCHESTRATION_PROJECTOR_NAMES).entries()) {
      yield* sql`INSERT OR REPLACE INTO projection_state (projector, last_applied_sequence, updated_at)
        VALUES (${projector}, ${50_000 + idx}, ${baseAt})`;
    }

    const nullTurns = options.nullSequenceTurns ?? 0;
    let seq = 1;
    let actSeq = 1;
    for (let turn = 1; turn <= turns; turn += 1) {
      const turnId = `turn-${turn}`;
      const userId = `msg-user-${turn}`;
      const asstId = `msg-asst-${turn}`;
      const userAt = makeTimestamp(turn * 10);
      const asstAt = makeTimestamp(turn * 10 + 5);
      const userSeq = turn <= nullTurns ? null : seq++;
      const asstSeq = turn <= nullTurns ? null : seq++;

      yield* sql`INSERT INTO projection_thread_messages
        (message_id, thread_id, turn_id, role, text, is_streaming, sequence, created_at, updated_at)
        VALUES (${userId}, ${threadId}, ${turnId}, 'user', ${`User turn ${turn}`}, 0, ${userSeq}, ${userAt}, ${userAt})`;
      yield* sql`INSERT INTO projection_thread_messages
        (message_id, thread_id, turn_id, role, text, is_streaming, sequence, created_at, updated_at)
        VALUES (${asstId}, ${threadId}, ${turnId}, 'assistant', ${`Assistant turn ${turn}`}, 0, ${asstSeq}, ${asstAt}, ${asstAt})`;
      yield* sql`INSERT INTO projection_turns
        (thread_id, turn_id, pending_message_id, assistant_message_id, state, requested_at, started_at, completed_at, checkpoint_turn_count, checkpoint_ref, checkpoint_status, checkpoint_files_json)
        VALUES (${threadId}, ${turnId}, ${userId}, ${asstId}, 'completed', ${userAt}, ${userAt}, ${asstAt}, ${turn}, ${`ref-${turn}`}, 'ready', ${JSON.stringify([{ path: `src/file-${turn}.ts`, kind: "modified", additions: 2, deletions: 1 }])})`;
      yield* sql`INSERT INTO projection_thread_activities
        (activity_id, thread_id, turn_id, tone, kind, summary, payload_json, sequence, created_at)
        VALUES (${`act-${threadId}-${turn}`}, ${threadId}, ${turnId}, 'tool', 'tool.completed', 'Run test', ${JSON.stringify({ itemType: "command_execution", detail: `turn ${turn}` })}, ${actSeq++}, ${makeTimestamp(turn * 10 + 2)})`;
    }
  });

layer("ProjectionSnapshotQuery history pagination", (it) => {
  it.effect(
    "paginates a 1,500-message thread tail-first back to message 1 without gaps or duplicates",
    () =>
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        const query = yield* ProjectionSnapshotQuery;
        const threadId = ThreadId.makeUnsafe("thread-paginate-1500");

        yield* sql.withTransaction(seedThread(sql, threadId, 750));

        const tail = Option.getOrThrow(
          yield* query.getThreadDetailSnapshotById(threadId, { tailMessageLimit: 40 }),
        );
        assert.equal(tail.thread.messages.length, 40);
        assert.equal(tail.thread.checkpoints.length, 20);
        assert.equal(tail.thread.activities.length, 20);
        assert.equal(tail.historyWindow?.hasOlderMessages, true);
        assert.isNotNull(tail.historyWindow?.oldestMessageCursor ?? null);
        assert.equal(tail.thread.messages[0]?.id, MessageId.makeUnsafe("msg-user-731"));
        assert.equal(tail.thread.messages.at(-1)?.id, MessageId.makeUnsafe("msg-asst-750"));

        const collectedMessageIds: string[] = tail.thread.messages.map((m) => m.id);
        const collectedCheckpoints = new Set(tail.thread.checkpoints.map((c) => c.turnId));
        const collectedActivities = new Set(tail.thread.activities.map((a) => a.id));

        let cursor: OrchestrationThreadHistoryCursor | null =
          tail.historyWindow?.oldestMessageCursor ?? null;
        let pages = 0;
        while (cursor !== null) {
          pages += 1;
          const page = Option.getOrThrow(
            yield* query.getThreadHistoryPage!({
              threadId,
              before: cursor,
              messageLimit: 200,
            }),
          );
          assert.isAbove(page.messages.length, 0);
          collectedMessageIds.unshift(...page.messages.map((m) => m.id));
          for (const cp of page.checkpoints) collectedCheckpoints.add(cp.turnId);
          for (const act of page.activities) collectedActivities.add(act.id);
          cursor = page.hasOlderMessages ? page.oldestMessageCursor : null;
        }

        assert.equal(pages, 8);
        assert.equal(collectedMessageIds.length, 1500);
        assert.equal(new Set(collectedMessageIds).size, 1500);
        assert.equal(collectedMessageIds[0], "msg-user-1");
        assert.equal(collectedMessageIds.at(-1), "msg-asst-750");
        assert.equal(collectedCheckpoints.size, 750);
        assert.equal(collectedActivities.size, 750);
      }),
  );

  it.effect(
    "aligns odd tail limits to include the boundary turn user message and handles short threads",
    () =>
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        const query = yield* ProjectionSnapshotQuery;

        const oddThreadId = ThreadId.makeUnsafe("thread-odd-boundary");
        yield* sql.withTransaction(seedThread(sql, oddThreadId, 30));

        const oddTail = Option.getOrThrow(
          yield* query.getThreadDetailSnapshotById(oddThreadId, { tailMessageLimit: 5 }),
        );
        assert.equal(oddTail.thread.messages.length, 6);
        assert.equal(oddTail.thread.messages[0]?.id, MessageId.makeUnsafe("msg-user-28"));
        assert.equal(oddTail.historyWindow?.hasOlderMessages, true);

        const shortThreadId = ThreadId.makeUnsafe("thread-short");
        yield* sql.withTransaction(seedThread(sql, shortThreadId, 5));
        const shortTail = Option.getOrThrow(
          yield* query.getThreadDetailSnapshotById(shortThreadId, { tailMessageLimit: 40 }),
        );
        assert.equal(shortTail.thread.messages.length, 10);
        assert.equal(shortTail.historyWindow?.hasOlderMessages, false);
        assert.isNull(shortTail.historyWindow?.oldestMessageCursor ?? null);
      }),
  );

  it.effect("paginates legacy null-sequence messages before sequenced messages", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const query = yield* ProjectionSnapshotQuery;
      const threadId = ThreadId.makeUnsafe("thread-legacy-null-seq");

      yield* sql.withTransaction(seedThread(sql, threadId, 12, { nullSequenceTurns: 5 }));

      const tail = Option.getOrThrow(
        yield* query.getThreadDetailSnapshotById(threadId, { tailMessageLimit: 6 }),
      );
      assert.equal(tail.thread.messages.length, 6);
      assert.equal(tail.historyWindow?.hasOlderMessages, true);

      const allIds: string[] = tail.thread.messages.map((m) => m.id);
      let cursor = tail.historyWindow?.oldestMessageCursor ?? null;
      while (cursor !== null) {
        const page = Option.getOrThrow(
          yield* query.getThreadHistoryPage!({
            threadId,
            before: cursor,
            messageLimit: 6,
          }),
        );
        allIds.unshift(...page.messages.map((m) => m.id));
        cursor = page.hasOlderMessages ? page.oldestMessageCursor : null;
      }

      assert.equal(allIds.length, 24);
      assert.equal(new Set(allIds).size, 24);
      assert.equal(allIds[0], "msg-user-1");
      assert.equal(allIds.at(-1), "msg-asst-12");
      assert.equal(TurnId.makeUnsafe("turn-1"), "turn-1");
    }),
  );

  it.effect(
    "uses covering indexes for windowed message and activity reads and pending_message_id index for turn links",
    () =>
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        const threadId = ThreadId.makeUnsafe("thread-plan-check");
        yield* sql.withTransaction(seedThread(sql, threadId, 30));

        const msgPlan = yield* sql<{ readonly detail: string }>`
          EXPLAIN QUERY PLAN
          SELECT thread_id, message_id
          FROM projection_thread_messages
          WHERE thread_id = ${threadId}
          ORDER BY sequence DESC, created_at DESC, message_id DESC
          LIMIT 42
        `;
        assert.isTrue(
          msgPlan.some((row) =>
            row.detail.includes(
              "USING COVERING INDEX idx_projection_thread_messages_thread_seq_created_desc",
            ),
          ),
          JSON.stringify(msgPlan),
        );
        assert.isFalse(
          msgPlan.some((row) => row.detail.includes("USE TEMP B-TREE")),
          JSON.stringify(msgPlan),
        );

        const actPlan = yield* sql<{ readonly detail: string }>`
          EXPLAIN QUERY PLAN
          SELECT rowid AS rid
          FROM projection_thread_activities
          WHERE thread_id = ${threadId}
          ORDER BY
            created_at DESC,
            CASE WHEN sequence IS NULL THEN 0 ELSE 1 END DESC,
            sequence DESC,
            CASE
              WHEN kind LIKE '%.started' THEN 0
              WHEN kind LIKE '%.completed' OR kind LIKE '%.resolved' THEN 2
              ELSE 1
            END DESC,
            activity_id DESC
          LIMIT 800
        `;
        assert.isTrue(
          actPlan.some((row) =>
            row.detail.includes(
              "USING COVERING INDEX idx_projection_thread_activities_thread_window_desc",
            ),
          ),
          JSON.stringify(actPlan),
        );
        assert.isFalse(
          actPlan.some((row) => row.detail.includes("USE TEMP B-TREE")),
          JSON.stringify(actPlan),
        );

        const turnLinkPlan = yield* sql<{ readonly detail: string }>`
          EXPLAIN QUERY PLAN
          SELECT turn_id AS "turnId", pending_message_id AS "messageId"
          FROM projection_turns
          WHERE thread_id = ${threadId}
            AND +turn_id IS NOT NULL
            AND pending_message_id IN ('msg-user-29', 'msg-user-30')
        `;
        assert.isTrue(
          turnLinkPlan.some((row) =>
            row.detail.includes("USING INDEX idx_projection_turns_pending_message"),
          ),
          JSON.stringify(turnLinkPlan),
        );
      }),
  );

  it.effect(
    "deduplicates durable historical task activities on running long threads without dumping completed history",
    () =>
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        const query = yield* ProjectionSnapshotQuery;
        const threadId = ThreadId.makeUnsafe("thread-durable-dedup");

        yield* sql.withTransaction(
          Effect.gen(function* () {
            yield* seedThread(sql, threadId, 40);
            yield* sql`INSERT INTO projection_thread_sessions
              (thread_id, status, provider_name, runtime_mode, active_turn_id, updated_at)
              VALUES (${threadId}, 'running', 'codex', 'full-access', 'turn-40', ${makeTimestamp(405)})`;

            let seq = 5_000;
            for (let task = 1; task <= 10; task += 1) {
              const taskId = `done-task-${task}`;
              yield* sql`INSERT INTO projection_thread_activities
                (activity_id, thread_id, turn_id, tone, kind, summary, payload_json, sequence, created_at)
                VALUES (${`act-done-start-${task}`}, ${threadId}, 'turn-1', 'info', 'task.started', 'Start', ${JSON.stringify({ taskId })}, ${seq++}, ${makeTimestamp(11)})`;
              for (let u = 1; u <= 8; u += 1) {
                yield* sql`INSERT INTO projection_thread_activities
                  (activity_id, thread_id, turn_id, tone, kind, summary, payload_json, sequence, created_at)
                  VALUES (${`act-done-upd-${task}-${u}`}, ${threadId}, 'turn-1', 'info', 'task.updated', 'Update', ${JSON.stringify({ taskId, status: "running", step: u })}, ${seq++}, ${makeTimestamp(11 + u * 0.1)})`;
              }
              yield* sql`INSERT INTO projection_thread_activities
                (activity_id, thread_id, turn_id, tone, kind, summary, payload_json, sequence, created_at)
                VALUES (${`act-done-end-${task}`}, ${threadId}, 'turn-1', 'info', 'task.completed', 'Done', ${JSON.stringify({ taskId, status: "completed" })}, ${seq++}, ${makeTimestamp(12)})`;
            }

            yield* sql`INSERT INTO projection_thread_activities
              (activity_id, thread_id, turn_id, tone, kind, summary, payload_json, sequence, created_at)
              VALUES ('act-active-start', ${threadId}, 'turn-2', 'info', 'task.started', 'Start active', ${JSON.stringify({ taskId: "active-task-1" })}, ${seq++}, ${makeTimestamp(21)})`;
            for (let u = 1; u <= 5; u += 1) {
              yield* sql`INSERT INTO projection_thread_activities
                (activity_id, thread_id, turn_id, tone, kind, summary, payload_json, sequence, created_at)
                VALUES (${`act-active-upd-${u}`}, ${threadId}, 'turn-2', 'info', 'task.updated', 'Progress', ${JSON.stringify({ taskId: "active-task-1", status: "running", isBackgrounded: true, step: u })}, ${seq++}, ${makeTimestamp(21 + u * 0.1)})`;
            }
          }),
        );

        const tail = Option.getOrThrow(
          yield* query.getThreadDetailSnapshotById(threadId, { tailMessageLimit: 20 }),
        );
        const ids = new Set(tail.thread.activities.map((a) => a.id));

        assert.isTrue(ids.has("act-active-start" as never));
        assert.isTrue(ids.has("act-active-upd-5" as never));
        assert.isFalse(ids.has("act-active-upd-1" as never));
        assert.isFalse(ids.has("act-done-start-1" as never));
        assert.isFalse(ids.has("act-done-upd-1-1" as never));
        assert.isFalse(ids.has("act-done-end-1" as never));
      }),
  );
});
