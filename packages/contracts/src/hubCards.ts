import { Schema } from "effect";

import { ProjectId, TrimmedNonEmptyString } from "./baseSchemas";

export const HUB_SUGGESTED_THREADS_FENCE = "synara-threads";
export const HUB_SETUP_FENCE = "synara-setup";

export const HUB_SUGGESTED_THREADS_MAX = 8;
const HUB_SETUP_REPOSITORIES_MAX = 10;
const HUB_SETUP_SCHEDULES_MAX = 5;

const visibleLine = (maxLength: number) =>
  TrimmedNonEmptyString.check(
    Schema.isMaxLength(maxLength),
    Schema.isPattern(/^[^\p{Cc}\u2028\u2029\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]+$/u),
  );

export const HubSuggestedThread = Schema.Struct({
  title: visibleLine(160),
  repository: Schema.optional(visibleLine(160)),
  brief: visibleLine(400),
});
export type HubSuggestedThread = typeof HubSuggestedThread.Type;

export const HubSuggestedThreads = Schema.Struct({
  threads: Schema.Array(HubSuggestedThread).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(HUB_SUGGESTED_THREADS_MAX),
  ),
});
export type HubSuggestedThreads = typeof HubSuggestedThreads.Type;

export const HubSetupRepository = Schema.Struct({
  projectId: ProjectId,
  reason: Schema.optional(visibleLine(240)),
});
export type HubSetupRepository = typeof HubSetupRepository.Type;

export const HubSetupSchedule = Schema.Struct({
  title: visibleLine(120),
  cadence: visibleLine(120),
  task: visibleLine(400),
});
export type HubSetupSchedule = typeof HubSetupSchedule.Type;

export const HubSetupRecommendations = Schema.Struct({
  repositories: Schema.Array(HubSetupRepository).check(
    Schema.isMaxLength(HUB_SETUP_REPOSITORIES_MAX),
  ),
  schedules: Schema.Array(HubSetupSchedule).check(Schema.isMaxLength(HUB_SETUP_SCHEDULES_MAX)),
});
export type HubSetupRecommendations = typeof HubSetupRecommendations.Type;

export function hubSuggestedThreadTaskKey(number: number): string {
  return `suggested-${number}`;
}
