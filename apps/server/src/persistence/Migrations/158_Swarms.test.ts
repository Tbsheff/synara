import { assert, it } from "@effect/vitest";
import { Effect } from "effect";
import * as SqlClient from "effect/unstable/sql/SqlClient";

import { runMigrations } from "../Migrations.ts";
import * as NodeSqliteClient from "../NodeSqliteClient.ts";
import migration from "./158_Swarms.ts";

const insertSwarm = (sql: SqlClient.SqlClient) => sql`
  INSERT INTO swarms (swarm_id, thread_id, status, revision, record_json, created_at)
  VALUES ('swarm', 'chat', 'running', 0, '{}', '2026-12-01T10:00:00.000Z')
`;

it.effect(
  "adds swarm tables and thread history pagination indexes, and keeps rows when replayed",
  () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const schema = sql<{ readonly name: string; readonly sql: string | null }>`
        SELECT name, sql FROM sqlite_master
        WHERE tbl_name NOT LIKE 'swarm%'
          AND name NOT IN (
            'idx_projection_thread_messages_thread_seq_created_desc',
            'idx_projection_thread_activities_thread_window_desc'
          )
        ORDER BY name
      `;
      yield* runMigrations({ toMigrationInclusive: 157 });
      const before = yield* schema;
      yield* runMigrations({ toMigrationInclusive: 158 });
      assert.deepEqual(yield* schema, before);

      const messageIndexes = yield* sql<{ readonly name: string }>`
        SELECT name FROM pragma_index_list('projection_thread_messages')
        WHERE name = 'idx_projection_thread_messages_thread_seq_created_desc'
      `;
      const activityIndexes = yield* sql<{ readonly name: string }>`
        SELECT name FROM pragma_index_list('projection_thread_activities')
        WHERE name = 'idx_projection_thread_activities_thread_window_desc'
      `;
      assert.deepEqual(messageIndexes, [
        { name: "idx_projection_thread_messages_thread_seq_created_desc" },
      ]);
      assert.deepEqual(activityIndexes, [
        { name: "idx_projection_thread_activities_thread_window_desc" },
      ]);

      yield* insertSwarm(sql);
      yield* migration;
      const rows = yield* sql<{ readonly id: string }>`SELECT swarm_id AS id FROM swarms`;
      assert.deepEqual(rows, [{ id: "swarm" }]);
    }).pipe(Effect.provide(NodeSqliteClient.layerMemory())),
);

it.effect(
  "reconciles existing fork databases that recorded 158 as ThreadHistoryPaginationIndexes",
  () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* runMigrations({ toMigrationInclusive: 157 });
      yield* sql`
        INSERT INTO effect_sql_migrations (migration_id, name, created_at)
        VALUES (158, 'ThreadHistoryPaginationIndexes', '2026-12-22T00:00:00.000Z')
      `;

      const executed = yield* runMigrations({ toMigrationInclusive: 158 });
      assert.deepEqual(executed, [[158, "Swarms"]]);

      yield* insertSwarm(sql);
      const rows = yield* sql<{ readonly id: string }>`SELECT swarm_id AS id FROM swarms`;
      assert.deepEqual(rows, [{ id: "swarm" }]);
    }).pipe(Effect.provide(NodeSqliteClient.layerMemory())),
);
