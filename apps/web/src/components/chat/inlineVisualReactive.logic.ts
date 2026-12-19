import type { InlineVisualBlock, InlineVisualStateValue } from "@synara/contracts";
import {
  getCachedInlineVisualExpression,
  interpolateInlineVisualTemplate,
  isInlineVisualTruthy,
  type InlineVisualExprValue,
} from "@synara/shared/inlineVisualFormula";

import type { ArcMetricItem } from "./arc/ArcMetricStrip";
import { formatVisualNumber, type TableCell } from "./inlineVisualBlocks.logic";

export type InlineVisualReactiveScope = Readonly<Record<string, InlineVisualExprValue>>;

const EMPTY_SCOPE: InlineVisualReactiveScope = {};

export function mergeInlineVisualReactiveState(
  defaults: Readonly<Record<string, InlineVisualStateValue>> | undefined,
  overrides: Readonly<Record<string, InlineVisualStateValue>>,
): InlineVisualReactiveScope {
  if (!defaults && Object.keys(overrides).length === 0) return EMPTY_SCOPE;
  const merged: Record<string, InlineVisualExprValue> = {};
  if (defaults) {
    for (const [key, value] of Object.entries(defaults)) {
      merged[key] = value;
    }
  }
  for (const [key, value] of Object.entries(overrides)) {
    merged[key] = value;
  }
  return merged;
}

export function evaluateInlineVisualWhen(
  when: string | undefined,
  state: InlineVisualReactiveScope,
): boolean {
  if (when === undefined) return true;
  const expression = getCachedInlineVisualExpression(when);
  if (expression === null) return true;
  return isInlineVisualTruthy(expression.evaluate(state));
}

export function interpolateReactiveText(
  text: string,
  state: InlineVisualReactiveScope,
  locale?: string,
): string {
  if (!text.includes("{{")) return text;
  return interpolateInlineVisualTemplate(text, state, (value) =>
    formatVisualNumber(value, {}, locale),
  );
}

type StatsItem = Extract<InlineVisualBlock, { type: "stats" }>["items"][number];

function resolveStatValue(
  item: StatsItem,
  state: InlineVisualReactiveScope,
  locale?: string,
): string {
  if (item.valueExpr !== undefined) {
    const expr = getCachedInlineVisualExpression(item.valueExpr);
    if (expr === null) return item.value ?? "—";
    const evaluated = expr.evaluate(state);
    if (typeof evaluated === "number") {
      return formatVisualNumber(
        evaluated,
        { prefix: item.prefix, unit: item.unit, decimals: item.decimals },
        locale,
      );
    }
    if (typeof evaluated === "boolean") return evaluated ? "Yes" : "No";
    return evaluated.length > 0 ? evaluated : "—";
  }
  const fallback = item.value ?? "—";
  return fallback.includes("{{") ? interpolateReactiveText(fallback, state, locale) : fallback;
}

export function resolveReactiveStatItems(
  items: ReadonlyArray<StatsItem>,
  state: InlineVisualReactiveScope,
  locale?: string,
): ReadonlyArray<ArcMetricItem> {
  return items.map((item) => {
    const label = interpolateReactiveText(item.label, state, locale);
    const detail =
      item.detail !== undefined ? interpolateReactiveText(item.detail, state, locale) : undefined;
    return {
      label,
      value: resolveStatValue(item, state, locale),
      ...(detail !== undefined ? { detail } : {}),
      ...(item.trend !== undefined ? { trend: item.trend } : {}),
      ...(item.tone !== undefined ? { tone: item.tone } : {}),
      ...(item.lead !== undefined ? { lead: item.lead } : {}),
      ...(item.sparkline !== undefined ? { sparkline: item.sparkline } : {}),
    };
  });
}

export function evaluateActiveDiagramNode(
  activeNodeExpr: string | undefined,
  state: InlineVisualReactiveScope,
): string | null {
  if (activeNodeExpr === undefined) return null;
  const expr = getCachedInlineVisualExpression(activeNodeExpr);
  if (expr === null) return null;
  const evaluated = expr.evaluate(state);
  if (typeof evaluated === "string") {
    const trimmed = evaluated.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  if (typeof evaluated === "number" && Number.isFinite(evaluated)) {
    return String(evaluated);
  }
  return null;
}

export function resolveSynchronizedStepIndex(
  stepBind: string | undefined,
  itemCount: number,
  state: InlineVisualReactiveScope,
): number | null {
  if (stepBind === undefined || itemCount <= 0) return null;
  const raw = state[stepBind];
  const numeric = typeof raw === "number" && Number.isFinite(raw) ? Math.trunc(raw) : 0;
  return Math.min(itemCount - 1, Math.max(0, numeric));
}

export function resolveSynchronizedStepStatus(
  index: number,
  activeStep: number,
  rawStatus: "done" | "current" | "pending" | "failed" | undefined,
): "done" | "current" | "pending" | "failed" {
  if (index < activeStep) return rawStatus === "failed" ? "failed" : "done";
  if (index === activeStep) return rawStatus === "failed" ? "failed" : "current";
  return "pending";
}

function collectLeafStepNodeIds(
  block: InlineVisualBlock,
  map: Map<string, ReadonlyArray<string | undefined>>,
): void {
  if (block.type === "list" && block.stepBind !== undefined) {
    if (!map.has(block.stepBind)) {
      map.set(
        block.stepBind,
        block.items.map((item) => item.nodeId),
      );
    }
    return;
  }
  if (block.type === "timeline" && block.stepBind !== undefined) {
    if (!map.has(block.stepBind)) {
      map.set(
        block.stepBind,
        block.items.map((item) => item.nodeId),
      );
    }
    return;
  }
  if (block.type === "grid") {
    block.blocks.forEach((child) => collectLeafStepNodeIds(child, map));
    return;
  }
  if (block.type === "tabs") {
    block.tabs.forEach((tab) => tab.blocks.forEach((child) => collectLeafStepNodeIds(child, map)));
  }
}

export function collectStepNodeIdsByBind(
  blocks: ReadonlyArray<InlineVisualBlock>,
): ReadonlyMap<string, ReadonlyArray<string | undefined>> {
  const map = new Map<string, ReadonlyArray<string | undefined>>();
  blocks.forEach((block) => collectLeafStepNodeIds(block, map));
  return map;
}

export function resolveDiagramActiveNodeId(
  block: Extract<InlineVisualBlock, { type: "diagram" }>,
  state: InlineVisualReactiveScope,
  stepNodeIdsByBind: ReadonlyMap<string, ReadonlyArray<string | undefined>>,
): string | null {
  const exprNode = evaluateActiveDiagramNode(block.activeNodeExpr, state);
  if (exprNode !== null) return exprNode;
  if (block.stepBind === undefined) return null;
  const boundNodeIds = stepNodeIdsByBind.get(block.stepBind);
  const totalSteps = boundNodeIds?.length ?? block.nodes.length;
  const stepIndex = resolveSynchronizedStepIndex(block.stepBind, totalSteps, state);
  if (stepIndex === null) return null;
  const mappedNodeId = boundNodeIds?.[stepIndex];
  if (mappedNodeId !== undefined) return mappedNodeId;
  return block.nodes[stepIndex]?.id ?? null;
}

type DiagramBlock = Extract<InlineVisualBlock, { type: "diagram" }>;

function diagramHasInterpolation(block: DiagramBlock): boolean {
  if (block.title?.includes("{{")) return true;
  for (const node of block.nodes) {
    if (node.label.includes("{{") || node.detail?.includes("{{")) return true;
  }
  for (const edge of block.edges) {
    if (edge.label?.includes("{{")) return true;
  }
  return false;
}

export function resolveReactiveDiagramBlock(
  block: DiagramBlock,
  state: InlineVisualReactiveScope,
  locale?: string,
): DiagramBlock {
  if (!diagramHasInterpolation(block)) return block;
  return {
    ...block,
    ...(block.title !== undefined
      ? { title: interpolateReactiveText(block.title, state, locale) }
      : {}),
    nodes: block.nodes.map((node) => ({
      ...node,
      label: interpolateReactiveText(node.label, state, locale),
      ...(node.detail !== undefined
        ? { detail: interpolateReactiveText(node.detail, state, locale) }
        : {}),
    })),
    edges: block.edges.map((edge) => ({
      ...edge,
      ...(edge.label !== undefined
        ? { label: interpolateReactiveText(edge.label, state, locale) }
        : {}),
    })),
  };
}

type TableBlock = Extract<InlineVisualBlock, { type: "table" }>;

function normalizeColumnIdentifier(label: string): string | null {
  const cleaned = label
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return /^[a-z_][a-z0-9_]*$/.test(cleaned) ? cleaned : null;
}

function buildTableRowScope(
  state: InlineVisualReactiveScope,
  columns: TableBlock["columns"],
  cells: ReadonlyArray<TableCell>,
  index: number,
): InlineVisualReactiveScope {
  const scope: Record<string, InlineVisualExprValue> = { ...state, index };
  for (let col = 0; col < columns.length; col += 1) {
    const raw = cells[col];
    const value: InlineVisualExprValue = raw === null || raw === undefined ? "" : raw;
    scope[`c${col}`] = value;
    const colKey = normalizeColumnIdentifier(columns[col]!.label);
    if (colKey !== null && !Object.hasOwn(scope, colKey)) {
      scope[colKey] = value;
    }
  }
  return scope;
}

export function resolveReactiveTableRows(
  block: TableBlock,
  state: InlineVisualReactiveScope,
): {
  readonly rows: ReadonlyArray<{
    readonly index: number;
    readonly cells: ReadonlyArray<TableCell>;
  }>;
  readonly highlightedIndexes: ReadonlySet<number>;
} {
  const filterExpr =
    block.filterExpr !== undefined ? getCachedInlineVisualExpression(block.filterExpr) : null;
  const highlightExpr =
    block.highlightRowExpr !== undefined
      ? getCachedInlineVisualExpression(block.highlightRowExpr)
      : null;

  const rows: Array<{ readonly index: number; readonly cells: ReadonlyArray<TableCell> }> = [];
  const highlightedIndexes = new Set<number>();
  if (block.highlightRow !== undefined) {
    highlightedIndexes.add(block.highlightRow);
  }

  for (let index = 0; index < block.rows.length; index += 1) {
    const cells = block.rows[index]!;
    if (filterExpr !== null || highlightExpr !== null) {
      const scope = buildTableRowScope(state, block.columns, cells, index);
      if (filterExpr !== null && !isInlineVisualTruthy(filterExpr.evaluate(scope))) {
        continue;
      }
      if (highlightExpr !== null && isInlineVisualTruthy(highlightExpr.evaluate(scope))) {
        highlightedIndexes.add(index);
      }
    }
    rows.push({ index, cells });
  }

  return { rows, highlightedIndexes };
}
