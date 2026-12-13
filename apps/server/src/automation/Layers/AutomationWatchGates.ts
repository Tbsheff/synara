// FILE: AutomationWatchGates.ts
// Purpose: Builds the watch gate checker from the pull request service, the git layer and the
//          project read model. A gate reads the automation's project and the projects linked to
//          it (a Hub's repositories), in that order, and nothing else.
// Layer: Automation service layer

import type { ProjectId } from "@synara/contracts";
import { Effect, Layer, Option } from "effect";

import { GitCore } from "../../git/Services/GitCore.ts";
import { ProjectionSnapshotQuery } from "../../orchestration/Services/ProjectionSnapshotQuery.ts";
import { ProjectAgentRepository } from "../../persistence/Services/ProjectAgentRepository.ts";
import { PullRequestService } from "../../pullRequests/Services/PullRequestService.ts";
import { AutomationWatchGates } from "../Services/AutomationWatchGates.ts";
import { makeWatchGateEvaluator } from "../watchGateProbes.ts";

export const AutomationWatchGatesLive = Layer.effect(
  AutomationWatchGates,
  Effect.gen(function* () {
    const pullRequests = yield* PullRequestService;
    const git = yield* GitCore;
    const projections = yield* ProjectionSnapshotQuery;
    const projectAgents = yield* ProjectAgentRepository;

    const projectsFor = (projectId: ProjectId) =>
      Effect.gen(function* () {
        const linked = yield* projectAgents
          .listLinkedProjectIds(projectId)
          .pipe(Effect.orElseSucceed((): ReadonlyArray<ProjectId> => []));
        const ids = [projectId, ...linked.filter((id) => id !== projectId)];
        const shells = yield* projections.getProjectShellsByIds(ids);
        return ids.flatMap((id) => {
          const shell = shells.find((entry) => entry.id === id);
          return shell ? [{ id: shell.id, workspaceRoot: shell.workspaceRoot }] : [];
        });
      });

    return {
      evaluate: makeWatchGateEvaluator({
        projectsFor,
        crewCheckout: (crew, projectId) =>
          Effect.gen(function* () {
            const config = yield* projectAgents.getConfig(crew.captainId);
            if (
              Option.isNone(config) ||
              !config.value.enabled ||
              config.value.archivedAt ||
              config.value.pausedAt
            )
              return null;
            const worker = yield* projectAgents.findManagedWorkerByThread(crew.threadId);
            if (
              Option.isNone(worker) ||
              worker.value.projectId !== crew.captainId ||
              worker.value.settleOutcome !== "completed"
            )
              return null;
            const linked = yield* projectAgents.listLinkedProjectIds(crew.captainId);
            if (!linked.includes(projectId)) return null;
            const shell = yield* projections.getThreadShellById(crew.threadId);
            if (Option.isNone(shell)) return null;
            const thread = shell.value;
            if (
              thread.archivedAt ||
              thread.branch !== crew.branch ||
              thread.projectId !== projectId ||
              thread.latestTurn?.state !== "completed" ||
              thread.hasPendingApprovals ||
              thread.hasPendingUserInput
            )
              return null;
            return thread.worktreePath;
          }),
        readPullRequest: (input) => pullRequests.detail(input),
        execGit: (input) => git.execute(input),
      }),
    };
  }),
);
