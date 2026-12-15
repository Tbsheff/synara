import { useId, useMemo, useState } from "react";
import { Maximize2 } from "~/lib/icons";
import { Button } from "../ui/button";
import { Dialog, DialogPanel, DialogPopup, DialogTitle } from "../ui/dialog";
import {
  layoutInlineVisualDiagram,
  type InlineVisualDiagramBlock,
} from "./inlineVisualDiagram.logic";
import { toneColor } from "./InlineVisualSurface";

export function InlineVisualDiagram({ block }: { readonly block: InlineVisualDiagramBlock }) {
  const baseMarkerId = useId().replaceAll(":", "");
  const [expanded, setExpanded] = useState(false);
  const layout = useMemo(() => layoutInlineVisualDiagram(block), [block]);

  const minReadableWidth = Math.round(layout.width * 0.78);

  const renderSvg = (suffix: string) => {
    const markerId = `synara-arrow-${baseMarkerId}-${suffix}`;
    return (
      <svg
        viewBox={`0 0 ${layout.width} ${layout.height}`}
        className="mx-auto block h-auto max-w-full shrink-0"
        style={{ width: layout.width, minWidth: minReadableWidth }}
        role="img"
        aria-label={block.title ?? "Diagram"}
      >
        <defs>
          <marker
            id={markerId}
            viewBox="0 0 10 10"
            refX="8.5"
            refY="5"
            markerWidth="6.5"
            markerHeight="6.5"
            orient="auto-start-reverse"
          >
            <path
              d="M 1 1.5 L 8.5 5 L 1 8.5"
              fill="none"
              stroke="var(--muted-foreground)"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </marker>
        </defs>
        {layout.edges.map((edge) => (
          <g key={edge.key}>
            <path
              d={edge.path}
              fill="none"
              stroke="var(--muted-foreground)"
              strokeOpacity={0.65}
              strokeWidth={1.5}
              strokeDasharray={edge.style === "dashed" ? "5 4" : undefined}
              markerEnd={`url(#${markerId})`}
            />
            {edge.label ? (
              <g transform={`translate(${edge.labelX}, ${edge.labelY})`}>
                <rect
                  x={-Math.max(22, edge.label.length * 3.3 + 9)}
                  y={-10}
                  width={Math.max(44, edge.label.length * 6.6 + 18)}
                  height={20}
                  rx={10}
                  fill="var(--background)"
                  stroke="var(--border)"
                  strokeWidth={0.9}
                />
                <text
                  textAnchor="middle"
                  dominantBaseline="central"
                  y={0.5}
                  fill="var(--muted-foreground)"
                  fontSize={11}
                  fontWeight={500}
                >
                  {edge.label}
                </text>
              </g>
            ) : null}
          </g>
        ))}
        {layout.nodes.map((node) => {
          const accent = node.tone === "neutral" ? null : toneColor(node.tone);
          const stroke = accent ?? "var(--border)";
          const fill = accent ? `color-mix(in srgb, ${accent} 10%, var(--card))` : "var(--card)";
          const isDecision = node.shape === "diamond";
          const radius = node.shape === "pill" ? node.height / 2 : isDecision ? 14 : 11;
          return (
            <g key={node.id}>
              <rect
                x={node.x}
                y={node.y}
                width={node.width}
                height={node.height}
                rx={radius}
                fill={fill}
                stroke={stroke}
                strokeWidth={isDecision ? 1.5 : 1.15}
                strokeDasharray={isDecision ? "5 3" : undefined}
              />
              <foreignObject x={node.x} y={node.y} width={node.width} height={node.height}>
                <div className="flex h-full w-full flex-col items-center justify-center gap-0.5 px-3 py-1.5 text-center">
                  <div className="line-clamp-2 flex items-center justify-center gap-1 text-ui-xs leading-tight font-medium text-foreground">
                    {isDecision ? (
                      <span aria-hidden="true" className="text-muted-foreground">
                        ◇
                      </span>
                    ) : null}
                    <span>{node.label}</span>
                  </div>
                  {node.detail ? (
                    <div className="line-clamp-3 text-ui-xs leading-snug text-muted-foreground">
                      {node.detail}
                    </div>
                  ) : null}
                </div>
              </foreignObject>
            </g>
          );
        })}
      </svg>
    );
  };

  return (
    <div className="group/diagram relative flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        {block.title ? (
          <div className="text-ui-xs font-medium text-muted-foreground">{block.title}</div>
        ) : (
          <span />
        )}
        <Button
          type="button"
          size="xs"
          variant="ghost"
          className="h-6 px-1.5 text-ui-xs text-muted-foreground opacity-0 transition-opacity group-hover/diagram:opacity-100 focus-visible:opacity-100"
          onClick={() => setExpanded(true)}
        >
          <Maximize2 className="size-3" />
          <span>Expand</span>
        </Button>
      </div>
      <div className="overflow-x-auto overscroll-x-contain py-1">{renderSvg("inline")}</div>
      <Dialog open={expanded} onOpenChange={setExpanded}>
        <DialogPopup
          className="max-w-[min(72rem,calc(100vw-2rem))] gap-0 overflow-hidden p-4"
          bottomStickOnMobile={false}
          aria-label={block.title ?? "Expanded diagram"}
        >
          {block.title ? (
            <DialogTitle className="mb-3 text-ui font-medium text-foreground">
              {block.title}
            </DialogTitle>
          ) : null}
          <DialogPanel className="p-0" scrollFade={false}>
            <div className="overflow-x-auto overscroll-x-contain py-2">{renderSvg("dialog")}</div>
          </DialogPanel>
        </DialogPopup>
      </Dialog>
    </div>
  );
}
