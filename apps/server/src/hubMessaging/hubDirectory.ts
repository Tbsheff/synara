import type { HubMessageFailure, ProjectAgentConfig, ProjectId, ThreadId } from "@synara/contracts";
import { isGroupContainerKind } from "@synara/shared/projectContainers";
import { Effect, Option } from "effect";

import type { ProjectionSnapshotQueryShape } from "../orchestration/Services/ProjectionSnapshotQuery";
import type { MateRepositoryShape } from "../persistence/Services/MateRepository";
import type { ProjectAgentRepositoryShape } from "../persistence/Services/ProjectAgentRepository";

export interface MessageableHub {
  readonly projectId: ProjectId;
  readonly name: string;
  readonly coordinatorThreadId: ThreadId;
  readonly failure: Exclude<HubMessageFailure, "sender-unavailable"> | null;
}

const failureReason = (hubName: string): Record<HubMessageFailure, string> => ({
  paused: `"${hubName}" is paused. The user can resume it in that hub's settings.`,
  archived: `"${hubName}" is archived. The user can unarchive it.`,
  deleted: `"${hubName}" was deleted.`,
  unavailable: `"${hubName}" has no active coordinator chat.`,
  "sender-unavailable": "The hub that sent this message is paused, archived or deleted.",
  "messaging-off": "Messages between hubs are turned off for one of the two hubs.",
  rejected: `The coordinator chat of "${hubName}" did not accept the message.`,
});

export const describeHubMessageFailure = (hubName: string, failure: HubMessageFailure): string =>
  failureReason(hubName)[failure];

export function makeHubDirectory(deps: {
  readonly configs: Pick<ProjectAgentRepositoryShape, "getConfig" | "listConfigs">;
  readonly mates: Pick<MateRepositoryShape, "listProfiles"> | undefined;
  readonly snapshotQuery: Pick<
    ProjectionSnapshotQueryShape,
    "getProjectShellsByIds" | "getThreadShellById"
  >;
}) {
  const failureOf = (config: ProjectAgentConfig) =>
    Effect.gen(function* () {
      if (config.archivedAt != null) return "archived" as const;
      if (config.pausedAt != null) return "paused" as const;
      if (!config.enabled) return "unavailable" as const;
      const coordinator = Option.getOrNull(
        yield* deps.snapshotQuery.getThreadShellById(config.coordinatorThreadId),
      );
      return coordinator === null || coordinator.archivedAt != null
        ? ("unavailable" as const)
        : null;
    });

  const load = (configs: readonly ProjectAgentConfig[]) =>
    Effect.gen(function* () {
      const mateProjectIds = new Set(
        deps.mates ? (yield* deps.mates.listProfiles()).map((profile) => profile.projectId) : [],
      );
      const candidates = configs.filter((config) => !mateProjectIds.has(config.projectId));
      const projects = yield* deps.snapshotQuery.getProjectShellsByIds(
        candidates.map((config) => config.projectId),
      );
      const hubs: MessageableHub[] = [];
      for (const config of candidates) {
        const project = projects.find((entry) => entry.id === config.projectId);
        if (!project || !isGroupContainerKind(project.kind)) continue;
        hubs.push({
          projectId: config.projectId,
          name: project.title,
          coordinatorThreadId: config.coordinatorThreadId,
          failure: yield* failureOf(config),
        });
      }
      return hubs;
    });

  return {
    list: deps.configs.listConfigs().pipe(Effect.flatMap(load)),
    find: (projectId: ProjectId) =>
      deps.configs.getConfig(projectId).pipe(
        Effect.flatMap((config) => load(Option.toArray(config))),
        Effect.map((hubs) => hubs[0] ?? null),
      ),
  };
}

export type HubDirectory = ReturnType<typeof makeHubDirectory>;

export const hubMessageBlock = (
  directory: Pick<HubDirectory, "find">,
  message: { readonly sourceProjectId: ProjectId; readonly targetProjectId: ProjectId },
) =>
  Effect.gen(function* () {
    const target = yield* directory.find(message.targetProjectId);
    if (target === null) return "deleted" as const;
    if (target.failure !== null) return target.failure;
    const source = yield* directory.find(message.sourceProjectId);
    return source === null || source.failure !== null ? ("sender-unavailable" as const) : null;
  });
