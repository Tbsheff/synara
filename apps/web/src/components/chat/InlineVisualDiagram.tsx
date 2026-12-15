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
      <div className="overflow-x-auto rounded-xl border border-border/50 bg-[color:color-mix(in_srgb,var(--foreground)_2%,transparent)] p-2">
        <svg
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          className="block h-auto max-w-full"
          style={{ minWidth: Math.min(layout.width, 520), width: layout.width }}
          role="img"
          aria-label={block.title ?? "Diagram"}
        >
          <defs>
            <marker
              id={markerId}
              viewBox="0 0 10 10"
              refX="8.5"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="var(--muted-foreground)" />
            </marker>
          </defs>
          {layout.edges.map((edge) => (
            <g key={edge.key}>
              <path
                d={edge.path}
                fill="none"
                stroke="var(--muted-foreground)"
                strokeOpacity={0.75}
                strokeWidth={1.5}
                strokeDasharray={edge.style === "dashed" ? "4 4" : undefined}
                markerEnd={`url(#${markerId})`}
              />
              {edge.label ? (
                <g transform={`translate(${edge.labelX}, ${edge.labelY})`}>
                  <rect
                    x={-Math.max(24, edge.label.length * 3.4 + 8)}
                    y={-10}
                    width={Math.max(48, edge.label.length * 6.8 + 16)}
                    height={16}
                    rx={8}
                    fill="var(--background)"
                    stroke="var(--border)"
                    strokeWidth={0.8}
                  />
                  <text
                    textAnchor="middle"
                    dominantBaseline="central"
                    y={-2}
                    fill="var(--muted-foreground)"
                    fontSize={10.5}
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
            const fill = accent
              ? `color-mix(in srgb, ${accent} 10%, var(--background))`
              : "var(--card)";
            const diamondPoints = `${node.cx},${node.y} ${node.x + node.width},${node.cy} ${node.cx},${node.y + node.height} ${node.x},${node.cy}`;
            return (
              <g key={node.id}>
                {node.shape === "diamond" ? (
                  <polygon points={diamondPoints} fill={fill} stroke={stroke} strokeWidth={1.25} />
                ) : (
                  <rect
                    x={node.x}
                    y={node.y}
                    width={node.width}
                    height={node.height}
                    rx={node.shape === "pill" ? node.height / 2 : 10}
                    fill={fill}
                    stroke={stroke}
                    strokeWidth={1.25}
                  />
                )}
                <text
                  x={node.cx}
                  y={node.detail ? node.cy - 6 : node.cy}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fill="var(--foreground)"
                  fontSize={12}
                  fontWeight={550}
                >
                  {node.label.length > 22 ? `${node.label.slice(0, 21)}…` : node.label}
                </text>
                {node.detail ? (
                  <text
                    x={node.cx}
                    y={node.cy + 10}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fill="var(--muted-foreground)"
                    fontSize={10.5}
                  >
                    {node.detail.length > 24 ? `${node.detail.slice(0, 23)}…` : node.detail}
                  </text>
                ) : null}
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
