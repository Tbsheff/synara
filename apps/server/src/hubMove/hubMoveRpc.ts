import { type HubMoveThreadInput, WS_METHODS, type WsRpcError } from "@synara/contracts";
import { Effect } from "effect";

import { ServerConfig } from "../config";
import { OrchestrationEngineService } from "../orchestration/Services/OrchestrationEngine";
import { ProjectionSnapshotQuery } from "../orchestration/Services/ProjectionSnapshotQuery";
import { MateRepository } from "../persistence/Services/MateRepository";
import { ProjectAgentRepository } from "../persistence/Services/ProjectAgentRepository";
import { ProjectionTurnRepository } from "../persistence/Services/ProjectionTurns";
import { QueuedTurnPromotionRepository } from "../persistence/Services/QueuedTurnPromotions";
import { ProjectAgentServiceError } from "../projectAgent/Errors";
import { GROUPS_BETA_ONLY_MESSAGE, isServerGroupsEnabled } from "../projectAgent/groupsBetaGate";
import { ProjectAgentService } from "../projectAgent/Services/ProjectAgentService";
import { requireWsOwnerSession } from "../wsOwnerAuthorization";
import { makeMoveThreadToHub } from "./moveThreadToHub";

export const makeHubMoveRpcHandlers = (
  toRpcError: (cause: unknown, fallbackMessage: string) => WsRpcError,
) =>
  Effect.gen(function* () {
    const moveThread = makeMoveThreadToHub({
      engine: yield* OrchestrationEngineService,
      snapshots: yield* ProjectionSnapshotQuery,
      turns: yield* ProjectionTurnRepository,
      queuedTurns: yield* QueuedTurnPromotionRepository,
      projectAgent: yield* ProjectAgentService,
      repository: yield* ProjectAgentRepository,
      mates: yield* MateRepository,
      paths: yield* ServerConfig,
    });
    return {
      [WS_METHODS.hubMoveThread]: (input: HubMoveThreadInput) =>
        requireWsOwnerSession.pipe(
          Effect.andThen(
            Effect.suspend(() =>
              isServerGroupsEnabled()
                ? moveThread(input)
                : Effect.fail(
                    new ProjectAgentServiceError({
                      message: GROUPS_BETA_ONLY_MESSAGE,
                      code: "forbidden",
                    }),
                  ),
            ),
          ),
          Effect.mapError((cause) => toRpcError(cause, "Failed to move the chat to the hub")),
        ),
    };
  });
