import {
  type HubUsageInput,
  type ProjectAgentForgetInput,
  WS_METHODS,
  type WsRpcError,
} from "@synara/contracts";
import { Effect } from "effect";

import type { HubUsageQueryShape } from "./projectAgent/hubUsage";
import type { ProjectAgentServiceShape } from "./projectAgent/Services/ProjectAgentService";

export function makeHubSettingsRpcHandlers(deps: {
  readonly projectAgent: Pick<ProjectAgentServiceShape, "forget">;
  readonly hubUsage: HubUsageQueryShape;
  readonly toRpcError: (error: unknown, fallback: string) => WsRpcError;
}) {
  return {
    [WS_METHODS.projectAgentForget]: (input: ProjectAgentForgetInput) =>
      deps.projectAgent
        .forget(input, { kind: "user" })
        .pipe(
          Effect.mapError((error) => deps.toRpcError(error, "Failed to delete the memory note")),
        ),
    [WS_METHODS.projectAgentGetUsage]: (input: HubUsageInput) =>
      deps.hubUsage
        .getUsage(input)
        .pipe(Effect.mapError((error) => deps.toRpcError(error, "Failed to load hub usage"))),
  };
}
