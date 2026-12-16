import { useEffect, useState } from "react";
import { subscribeSharedVisibleClock } from "../lib/visibleInterval";

export function useNowMs(
  enabled: boolean,
  intervalMs = 1_000,
  options?: { whileHidden?: boolean },
): number {
  const whileHidden = options?.whileHidden ?? false;
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!enabled) {
      return;
    }
    const tick = () => {
      setNowMs(Date.now());
    };
    return subscribeSharedVisibleClock(intervalMs, tick, {
      whileHidden,
      pauseWhenUnfocused: !whileHidden,
    });
  }, [enabled, intervalMs, whileHidden]);

  return nowMs;
}
