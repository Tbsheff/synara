import { type HubUsageInput, type HubUsageResult, ThreadId, WsRpcError } from "@synara/contracts";
import { Effect, Layer, ServiceMap } from "effect";
import * as SqlClient from "effect/unstable/sql/SqlClient";

import { nonEmptyString, num, tokenDeltaCtes } from "../profileStats";
import { GROUPS_BETA_ONLY_MESSAGE, isServerGroupsEnabled } from "./groupsBetaGate";

interface HubUsageRow {
  readonly threadId: string;
  readonly title: string | null;
  readonly isCoordinator: number;
  readonly isDeleted: number;
  readonly tokens: number | null;
}

export interface HubUsageQueryShape {
  readonly getUsage: (input: HubUsageInput) => Effect.Effect<HubUsageResult, unknown>;
}

export class HubUsageQuery extends ServiceMap.Service<HubUsageQuery, HubUsageQueryShape>()(
  "synara/projectAgent/HubUsageQuery",
) {}

export const makeHubUsageQuery = (options: { readonly isHubsEnabled?: () => boolean } = {}) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const isHubsEnabled = options.isHubsEnabled ?? isServerGroupsEnabled;

    const queryUsage = (projectId: string) => sql<HubUsageRow>`
      WITH RECURSIVE hub_candidates AS (
        SELECT coordinator_thread_id AS thread_id
        FROM project_agent_configs WHERE project_id = ${projectId}
        UNION
        SELECT thread_id FROM project_agent_managed_workers WHERE project_id = ${projectId}
        UNION
        SELECT assigned_thread_id FROM project_agent_tasks
        WHERE project_id = ${projectId} AND assigned_thread_id IS NOT NULL
        UNION
        SELECT thread_id FROM project_agent_thread_index
        WHERE project_id = ${projectId} AND excluded = 0
        UNION
        SELECT thread_id FROM projection_threads WHERE project_id = ${projectId}
        UNION
        SELECT thread_id FROM profile_stats_deleted_threads WHERE project_id = ${projectId}
      ),
      hub_members AS (
        SELECT c.thread_id
        FROM hub_candidates c
        LEFT JOIN projection_threads t ON t.thread_id = c.thread_id
        WHERE t.parent_thread_id IS NULL OR t.creation_source IS NOT 'provider_native'
      ),
      members_with_their_subagents AS (
        SELECT thread_id AS root_id, thread_id FROM hub_members
        UNION
        SELECT tree.root_id, child.thread_id
        FROM members_with_their_subagents tree
        JOIN projection_threads child ON child.parent_thread_id = tree.thread_id
        WHERE child.creation_source = 'provider_native'
      ),
      ${tokenDeltaCtes(sql, { threadIdsQuery: sql`SELECT thread_id FROM members_with_their_subagents` })},
      hub_token_rows AS (
        SELECT thread_id, tokens FROM token_delta_rows
        UNION ALL
        SELECT thread_id, tokens FROM profile_stats_deleted_tokens
        WHERE COALESCE(provider, 'unknown') != 'claudeAgent' OR token_accounting_version = 1
        UNION ALL
        SELECT thread_id, tokens FROM usage_analytics_deleted_tokens
      ),
      hub_tokens AS (
        SELECT tree.root_id, SUM(r.tokens) AS tokens
        FROM members_with_their_subagents tree
        JOIN hub_token_rows r ON r.thread_id = tree.thread_id
        GROUP BY tree.root_id
      )
      SELECT
        m.thread_id AS threadId,
        COALESCE(t.title, w.title) AS title,
        EXISTS (
          SELECT 1 FROM project_agent_configs c
          WHERE c.project_id = ${projectId} AND c.coordinator_thread_id = m.thread_id
        ) AS isCoordinator,
        t.thread_id IS NULL OR t.deleted_at IS NOT NULL AS isDeleted,
        usage.tokens AS tokens
      FROM hub_members m
      LEFT JOIN projection_threads t ON t.thread_id = m.thread_id
      LEFT JOIN project_agent_managed_workers w
        ON w.thread_id = m.thread_id AND w.project_id = ${projectId}
      LEFT JOIN hub_tokens usage ON usage.root_id = m.thread_id
      ORDER BY isCoordinator DESC, tokens IS NULL ASC, tokens DESC, m.thread_id ASC
    `;

    const getUsage: HubUsageQueryShape["getUsage"] = (input) =>
      Effect.gen(function* () {
        if (!isHubsEnabled()) {
          return yield* Effect.fail(
            new WsRpcError({ message: GROUPS_BETA_ONLY_MESSAGE, retryable: false }),
          );
        }
        const [hub] = yield* sql<{ readonly found: number }>`
          SELECT 1 AS found FROM project_agent_configs WHERE project_id = ${input.projectId}
        `;
        if (!hub) {
          return yield* Effect.fail(
            new WsRpcError({ message: "This hub is not set up yet.", retryable: false }),
          );
        }
        const rows = yield* queryUsage(input.projectId);
        return {
          projectId: input.projectId,
          threads: rows.flatMap((row) => {
            const deleted = num(row.isDeleted) === 1;
            if (deleted && row.tokens === null) return [];
            return [
              {
                threadId: ThreadId.makeUnsafe(row.threadId),
                title: nonEmptyString(row.title),
                role: num(row.isCoordinator) === 1 ? ("coordinator" as const) : ("thread" as const),
                deleted,
                tokens: row.tokens === null ? null : Math.max(0, Math.round(num(row.tokens))),
              },
            ];
          }),
        };
      });

    return { getUsage } satisfies HubUsageQueryShape;
  });

export const HubUsageQueryLive = Layer.effect(HubUsageQuery, makeHubUsageQuery());
