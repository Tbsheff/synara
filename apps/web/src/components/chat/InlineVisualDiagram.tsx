import { useId, useMemo } from "react";
import {
  layoutInlineVisualDiagram,
  type InlineVisualDiagramBlock,
} from "./inlineVisualDiagram.logic";
import { toneColor } from "./InlineVisualSurface";

export function InlineVisualDiagram({ block }: { readonly block: InlineVisualDiagramBlock }) {
  const markerId = `synara-arrow-${useId().replaceAll(":", "")}`;
  const layout = useMemo(() => layoutInlineVisualDiagram(block), [block]);

  return (
    <div className="flex flex-col gap-2">
      {block.title ? (
        <div className="text-ui-xs font-medium text-muted-foreground">{block.title}</div>
      ) : null}
      <div className="flex justify-center overflow-x-auto rounded-xl border border-border/45 bg-[color:color-mix(in_srgb,var(--foreground)_2%,transparent)] px-3 py-4">
        <svg
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          className="block h-auto max-w-full"
          style={{ width: layout.width }}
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
      </div>
    </div>
  );
}
