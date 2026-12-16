import { assert, it } from "@effect/vitest";
import { Effect } from "effect";
import * as SqlClient from "effect/unstable/sql/SqlClient";

import { runMigrations } from "../Migrations.ts";
import * as NodeSqliteClient from "../NodeSqliteClient.ts";
import migration from "./158_ThreadHistoryPaginationIndexes.ts";

it.effect("creates the thread history pagination indexes and replays cleanly", () =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    yield* runMigrations({ toMigrationInclusive: 157 });

    assert.deepEqual(yield* runMigrations({ toMigrationInclusive: 158 }), [
      [158, "ThreadHistoryPaginationIndexes"],
    ]);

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

    yield* migration;
  }).pipe(Effect.provide(NodeSqliteClient.layerMemory())),
);
