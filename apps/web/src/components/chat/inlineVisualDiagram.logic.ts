import type { InlineVisualLeafBlock } from "@synara/contracts";

export type InlineVisualDiagramBlock = Extract<InlineVisualLeafBlock, { readonly type: "diagram" }>;
type DiagramNodeInput = InlineVisualDiagramBlock["nodes"][number];
type DiagramEdgeInput = InlineVisualDiagramBlock["edges"][number];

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
  readonly labelWidth: number;
}

export interface DiagramLayout {
  readonly width: number;
  readonly height: number;
  readonly nodes: readonly PositionedDiagramNode[];
  readonly edges: readonly PositionedDiagramEdge[];
  readonly neighborIdsByNode: ReadonlyMap<string, ReadonlySet<string>>;
  readonly connectedEdgeKeysByNode: ReadonlyMap<string, ReadonlySet<string>>;
}

const PAD = 16;
const LR_COL_GAP = 64;
const LR_ROW_GAP = 22;
const TD_COL_GAP = 32;
const TD_ROW_GAP = 48;
const ARROW_CLEARANCE = 2.5;

function estimateNodeWidth(
  label: string,
  detail: string | undefined,
  shape: "box" | "pill" | "diamond",
  direction: "LR" | "TD",
): number {
  const minW = direction === "TD" ? 172 : 164;
  const maxW = direction === "TD" ? 252 : 244;
  const shapePad = shape === "diamond" ? 44 : shape === "pill" ? 42 : 34;
  const labelW = label.length * 8.6 + shapePad;
  const detailW = detail ? Math.min(detail.length, 32) * 7.6 + shapePad : 0;
  return Math.round(Math.max(minW, Math.min(maxW, Math.max(labelW, detailW))));
}

function estimateNodeHeight(
  label: string,
  detail: string | undefined,
  width: number,
  shape: "box" | "pill" | "diamond",
): number {
  const innerPad = shape === "diamond" ? 42 : 28;
  const charsPerLine = Math.max(12, Math.floor((width - innerPad) / 7.8));
  const titleLines = Math.min(
    2,
    Math.max(1, Math.ceil(label.length / Math.max(10, charsPerLine - 1))),
  );
  const detailLines = detail
    ? Math.min(3, Math.max(1, Math.ceil(detail.length / Math.max(12, charsPerLine))))
    : 0;
  const base = 24 + titleLines * 19 + (detailLines > 0 ? 5 + detailLines * 16 : 0);
  return Math.max(54, base + (shape === "diamond" ? 10 : 0));
}

function buildAcyclicGraph(block: InlineVisualDiagramBlock): {
  readonly dagIncoming: Map<string, string[]>;
  readonly dagOutgoing: Map<string, string[]>;
} {
  const nodeIds = new Set(block.nodes.map((node) => node.id));
  const rawOutgoing = new Map<string, string[]>();
  const state = new Map<string, 0 | 1 | 2>();
  const dagIncoming = new Map<string, string[]>();
  const dagOutgoing = new Map<string, string[]>();

  for (const node of block.nodes) {
    rawOutgoing.set(node.id, []);
    state.set(node.id, 0);
    dagIncoming.set(node.id, []);
    dagOutgoing.set(node.id, []);
  }
  for (const edge of block.edges) {
    if (nodeIds.has(edge.from) && nodeIds.has(edge.to) && edge.from !== edge.to) {
      rawOutgoing.get(edge.from)!.push(edge.to);
    }
  }

  const visit = (id: string) => {
    state.set(id, 1);
    for (const next of rawOutgoing.get(id) ?? []) {
      const nextState = state.get(next) ?? 0;
      if (nextState === 1) continue;
      dagOutgoing.get(id)!.push(next);
      dagIncoming.get(next)!.push(id);
      if (nextState === 0) visit(next);
    }
    state.set(id, 2);
  };

  for (const node of block.nodes) {
    if (state.get(node.id) === 0) visit(node.id);
  }
  return { dagIncoming, dagOutgoing };
}

function assignNodeLayers(block: InlineVisualDiagramBlock): Map<string, number> {
  const { dagIncoming, dagOutgoing } = buildAcyclicGraph(block);
  const inDegree = new Map<string, number>();
  const layerById = new Map<string, number>();
  const queue: string[] = [];

  for (const node of block.nodes) {
    const deg = dagIncoming.get(node.id)?.length ?? 0;
    inDegree.set(node.id, deg);
    if (deg === 0) {
      layerById.set(node.id, 0);
      queue.push(node.id);
    }
  }

  while (queue.length > 0) {
    const current = queue.shift()!;
    const nextLayer = (layerById.get(current) ?? 0) + 1;
    for (const next of dagOutgoing.get(current) ?? []) {
      if (nextLayer > (layerById.get(next) ?? 0)) layerById.set(next, nextLayer);
      const remaining = (inDegree.get(next) ?? 1) - 1;
      inDegree.set(next, remaining);
      if (remaining === 0) queue.push(next);
    }
  }

  for (const node of block.nodes) {
    if (!layerById.has(node.id)) layerById.set(node.id, 0);
  }
  return layerById;
}

function barycenterScore(
  linked: readonly string[] | undefined,
  orderIndex: ReadonlyMap<string, number>,
  fallback: number,
): number {
  if (!linked || linked.length === 0) return fallback;
  let sum = 0;
  let count = 0;
  for (const id of linked) {
    const idx = orderIndex.get(id);
    if (idx !== undefined) {
      sum += idx;
      count += 1;
    }
  }
  return count > 0 ? sum / count : fallback;
}

function orderLayersBarycenter(
  layers: Map<number, DiagramNodeInput[]>,
  layerCount: number,
  block: InlineVisualDiagramBlock,
): void {
  if (layerCount <= 1) return;
  const incoming = new Map<string, string[]>();
  const outgoing = new Map<string, string[]>();
  for (const edge of block.edges) {
    if (edge.from === edge.to) continue;
    const out = outgoing.get(edge.from) ?? [];
    out.push(edge.to);
    outgoing.set(edge.from, out);
    const inc = incoming.get(edge.to) ?? [];
    inc.push(edge.from);
    incoming.set(edge.to, inc);
  }

  const orderIndex = new Map<string, number>();
  const syncOrder = (layer: number) => {
    layers.get(layer)?.forEach((node, idx) => orderIndex.set(node.id, idx));
  };
  for (let l = 0; l < layerCount; l += 1) syncOrder(l);

  const sortLayer = (layer: number, neighbors: Map<string, string[]>) => {
    const list = layers.get(layer);
    if (!list || list.length <= 1) return;
    const scores = new Map<string, number>();
    list.forEach((node, fallbackIdx) => {
      scores.set(node.id, barycenterScore(neighbors.get(node.id), orderIndex, fallbackIdx));
    });
    list.sort((a, b) => (scores.get(a.id) ?? 0) - (scores.get(b.id) ?? 0));
    syncOrder(layer);
  };

  for (let l = 1; l < layerCount; l += 1) sortLayer(l, incoming);
  for (let l = layerCount - 2; l >= 0; l -= 1) sortLayer(l, outgoing);
}

interface MeasuredDiagram {
  readonly widthById: Map<string, number>;
  readonly heightById: Map<string, number>;
  readonly layerWidth: number[];
  readonly layerMaxHeight: number[];
  readonly lrColGaps: number[];
  readonly contentWidth: number;
  readonly contentHeight: number;
  readonly width: number;
  readonly height: number;
}

function computeLrColumnGaps(
  layerCount: number,
  block: InlineVisualDiagramBlock,
  layerById: ReadonlyMap<string, number>,
): number[] {
  const gaps: number[] = [];
  for (let layer = 0; layer < layerCount - 1; layer += 1) {
    let maxLabelW = 0;
    for (const edge of block.edges) {
      if (!edge.label) continue;
      if (layerById.get(edge.from) === layer && layerById.get(edge.to) === layer + 1) {
        maxLabelW = Math.max(maxLabelW, edge.label.length * 6.4 + 26);
      }
    }
    gaps.push(Math.max(LR_COL_GAP, Math.min(132, Math.round(maxLabelW + 20))));
  }
  return gaps;
}

function countSkipEdges(
  edges: readonly DiagramEdgeInput[],
  layerById: ReadonlyMap<string, number>,
): number {
  let count = 0;
  for (const edge of edges) {
    const fromLayer = layerById.get(edge.from);
    const toLayer = layerById.get(edge.to);
    if (fromLayer === undefined || toLayer === undefined || edge.from === edge.to) continue;
    if (toLayer - fromLayer !== 1) count += 1;
  }
  return count;
}

function computeDiagramContentSize(
  layers: Map<number, DiagramNodeInput[]>,
  layerCount: number,
  direction: "LR" | "TD",
  widthById: ReadonlyMap<string, number>,
  heightById: ReadonlyMap<string, number>,
  layerWidth: readonly number[],
  layerMaxHeight: readonly number[],
  lrColGaps: readonly number[],
): { readonly contentWidth: number; readonly contentHeight: number } {
  if (direction === "LR") {
    const contentWidth =
      layerWidth.reduce((sum, w) => sum + w, 0) + lrColGaps.reduce((sum, g) => sum + g, 0);
    let contentHeight = 0;
    for (let layer = 0; layer < layerCount; layer += 1) {
      const items = layers.get(layer) ?? [];
      const colH =
        items.reduce((sum, node) => sum + (heightById.get(node.id) ?? 56), 0) +
        Math.max(0, items.length - 1) * LR_ROW_GAP;
      contentHeight = Math.max(contentHeight, colH);
    }
    return { contentWidth, contentHeight };
  }
  let contentWidth = 0;
  for (let layer = 0; layer < layerCount; layer += 1) {
    const items = layers.get(layer) ?? [];
    const rowSpan =
      items.reduce((sum, node) => sum + (widthById.get(node.id) ?? 180), 0) +
      Math.max(0, items.length - 1) * TD_COL_GAP;
    contentWidth = Math.max(contentWidth, rowSpan);
  }
  const contentHeight =
    layerMaxHeight.reduce((sum, h) => sum + h, 0) + Math.max(0, layerCount - 1) * TD_ROW_GAP;
  return { contentWidth, contentHeight };
}

function measureDiagramLayers(
  layers: Map<number, DiagramNodeInput[]>,
  layerCount: number,
  direction: "LR" | "TD",
  block: InlineVisualDiagramBlock,
  layerById: ReadonlyMap<string, number>,
): MeasuredDiagram {
  const widthById = new Map<string, number>();
  const heightById = new Map<string, number>();
  const layerWidth: number[] = [];
  const layerMaxHeight: number[] = [];

  for (let layer = 0; layer < layerCount; layer += 1) {
    const items = layers.get(layer) ?? [];
    let colW = direction === "TD" ? 168 : 136;
    for (const node of items) {
      const w = estimateNodeWidth(node.label, node.detail, node.shape ?? "box", direction);
      widthById.set(node.id, w);
      colW = Math.max(colW, w);
    }
    layerWidth.push(colW);

    let maxH = 52;
    for (const node of items) {
      const effectiveW = direction === "LR" ? colW : (widthById.get(node.id) ?? colW);
      const h = estimateNodeHeight(node.label, node.detail, effectiveW, node.shape ?? "box");
      heightById.set(node.id, h);
      maxH = Math.max(maxH, h);
    }
    layerMaxHeight.push(maxH);
  }

  const skipEdgeCount = countSkipEdges(block.edges, layerById);
  const extraGutter = skipEdgeCount > 0 ? 32 + Math.min(4, skipEdgeCount) * 26 : 0;
  const lrColGaps = direction === "LR" ? computeLrColumnGaps(layerCount, block, layerById) : [];
  const { contentWidth, contentHeight } = computeDiagramContentSize(
    layers,
    layerCount,
    direction,
    widthById,
    heightById,
    layerWidth,
    layerMaxHeight,
    lrColGaps,
  );

  return {
    widthById,
    heightById,
    layerWidth,
    layerMaxHeight,
    lrColGaps,
    contentWidth,
    contentHeight,
    width: Math.round(PAD * 2 + contentWidth + (direction === "TD" ? extraGutter : 0)),
    height: Math.round(PAD * 2 + contentHeight + (direction === "LR" ? extraGutter : 0)),
  };
}

function makePositionedNode(
  node: DiagramNodeInput,
  layer: number,
  x: number,
  y: number,
  width: number,
  height: number,
): PositionedDiagramNode {
  const rx = Math.round(x);
  const ry = Math.round(y);
  return {
    id: node.id,
    label: node.label,
    detail: node.detail,
    shape: node.shape ?? "box",
    tone: node.tone ?? "neutral",
    layer,
    x: rx,
    y: ry,
    width,
    height,
    cx: Math.round(rx + width / 2),
    cy: Math.round(ry + height / 2),
  };
}

function positionDiagramNodes(
  layers: Map<number, DiagramNodeInput[]>,
  layerCount: number,
  direction: "LR" | "TD",
  measured: MeasuredDiagram,
): {
  readonly nodeById: Map<string, PositionedDiagramNode>;
  readonly positionedNodes: PositionedDiagramNode[];
} {
  const nodeById = new Map<string, PositionedDiagramNode>();
  const positionedNodes: PositionedDiagramNode[] = [];
  let cursorX = PAD;
  let cursorY = PAD;

  for (let layer = 0; layer < layerCount; layer += 1) {
    const items = layers.get(layer) ?? [];
    if (direction === "TD") {
      const rowH = measured.layerMaxHeight[layer] ?? 56;
      const rowSpan =
        items.reduce((sum, node) => sum + (measured.widthById.get(node.id) ?? 180), 0) +
        Math.max(0, items.length - 1) * TD_COL_GAP;
      let x = PAD + Math.max(0, (measured.contentWidth - rowSpan) / 2);
      for (const node of items) {
        const w = measured.widthById.get(node.id) ?? 180;
        const h = measured.heightById.get(node.id) ?? 56;
        const positioned = makePositionedNode(node, layer, x, cursorY + (rowH - h) / 2, w, h);
        nodeById.set(node.id, positioned);
        positionedNodes.push(positioned);
        x += w + TD_COL_GAP;
      }
      cursorY += rowH + TD_ROW_GAP;
    } else {
      const colW = measured.layerWidth[layer] ?? 160;
      const colH =
        items.reduce((sum, node) => sum + (measured.heightById.get(node.id) ?? 56), 0) +
        Math.max(0, items.length - 1) * LR_ROW_GAP;
      let y = PAD + Math.max(0, (measured.contentHeight - colH) / 2);
      for (const node of items) {
        const h = measured.heightById.get(node.id) ?? 56;
        const positioned = makePositionedNode(node, layer, cursorX, y, colW, h);
        nodeById.set(node.id, positioned);
        positionedNodes.push(positioned);
        y += h + LR_ROW_GAP;
      }
      cursorX += colW + (measured.lrColGaps[layer] ?? LR_COL_GAP);
    }
  }
  return { nodeById, positionedNodes };
}

function routeAdjacentTdEdge(
  src: PositionedDiagramNode,
  dst: PositionedDiagramNode,
): { readonly path: string; readonly labelX: number; readonly labelY: number } {
  const x1 = src.cx;
  const y1 = src.y + src.height;
  const x2 = dst.cx;
  const y2 = dst.y - ARROW_CLEARANCE;
  const dy = Math.max(12, y2 - y1);
  const path =
    Math.abs(x1 - x2) < 2
      ? `M ${x1} ${y1} L ${x2} ${y2}`
      : `M ${x1} ${y1} C ${x1} ${(y1 + dy * 0.48).toFixed(1)}, ${x2} ${(y2 - dy * 0.48).toFixed(1)}, ${x2} ${y2}`;
  return { path, labelX: (x1 + x2) / 2, labelY: (y1 + y2) / 2 };
}

function routeSkipTdEdge(
  src: PositionedDiagramNode,
  dst: PositionedDiagramNode,
  laneX: number,
): { readonly path: string; readonly labelX: number; readonly labelY: number } {
  const x1 = src.x + src.width;
  const y1 = src.cy;
  const x2 = dst.x + dst.width + ARROW_CLEARANCE;
  const y2 = dst.cy;
  const dirY = y2 >= y1 ? 1 : -1;
  const r = Math.min(12, Math.abs(y2 - y1) / 2);
  const path =
    r < 2
      ? `M ${x1} ${y1} L ${laneX} ${y1} L ${laneX} ${y2} L ${x2} ${y2}`
      : `M ${x1} ${y1} L ${laneX - r} ${y1} Q ${laneX} ${y1}, ${laneX} ${y1 + r * dirY} L ${laneX} ${y2 - r * dirY} Q ${laneX} ${y2}, ${laneX - r} ${y2} L ${x2} ${y2}`;
  return { path, labelX: laneX, labelY: (y1 + y2) / 2 };
}

function routeAdjacentLrEdge(
  src: PositionedDiagramNode,
  dst: PositionedDiagramNode,
): { readonly path: string; readonly labelX: number; readonly labelY: number } {
  const x1 = src.x + src.width;
  const y1 = src.cy;
  const x2 = dst.x - ARROW_CLEARANCE;
  const y2 = dst.cy;
  const dx = Math.max(12, x2 - x1);
  const flat = Math.abs(y1 - y2) < 2;
  const path = flat
    ? `M ${x1} ${y1} L ${x2} ${y2}`
    : `M ${x1} ${y1} C ${(x1 + dx * 0.48).toFixed(1)} ${y1}, ${(x2 - dx * 0.48).toFixed(1)} ${y2}, ${x2} ${y2}`;
  return { path, labelX: (x1 + x2) / 2, labelY: flat ? y1 - 12 : (y1 + y2) / 2 };
}

function routeSkipLrEdge(
  src: PositionedDiagramNode,
  dst: PositionedDiagramNode,
  laneY: number,
): { readonly path: string; readonly labelX: number; readonly labelY: number } {
  const x1 = src.cx;
  const y1 = src.y + src.height;
  const x2 = dst.cx;
  const y2 = dst.y + dst.height + ARROW_CLEARANCE;
  const dirX = x2 >= x1 ? 1 : -1;
  const r = Math.min(12, Math.abs(x2 - x1) / 2);
  const path =
    r < 2
      ? `M ${x1} ${y1} L ${x1} ${laneY} L ${x2} ${laneY} L ${x2} ${y2}`
      : `M ${x1} ${y1} L ${x1} ${laneY - r} Q ${x1} ${laneY}, ${x1 + r * dirX} ${laneY} L ${x2 - r * dirX} ${laneY} Q ${x2} ${laneY}, ${x2} ${laneY - r} L ${x2} ${y2}`;
  return { path, labelX: (x1 + x2) / 2, labelY: laneY };
}

function buildPositionedEdges(
  edges: readonly DiagramEdgeInput[],
  positionedNodes: readonly PositionedDiagramNode[],
  nodeById: ReadonlyMap<string, PositionedDiagramNode>,
  direction: "LR" | "TD",
  measured: MeasuredDiagram,
): {
  readonly positionedEdges: PositionedDiagramEdge[];
  readonly neighborSets: Map<string, Set<string>>;
  readonly edgeKeySets: Map<string, Set<string>>;
} {
  const neighborSets = new Map<string, Set<string>>();
  const edgeKeySets = new Map<string, Set<string>>();
  for (const node of positionedNodes) {
    neighborSets.set(node.id, new Set<string>());
    edgeKeySets.set(node.id, new Set<string>());
  }

  const positionedEdges: PositionedDiagramEdge[] = [];
  let skipLaneIndex = 0;

  edges.forEach((edge, index) => {
    const src = nodeById.get(edge.from);
    const dst = nodeById.get(edge.to);
    if (!src || !dst || src.id === dst.id) return;

    const key = `${edge.from}->${edge.to}:${index}`;
    neighborSets.get(src.id)?.add(dst.id);
    neighborSets.get(dst.id)?.add(src.id);
    edgeKeySets.get(src.id)?.add(key);
    edgeKeySets.get(dst.id)?.add(key);

    const isAdjacent = dst.layer - src.layer === 1;
    let routed: { readonly path: string; readonly labelX: number; readonly labelY: number };
    if (direction === "TD") {
      routed = isAdjacent
        ? routeAdjacentTdEdge(src, dst)
        : routeSkipTdEdge(src, dst, PAD + measured.contentWidth + 28 + skipLaneIndex++ * 26);
    } else {
      routed = isAdjacent
        ? routeAdjacentLrEdge(src, dst)
        : routeSkipLrEdge(src, dst, PAD + measured.contentHeight + 28 + skipLaneIndex++ * 26);
    }

    positionedEdges.push({
      key,
      from: edge.from,
      to: edge.to,
      label: edge.label,
      style: edge.style ?? "solid",
      path: routed.path,
      labelX: Math.round(routed.labelX),
      labelY: Math.round(routed.labelY),
      labelWidth: edge.label ? Math.max(40, Math.round(edge.label.length * 6.3 + 18)) : 0,
    });
  });

  return { positionedEdges, neighborSets, edgeKeySets };
}

export function diagramDiamondPath(
  x: number,
  y: number,
  width: number,
  height: number,
  chamfer = 14,
): string {
  const c = Math.min(chamfer, width / 5, height / 2.2);
  const x0 = x;
  const x1 = x + c;
  const x2 = x + width - c;
  const x3 = x + width;
  const y0 = y;
  const ym = y + height / 2;
  const y1 = y + height;
  return `M ${x1} ${y0} L ${x2} ${y0} L ${x3} ${ym} L ${x2} ${y1} L ${x1} ${y1} L ${x0} ${ym} Z`;
}

function serializeDiagramLayoutKey(block: InlineVisualDiagramBlock): string {
  const parts: string[] = [block.direction ?? "LR"];
  for (const n of block.nodes) {
    parts.push(`${n.id}\x1f${n.label}\x1f${n.detail ?? ""}\x1f${n.shape ?? ""}\x1f${n.tone ?? ""}`);
  }
  parts.push("\x1e");
  for (const e of block.edges) {
    parts.push(`${e.from}\x1f${e.to}\x1f${e.label ?? ""}\x1f${e.style ?? ""}`);
  }
  return parts.join("\x1d");
}

const DIAGRAM_LAYOUT_LRU_LIMIT = 128;
const diagramLayoutRefCache = new WeakMap<InlineVisualDiagramBlock, DiagramLayout>();
const diagramLayoutLruCache = new Map<string, DiagramLayout>();

function cacheDiagramLayout(
  block: InlineVisualDiagramBlock,
  key: string,
  layout: DiagramLayout,
): void {
  diagramLayoutRefCache.set(block, layout);
  if (diagramLayoutLruCache.size >= DIAGRAM_LAYOUT_LRU_LIMIT) {
    const oldest = diagramLayoutLruCache.keys().next().value;
    if (oldest !== undefined) diagramLayoutLruCache.delete(oldest);
  }
  diagramLayoutLruCache.set(key, layout);
}

const DIAGRAM_STACK_MAX_NODES = 6;
const DIAGRAM_STACK_READABLE_RATIO = 0.92;

export function shouldStackDiagramVertically(
  block: InlineVisualDiagramBlock,
  layoutWidth: number,
  containerWidth: number,
): boolean {
  if ((block.direction ?? "LR") !== "LR") return false;
  if (block.nodes.length > DIAGRAM_STACK_MAX_NODES) return false;
  if (containerWidth <= 0) return false;
  return containerWidth < layoutWidth * DIAGRAM_STACK_READABLE_RATIO;
}

export function layoutInlineVisualDiagram(block: InlineVisualDiagramBlock): DiagramLayout {
  const byRef = diagramLayoutRefCache.get(block);
  if (byRef) return byRef;

  const key = serializeDiagramLayoutKey(block);
  const byKey = diagramLayoutLruCache.get(key);
  if (byKey) {
    diagramLayoutLruCache.delete(key);
    diagramLayoutLruCache.set(key, byKey);
    diagramLayoutRefCache.set(block, byKey);
    return byKey;
  }

  const direction = block.direction ?? "LR";
  const layerById = assignNodeLayers(block);
  const layers = new Map<number, DiagramNodeInput[]>();
  let maxLayer = 0;
  for (const node of block.nodes) {
    const layer = layerById.get(node.id) ?? 0;
    maxLayer = Math.max(maxLayer, layer);
    const list = layers.get(layer) ?? [];
    list.push(node);
    layers.set(layer, list);
  }

  const layerCount = maxLayer + 1;
  orderLayersBarycenter(layers, layerCount, block);
  const measured = measureDiagramLayers(layers, layerCount, direction, block, layerById);
  const { nodeById, positionedNodes } = positionDiagramNodes(
    layers,
    layerCount,
    direction,
    measured,
  );
  const { positionedEdges, neighborSets, edgeKeySets } = buildPositionedEdges(
    block.edges,
    positionedNodes,
    nodeById,
    direction,
    measured,
  );

  const layout: DiagramLayout = {
    width: measured.width,
    height: measured.height,
    nodes: positionedNodes,
    edges: positionedEdges,
    neighborIdsByNode: neighborSets,
    connectedEdgeKeysByNode: edgeKeySets,
  };
  cacheDiagramLayout(block, key, layout);
  return layout;
}
