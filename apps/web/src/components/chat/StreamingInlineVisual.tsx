import { memo, useContext, useId, useMemo } from "react";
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
      <div
        role="status"
        aria-label="Rendering visual"
        className="flex h-24 flex-col justify-center gap-2.5 rounded-2xl border border-[var(--rule)] bg-[var(--surface)] px-5"
      >
        <div className="h-3 w-1/3 animate-pulse rounded-full bg-[var(--chart-grid)]" />
        <div className="h-2.5 w-2/3 animate-pulse rounded-full bg-[var(--chart-grid)]" />
      </div>
    );
  }

  return (
    <div className="inline-visual-stream-enter [contain:layout_style]">
      <InlineVisualSpecView
        visualId={`synara-ui-${fallbackId}`}
        title={parsed.title}
        spec={parsed.spec}
        actions={actions}
      />
    </div>
  );
});
