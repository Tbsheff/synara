import { memo, useContext, useDeferredValue, useId, useMemo } from "react";
import { ArcTextShimmer } from "./arc/ArcTextShimmer";
import { InlineVisualSpecView } from "./InlineVisualBlocks";
import { InlineVisualActionsContext } from "./inlineVisualEmbedContext";
import {
  parseStreamingInlineVisual,
  type ParsedStreamingInlineVisual,
} from "./streamingInlineVisual.logic";

export const StreamingInlineVisual = memo(function StreamingInlineVisual({
  code,
  isStreaming,
  cwd,
  visualKey,
  settledParsed,
}: {
  readonly code: string;
  readonly isStreaming: boolean;
  readonly cwd: string | undefined;
  readonly visualKey?: string | undefined;
  readonly settledParsed?: ParsedStreamingInlineVisual | null;
}) {
  const fallbackId = useId();
  const contextActions = useContext(InlineVisualActionsContext);
  const deferredCode = useDeferredValue(code);
  const effectiveCode = isStreaming ? deferredCode : code;
  const parsed = useMemo(() => {
    if (!isStreaming && settledParsed !== undefined) {
      return settledParsed;
    }
    return parseStreamingInlineVisual(effectiveCode, isStreaming);
  }, [effectiveCode, isStreaming, settledParsed]);
  const actions = useMemo(
    () => ({
      threadId: contextActions?.threadId,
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
        visualId={visualKey !== undefined ? `synara-ui:${visualKey}` : `synara-ui-${fallbackId}`}
        title={parsed.title}
        spec={parsed.spec}
        actions={actions}
        isStreaming={isStreaming}
      />
    </div>
  );
});
