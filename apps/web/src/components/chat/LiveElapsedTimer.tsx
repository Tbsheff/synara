import { useEffect, useRef } from "react";

import { formatClockElapsed } from "../../session-logic";
import { subscribeSharedVisibleClock } from "../../lib/visibleInterval";

function formatElapsedNow(startIso: string): string {
  return formatClockElapsed(startIso, new Date().toISOString()) ?? "0s";
}

export function LiveElapsedTimer({ startedAt }: { startedAt: string }) {
  const textRef = useRef<HTMLSpanElement>(null);
  const initialText = formatElapsedNow(startedAt);

  useEffect(() => {
    const updateText = () => {
      if (textRef.current) {
        textRef.current.textContent = formatElapsedNow(startedAt);
      }
    };
    updateText();
    return subscribeSharedVisibleClock(1000, updateText, { pauseWhenUnfocused: true });
  }, [startedAt]);

  return <span ref={textRef}>{initialText}</span>;
}
