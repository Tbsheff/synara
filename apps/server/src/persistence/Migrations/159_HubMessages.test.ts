import { assert, it } from "@effect/vitest";
import { Effect } from "effect";
import * as SqlClient from "effect/unstable/sql/SqlClient";

import { runMigrations } from "../Migrations.ts";
import * as NodeSqliteClient from "../NodeSqliteClient.ts";
import migration from "./159_HubMessages.ts";

it.effect("adds only the hub message tables and keeps their rows when replayed", () =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const otherSchema = sql<{ readonly name: string; readonly sql: string | null }>`
      SELECT name, sql FROM sqlite_master WHERE tbl_name NOT LIKE 'hub_messag%' ORDER BY name
    `;
    yield* runMigrations({ toMigrationInclusive: 158 });
    const before = yield* otherSchema;
    yield* runMigrations({ toMigrationInclusive: 159 });
    assert.deepEqual(yield* otherSchema, before);

    yield* sql`INSERT INTO hub_messaging_settings (project_id, enabled) VALUES ('hub-a', 0)`;
    yield* sql`
      INSERT INTO hub_message_pairs (first_project_id, second_project_id, created_at)
      VALUES ('hub-a', 'hub-b', '2026-12-24T10:00:00.000Z')
    `;
    yield* migration;
    const settings = yield* sql<{ readonly projectId: string; readonly enabled: number }>`
      SELECT project_id AS "projectId", enabled FROM hub_messaging_settings
    `;
    assert.deepEqual(settings, [{ projectId: "hub-a", enabled: 0 }]);
    const pairs = yield* sql`SELECT * FROM hub_message_pairs`;
    assert.lengthOf(pairs, 1);
  }).pipe(Effect.provide(NodeSqliteClient.layerMemory())),
);
