import { Schema } from "effect";

import {
  boundedTrimmedNonEmptyString,
  IsoDateTime,
  NonNegativeInt,
} from "./baseSchemas";
import { ProviderKind } from "./orchestration";

export const UsageLimitSourceId = Schema.String.check(
  Schema.isPattern(/^[A-Za-z][A-Za-z0-9_.:-]{0,127}$/),
);
export type UsageLimitSourceId = typeof UsageLimitSourceId.Type;

export const UsageLimitSourceKind = Schema.Literals(["cliproxy", "http"]);
export type UsageLimitSourceKind = typeof UsageLimitSourceKind.Type;

export const UsageLimitSourceConfig = Schema.Struct({
  kind: UsageLimitSourceKind,
  label: Schema.optionalKey(boundedTrimmedNonEmptyString(128)),
  url: boundedTrimmedNonEmptyString(2048),
  managementKey: Schema.String.check(Schema.isMaxLength(4096)).pipe(
    Schema.withDecodingDefault(() => ""),
  ),
  managementKeyRedacted: Schema.optionalKey(Schema.Boolean),
  enabled: Schema.Boolean.pipe(Schema.withDecodingDefault(() => true)),
});
export type UsageLimitSourceConfig = typeof UsageLimitSourceConfig.Type;

export const UsageLimitSourceConfigMap = Schema.Record(
  UsageLimitSourceId,
  UsageLimitSourceConfig,
).pipe(Schema.withDecodingDefault(() => ({})));
export type UsageLimitSourceConfigMap = typeof UsageLimitSourceConfigMap.Type;

export const UsageLimitSourceConfigPatch = Schema.Record(
  UsageLimitSourceId,
  Schema.NullOr(UsageLimitSourceConfig),
);
export type UsageLimitSourceConfigPatch = typeof UsageLimitSourceConfigPatch.Type;

export const UsageLimitSourceWindow = Schema.Struct({
  label: boundedTrimmedNonEmptyString(64),
  usedPercent: Schema.Number.check(Schema.isGreaterThanOrEqualTo(0)).check(
    Schema.isLessThanOrEqualTo(100),
  ),
  resetsAt: Schema.optionalKey(IsoDateTime),
  windowDurationMins: Schema.optionalKey(NonNegativeInt),
});
export type UsageLimitSourceWindow = typeof UsageLimitSourceWindow.Type;

export const UsageLimitSourceAccountSnapshot = Schema.Struct({
  id: boundedTrimmedNonEmptyString(256),
  driver: Schema.optionalKey(ProviderKind),
  label: boundedTrimmedNonEmptyString(256),
  plan: Schema.optionalKey(boundedTrimmedNonEmptyString(64)),
  windows: Schema.Array(UsageLimitSourceWindow),
  detail: Schema.optionalKey(boundedTrimmedNonEmptyString(300)),
});
export type UsageLimitSourceAccountSnapshot = typeof UsageLimitSourceAccountSnapshot.Type;

export const UsageLimitSourceSnapshot = Schema.Struct({
  id: UsageLimitSourceId,
  kind: UsageLimitSourceKind,
  label: boundedTrimmedNonEmptyString(256),
  url: boundedTrimmedNonEmptyString(2048),
  enabled: Schema.Boolean,
  checkedAt: IsoDateTime,
  accounts: Schema.Array(UsageLimitSourceAccountSnapshot),
  unreadProviders: Schema.optionalKey(Schema.Array(boundedTrimmedNonEmptyString(32))),
  error: Schema.optionalKey(boundedTrimmedNonEmptyString(300)),
});
export type UsageLimitSourceSnapshot = typeof UsageLimitSourceSnapshot.Type;

export const ServerListUsageLimitSourcesInput = Schema.Struct({
  forceRefresh: Schema.optionalKey(Schema.Boolean),
});
export type ServerListUsageLimitSourcesInput = typeof ServerListUsageLimitSourcesInput.Type;

export const ServerListUsageLimitSourcesResult = Schema.Struct({
  sources: Schema.Array(UsageLimitSourceSnapshot),
});
export type ServerListUsageLimitSourcesResult = typeof ServerListUsageLimitSourcesResult.Type;
