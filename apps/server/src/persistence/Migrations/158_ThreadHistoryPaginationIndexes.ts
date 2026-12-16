import * as Effect from "effect/Effect";
import * as SqlClient from "effect/unstable/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  yield* sql`
    CREATE INDEX IF NOT EXISTS idx_projection_thread_messages_thread_seq_created_desc
    ON projection_thread_messages(thread_id, sequence DESC, created_at DESC, message_id DESC)
  `;

  yield* sql`
    CREATE INDEX IF NOT EXISTS idx_projection_thread_activities_thread_window_desc
    ON projection_thread_activities(
      thread_id,
      created_at DESC,
      (CASE WHEN sequence IS NULL THEN 0 ELSE 1 END) DESC,
      sequence DESC,
      (CASE
        WHEN kind LIKE '%.started' THEN 0
        WHEN kind LIKE '%.completed' OR kind LIKE '%.resolved' THEN 2
        ELSE 1
      END) DESC,
      activity_id DESC
    )
  `;
});
