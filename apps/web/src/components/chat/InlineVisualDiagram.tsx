import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Maximize2 } from "~/lib/icons";
import { cn } from "~/lib/utils";
import { Button } from "../ui/button";
import { Dialog, DialogPanel, DialogPopup, DialogTitle } from "../ui/dialog";
import {
  diagramDiamondPath,
  layoutInlineVisualDiagram,
  shouldStackDiagramVertically,
  type DiagramLayout,
  type InlineVisualDiagramBlock,
  type PositionedDiagramEdge,
  type PositionedDiagramNode,
} from "./inlineVisualDiagram.logic";
import {
  InlineVisualScrollArea,
  toneBorderTint,
  toneColor,
  toneSurfaceTint,
} from "./InlineVisualSurface";

type DiagramHover =
  | { readonly kind: "node"; readonly id: string }
  | { readonly kind: "edge"; readonly key: string; readonly from: string; readonly to: string }
  | null;

const MIN_READABLE_SCALE = 0.92;

function isNodeHighlighted(nodeId: string, hover: DiagramHover, layout: DiagramLayout): boolean {
  if (hover === null) return true;
  if (hover.kind === "node") {
    return hover.id === nodeId || (layout.neighborIdsByNode.get(hover.id)?.has(nodeId) ?? false);
  }
  return hover.from === nodeId || hover.to === nodeId;
}

function isEdgeHighlighted(
  edge: PositionedDiagramEdge,
  hover: DiagramHover,
  layout: DiagramLayout,
): boolean {
  if (hover === null) return false;
  if (hover.kind === "node") {
    return layout.connectedEdgeKeysByNode.get(hover.id)?.has(edge.key) ?? false;
  }
  return hover.key === edge.key;
}

function DiagramNodeShape({
  node,
  fill,
  stroke,
  strokeWidth,
  active,
}: {
  readonly node: PositionedDiagramNode;
  readonly fill: string;
  readonly stroke: string;
  readonly strokeWidth: number;
  readonly active: boolean;
}) {
  if (node.shape === "diamond") {
    const path = diagramDiamondPath(node.x, node.y, node.width, node.height, 14);
    return (
      <>
        {active ? (
          <path
            d={diagramDiamondPath(node.x - 2, node.y - 2, node.width + 4, node.height + 4, 15)}
            fill="none"
            stroke="var(--chart-accent)"
            strokeOpacity={0.22}
            strokeWidth={3}
          />
        ) : null}
        <path
          d={path}
          fill={fill}
          stroke={stroke}
          strokeWidth={strokeWidth}
          strokeLinejoin="round"
        />
      </>
    );
  }
  const radius = node.shape === "pill" ? node.height / 2 : 10;
  return (
    <>
      {active ? (
        <rect
          x={node.x - 2}
          y={node.y - 2}
          width={node.width + 4}
          height={node.height + 4}
          rx={radius + 2}
          fill="none"
          stroke="var(--chart-accent)"
          strokeOpacity={0.22}
          strokeWidth={3}
        />
      ) : null}
      <rect
        x={node.x}
        y={node.y}
        width={node.width}
        height={node.height}
        rx={radius}
        fill={fill}
        stroke={stroke}
        strokeWidth={strokeWidth}
      />
    </>
  );
}

function resolveDiagramNodeStyle(node: PositionedDiagramNode, isPrimary: boolean) {
  const accent = node.tone === "neutral" ? null : toneColor(node.tone);
  const fill = accent
    ? toneSurfaceTint(node.tone, isPrimary ? 9 : 5)
    : node.shape === "pill"
      ? "color-mix(in srgb, var(--foreground) 3%, var(--background))"
      : "var(--surface)";
  const stroke = isPrimary
    ? (accent ?? "var(--chart-accent)")
    : accent
      ? toneBorderTint(node.tone, 32)
      : "color-mix(in srgb, var(--foreground) 13%, transparent)";
  const strokeWidth = isPrimary ? 1.65 : node.shape === "diamond" ? 1.25 : 1.1;
  return { accent, fill, stroke, strokeWidth };
}

function DiagramNodeGroup({
  node,
  focus,
  layout,
  onHoverChange,
}: {
  readonly node: PositionedDiagramNode;
  readonly focus: DiagramHover;
  readonly layout: DiagramLayout;
  readonly onHoverChange: (next: DiagramHover) => void;
}) {
  const isPrimary = focus?.kind === "node" && focus.id === node.id;
  const dimmed = focus !== null && !isNodeHighlighted(node.id, focus, layout);
  const { accent, fill, stroke, strokeWidth } = resolveDiagramNodeStyle(node, isPrimary);
  return (
    <g
      tabIndex={0}
      role="group"
      data-diagram-node-id={node.id}
      data-active={isPrimary ? "true" : undefined}
      aria-label={node.detail ? `${node.label}: ${node.detail}` : node.label}
      className="inline-visual-diagram-node cursor-default outline-none"
      style={{ opacity: dimmed ? 0.34 : 1 }}
      onPointerEnter={() => onHoverChange({ kind: "node", id: node.id })}
      onFocus={() => onHoverChange({ kind: "node", id: node.id })}
      onBlur={() => onHoverChange(null)}
    >
      <DiagramNodeShape
        node={node}
        fill={fill}
        stroke={stroke}
        strokeWidth={strokeWidth}
        active={isPrimary}
      />
      <foreignObject x={node.x} y={node.y} width={node.width} height={node.height}>
        <div
          className={cn(
            "flex h-full w-full flex-col items-center justify-center gap-0.5 py-1.5 text-center",
            node.shape === "diamond" ? "px-5" : "px-3",
          )}
        >
          <div className="line-clamp-2 flex items-center justify-center gap-1.5 text-ui-xs leading-[1.25] font-medium text-balance text-foreground">
            {accent ? (
              <span
                aria-hidden="true"
                className="size-1.5 shrink-0 rounded-full"
                style={{ background: accent }}
              />
            ) : null}
            <span>{node.label}</span>
          </div>
          {node.detail ? (
            <div
              className={cn(
                "line-clamp-3 text-ui-2xs leading-[1.35] text-muted-foreground",
                node.detail.length > 24 && "text-pretty",
              )}
            >
              {node.detail}
            </div>
          ) : null}
        </div>
      </foreignObject>
    </g>
  );
}

function DiagramSvg({
  layout,
  direction,
  title,
  markerPrefix,
  fitToContainer,
  hover,
  activeNodeId,
  onHoverChange,
}: {
  readonly layout: DiagramLayout;
  readonly direction: "LR" | "TD";
  readonly title: string | undefined;
  readonly markerPrefix: string;
  readonly fitToContainer: boolean;
  readonly hover: DiagramHover;
  readonly activeNodeId: string | null;
  readonly onHoverChange: (next: DiagramHover) => void;
}) {
  const defaultMarkerId = `${markerPrefix}-arrow`;
  const activeMarkerId = `${markerPrefix}-arrow-active`;
  const minReadableWidth = Math.round(layout.width * MIN_READABLE_SCALE);
  const focus: DiagramHover =
    hover ?? (activeNodeId !== null ? { kind: "node", id: activeNodeId } : null);

  return (
    <svg
      viewBox={`0 0 ${layout.width} ${layout.height}`}
      data-active-node-id={activeNodeId ?? undefined}
      data-diagram-orientation={direction}
      className={cn(
        "inline-visual-diagram-svg mx-auto block h-auto shrink-0 select-none",
        fitToContainer ? "w-full max-w-full" : "max-w-none",
      )}
      style={
        fitToContainer
          ? { maxWidth: layout.width }
          : { width: `clamp(${minReadableWidth}px, 100%, ${layout.width}px)` }
      }
      role="img"
      aria-label={title ?? "Diagram"}
      onPointerLeave={() => onHoverChange(null)}
    >
      <defs>
        <marker
          id={defaultMarkerId}
          viewBox="0 0 10 10"
          refX="8.2"
          refY="5"
          markerWidth="6.5"
          markerHeight="6.5"
          orient="auto-start-reverse"
        >
          <path
            d="M 1.5 1.8 L 8.5 5 L 1.5 8.2"
            fill="none"
            stroke="var(--muted-foreground)"
            strokeOpacity="0.8"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </marker>
        <marker
          id={activeMarkerId}
          viewBox="0 0 10 10"
          refX="8.2"
          refY="5"
          markerWidth="7"
          markerHeight="7"
          orient="auto-start-reverse"
        >
          <path
            d="M 1.5 1.8 L 8.5 5 L 1.5 8.2"
            fill="none"
            stroke="var(--chart-accent)"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </marker>
      </defs>
      {layout.edges.map((edge) => {
        const active = isEdgeHighlighted(edge, focus, layout);
        const dimmed = focus !== null && !active;
        const edgeStroke = active ? "var(--chart-accent)" : "var(--muted-foreground)";
        return (
          <g
            key={edge.key}
            className="inline-visual-diagram-edge cursor-pointer"
            style={{ opacity: dimmed ? 0.22 : 1 }}
            onPointerEnter={() =>
              onHoverChange({ kind: "edge", key: edge.key, from: edge.from, to: edge.to })
            }
          >
            <path d={edge.path} fill="none" stroke="transparent" strokeWidth={12} />
            <path
              d={edge.path}
              fill="none"
              stroke={edgeStroke}
              strokeOpacity={active ? 0.95 : 0.55}
              strokeWidth={active ? 1.9 : 1.35}
              strokeDasharray={edge.style === "dashed" ? "5 4" : undefined}
              strokeLinecap="round"
              markerEnd={`url(#${active ? activeMarkerId : defaultMarkerId})`}
            />
            {edge.label ? (
              <g transform={`translate(${edge.labelX}, ${edge.labelY})`}>
                <rect
                  x={-edge.labelWidth / 2}
                  y={-10}
                  width={edge.labelWidth}
                  height={20}
                  rx={10}
                  fill="var(--background)"
                  stroke={
                    active
                      ? "color-mix(in srgb, var(--chart-accent) 45%, transparent)"
                      : "var(--rule)"
                  }
                  strokeWidth={active ? 1.1 : 0.9}
                />
                <text
                  textAnchor="middle"
                  dominantBaseline="central"
                  y={0.5}
                  fill={active ? "var(--foreground)" : "var(--muted-foreground)"}
                  fontSize={11}
                  fontWeight={500}
                  style={{ fontFamily: "var(--font-sans)" }}
                >
                  {edge.label}
                </text>
              </g>
            ) : null}
          </g>
        );
      })}
      {layout.nodes.map((node) => (
        <DiagramNodeGroup
          key={node.id}
          node={node}
          focus={focus}
          layout={layout}
          onHoverChange={onHoverChange}
        />
      ))}
    </svg>
  );
}

export function InlineVisualDiagram({
  block,
  activeNodeId,
}: {
  readonly block: InlineVisualDiagramBlock;
  readonly activeNodeId?: string | null | undefined;
}) {
  const baseMarkerId = useId().replaceAll(":", "");
  const containerRef = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const [fitInDialog, setFitInDialog] = useState(true);
  const [overflows, setOverflows] = useState(false);
  const [hover, setHover] = useState<DiagramHover>(null);

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (el === null) return;
    const measure = () => {
      const next = Math.round(el.clientWidth);
      if (next > 0) {
        setContainerWidth((previous) => (previous === next ? previous : next));
      }
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const baseDirection: "LR" | "TD" = block.direction ?? "LR";
  const baseLayout = useMemo(() => layoutInlineVisualDiagram(block), [block]);
  const stackedVertically = shouldStackDiagramVertically(block, baseLayout.width, containerWidth);
  const inlineDirection: "LR" | "TD" = stackedVertically ? "TD" : baseDirection;
  const inlineLayout = useMemo(
    () =>
      stackedVertically ? layoutInlineVisualDiagram({ ...block, direction: "TD" }) : baseLayout,
    [stackedVertically, block, baseLayout],
  );
  const resolvedActiveNodeId =
    activeNodeId && inlineLayout.nodes.some((node) => node.id === activeNodeId)
      ? activeNodeId
      : null;

  return (
    <div ref={containerRef} className="group/diagram relative flex min-w-0 flex-col gap-2">
      {block.title ? (
        <div className="flex min-h-6 items-center justify-between gap-2">
          <div className="min-w-0 text-ui-xs font-medium text-balance text-muted-foreground">
            {block.title}
          </div>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            className={cn(
              "inline-visual-press inline-visual-hit-target-y h-6 shrink-0 gap-1 px-1.5 text-ui-xs whitespace-nowrap text-muted-foreground focus-visible:opacity-100",
              overflows
                ? "opacity-90 hover:opacity-100"
                : "opacity-0 group-hover/diagram:opacity-100",
            )}
            onClick={() => setExpanded(true)}
          >
            <Maximize2 className="-ms-0.5 size-3" strokeWidth={1.75} />
            <span>Expand</span>
          </Button>
        </div>
      ) : (
        <Button
          type="button"
          size="xs"
          variant="ghost"
          className={cn(
            "inline-visual-press inline-visual-hit-target-y absolute top-0 right-0 z-10 h-6 shrink-0 gap-1 px-1.5 text-ui-xs whitespace-nowrap text-muted-foreground focus-visible:opacity-100",
            overflows
              ? "opacity-90 hover:opacity-100"
              : "opacity-0 group-hover/diagram:opacity-100",
          )}
          onClick={() => setExpanded(true)}
        >
          <Maximize2 className="-ms-0.5 size-3" strokeWidth={1.75} />
          <span>Expand</span>
        </Button>
      )}
      <InlineVisualScrollArea scrollClassName="py-1" onOverflowChange={setOverflows}>
        <DiagramSvg
          layout={inlineLayout}
          direction={inlineDirection}
          title={block.title}
          markerPrefix={`synara-${baseMarkerId}-inline`}
          fitToContainer={stackedVertically}
          hover={hover}
          activeNodeId={resolvedActiveNodeId}
          onHoverChange={setHover}
        />
      </InlineVisualScrollArea>
      <Dialog open={expanded} onOpenChange={setExpanded}>
        <DialogPopup
          className="max-w-[min(76rem,calc(100vw-2rem))] gap-0 overflow-hidden p-4"
          bottomStickOnMobile={false}
          aria-label={block.title ?? "Expanded diagram"}
        >
          <div className="mb-3 flex items-center justify-between gap-3 pe-8">
            <DialogTitle className="m-0 min-w-0 text-ui font-medium text-balance text-foreground">
              {block.title ?? "Diagram"}
            </DialogTitle>
            <div className="flex shrink-0 items-center gap-2.5">
              <span
                aria-live="polite"
                className="text-ui-xs whitespace-nowrap text-muted-foreground"
              >
                {fitInDialog ? "Fitted" : "Actual size"}
              </span>
              <Button
                type="button"
                size="xs"
                variant="outline"
                className="inline-visual-press inline-visual-hit-target whitespace-nowrap"
                onClick={() => setFitInDialog((previous) => !previous)}
              >
                {fitInDialog ? "100%" : "Fit"}
              </Button>
            </div>
          </div>
          <DialogPanel className="p-0" scrollFade={false}>
            <InlineVisualScrollArea scrollClassName="py-2">
              <DiagramSvg
                layout={baseLayout}
                direction={baseDirection}
                title={block.title}
                markerPrefix={`synara-${baseMarkerId}-dialog`}
                fitToContainer={fitInDialog}
                hover={hover}
                activeNodeId={resolvedActiveNodeId}
                onHoverChange={setHover}
              />
            </InlineVisualScrollArea>
          </DialogPanel>
        </DialogPopup>
      </Dialog>
    </div>
  );
}
