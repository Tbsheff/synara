import { Effect } from "effect";
import * as SqlClient from "effect/unstable/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`
    CREATE TABLE IF NOT EXISTS hub_messages (
      message_id TEXT PRIMARY KEY,
      source_project_id TEXT NOT NULL,
      source_thread_id TEXT NOT NULL,
      source_turn_id TEXT,
      source_hub_name TEXT NOT NULL,
      target_project_id TEXT NOT NULL,
      target_hub_name TEXT NOT NULL,
      text TEXT NOT NULL,
      reply_to_id TEXT,
      fingerprint TEXT NOT NULL,
      status TEXT NOT NULL,
      ask_reason TEXT NOT NULL,
      approval TEXT,
      failure TEXT,
      human_round TEXT NOT NULL,
      attempt INTEGER NOT NULL DEFAULT 0,
      announced_status TEXT,
      created_at TEXT NOT NULL,
      resolved_at TEXT
    )
  `;
  yield* sql`
    CREATE INDEX IF NOT EXISTS idx_hub_messages_source
    ON hub_messages (source_project_id, status, created_at)
  `;
  yield* sql`
    CREATE INDEX IF NOT EXISTS idx_hub_messages_target ON hub_messages (target_project_id, status)
  `;
  yield* sql`
    CREATE INDEX IF NOT EXISTS idx_hub_messages_open ON hub_messages (created_at)
    WHERE status = 'approved' OR announced_status IS NOT status
  `;
  yield* sql`
    CREATE TABLE IF NOT EXISTS hub_message_pairs (
      first_project_id TEXT NOT NULL,
      second_project_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (first_project_id, second_project_id),
      CHECK (first_project_id < second_project_id)
    )
  `;
  yield* sql`
    CREATE TABLE IF NOT EXISTS hub_messaging_settings (
      project_id TEXT PRIMARY KEY,
      enabled INTEGER NOT NULL
    )
  `;
});
