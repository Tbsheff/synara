import type { InlineVisualLeafBlock } from "@synara/contracts";

export type InlineVisualDiagramBlock = Extract<InlineVisualLeafBlock, { readonly type: "diagram" }>;

export interface PositionedDiagramNode {
  readonly id: string;
  readonly label: string;
  readonly detail: string | undefined;
  readonly shape: "box" | "pill" | "diamond";
  readonly tone: "neutral" | "accent" | "success" | "warning" | "danger";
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

const NODE_WIDTH = 156;
const NODE_HEIGHT = 56;
const DIAMOND_HEIGHT = 64;
const PAD = 20;
const LR_COL_GAP = 64;
const LR_ROW_GAP = 24;
const TD_COL_GAP = 32;
const TD_ROW_GAP = 56;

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

  // Bounded relaxation handles DAGs cleanly while staying safe on cycles.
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

export function layoutInlineVisualDiagram(block: InlineVisualDiagramBlock): DiagramLayout {
  const direction = block.direction ?? "LR";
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

  const slotHeight = DIAMOND_HEIGHT;
  const width =
    direction === "LR"
      ? PAD * 2 + layerCount * NODE_WIDTH + Math.max(0, layerCount - 1) * LR_COL_GAP
      : PAD * 2 + maxPerLayer * NODE_WIDTH + Math.max(0, maxPerLayer - 1) * TD_COL_GAP;
  const height =
    direction === "LR"
      ? PAD * 2 + maxPerLayer * slotHeight + Math.max(0, maxPerLayer - 1) * LR_ROW_GAP
      : PAD * 2 + layerCount * slotHeight + Math.max(0, layerCount - 1) * TD_ROW_GAP;

  const nodeById = new Map<string, PositionedDiagramNode>();
  const positionedNodes: PositionedDiagramNode[] = [];

  for (let layer = 0; layer < layerCount; layer += 1) {
    const items = layers.get(layer) ?? [];
    const span =
      direction === "LR"
        ? items.length * slotHeight + Math.max(0, items.length - 1) * LR_ROW_GAP
        : items.length * NODE_WIDTH + Math.max(0, items.length - 1) * TD_COL_GAP;
    const offsetStart =
      direction === "LR" ? Math.max(PAD, (height - span) / 2) : Math.max(PAD, (width - span) / 2);

    items.forEach((node, index) => {
      const shape = node.shape ?? "box";
      const h = shape === "diamond" ? DIAMOND_HEIGHT : NODE_HEIGHT;
      const x =
        direction === "LR"
          ? PAD + layer * (NODE_WIDTH + LR_COL_GAP)
          : offsetStart + index * (NODE_WIDTH + TD_COL_GAP);
      const y =
        direction === "LR"
          ? offsetStart + index * (slotHeight + LR_ROW_GAP) + (slotHeight - h) / 2
          : PAD + layer * (slotHeight + TD_ROW_GAP) + (slotHeight - h) / 2;
      const positioned: PositionedDiagramNode = {
        id: node.id,
        label: node.label,
        detail: node.detail,
        shape,
        tone: node.tone ?? "neutral",
        x,
        y,
        width: NODE_WIDTH,
        height: h,
        cx: x + NODE_WIDTH / 2,
        cy: y + h / 2,
      };
      nodeById.set(node.id, positioned);
      positionedNodes.push(positioned);
    });
  }

  const positionedEdges: PositionedDiagramEdge[] = [];
  block.edges.forEach((edge, index) => {
    const src = nodeById.get(edge.from);
    const dst = nodeById.get(edge.to);
    if (!src || !dst || src.id === dst.id) return;

    let x1: number;
    let y1: number;
    let x2: number;
    let y2: number;
    let path: string;

    if (direction === "LR") {
      const forward = dst.cx >= src.cx;
      if (forward) {
        x1 = src.x + src.width;
        y1 = src.cy;
        x2 = dst.x;
        y2 = dst.cy;
        const dx = Math.max(24, (x2 - x1) * 0.5);
        path = `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
      } else {
        x1 = src.cx;
        y1 = src.y + src.height;
        x2 = dst.cx;
        y2 = dst.y + dst.height;
        const bendY = Math.max(y1, y2) + 28;
        path = `M ${x1} ${y1} C ${x1} ${bendY}, ${x2} ${bendY}, ${x2} ${y2}`;
      }
    } else {
      const forward = dst.cy >= src.cy;
      if (forward) {
        x1 = src.cx;
        y1 = src.y + src.height;
        x2 = dst.cx;
        y2 = dst.y;
        const dy = Math.max(22, (y2 - y1) * 0.5);
        path = `M ${x1} ${y1} C ${x1} ${y1 + dy}, ${x2} ${y2 - dy}, ${x2} ${y2}`;
      } else {
        x1 = src.x + src.width;
        y1 = src.cy;
        x2 = dst.x + dst.width;
        y2 = dst.cy;
        const bendX = Math.max(x1, x2) + 28;
        path = `M ${x1} ${y1} C ${bendX} ${y1}, ${bendX} ${y2}, ${x2} ${y2}`;
      }
    }

    positionedEdges.push({
      key: `${edge.from}->${edge.to}:${index}`,
      from: edge.from,
      to: edge.to,
      label: edge.label,
      style: edge.style ?? "solid",
      path,
      labelX: (x1 + x2) / 2,
      labelY: (y1 + y2) / 2 - 6,
    });
  });

  return { width, height, nodes: positionedNodes, edges: positionedEdges };
}
