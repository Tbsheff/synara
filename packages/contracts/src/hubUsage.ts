import { Schema } from "effect";

import { NonNegativeInt, ProjectId, ThreadId } from "./baseSchemas";

export const HubUsageInput = Schema.Struct({ projectId: ProjectId });
export type HubUsageInput = typeof HubUsageInput.Type;

export const HubUsageThread = Schema.Struct({
  threadId: ThreadId,
  title: Schema.NullOr(Schema.String),
  role: Schema.Literals(["coordinator", "thread"]),
  deleted: Schema.Boolean,
  tokens: Schema.NullOr(NonNegativeInt),
});
export type HubUsageThread = typeof HubUsageThread.Type;

export const HubUsageResult = Schema.Struct({
  projectId: ProjectId,
  threads: Schema.Array(HubUsageThread),
});
export type HubUsageResult = typeof HubUsageResult.Type;
