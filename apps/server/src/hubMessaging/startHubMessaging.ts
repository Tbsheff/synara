import { Effect, Option } from "effect";

import { runGatewayScanLoop } from "../agentGateway/gatewayScanLoop";
import { makeHubMessageTools } from "../agentGateway/hubMessageTools";
import type { ToolEntry } from "../agentGateway/toolRuntime";
import type { OrchestrationEngineShape } from "../orchestration/Services/OrchestrationEngine";
import type { ProjectionSnapshotQueryShape } from "../orchestration/Services/ProjectionSnapshotQuery";
import { HubMessageRepository } from "../persistence/Services/HubMessageRepository";
import { MateRepository } from "../persistence/Services/MateRepository";
import type { OrchestrationCommandReceiptRepositoryShape } from "../persistence/Services/OrchestrationCommandReceipts";
import { ProjectAgentRepository } from "../persistence/Services/ProjectAgentRepository";
import { isServerGroupsEnabled } from "../projectAgent/groupsBetaGate";
import type { ProjectAgentServiceShape } from "../projectAgent/Services/ProjectAgentService";
import { makeHubDirectory } from "./hubDirectory";
import { makeHubMessageRuntime } from "./hubMessageRuntime";

export const startHubMessaging = (deps: {
  readonly snapshotQuery: ProjectionSnapshotQueryShape;
  readonly orchestrationEngine: OrchestrationEngineShape;
  readonly projectAgentService: ProjectAgentServiceShape;
  readonly commandReceipts: OrchestrationCommandReceiptRepositoryShape | undefined;
}) =>
  Effect.gen(function* () {
    const none: readonly ToolEntry[] = [];
    const repository = Option.getOrUndefined(yield* Effect.serviceOption(HubMessageRepository));
    const configs = Option.getOrUndefined(yield* Effect.serviceOption(ProjectAgentRepository));
    if (!repository || !configs || !isServerGroupsEnabled()) return none;
    const directory = makeHubDirectory({
      configs,
      mates: Option.getOrUndefined(yield* Effect.serviceOption(MateRepository)),
      snapshotQuery: deps.snapshotQuery,
    });
    const runtime = makeHubMessageRuntime({ ...deps, repository, directory });
    yield* Effect.forkScoped(runGatewayScanLoop({ wake: repository.wake, pass: runtime.pass }));
    return makeHubMessageTools({ ...deps, repository, directory, runtime });
  });
