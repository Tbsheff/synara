import { createHash } from "node:crypto";

import type { ServerListUsageLimitSourcesResult } from "@synara/contracts";
import { Effect } from "effect";

import { ServerSettingsService } from "../serverSettings";
import { readUsageLimitSource, usageSourceFromConfig } from "./read";

const CACHE_TTL_MS = 20_000;

const cache = new Map<
  string,
  { readonly at: number; readonly fingerprint: string; readonly snapshot: ServerListUsageLimitSourcesResult["sources"][number] }
>();

export function resetUsageLimitSourceCacheForTests(): void {
  cache.clear();
}

export const listUsageLimitSources = Effect.fn("listUsageLimitSources")(function* (input: {
  readonly forceRefresh?: boolean | undefined;
}) {
  const settingsService = yield* ServerSettingsService;
  const settings = yield* settingsService.getSettings;
  const now = Date.now();
  const sources: Array<ServerListUsageLimitSourcesResult["sources"][number]> = [];

  for (const [id, config] of Object.entries(settings.usageLimitSources)) {
    const fingerprint = `${config.kind}\n${config.url}\n${config.enabled}\n${hashKey(config.managementKey)}`;
    const cached = cache.get(id);
    if (
      input.forceRefresh !== true &&
      cached !== undefined &&
      cached.fingerprint === fingerprint &&
      now - cached.at < CACHE_TTL_MS
    ) {
      sources.push(cached.snapshot);
      continue;
    }
    const snapshot = yield* Effect.promise(() =>
      readUsageLimitSource(usageSourceFromConfig(id, config)),
    );
    cache.set(id, { at: now, fingerprint, snapshot });
    sources.push(snapshot);
  }

  for (const id of cache.keys()) {
    if (!Object.hasOwn(settings.usageLimitSources, id)) cache.delete(id);
  }

  return { sources };
});

function hashKey(key: string): string {
  return createHash("sha256").update(key).digest("hex").slice(0, 16);
}
