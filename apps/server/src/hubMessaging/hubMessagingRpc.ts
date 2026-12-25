import {
  type HubMessagingProjectInput,
  type HubMessagingResolveInput,
  type HubMessagingSettings,
  hubMessageView,
  WS_METHODS,
  type WsRpcError,
} from "@synara/contracts";
import { Effect, Option } from "effect";

import { ProjectionSnapshotQuery } from "../orchestration/Services/ProjectionSnapshotQuery";
import {
  HubMessageRepository,
  HubMessageRepositoryError,
  type HubMessageRepositoryShape,
} from "../persistence/Services/HubMessageRepository";
import { MateRepository } from "../persistence/Services/MateRepository";
import { ProjectAgentRepository } from "../persistence/Services/ProjectAgentRepository";
import { GROUPS_BETA_ONLY_MESSAGE, isServerGroupsEnabled } from "../projectAgent/groupsBetaGate";
import { type HubDirectory, hubMessageBlock, makeHubDirectory } from "./hubDirectory";

const unavailable = (message: string) =>
  Effect.fail(new HubMessageRepositoryError({ message, code: "unavailable" }));

export function makeHubMessagingHandlers(deps: {
  readonly repository: HubMessageRepositoryShape | undefined;
  readonly directory: Pick<HubDirectory, "find">;
  readonly toRpcError: (cause: unknown, fallbackMessage: string) => WsRpcError;
}) {
  const run = <A>(
    use: (repository: HubMessageRepositoryShape) => Effect.Effect<A, unknown>,
    fallbackMessage: string,
  ) =>
    Effect.suspend(
      (): Effect.Effect<A, unknown> =>
        deps.repository && isServerGroupsEnabled()
          ? use(deps.repository)
          : unavailable(GROUPS_BETA_ONLY_MESSAGE),
    ).pipe(Effect.mapError((cause) => deps.toRpcError(cause, fallbackMessage)));

  return {
    [WS_METHODS.hubMessagingListPending]: (input: HubMessagingProjectInput) =>
      run(
        (repository) =>
          repository
            .listPending(input.projectId)
            .pipe(Effect.map((messages) => ({ messages: messages.map(hubMessageView) }))),
        "Failed to load hub messages",
      ),
    [WS_METHODS.hubMessagingResolve]: (input: HubMessagingResolveInput) =>
      run(
        (repository) =>
          Effect.gen(function* () {
            const message = yield* repository.get(input.messageId);
            const failure =
              message?.status === "pending" && input.decision !== "deny"
                ? yield* hubMessageBlock(deps.directory, message)
                : null;
            return hubMessageView(yield* repository.resolve({ ...input, failure }));
          }),
        "Failed to answer the hub message",
      ),
    [WS_METHODS.hubMessagingGetSettings]: (input: HubMessagingProjectInput) =>
      run(
        (repository) => repository.getSettings(input.projectId),
        "Failed to load hub messaging settings",
      ),
    [WS_METHODS.hubMessagingUpdateSettings]: (input: HubMessagingSettings) =>
      run(
        (repository) =>
          Effect.gen(function* () {
            if ((yield* deps.directory.find(input.projectId)) === null) {
              return yield* unavailable("This hub no longer exists.");
            }
            return yield* repository.updateSettings(input);
          }),
        "Failed to save hub messaging settings",
      ),
  };
}

export const makeHubMessagingRpcHandlers = (
  toRpcError: (cause: unknown, fallbackMessage: string) => WsRpcError,
) =>
  Effect.gen(function* () {
    return makeHubMessagingHandlers({
      repository: Option.getOrUndefined(yield* Effect.serviceOption(HubMessageRepository)),
      directory: makeHubDirectory({
        configs: yield* ProjectAgentRepository,
        mates: Option.getOrUndefined(yield* Effect.serviceOption(MateRepository)),
        snapshotQuery: yield* ProjectionSnapshotQuery,
      }),
      toRpcError,
    });
  });
