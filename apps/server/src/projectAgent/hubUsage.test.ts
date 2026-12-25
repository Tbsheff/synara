import * as NodeServices from "@effect/platform-node/NodeServices";
import { ProjectId } from "@synara/contracts";
import { Effect, Layer } from "effect";
import * as SqlClient from "effect/unstable/sql/SqlClient";
import { describe, expect, it } from "vitest";

import { SqlitePersistenceMemory } from "../persistence/Layers/Sqlite";
import { HubUsageQuery, makeHubUsageQuery } from "./hubUsage";

const HUB = ProjectId.makeUnsafe("hub");

function run<A, E>(
  effect: Effect.Effect<A, E, HubUsageQuery | SqlClient.SqlClient>,
  options: { readonly isHubsEnabled?: () => boolean } = {},
) {
  const layer = Layer.effect(HubUsageQuery, makeHubUsageQuery(options)).pipe(
    Layer.provideMerge(SqlitePersistenceMemory),
    Layer.provide(NodeServices.layer),
  );
  return effect.pipe(Effect.provide(layer), Effect.scoped, Effect.runPromise);
}

const insertThread = (input: {
  readonly id: string;
  readonly projectId: string;
  readonly parent?: string;
}) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    yield* sql`
      INSERT INTO projection_threads (
        thread_id, project_id, title, model_selection_json, runtime_mode, interaction_mode,
        env_mode, creation_source, parent_thread_id, created_at, updated_at, deleted_at
      )
      VALUES (
        ${input.id}, ${input.projectId}, ${`Title ${input.id}`},
        '{"provider":"codex","model":"gpt-5-codex"}', 'full-access', 'default', 'local',
        ${input.parent ? "provider_native" : null}, ${input.parent ?? null},
        '2026-09-30T05:00:00.000Z', '2026-09-30T05:00:00.000Z', NULL
      )
    `;
  });

const recordTokens = (threadId: string, total: number, origin: "user" | "agent" | "automation") =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    yield* sql`
      INSERT INTO projection_thread_messages (
        message_id, thread_id, turn_id, role, text, is_streaming, source, dispatch_origin,
        created_at, updated_at
      )
      VALUES (
        ${`m-${threadId}`}, ${threadId}, ${`turn-${threadId}`}, 'user', 'go', 0, 'native', ${origin},
        '2026-09-30T05:00:00.000Z', '2026-09-30T05:00:00.000Z'
      )
    `;
    yield* sql`
      INSERT INTO projection_turns (
        thread_id, turn_id, pending_message_id, state, requested_at, started_at, completed_at,
        checkpoint_files_json
      )
      VALUES (
        ${threadId}, ${`turn-${threadId}`}, ${`m-${threadId}`}, 'completed',
        '2026-09-30T05:00:00.000Z', '2026-09-30T05:00:00.000Z', '2026-09-30T05:10:00.000Z', '[]'
      )
    `;
    yield* sql`
      INSERT INTO projection_thread_activities (
        activity_id, thread_id, turn_id, tone, kind, summary, payload_json, sequence, created_at
      )
      VALUES (
        ${`x-${threadId}`}, ${threadId}, ${`turn-${threadId}`}, 'info', 'context-window.updated',
        'tokens', ${JSON.stringify({ provider: "codex", totalProcessedTokens: total })}, 1,
        '2026-09-30T05:05:00.000Z'
      )
    `;
  });

const seedHub = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`
    INSERT INTO project_agent_configs (
      project_id, coordinator_thread_id, coordinator_name, coordinator_model_selection_json,
      limits_json, capture_enabled, enabled, revision, created_at, updated_at
    )
    VALUES ('hub', 'coordinator', 'Hub', '{}', '{}', 1, 1, 1,
      '2026-09-30T05:00:00.000Z', '2026-09-30T05:00:00.000Z')
  `;
  yield* insertThread({ id: "coordinator", projectId: "hub" });
});

const addWorker = (threadId: string, title: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    yield* sql`
      INSERT INTO project_agent_managed_workers (
        project_id, thread_id, batch_id, request_id, title, created_at, updated_at
      )
      VALUES ('hub', ${threadId}, 'batch', ${`request-${threadId}`}, ${title},
        '2026-09-30T05:00:00.000Z', '2026-09-30T05:00:00.000Z')
    `;
  });

describe("HubUsageQuery", () => {
  it("counts agent and automation turns, linked-repository workers and their subagents", async () => {
    const usage = await run(
      Effect.gen(function* () {
        yield* seedHub;
        yield* recordTokens("coordinator", 4_000, "automation");
        yield* insertThread({ id: "worker", projectId: "linked-repo" });
        yield* addWorker("worker", "Worker");
        yield* recordTokens("worker", 9_000, "agent");
        yield* insertThread({ id: "subagent", projectId: "linked-repo", parent: "worker" });
        yield* recordTokens("subagent", 1_000, "agent");
        yield* insertThread({ id: "outsider", projectId: "linked-repo" });
        yield* recordTokens("outsider", 50_000, "user");
        return yield* (yield* HubUsageQuery).getUsage({ projectId: HUB });
      }),
    );

    expect(usage.threads).toEqual([
      {
        threadId: "coordinator",
        title: "Title coordinator",
        role: "coordinator",
        deleted: false,
        tokens: 4_000,
      },
      { threadId: "worker", title: "Title worker", role: "thread", deleted: false, tokens: 10_000 },
    ]);
  });

  it("returns null rather than zero for a thread whose provider reported nothing", async () => {
    const usage = await run(
      Effect.gen(function* () {
        yield* seedHub;
        yield* insertThread({ id: "silent", projectId: "hub" });
        return yield* (yield* HubUsageQuery).getUsage({ projectId: HUB });
      }),
    );

    expect(usage.threads.map(({ threadId, tokens }) => ({ threadId, tokens }))).toEqual([
      { threadId: "coordinator", tokens: null },
      { threadId: "silent", tokens: null },
    ]);
  });

  it("keeps the recorded use of a deleted worker", async () => {
    const usage = await run(
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        yield* seedHub;
        yield* addWorker("gone", "Finished work");
        yield* sql`
          INSERT INTO profile_stats_deleted_tokens (thread_id, created_at, provider, tokens)
          VALUES ('gone', '2026-09-30T05:00:00.000Z', 'codex', 700)
        `;
        return yield* (yield* HubUsageQuery).getUsage({ projectId: HUB });
      }),
    );

    expect(usage.threads.at(-1)).toEqual({
      threadId: "gone",
      title: "Finished work",
      role: "thread",
      deleted: true,
      tokens: 700,
    });
    expect(usage.threads.find((thread) => thread.role === "coordinator")?.tokens).toBeNull();
  });

  it("refuses an unknown hub and a build without hubs", async () => {
    const query = Effect.gen(function* () {
      return yield* (yield* HubUsageQuery).getUsage({ projectId: HUB });
    });
    await expect(run(query)).rejects.toThrow("not set up");
    await expect(
      run(Effect.andThen(seedHub, query), { isHubsEnabled: () => false }),
    ).rejects.toThrow("unavailable");
  });
});
