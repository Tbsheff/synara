import type { InlineVisualLeafBlock } from "@synara/contracts";

export type InlineVisualDiagramBlock = Extract<InlineVisualLeafBlock, { readonly type: "diagram" }>;

export interface PositionedDiagramNode {
  readonly id: string;
  readonly label: string;
  readonly detail: string | undefined;
  readonly shape: "box" | "pill" | "diamond";
  readonly tone: "neutral" | "accent" | "success" | "warning" | "danger";
  readonly layer: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly cx: number;
  readonly cy: number;
}

export interface PositionedDiagramEdge {
  readonly key: string;
  readonly from: string;
  readonly to: string;
  readonly label: string | undefined;
  readonly style: "solid" | "dashed";
  readonly path: string;
  readonly labelX: number;
  readonly labelY: number;
}

export interface DiagramLayout {
  readonly width: number;
  readonly height: number;
  readonly nodes: readonly PositionedDiagramNode[];
  readonly edges: readonly PositionedDiagramEdge[];
}

const PAD = 28;
const LR_COL_GAP = 84;
const LR_ROW_GAP = 28;
const TD_COL_GAP = 40;
const TD_ROW_GAP = 64;

function estimateNodeHeight(label: string, detail: string | undefined, width: number): number {
  const charsPerLine = Math.max(18, Math.floor((width - 28) / 6.8));
  const titleLines = Math.min(2, Math.max(1, Math.ceil(label.length / charsPerLine)));
  const detailLines = detail
    ? Math.min(3, Math.max(1, Math.ceil(detail.length / (charsPerLine + 4))))
    : 0;
  return 22 + titleLines * 17 + (detailLines > 0 ? 4 + detailLines * 14 : 0);
}

function assignNodeLayers(block: InlineVisualDiagramBlock): Map<string, number> {
  const nodeIds = new Set(block.nodes.map((node) => node.id));
  const incoming = new Map<string, string[]>();
  const outgoing = new Map<string, string[]>();
  for (const node of block.nodes) {
    incoming.set(node.id, []);
    outgoing.set(node.id, []);
  }
  for (const edge of block.edges) {
    if (!nodeIds.has(edge.from) || !nodeIds.has(edge.to) || edge.from === edge.to) continue;
    outgoing.get(edge.from)!.push(edge.to);
    incoming.get(edge.to)!.push(edge.from);
  }

  const layerById = new Map<string, number>();
  const queue: string[] = [];
  for (const node of block.nodes) {
    if ((incoming.get(node.id)?.length ?? 0) === 0) {
      layerById.set(node.id, 0);
      queue.push(node.id);
    }
  }
  if (queue.length === 0 && block.nodes[0]) {
    layerById.set(block.nodes[0].id, 0);
    queue.push(block.nodes[0].id);
  }

  const maxLayer = Math.max(0, block.nodes.length - 1);
  let steps = 0;
  const maxSteps = block.nodes.length * (block.edges.length + 2) + 8;
  while (queue.length > 0 && steps < maxSteps) {
    steps += 1;
    const current = queue.shift()!;
    const currentLayer = layerById.get(current) ?? 0;
    for (const next of outgoing.get(current) ?? []) {
      const candidate = Math.min(maxLayer, currentLayer + 1);
      const existing = layerById.get(next);
      if (existing === undefined || candidate > existing) {
        layerById.set(next, candidate);
        queue.push(next);
      }
    }
  }

  for (const node of block.nodes) {
    if (!layerById.has(node.id)) layerById.set(node.id, 0);
  }
  return layerById;
}

const diagramLayoutCache = new WeakMap<InlineVisualDiagramBlock, DiagramLayout>();

export function layoutInlineVisualDiagram(block: InlineVisualDiagramBlock): DiagramLayout {
  const cached = diagramLayoutCache.get(block);
  if (cached) return cached;
  const direction = block.direction ?? "LR";
  const nodeWidth = direction === "TD" ? 236 : 204;
  const layerById = assignNodeLayers(block);
  const layers = new Map<number, InlineVisualDiagramBlock["nodes"][number][]>();
  let maxLayer = 0;
  for (const node of block.nodes) {
    const layer = layerById.get(node.id) ?? 0;
    maxLayer = Math.max(maxLayer, layer);
    const list = layers.get(layer) ?? [];
    list.push(node);
    layers.set(layer, list);
  }

  const layerCount = maxLayer + 1;
  let maxPerLayer = 1;
  for (const list of layers.values()) {
    maxPerLayer = Math.max(maxPerLayer, list.length);
  }

  const heightById = new Map<string, number>();
  const layerMaxHeight: number[] = [];
  for (let layer = 0; layer < layerCount; layer += 1) {
    const items = layers.get(layer) ?? [];
    let maxH = 52;
    for (const node of items) {
      const h = estimateNodeHeight(node.label, node.detail, nodeWidth);
      heightById.set(node.id, h);
      maxH = Math.max(maxH, h);
    }
    layerMaxHeight.push(maxH);
  }

  // Reserve clean outer gutter if any edge skips a layer or loops back.
  let skipEdgeCount = 0;
  for (const edge of block.edges) {
    const fromLayer = layerById.get(edge.from);
    const toLayer = layerById.get(edge.to);
    if (fromLayer === undefined || toLayer === undefined) continue;
    if (toLayer - fromLayer > 1 || toLayer < fromLayer) skipEdgeCount += 1;
  }
  const extraGutter = skipEdgeCount > 0 ? 52 + Math.min(3, skipEdgeCount) * 24 : 0;

  const contentWidth =
    direction === "LR"
      ? layerCount * nodeWidth + Math.max(0, layerCount - 1) * LR_COL_GAP
      : maxPerLayer * nodeWidth + Math.max(0, maxPerLayer - 1) * TD_COL_GAP;

  let contentHeight = 0;
  if (direction === "TD") {
    contentHeight =
      layerMaxHeight.reduce((sum, h) => sum + h, 0) + Math.max(0, layerCount - 1) * TD_ROW_GAP;
  } else {
    for (let layer = 0; layer < layerCount; layer += 1) {
      const items = layers.get(layer) ?? [];
      const colH =
        items.reduce((sum, node) => sum + (heightById.get(node.id) ?? 56), 0) +
        Math.max(0, items.length - 1) * LR_ROW_GAP;
      contentHeight = Math.max(contentHeight, colH);
    }
  }

  const width = PAD * 2 + contentWidth + (direction === "TD" ? extraGutter : 0);
  const height = PAD * 2 + contentHeight + (direction === "LR" ? extraGutter : 0);

  const nodeById = new Map<string, PositionedDiagramNode>();
  const positionedNodes: PositionedDiagramNode[] = [];

  let cursorY = PAD;
  for (let layer = 0; layer < layerCount; layer += 1) {
    const items = layers.get(layer) ?? [];
    if (direction === "TD") {
      const rowH = layerMaxHeight[layer] ?? 56;
      const rowSpan = items.length * nodeWidth + Math.max(0, items.length - 1) * TD_COL_GAP;
      const startX = PAD + Math.max(0, (contentWidth - rowSpan) / 2);
      items.forEach((node, index) => {
        const h = heightById.get(node.id) ?? 56;
        const x = startX + index * (nodeWidth + TD_COL_GAP);
        const y = cursorY + (rowH - h) / 2;
        const positioned: PositionedDiagramNode = {
          id: node.id,
          label: node.label,
          detail: node.detail,
          shape: node.shape ?? "box",
          tone: node.tone ?? "neutral",
          layer,
          x,
          y,
          width: nodeWidth,
          height: h,
          cx: x + nodeWidth / 2,
          cy: y + h / 2,
        };
        nodeById.set(node.id, positioned);
        positionedNodes.push(positioned);
      });
      cursorY += rowH + TD_ROW_GAP;
    } else {
      const colH =
        items.reduce((sum, node) => sum + (heightById.get(node.id) ?? 56), 0) +
        Math.max(0, items.length - 1) * LR_ROW_GAP;
      let y = PAD + Math.max(0, (contentHeight - colH) / 2);
      const x = PAD + layer * (nodeWidth + LR_COL_GAP);
      for (const node of items) {
        const h = heightById.get(node.id) ?? 56;
        const positioned: PositionedDiagramNode = {
          id: node.id,
          label: node.label,
          detail: node.detail,
          shape: node.shape ?? "box",
          tone: node.tone ?? "neutral",
          layer,
          x,
          y,
          width: nodeWidth,
          height: h,
          cx: x + nodeWidth / 2,
          cy: y + h / 2,
        };
        nodeById.set(node.id, positioned);
        positionedNodes.push(positioned);
        y += h + LR_ROW_GAP;
      }
    }
  }

  const positionedEdges: PositionedDiagramEdge[] = [];
  let skipLaneIndex = 0;

  block.edges.forEach((edge, index) => {
    const src = nodeById.get(edge.from);
    const dst = nodeById.get(edge.to);
    if (!src || !dst || src.id === dst.id) return;

    const layerDelta = dst.layer - src.layer;
    let path: string;
    let labelX: number;
    let labelY: number;

    if (direction === "TD") {
      if (layerDelta === 1) {
        const x1 = src.cx;
        const y1 = src.y + src.height;
        const x2 = dst.cx;
        const y2 = dst.y;
        const midY = (y1 + y2) / 2;
        path =
          Math.abs(x1 - x2) < 2
            ? `M ${x1} ${y1} L ${x2} ${y2}`
            : `M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`;
        labelX = (x1 + x2) / 2;
        labelY = midY;
      } else {
        // Route skip-layer or backward edges cleanly along the right outer gutter.
        const laneX = PAD + contentWidth + 28 + skipLaneIndex * 24;
        skipLaneIndex += 1;
        const x1 = src.x + src.width;
        const y1 = src.cy;
        const x2 = dst.x + dst.width;
        const y2 = dst.cy;
        const r = 12;
        const dirY = y2 >= y1 ? 1 : -1;
        path = `M ${x1} ${y1} L ${laneX - r} ${y1} Q ${laneX} ${y1}, ${laneX} ${y1 + r * dirY} L ${laneX} ${y2 - r * dirY} Q ${laneX} ${y2}, ${laneX - r} ${y2} L ${x2} ${y2}`;
        labelX = laneX;
        labelY = (y1 + y2) / 2;
      }
    } else if (layerDelta === 1) {
      const x1 = src.x + src.width;
      const y1 = src.cy;
      const x2 = dst.x;
      const y2 = dst.cy;
      const midX = (x1 + x2) / 2;
      path =
        Math.abs(y1 - y2) < 2
          ? `M ${x1} ${y1} L ${x2} ${y2}`
          : `M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`;
      labelX = midX;
      labelY = (y1 + y2) / 2 - 10;
    } else {
      // Route skip-layer or backward edges cleanly along the bottom outer gutter.
      const laneY = PAD + contentHeight + 26 + skipLaneIndex * 24;
      skipLaneIndex += 1;
      const x1 = src.cx;
      const y1 = src.y + src.height;
      const x2 = dst.cx;
      const y2 = dst.y + dst.height;
      const r = 12;
      const dirX = x2 >= x1 ? 1 : -1;
      path = `M ${x1} ${y1} L ${x1} ${laneY - r} Q ${x1} ${laneY}, ${x1 + r * dirX} ${laneY} L ${x2 - r * dirX} ${laneY} Q ${x2} ${laneY}, ${x2} ${laneY - r} L ${x2} ${y2}`;
      labelX = (x1 + x2) / 2;
      labelY = laneY;
    }

    positionedEdges.push({
      key: `${edge.from}->${edge.to}:${index}`,
      from: edge.from,
      to: edge.to,
      label: edge.label,
      style: edge.style ?? "solid",
      path,
      labelX,
      labelY,
    });
  });

  const layout: DiagramLayout = { width, height, nodes: positionedNodes, edges: positionedEdges };
  diagramLayoutCache.set(block, layout);
  return layout;
}
