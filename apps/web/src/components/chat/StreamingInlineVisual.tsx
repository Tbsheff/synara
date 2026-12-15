import { useContext, useId, useMemo } from "react";
import { InlineVisualSpecView } from "./InlineVisualBlocks";
import { InlineVisualActionsContext } from "./inlineVisualEmbedContext";
import { parseStreamingInlineVisual } from "./streamingInlineVisual.logic";

export function StreamingInlineVisual({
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
        className="h-24 animate-pulse rounded-2xl border border-border/40 bg-[color:color-mix(in_srgb,var(--foreground)_3%,transparent)]"
      />
    );
  }

  return (
    <div className={parsed.partial ? "transition-opacity duration-150" : undefined}>
      <InlineVisualSpecView
        visualId={`synara-ui-${fallbackId}`}
        title={parsed.title}
        spec={parsed.spec}
        actions={actions}
      />
    </div>
  );
}
