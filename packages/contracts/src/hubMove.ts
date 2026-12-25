import { Schema } from "effect";

import { ProjectId, ThreadId } from "./baseSchemas";

export const HubMoveThreadInput = Schema.Struct({
  hubProjectId: ProjectId,
  sourceThreadId: ThreadId,
});
export type HubMoveThreadInput = typeof HubMoveThreadInput.Type;

export const HubMoveThreadResult = Schema.Struct({
  hubProjectId: ProjectId,
  sourceThreadId: ThreadId,
  workerThreadId: ThreadId,
});
export type HubMoveThreadResult = typeof HubMoveThreadResult.Type;
