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
const LABEL_HALF_HEIGHT = 10;
const SKIP_LANE_OFFSET = 28;
const SKIP_LANE_STEP = 26;
const SELF_LOOP_RISE_BASE = 36;
const SELF_LOOP_RISE_STEP = 26;
const SELF_LOOP_OUT_BASE = 38;
const SELF_LOOP_OUT_STEP = 28;
const PARALLEL_LR_LABEL_STEP = 32;

function estimateEdgeLabelWidth(label: string | undefined): number {
  return label ? Math.max(40, Math.round(label.length * 6.3 + 18)) : 0;
}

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
  readonly selfLoopTopById: Map<string, number>;
  readonly selfLoopRightById: Map<string, number>;
  readonly layerWidth: number[];
  readonly layerMaxHeight: number[];
  readonly lrColGaps: number[];
  readonly padLeft: number;
  readonly padTop: number;
  readonly contentWidth: number;
  readonly contentHeight: number;
  readonly width: number;
  readonly height: number;
}

function collectSelfLoopHeadroom(
  edges: readonly DiagramEdgeInput[],
  direction: "LR" | "TD",
): {
  readonly selfLoopTopById: Map<string, number>;
  readonly selfLoopRightById: Map<string, number>;
} {
  const selfLoopTopById = new Map<string, number>();
  const selfLoopRightById = new Map<string, number>();
  const loopsByNode = new Map<string, DiagramEdgeInput[]>();

  for (const edge of edges) {
    if (edge.from !== edge.to) continue;
    const list = loopsByNode.get(edge.from) ?? [];
    list.push(edge);
    loopsByNode.set(edge.from, list);
  }

  for (const [nodeId, loops] of loopsByNode) {
    if (direction === "LR") {
      const topRise = SELF_LOOP_RISE_BASE + (loops.length - 1) * SELF_LOOP_RISE_STEP;
      selfLoopTopById.set(nodeId, topRise + LABEL_HALF_HEIGHT + 8);
    } else {
      let maxRight = 0;
      loops.forEach((edge, loopIndex) => {
        const labelW = estimateEdgeLabelWidth(edge.label);
        const loopOut =
          Math.max(SELF_LOOP_OUT_BASE, labelW / 2 + 16) + loopIndex * SELF_LOOP_OUT_STEP;
        maxRight = Math.max(maxRight, loopOut + Math.max(labelW / 2, 10) + 10);
      });
      selfLoopRightById.set(nodeId, Math.ceil(maxRight));
    }
  }

  return { selfLoopTopById, selfLoopRightById };
}

function computeParallelEdgeMargins(
  edges: readonly DiagramEdgeInput[],
  layerById: ReadonlyMap<string, number>,
  direction: "LR" | "TD",
  widthById: ReadonlyMap<string, number>,
  heightById: ReadonlyMap<string, number>,
): { readonly extraTop: number; readonly extraLeft: number } {
  const groups = new Map<
    string,
    { readonly srcId: string; readonly dstId: string; count: number; maxLabelW: number }
  >();
  for (const edge of edges) {
    if (edge.from === edge.to) continue;
    const fromLayer = layerById.get(edge.from);
    const toLayer = layerById.get(edge.to);
    if (fromLayer === undefined || toLayer === undefined || toLayer - fromLayer !== 1) continue;
    const key = `${edge.from}\x1f${edge.to}`;
    const existing = groups.get(key);
    const labelW = estimateEdgeLabelWidth(edge.label);
    if (existing) {
      existing.count += 1;
      existing.maxLabelW = Math.max(existing.maxLabelW, labelW);
    } else {
      groups.set(key, { srcId: edge.from, dstId: edge.to, count: 1, maxLabelW: labelW });
    }
  }

  let extraTop = 0;
  let extraLeft = 0;
  for (const group of groups.values()) {
    if (group.count <= 1) continue;
    const halfSpan = (group.count - 1) / 2;
    if (direction === "LR") {
      const minH = Math.min(heightById.get(group.srcId) ?? 52, heightById.get(group.dstId) ?? 52);
      const needed = halfSpan * PARALLEL_LR_LABEL_STEP + LABEL_HALF_HEIGHT - minH / 2;
      extraTop = Math.max(extraTop, Math.ceil(needed));
    } else {
      const minW = Math.min(widthById.get(group.srcId) ?? 156, widthById.get(group.dstId) ?? 156);
      const spreadX = Math.max(48, group.maxLabelW + 14);
      const needed = halfSpan * spreadX + group.maxLabelW / 2 - minW / 2;
      extraLeft = Math.max(extraLeft, Math.ceil(needed));
    }
  }

  return { extraTop, extraLeft };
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
  selfLoopTopById: ReadonlyMap<string, number>,
  selfLoopRightById: ReadonlyMap<string, number>,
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
        items.reduce(
          (sum, node) =>
            sum + (selfLoopTopById.get(node.id) ?? 0) + (heightById.get(node.id) ?? 56),
          0,
        ) +
        Math.max(0, items.length - 1) * LR_ROW_GAP;
      contentHeight = Math.max(contentHeight, colH);
    }
    return { contentWidth, contentHeight };
  }
  let contentWidth = 0;
  for (let layer = 0; layer < layerCount; layer += 1) {
    const items = layers.get(layer) ?? [];
    const rowSpan =
      items.reduce(
        (sum, node) =>
          sum + (widthById.get(node.id) ?? 180) + (selfLoopRightById.get(node.id) ?? 0),
        0,
      ) +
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

  const { selfLoopTopById, selfLoopRightById } = collectSelfLoopHeadroom(block.edges, direction);
  const { extraTop, extraLeft } = computeParallelEdgeMargins(
    block.edges,
    layerById,
    direction,
    widthById,
    heightById,
  );
  const padLeft = PAD + extraLeft;
  const padTop = PAD + extraTop;
  const skipEdgeCount = countSkipEdges(block.edges, layerById);
  const extraGutter = skipEdgeCount > 0 ? 32 + skipEdgeCount * SKIP_LANE_STEP : 0;
  const lrColGaps = direction === "LR" ? computeLrColumnGaps(layerCount, block, layerById) : [];
  const { contentWidth, contentHeight } = computeDiagramContentSize(
    layers,
    layerCount,
    direction,
    widthById,
    heightById,
    selfLoopTopById,
    selfLoopRightById,
    layerWidth,
    layerMaxHeight,
    lrColGaps,
  );

  return {
    widthById,
    heightById,
    selfLoopTopById,
    selfLoopRightById,
    layerWidth,
    layerMaxHeight,
    lrColGaps,
    padLeft,
    padTop,
    contentWidth,
    contentHeight,
    width: Math.round(
      padLeft + PAD + extraLeft + contentWidth + (direction === "TD" ? extraGutter : 0),
    ),
    height: Math.round(
      padTop + PAD + extraTop + contentHeight + (direction === "LR" ? extraGutter : 0),
    ),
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
  let cursorX = measured.padLeft;
  let cursorY = measured.padTop;

  for (let layer = 0; layer < layerCount; layer += 1) {
    const items = layers.get(layer) ?? [];
    if (direction === "TD") {
      const rowH = measured.layerMaxHeight[layer] ?? 56;
      const rowSpan =
        items.reduce(
          (sum, node) =>
            sum +
            (measured.widthById.get(node.id) ?? 180) +
            (measured.selfLoopRightById.get(node.id) ?? 0),
          0,
        ) +
        Math.max(0, items.length - 1) * TD_COL_GAP;
      let x = measured.padLeft + Math.max(0, (measured.contentWidth - rowSpan) / 2);
      for (const node of items) {
        const w = measured.widthById.get(node.id) ?? 180;
        const h = measured.heightById.get(node.id) ?? 56;
        const positioned = makePositionedNode(node, layer, x, cursorY + (rowH - h) / 2, w, h);
        nodeById.set(node.id, positioned);
        positionedNodes.push(positioned);
        x += w + (measured.selfLoopRightById.get(node.id) ?? 0) + TD_COL_GAP;
      }
      cursorY += rowH + TD_ROW_GAP;
    } else {
      const colW = measured.layerWidth[layer] ?? 160;
      const colH =
        items.reduce(
          (sum, node) =>
            sum +
            (measured.selfLoopTopById.get(node.id) ?? 0) +
            (measured.heightById.get(node.id) ?? 56),
          0,
        ) +
        Math.max(0, items.length - 1) * LR_ROW_GAP;
      let y = measured.padTop + Math.max(0, (measured.contentHeight - colH) / 2);
      for (const node of items) {
        const h = measured.heightById.get(node.id) ?? 56;
        y += measured.selfLoopTopById.get(node.id) ?? 0;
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

function routeSelfLoopEdge(
  node: PositionedDiagramNode,
  direction: "LR" | "TD",
  loopIndex: number,
  labelWidth: number,
): { readonly path: string; readonly labelX: number; readonly labelY: number } {
  if (direction === "LR") {
    const spread = Math.min(26, node.width * 0.22);
    const x1 = node.cx - spread;
    const y1 = node.y;
    const x2 = node.cx + spread;
    const y2 = node.y - ARROW_CLEARANCE;
    const rise = SELF_LOOP_RISE_BASE + loopIndex * SELF_LOOP_RISE_STEP;
    const controlY = y1 - (rise * 4) / 3;
    const path = `M ${x1.toFixed(1)} ${y1} C ${(x1 - 14).toFixed(1)} ${controlY.toFixed(1)}, ${(x2 + 14).toFixed(1)} ${controlY.toFixed(1)}, ${x2.toFixed(1)} ${y2}`;
    return { path, labelX: node.cx, labelY: node.y - rise };
  }
  const spread = Math.min(16, node.height * 0.25);
  const x1 = node.x + node.width;
  const y1 = node.cy - spread;
  const x2 = node.x + node.width + ARROW_CLEARANCE;
  const y2 = node.cy + spread;
  const out = Math.max(SELF_LOOP_OUT_BASE, labelWidth / 2 + 16) + loopIndex * SELF_LOOP_OUT_STEP;
  const controlX = x1 + (out * 4) / 3;
  const path = `M ${x1} ${y1.toFixed(1)} C ${controlX.toFixed(1)} ${(y1 - 12).toFixed(1)}, ${controlX.toFixed(1)} ${(y2 + 12).toFixed(1)}, ${x2} ${y2.toFixed(1)}`;
  return { path, labelX: x1 + out, labelY: node.cy };
}

function routeAdjacentTdEdge(
  src: PositionedDiagramNode,
  dst: PositionedDiagramNode,
  parallel: { readonly slot: number; readonly count: number; readonly maxLabelWidth: number },
): { readonly path: string; readonly labelX: number; readonly labelY: number } {
  const y1 = src.y + src.height;
  const y2 = dst.y - ARROW_CLEARANCE;
  const dy = Math.max(12, y2 - y1);
  if (parallel.count <= 1) {
    const x1 = src.cx;
    const x2 = dst.cx;
    const path =
      Math.abs(x1 - x2) < 2
        ? `M ${x1} ${y1} L ${x2} ${y2}`
        : `M ${x1} ${y1} C ${x1} ${(y1 + dy * 0.48).toFixed(1)}, ${x2} ${(y2 - dy * 0.48).toFixed(1)}, ${x2} ${y2}`;
    return { path, labelX: (x1 + x2) / 2, labelY: (y1 + y2) / 2 };
  }
  const offsetIndex = parallel.slot - (parallel.count - 1) / 2;
  const portSpan = Math.min(22, (Math.min(src.width, dst.width) * 0.55) / (parallel.count - 1));
  const portOffset = offsetIndex * portSpan;
  const x1 = src.cx + portOffset;
  const x2 = dst.cx + portOffset;
  const spreadX = Math.max(48, parallel.maxLabelWidth + 14);
  const midX = (src.cx + dst.cx) / 2 + offsetIndex * spreadX;
  const cx = (x1 + x2) / 2 + (midX - (x1 + x2) / 2) / 0.75;
  const path = `M ${x1.toFixed(1)} ${y1} C ${cx.toFixed(1)} ${(y1 + dy * 0.35).toFixed(1)}, ${cx.toFixed(1)} ${(y2 - dy * 0.35).toFixed(1)}, ${x2.toFixed(1)} ${y2}`;
  return { path, labelX: midX, labelY: (y1 + y2) / 2 };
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
  parallel: { readonly slot: number; readonly count: number },
): { readonly path: string; readonly labelX: number; readonly labelY: number } {
  const x1 = src.x + src.width;
  const x2 = dst.x - ARROW_CLEARANCE;
  const dx = Math.max(12, x2 - x1);
  if (parallel.count <= 1) {
    const y1 = src.cy;
    const y2 = dst.cy;
    const flat = Math.abs(y1 - y2) < 2;
    const path = flat
      ? `M ${x1} ${y1} L ${x2} ${y2}`
      : `M ${x1} ${y1} C ${(x1 + dx * 0.48).toFixed(1)} ${y1}, ${(x2 - dx * 0.48).toFixed(1)} ${y2}, ${x2} ${y2}`;
    return { path, labelX: (x1 + x2) / 2, labelY: flat ? y1 - 12 : (y1 + y2) / 2 };
  }
  const offsetIndex = parallel.slot - (parallel.count - 1) / 2;
  const portSpan = Math.min(14, (Math.min(src.height, dst.height) * 0.5) / (parallel.count - 1));
  const portOffset = offsetIndex * portSpan;
  const y1 = src.cy + portOffset;
  const y2 = dst.cy + portOffset;
  const midY = (src.cy + dst.cy) / 2 + offsetIndex * PARALLEL_LR_LABEL_STEP;
  const cy = (y1 + y2) / 2 + (midY - (y1 + y2) / 2) / 0.75;
  const path = `M ${x1} ${y1.toFixed(1)} C ${(x1 + dx * 0.35).toFixed(1)} ${cy.toFixed(1)}, ${(x2 - dx * 0.35).toFixed(1)} ${cy.toFixed(1)}, ${x2} ${y2.toFixed(1)}`;
  return { path, labelX: (x1 + x2) / 2, labelY: midY };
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

  const adjacentGroups = new Map<string, { count: number; maxLabelWidth: number }>();
  for (const edge of edges) {
    const src = nodeById.get(edge.from);
    const dst = nodeById.get(edge.to);
    if (!src || !dst || src.id === dst.id || dst.layer - src.layer !== 1) continue;
    const pairKey = `${src.id}\x1f${dst.id}`;
    const group = adjacentGroups.get(pairKey);
    const labelW = estimateEdgeLabelWidth(edge.label);
    if (group) {
      group.count += 1;
      group.maxLabelWidth = Math.max(group.maxLabelWidth, labelW);
    } else {
      adjacentGroups.set(pairKey, { count: 1, maxLabelWidth: labelW });
    }
  }

  const adjacentSlotByPair = new Map<string, number>();
  const selfLoopCountByNode = new Map<string, number>();
  const positionedEdges: PositionedDiagramEdge[] = [];
  let skipLaneIndex = 0;

  edges.forEach((edge, index) => {
    const src = nodeById.get(edge.from);
    const dst = nodeById.get(edge.to);
    if (!src || !dst) return;

    const key = `${edge.from}->${edge.to}:${index}`;
    const labelWidth = estimateEdgeLabelWidth(edge.label);
    edgeKeySets.get(src.id)?.add(key);

    if (src.id === dst.id) {
      const loopIndex = selfLoopCountByNode.get(src.id) ?? 0;
      selfLoopCountByNode.set(src.id, loopIndex + 1);
      const routed = routeSelfLoopEdge(src, direction, loopIndex, labelWidth);
      positionedEdges.push({
        key,
        from: edge.from,
        to: edge.to,
        label: edge.label,
        style: edge.style ?? "solid",
        path: routed.path,
        labelX: Math.round(routed.labelX),
        labelY: Math.round(routed.labelY),
        labelWidth,
      });
      return;
    }

    neighborSets.get(src.id)?.add(dst.id);
    neighborSets.get(dst.id)?.add(src.id);
    edgeKeySets.get(dst.id)?.add(key);

    const isAdjacent = dst.layer - src.layer === 1;
    let routed: { readonly path: string; readonly labelX: number; readonly labelY: number };
    if (isAdjacent) {
      const pairKey = `${src.id}\x1f${dst.id}`;
      const group = adjacentGroups.get(pairKey) ?? { count: 1, maxLabelWidth: labelWidth };
      const slot = adjacentSlotByPair.get(pairKey) ?? 0;
      adjacentSlotByPair.set(pairKey, slot + 1);
      routed =
        direction === "TD"
          ? routeAdjacentTdEdge(src, dst, {
              slot,
              count: group.count,
              maxLabelWidth: group.maxLabelWidth,
            })
          : routeAdjacentLrEdge(src, dst, { slot, count: group.count });
    } else if (direction === "TD") {
      routed = routeSkipTdEdge(
        src,
        dst,
        measured.padLeft +
          measured.contentWidth +
          SKIP_LANE_OFFSET +
          skipLaneIndex++ * SKIP_LANE_STEP,
      );
    } else {
      routed = routeSkipLrEdge(
        src,
        dst,
        measured.padTop +
          measured.contentHeight +
          SKIP_LANE_OFFSET +
          skipLaneIndex++ * SKIP_LANE_STEP,
      );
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
      labelWidth,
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

  let width = measured.width;
  let height = measured.height;
  for (const edge of positionedEdges) {
    const labelRight = edge.labelX + edge.labelWidth / 2 + PAD;
    const labelBottom = edge.labelY + LABEL_HALF_HEIGHT + PAD;
    if (labelRight > width) width = Math.ceil(labelRight);
    if (labelBottom > height) height = Math.ceil(labelBottom);
  }

  const layout: DiagramLayout = {
    width,
    height,
    nodes: positionedNodes,
    edges: positionedEdges,
    neighborIdsByNode: neighborSets,
    connectedEdgeKeysByNode: edgeKeySets,
  };
  cacheDiagramLayout(block, key, layout);
  return layout;
}
