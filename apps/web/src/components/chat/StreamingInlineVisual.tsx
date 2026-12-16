import { memo, useContext, useId, useMemo } from "react";
import { ArcTextShimmer } from "./arc/ArcTextShimmer";
import { InlineVisualSpecView } from "./InlineVisualBlocks";
import { InlineVisualActionsContext } from "./inlineVisualEmbedContext";
import { parseStreamingInlineVisual } from "./streamingInlineVisual.logic";

export const StreamingInlineVisual = memo(function StreamingInlineVisual({
  code,
  isStreaming,
  cwd,
}: {
  readonly code: string;
  readonly isStreaming: boolean;
  readonly cwd: string | undefined;
}) {
  const fallbackId = useId();
  const contextActions = useContext(InlineVisualActionsContext);
  const parsed = useMemo(() => parseStreamingInlineVisual(code, isStreaming), [code, isStreaming]);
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
