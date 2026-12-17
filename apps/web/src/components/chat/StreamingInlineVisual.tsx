import { memo, useContext, useEffect, useId, useMemo, useRef, useState } from "react";
import { ArcTextShimmer } from "./arc/ArcTextShimmer";
import { InlineVisualSpecView } from "./InlineVisualBlocks";
import { InlineVisualActionsContext } from "./inlineVisualEmbedContext";
import {
  parseStreamingInlineVisual,
  type ParsedStreamingInlineVisual,
} from "./streamingInlineVisual.logic";

const STREAMING_VISUAL_THROTTLE_MS = 180;

function useThrottledVisualCode(code: string, isStreaming: boolean): string {
  const [throttled, setThrottled] = useState(code);
  const lastEmitAtRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  const latestRef = useRef(code);

  // react-doctor-disable-next-line react-doctor/effect-needs-cleanup
  useEffect(() => {
    latestRef.current = code;
    const clearTimer = () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
    if (!isStreaming) {
      clearTimer();
      lastEmitAtRef.current = 0;
      setThrottled(code);
      return;
    }
    const now = performance.now();
    const elapsed =
      lastEmitAtRef.current === 0 ? STREAMING_VISUAL_THROTTLE_MS : now - lastEmitAtRef.current;
    if (elapsed >= STREAMING_VISUAL_THROTTLE_MS) {
      clearTimer();
      lastEmitAtRef.current = now;
      setThrottled(code);
      return;
    }
    if (timerRef.current !== null) {
      return;
    }
    timerRef.current = window.setTimeout(
      () => {
        timerRef.current = null;
        lastEmitAtRef.current = performance.now();
        setThrottled(latestRef.current);
      },
      Math.max(0, STREAMING_VISUAL_THROTTLE_MS - elapsed),
    );
  }, [code, isStreaming]);

  useEffect(
    () => () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    },
    [],
  );

  return isStreaming ? throttled : code;
}
export const StreamingInlineVisual = memo(function StreamingInlineVisual({
  code,
  isStreaming,
  cwd,
  settledParsed,
}: {
  readonly code: string;
  readonly isStreaming: boolean;
  readonly cwd: string | undefined;
  readonly settledParsed?: ParsedStreamingInlineVisual | null;
}) {
  const fallbackId = useId();
  const contextActions = useContext(InlineVisualActionsContext);
  const effectiveCode = useThrottledVisualCode(code, isStreaming);
  const parsed = useMemo(() => {
    if (!isStreaming && settledParsed !== undefined) {
      return settledParsed;
    }
    return parseStreamingInlineVisual(effectiveCode, isStreaming);
  }, [effectiveCode, isStreaming, settledParsed]);
  const actions = useMemo(
    () => ({
      cwd: contextActions?.cwd ?? cwd,
      onSendChoice: contextActions?.onSendChoice,
      onOpenThread: contextActions?.onOpenThread,
    }),
    [contextActions, cwd],
  );

  if (!parsed) {
    if (!isStreaming) return null;
    return (
      <div role="status" aria-label="Rendering visual" className="py-2">
        <ArcTextShimmer>Building visual…</ArcTextShimmer>
      </div>
    );
  }

  return (
    <div className="[contain:layout_style]">
      <InlineVisualSpecView
        visualId={`synara-ui-${fallbackId}`}
        title={parsed.title}
        spec={parsed.spec}
        actions={actions}
      />
    </div>
  );
});
