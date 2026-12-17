import { useMemo, useState } from "react";

import {
  computeStableMessagesTimelineRows,
  deriveMessagesTimelineRowsIncremental,
  type MessagesTimelineRow,
  type MessagesTimelineRowsCache,
  type MessagesTimelineRowsInput,
  type StableMessagesTimelineRowsState,
} from "./MessagesTimeline.logic";

export function useTimelineRows(
  input: MessagesTimelineRowsInput,
  scopeKey: string | undefined,
): MessagesTimelineRow[] {
  const [cacheToken] = useState<object>(() => ({}));

  return useMemo(
    () => reconcileTimelineRows(cacheToken, input, scopeKey),
    [cacheToken, input, scopeKey],
  );
}

type TimelineRowsCache = {
  derivation: MessagesTimelineRowsCache | null;
  stable: StableMessagesTimelineRowsState;
};

const timelineRowsCacheByToken = new WeakMap<object, TimelineRowsCache>();

function reconcileTimelineRows(
  token: object,
  input: MessagesTimelineRowsInput,
  scopeKey: string | undefined,
): MessagesTimelineRow[] {
  let cache = timelineRowsCacheByToken.get(token);
  if (!cache) {
    cache = {
      derivation: null,
      stable: { byId: new Map<string, MessagesTimelineRow>(), result: [] },
    };
    timelineRowsCacheByToken.set(token, cache);
  }
  const derivation = deriveMessagesTimelineRowsIncremental(input, cache.derivation, scopeKey);
  const stable = computeStableMessagesTimelineRows(derivation.rows, cache.stable);
  cache.derivation = derivation.cache;
  cache.stable = stable;
  return stable.result;
}
