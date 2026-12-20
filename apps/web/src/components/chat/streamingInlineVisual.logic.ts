import {
  INLINE_VISUAL_BLOCK_TYPES,
  INLINE_VISUAL_MAX_BLOCKS,
  type InlineVisualSpec,
  type InlineVisualTone,
} from "@synara/contracts";
import { compileInlineVisualMarkup } from "./inlineVisualMarkup";
import { decodeInlineVisualSpec } from "./inlineVisualBlocks.logic";

export interface ParsedStreamingInlineVisual {
  readonly title: string;
  readonly spec: InlineVisualSpec;
  readonly partial: boolean;
}

export function buildStreamingInlineVisualKey(input: {
  readonly threadId?: string | null | undefined;
  readonly messageId?: string | null | undefined;
  readonly fenceOffset?: number | undefined;
}): string | undefined {
  if (!input.messageId || input.fenceOffset === undefined) return undefined;
  const scope = input.threadId ? `${input.threadId}:${input.messageId}` : input.messageId;
  return `${scope}:${input.fenceOffset}`;
}

const KNOWN_BLOCK_TYPES: ReadonlySet<string> = new Set(INLINE_VISUAL_BLOCK_TYPES);

type BlockTypeAliasResolution = {
  readonly type: (typeof INLINE_VISUAL_BLOCK_TYPES)[number];
  readonly listStyleFallback?: "checklist" | "steps";
};

const BLOCK_TYPE_ALIASES: Readonly<Record<string, BlockTypeAliasResolution>> = {
  comparison: { type: "compare" },
  flowchart: { type: "diagram" },
  graph: { type: "diagram" },
  barchart: { type: "bar-chart" },
  bar_chart: { type: "bar-chart" },
  linechart: { type: "line-chart" },
  line_chart: { type: "line-chart" },
  donut: { type: "donut-chart" },
  donutchart: { type: "donut-chart" },
  donut_chart: { type: "donut-chart" },
  pie: { type: "donut-chart" },
  "pie-chart": { type: "donut-chart" },
  slope: { type: "slope-chart" },
  slopechart: { type: "slope-chart" },
  slope_chart: { type: "slope-chart" },
  meter: { type: "gauge" },
  score: { type: "gauge" },
  heatmap: { type: "activity-heatmap" },
  activity_heatmap: { type: "activity-heatmap" },
  activityheatmap: { type: "activity-heatmap" },
  json: { type: "json-viewer" },
  json_viewer: { type: "json-viewer" },
  jsonviewer: { type: "json-viewer" },
  image_compare: { type: "image-compare" },
  imagecompare: { type: "image-compare" },
  "before-after": { type: "image-compare" },
  tree_table: { type: "tree-table" },
  treetable: { type: "tree-table" },
  checklist: { type: "list", listStyleFallback: "checklist" },
  steps: { type: "list", listStyleFallback: "steps" },
  alert: { type: "callout" },
};

const TONE_MAP: Readonly<Record<string, InlineVisualTone>> = {
  neutral: "neutral",
  default: "neutral",
  muted: "neutral",
  gray: "neutral",
  grey: "neutral",
  accent: "accent",
  info: "accent",
  primary: "accent",
  blue: "accent",
  highlight: "accent",
  success: "success",
  green: "success",
  ok: "success",
  good: "success",
  pass: "success",
  passed: "success",
  positive: "success",
  warning: "warning",
  warn: "warning",
  yellow: "warning",
  amber: "warning",
  caution: "warning",
  danger: "danger",
  error: "danger",
  red: "danger",
  fail: "danger",
  failed: "danger",
  critical: "danger",
  negative: "danger",
};

const CALLOUT_TONE_MAP: Readonly<Record<string, "info" | "success" | "warning" | "danger">> = {
  info: "info",
  accent: "info",
  note: "info",
  tip: "info",
  neutral: "info",
  success: "success",
  ok: "success",
  good: "success",
  warning: "warning",
  warn: "warning",
  caution: "warning",
  danger: "danger",
  error: "danger",
  critical: "danger",
  alert: "danger",
};

const LIST_STATUS_MAP: Readonly<Record<string, "done" | "current" | "pending" | "failed">> = {
  done: "done",
  complete: "done",
  completed: "done",
  passed: "done",
  pass: "done",
  ok: "done",
  checked: "done",
  finished: "done",
  current: "current",
  in_progress: "current",
  "in-progress": "current",
  inprogress: "current",
  active: "current",
  running: "current",
  working: "current",
  pending: "pending",
  todo: "pending",
  queued: "pending",
  waiting: "pending",
  open: "pending",
  planned: "pending",
  failed: "failed",
  fail: "failed",
  error: "failed",
  blocked: "failed",
  broken: "failed",
};

const LIST_STYLE_MAP: Readonly<Record<string, "bullets" | "numbered" | "checklist" | "steps">> = {
  bullets: "bullets",
  bullet: "bullets",
  unordered: "bullets",
  ul: "bullets",
  numbered: "numbered",
  number: "numbered",
  ordered: "numbered",
  ol: "numbered",
  checklist: "checklist",
  check: "checklist",
  tasks: "checklist",
  todo: "checklist",
  steps: "steps",
  step: "steps",
  timeline: "steps",
  progress: "steps",
};

const TREND_MAP: Readonly<Record<string, "up" | "down" | "flat">> = {
  up: "up",
  increase: "up",
  positive: "up",
  down: "down",
  decrease: "down",
  negative: "down",
  flat: "flat",
  neutral: "flat",
  unchanged: "flat",
  steady: "flat",
};

const DIAGRAM_DIRECTION_MAP: Readonly<Record<string, "LR" | "TD">> = {
  LR: "LR",
  RL: "LR",
  HORIZONTAL: "LR",
  TD: "TD",
  TB: "TD",
  VERTICAL: "TD",
};

const DIAGRAM_SHAPE_MAP: Readonly<Record<string, "box" | "pill" | "diamond">> = {
  box: "box",
  rect: "box",
  rectangle: "box",
  node: "box",
  pill: "pill",
  rounded: "pill",
  circle: "pill",
  stadium: "pill",
  diamond: "diamond",
  decision: "diamond",
  rhombus: "diamond",
};

const DIAGRAM_EDGE_STYLE_MAP: Readonly<Record<string, "solid" | "dashed">> = {
  solid: "solid",
  dashed: "dashed",
  dotted: "dashed",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function clampText(value: string, max: number): string | undefined {
  const trimmed = value.trim();
  if (trimmed.length === 0) return undefined;
  if (trimmed.length <= max) return trimmed;
  return `${trimmed.slice(0, Math.max(1, max - 1)).trimEnd()}…`;
}

function toOptionalText(value: unknown, max: number): string | undefined {
  if (typeof value === "string") return clampText(value, max);
  if (typeof value === "number" && Number.isFinite(value)) return clampText(String(value), max);
  if (typeof value === "boolean") return clampText(String(value), max);
  return undefined;
}

function firstOptionalText(values: readonly unknown[], max: number): string | undefined {
  for (const value of values) {
    const resolved = toOptionalText(value, max);
    if (resolved !== undefined) return resolved;
  }
  return undefined;
}

function toFiniteNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(trimmed)) return undefined;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function lookupLower<T>(map: Readonly<Record<string, T>>, value: unknown): T | undefined {
  return typeof value === "string" ? map[value.trim().toLowerCase()] : undefined;
}

function normalizeTone(value: unknown): InlineVisualTone | undefined {
  return lookupLower(TONE_MAP, value);
}

function normalizeListStatus(
  value: unknown,
  checked?: unknown,
): "done" | "current" | "pending" | "failed" | undefined {
  const mapped = lookupLower(LIST_STATUS_MAP, value);
  if (mapped !== undefined) return mapped;
  return typeof checked === "boolean" ? (checked ? "done" : "pending") : undefined;
}

function resolveBlockType(rawType: unknown): BlockTypeAliasResolution | null {
  if (typeof rawType !== "string") return null;
  const lowered = rawType.trim().toLowerCase();
  if (KNOWN_BLOCK_TYPES.has(lowered)) {
    return { type: lowered as (typeof INLINE_VISUAL_BLOCK_TYPES)[number] };
  }
  return BLOCK_TYPE_ALIASES[lowered] ?? null;
}

function clampTableText(value: string): string {
  return value.length <= 400 ? value : `${value.slice(0, 399)}…`;
}

function serializeTableCellFallback(value: unknown): string | null {
  try {
    const serialized = JSON.stringify(value);
    return typeof serialized === "string" ? clampTableText(serialized) : null;
  } catch {
    return null;
  }
}

function normalizeComplexTableCell(value: unknown, depth: number): string | number | null {
  if (depth < 2 && Array.isArray(value)) {
    const parts = value
      .map((entry) => normalizeTableCell(entry, depth + 1))
      .filter((entry): entry is string | number => entry !== null && entry !== "")
      .map(String);
    return parts.length > 0 ? clampTableText(parts.join(", ")) : null;
  }
  if (depth < 2 && isRecord(value)) {
    const inner = value.value ?? value.label ?? value.text ?? value.title ?? value.name;
    if (inner !== undefined && inner !== null) {
      return normalizeTableCell(inner, depth + 1);
    }
  }
  return serializeTableCellFallback(value);
}

function normalizeTableCell(value: unknown, depth = 0): string | number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string") return clampTableText(value);
  if (typeof value === "boolean") return value ? "true" : "false";
  return normalizeComplexTableCell(value, depth);
}

function parseCompareStringPoint(
  rawText: string,
  index: number,
): { readonly label: string; readonly value: string } | null {
  const trimmed = rawText.trim();
  if (trimmed.length === 0) return null;
  const colonSplit = /^([^:]{1,60}):\s+(.+)$/s.exec(trimmed);
  if (colonSplit && !/^https?$/i.test(colonSplit[1]!.trim())) {
    const label = clampText(colonSplit[1]!, 60);
    const value = clampText(colonSplit[2]!, 120);
    if (label && value) return { label, value };
  }
  const value = clampText(trimmed, 120);
  return value ? { label: `#${index + 1}`, value } : null;
}

function normalizeComparePoint(
  entry: unknown,
  index: number,
): { readonly label: string; readonly value: string } | null {
  if (typeof entry === "string" || typeof entry === "number" || typeof entry === "boolean") {
    return parseCompareStringPoint(String(entry), index);
  }
  if (!isRecord(entry)) return null;
  const label = firstOptionalText(
    [entry.label, entry.title, entry.key, entry.name, entry.metric],
    60,
  );
  const value = firstOptionalText([entry.value, entry.text, entry.detail, entry.description], 120);
  if (label && value) return { label, value };
  const single = value ?? label;
  return single ? parseCompareStringPoint(single, index) : null;
}

function combineCompareSubtitle(raw: Record<string, unknown>): string | undefined {
  const rawSubtitle = firstOptionalText([raw.subtitle, raw.description, raw.summary], 80);
  const rawBadge = firstOptionalText([raw.badge, raw.tag, raw.status], 80);
  if (rawBadge && rawSubtitle && rawBadge.toLowerCase() !== rawSubtitle.toLowerCase()) {
    return clampText(`${rawBadge} · ${rawSubtitle}`, 80);
  }
  return rawSubtitle ?? rawBadge;
}

function resolveOptionalBoolean(values: readonly unknown[]): boolean | undefined {
  for (const value of values) {
    if (typeof value === "boolean") return value;
  }
  return undefined;
}

function normalizeCompareOption(raw: unknown): Record<string, unknown> | null {
  if (!isRecord(raw)) return null;
  const title = firstOptionalText([raw.title, raw.label, raw.name, raw.heading], 60);
  const rawPoints = raw.points ?? raw.items ?? raw.rows ?? raw.features ?? raw.bullets ?? raw.pros;
  if (!title || !Array.isArray(rawPoints)) return null;

  const points: Array<{ readonly label: string; readonly value: string }> = [];
  for (const entry of rawPoints) {
    if (points.length >= 12) break;
    const normalized = normalizeComparePoint(entry, points.length);
    if (normalized) points.push(normalized);
  }
  if (points.length === 0) return null;

  const subtitle = combineCompareSubtitle(raw);
  const highlight = resolveOptionalBoolean([raw.highlight, raw.recommended, raw.preferred]);
  return {
    title,
    ...(subtitle !== undefined ? { subtitle } : {}),
    ...(highlight !== undefined ? { highlight } : {}),
    points,
  };
}

function normalizeOptionalDecimals(value: unknown): number | undefined {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 6
    ? value
    : undefined;
}

function normalizeOptionalSparkline(value: unknown): number[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const parsed = value
    .slice(0, 48)
    .map(toFiniteNumber)
    .filter((entry): entry is number => entry !== undefined);
  return parsed.length >= 2 ? parsed : undefined;
}

function normalizeStatItem(item: unknown): Record<string, unknown> | null {
  if (!isRecord(item)) return null;
  const label = firstOptionalText([item.label, item.title, item.name, item.metric], 60);
  const value = firstOptionalText([item.value, item.stat, item.figure, item.count], 40);
  const valueExpr = toOptionalText(item.valueExpr, 300);
  if (!label || (!value && !valueExpr)) return null;
  const detail = firstOptionalText(
    [
      item.detail,
      item.description,
      item.sublabel,
      item.subtitle,
      item.delta,
      item.change,
      item.caption,
    ],
    80,
  );
  const trend = lookupLower(TREND_MAP, item.trend);
  const tone = normalizeTone(item.tone ?? item.color ?? item.variant);
  const lead = typeof item.lead === "boolean" ? item.lead : undefined;
  const prefix = toOptionalText(item.prefix, 4);
  const unit = toOptionalText(item.unit, 12);
  const decimals = normalizeOptionalDecimals(item.decimals);
  const sparkline = normalizeOptionalSparkline(item.sparkline);
  return {
    label,
    ...(value !== undefined ? { value } : {}),
    ...(valueExpr !== undefined ? { valueExpr } : {}),
    ...(prefix !== undefined ? { prefix } : {}),
    ...(unit !== undefined ? { unit } : {}),
    ...(decimals !== undefined ? { decimals } : {}),
    ...(detail !== undefined ? { detail } : {}),
    ...(trend !== undefined ? { trend } : {}),
    ...(tone !== undefined ? { tone } : {}),
    ...(lead !== undefined ? { lead } : {}),
    ...(sparkline !== undefined ? { sparkline } : {}),
  };
}

function normalizeStatsBlock(raw: Record<string, unknown>): Record<string, unknown> | null {
  const rawItems = raw.items ?? raw.stats ?? raw.metrics;
  if (!Array.isArray(rawItems)) return null;
  const items = rawItems
    .slice(0, 6)
    .map(normalizeStatItem)
    .filter((entry): entry is Record<string, unknown> => entry !== null);
  return items.length > 0 ? { type: "stats", items } : null;
}

function normalizeBarChartItem(item: unknown): Record<string, unknown> | null {
  if (!isRecord(item)) return null;
  const label = firstOptionalText([item.label, item.title, item.name], 60);
  const value = toFiniteNumber(item.value ?? item.count ?? item.y);
  if (!label || value === undefined) return null;
  const baseline = toFiniteNumber(item.baseline);
  const highlight = typeof item.highlight === "boolean" ? item.highlight : undefined;
  const detail = firstOptionalText([item.detail, item.description, item.sublabel], 80);
  return {
    label,
    value,
    ...(baseline !== undefined ? { baseline } : {}),
    ...(highlight !== undefined ? { highlight } : {}),
    ...(detail !== undefined ? { detail } : {}),
  };
}

function normalizeBarChartBlock(raw: Record<string, unknown>): Record<string, unknown> | null {
  const rawItems = raw.items ?? raw.data ?? raw.bars;
  if (!Array.isArray(rawItems)) return null;
  const items = rawItems
    .slice(0, 40)
    .map(normalizeBarChartItem)
    .filter((entry): entry is Record<string, unknown> => entry !== null);
  if (items.length === 0) return null;
  const title = toOptionalText(raw.title, 120);
  const unit = toOptionalText(raw.unit, 12);
  const sort = raw.sort === "none" || raw.sort === "value" ? raw.sort : undefined;
  const baselineLabel = toOptionalText(raw.baselineLabel, 24);
  const valueLabel = toOptionalText(raw.valueLabel, 24);
  const better = raw.better === "lower" || raw.better === "higher" ? raw.better : undefined;
  return {
    type: "bar-chart",
    ...(title !== undefined ? { title } : {}),
    ...(unit !== undefined ? { unit } : {}),
    items,
    ...(sort !== undefined ? { sort } : {}),
    ...(baselineLabel !== undefined ? { baselineLabel } : {}),
    ...(valueLabel !== undefined ? { valueLabel } : {}),
    ...(better !== undefined ? { better } : {}),
  };
}

function normalizeLineChartSeriesEntry(
  entry: unknown,
  labelCount: number,
): { readonly name: string; readonly values: Array<number | null> } | null {
  if (!isRecord(entry)) return null;
  const name = firstOptionalText([entry.name, entry.label, entry.title], 40);
  const rawValues = entry.values ?? entry.data;
  if (!name || !Array.isArray(rawValues)) return null;
  const values: Array<number | null> = [];
  for (let i = 0; i < labelCount; i += 1) {
    values.push(toFiniteNumber(rawValues[i]) ?? null);
  }
  return { name, values };
}

function normalizeLineChartPointData(
  raw: Record<string, unknown>,
  rawData: readonly unknown[],
): {
  readonly labels: string[];
  readonly series: Array<{ readonly name: string; readonly values: Array<number | null> }>;
} | null {
  const labels: string[] = [];
  const values: Array<number | null> = [];
  for (const entry of rawData.slice(0, 200)) {
    if (!isRecord(entry)) continue;
    const label = firstOptionalText([entry.label, entry.name, entry.title, entry.x], 24);
    if (!label) continue;
    labels.push(label);
    values.push(toFiniteNumber(entry.value ?? entry.y) ?? null);
  }
  if (labels.length < 2 || values.every((value) => value === null)) return null;
  const seriesName = firstOptionalText([raw.seriesName, raw.valueLabel, raw.title], 40) ?? "Value";
  return { labels, series: [{ name: seriesName, values }] };
}

function extractRawLineChartLabels(raw: Record<string, unknown>): unknown[] | null {
  if (Array.isArray(raw.labels)) return raw.labels;
  if (Array.isArray(raw.xLabels)) return raw.xLabels;
  if (Array.isArray(raw.categories)) return raw.categories;
  return null;
}

function extractRawLineChartSeries(raw: Record<string, unknown>): unknown[] | null {
  if (Array.isArray(raw.series)) return raw.series;
  if (Array.isArray(raw.datasets)) return raw.datasets;
  if (Array.isArray(raw.data)) return raw.data;
  return null;
}

function normalizeLineChartBlock(raw: Record<string, unknown>): Record<string, unknown> | null {
  const rawLabels = extractRawLineChartLabels(raw);
  const rawSeries = extractRawLineChartSeries(raw);
  let labels: string[];
  let series: Array<{ readonly name: string; readonly values: Array<number | null> }>;

  if (rawLabels && rawSeries) {
    labels = rawLabels
      .slice(0, 200)
      .map((label) => toOptionalText(label, 24))
      .filter((label): label is string => label !== undefined);
    if (labels.length < 2) return null;
    series = rawSeries
      .slice(0, 6)
      .map((entry) => normalizeLineChartSeriesEntry(entry, labels.length))
      .filter((entry): entry is NonNullable<typeof entry> => entry !== null);
  } else if (!rawLabels && Array.isArray(raw.data)) {
    const derived = normalizeLineChartPointData(raw, raw.data);
    if (!derived) return null;
    labels = derived.labels;
    series = derived.series;
  } else {
    return null;
  }

  if (series.length === 0) return null;
  const title = toOptionalText(raw.title, 120);
  const unit = toOptionalText(raw.unit, 12);
  return {
    type: "line-chart",
    ...(title !== undefined ? { title } : {}),
    ...(unit !== undefined ? { unit } : {}),
    labels,
    series,
  };
}

interface NormalizedTableColumnEntry {
  readonly keys: readonly string[];
  readonly hasExplicitKey: boolean;
  readonly column: {
    readonly label: string;
    readonly format?: "text" | "number" | "percent";
    readonly tones?: Record<string, InlineVisualTone>;
  };
}

function collectColumnKeys(
  col: Record<string, unknown>,
  label: string,
): {
  readonly keys: readonly string[];
  readonly hasExplicitKey: boolean;
} {
  const explicitCandidates = [col.key, col.id, col.field, col.accessor, col.name];
  const explicitKeys: string[] = [];
  for (const candidate of explicitCandidates) {
    if (typeof candidate === "string" && candidate.trim().length > 0) {
      const trimmed = candidate.trim();
      if (!explicitKeys.includes(trimmed)) explicitKeys.push(trimmed);
    }
  }
  const keys = explicitKeys.includes(label) ? explicitKeys : [...explicitKeys, label];
  return { keys, hasExplicitKey: explicitKeys.length > 0 };
}

function normalizeTableColumn(col: unknown): NormalizedTableColumnEntry | null {
  if (typeof col === "string" || typeof col === "number") {
    const label = toOptionalText(col, 60);
    return label ? { keys: [String(col).trim()], hasExplicitKey: false, column: { label } } : null;
  }
  if (!isRecord(col)) return null;
  const label = firstOptionalText(
    [col.label, col.title, col.header, col.name, col.key, col.id, col.field, col.accessor],
    60,
  );
  if (!label) return null;
  const format =
    col.format === "text" || col.format === "number" || col.format === "percent"
      ? col.format
      : undefined;
  const tones = normalizeToneRecord(col.tones);
  const { keys, hasExplicitKey } = collectColumnKeys(col, label);
  return {
    keys,
    hasExplicitKey,
    column: {
      label,
      ...(format !== undefined ? { format } : {}),
      ...(tones !== undefined ? { tones } : {}),
    },
  };
}

function normalizeToneRecord(raw: unknown): Record<string, InlineVisualTone> | undefined {
  if (!isRecord(raw)) return undefined;
  const cleaned: Record<string, InlineVisualTone> = {};
  for (const [key, value] of Object.entries(raw)) {
    const tone = normalizeTone(value);
    if (tone) cleaned[key] = tone;
  }
  return Object.keys(cleaned).length > 0 ? cleaned : undefined;
}

function lookupRowValue(
  rawRow: Record<string, unknown>,
  lowered: ReadonlyMap<string, { readonly key: string; readonly value: unknown }>,
  keys: readonly string[],
): { readonly matchedKey: string | null; readonly value: unknown } {
  for (const key of keys) {
    if (Object.prototype.hasOwnProperty.call(rawRow, key)) {
      return { matchedKey: key, value: rawRow[key] };
    }
  }
  for (const key of keys) {
    const found = lowered.get(key.toLowerCase());
    if (found !== undefined) {
      return { matchedKey: found.key, value: found.value };
    }
  }
  return { matchedKey: null, value: undefined };
}

function normalizeObjectTableRow(
  rawRow: Record<string, unknown>,
  columnsWithKeys: readonly NormalizedTableColumnEntry[],
): Array<string | number | null> {
  const lowered = new Map<string, { readonly key: string; readonly value: unknown }>();
  const rowEntries = Object.entries(rawRow);
  for (const [key, value] of rowEntries) {
    const lower = key.toLowerCase();
    if (!lowered.has(lower)) lowered.set(lower, { key, value });
  }

  const matches = columnsWithKeys.map((col) => lookupRowValue(rawRow, lowered, col.keys));
  const matchedKeys = new Set(
    matches.map((entry) => entry.matchedKey).filter((key): key is string => key !== null),
  );
  if (matchedKeys.size === 0) {
    return columnsWithKeys.map((_, index) => normalizeTableCell(rowEntries[index]?.[1]));
  }

  const allowPositionalFallback =
    !columnsWithKeys.some((col) => col.hasExplicitKey) &&
    matchedKeys.size < columnsWithKeys.length &&
    rowEntries.length === columnsWithKeys.length;
  return matches.map((entry, index) => {
    if (entry.matchedKey !== null) return normalizeTableCell(entry.value);
    if (allowPositionalFallback) {
      const positional = rowEntries[index];
      if (positional && !matchedKeys.has(positional[0])) {
        return normalizeTableCell(positional[1]);
      }
    }
    return null;
  });
}

function normalizeTableRow(
  rawRow: unknown,
  columnsWithKeys: readonly NormalizedTableColumnEntry[],
): Array<string | number | null> | null {
  if (Array.isArray(rawRow)) {
    if (rawRow.length === 0) return null;
    const row: Array<string | number | null> = [];
    for (let i = 0; i < columnsWithKeys.length; i += 1) {
      row.push(normalizeTableCell(rawRow[i]));
    }
    return row;
  }
  return isRecord(rawRow) ? normalizeObjectTableRow(rawRow, columnsWithKeys) : null;
}

function inferTableColumnKeys(rawRows: readonly unknown[]): string[] {
  const keys = new Set<string>();
  for (const row of rawRows.slice(0, 200)) {
    if (!isRecord(row)) continue;
    for (const key of Object.keys(row)) {
      if (key.trim().length > 0) keys.add(key);
    }
  }
  return Array.from(keys);
}

function extractRawTableColumns(
  raw: Record<string, unknown>,
  rawRows: readonly unknown[],
): unknown[] | null {
  if (Array.isArray(raw.columns) && raw.columns.length > 0) return raw.columns;
  if (Array.isArray(raw.headers) && raw.headers.length > 0) return raw.headers;
  if (Array.isArray(raw.cols) && raw.cols.length > 0) return raw.cols;
  const inferred = inferTableColumnKeys(rawRows);
  return inferred.length > 0 ? inferred : null;
}

function normalizeHighlightRow(value: unknown, rowCount: number): number | undefined {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value < rowCount
    ? value
    : undefined;
}

function normalizeTableBlock(raw: Record<string, unknown>): Record<string, unknown> | null {
  const rawRows = Array.isArray(raw.rows) ? raw.rows : Array.isArray(raw.data) ? raw.data : null;
  if (!rawRows || rawRows.length === 0) return null;
  const rawCols = extractRawTableColumns(raw, rawRows);
  if (!rawCols || rawCols.length === 0) return null;

  const columnsWithKeys = rawCols
    .slice(0, 10)
    .map(normalizeTableColumn)
    .filter((entry): entry is NormalizedTableColumnEntry => entry !== null);
  if (columnsWithKeys.length === 0) return null;

  const rows: Array<Array<string | number | null>> = [];
  for (const rawRow of rawRows.slice(0, 200)) {
    const normalized = normalizeTableRow(rawRow, columnsWithKeys);
    if (normalized) rows.push(normalized);
  }
  if (rows.length === 0) return null;

  const title = toOptionalText(raw.title, 120);
  const highlightRow = normalizeHighlightRow(raw.highlightRow, rows.length);
  const filterExpr = toOptionalText(raw.filterExpr, 300);
  const highlightRowExpr = toOptionalText(raw.highlightRowExpr, 300);
  return {
    type: "table",
    ...(title !== undefined ? { title } : {}),
    columns: columnsWithKeys.map((entry) => entry.column),
    rows,
    ...(highlightRow !== undefined ? { highlightRow } : {}),
    ...(filterExpr !== undefined ? { filterExpr } : {}),
    ...(highlightRowExpr !== undefined ? { highlightRowExpr } : {}),
  };
}

function normalizeListItem(item: unknown): Record<string, unknown> | null {
  if (typeof item === "string" || typeof item === "number" || typeof item === "boolean") {
    const title = toOptionalText(item, 200);
    return title ? { title } : null;
  }
  if (!isRecord(item)) return null;
  const title = firstOptionalText(
    [item.title, item.label, item.text, item.name, item.summary],
    200,
  );
  if (!title) return null;
  const detail = firstOptionalText(
    [item.detail, item.description, item.subtitle, item.note, item.meta],
    400,
  );
  const status = normalizeListStatus(item.status ?? item.state, item.checked);
  const tone = normalizeTone(item.tone ?? item.color ?? item.variant);
  const nodeId = firstOptionalText([item.nodeId, item.diagramNodeId, item.node], 48);
  return {
    title,
    ...(detail !== undefined ? { detail } : {}),
    ...(status !== undefined ? { status } : {}),
    ...(tone !== undefined ? { tone } : {}),
    ...(nodeId !== undefined ? { nodeId } : {}),
  };
}

function normalizeListBlock(
  raw: Record<string, unknown>,
  styleFallback?: "checklist" | "steps",
): Record<string, unknown> | null {
  const rawItems = raw.items ?? raw.entries ?? raw.steps ?? raw.tasks;
  if (!Array.isArray(rawItems)) return null;
  const items = rawItems
    .slice(0, 40)
    .map(normalizeListItem)
    .filter((entry): entry is Record<string, unknown> => entry !== null);
  if (items.length === 0) return null;
  const title = toOptionalText(raw.title, 120);
  const style = lookupLower(LIST_STYLE_MAP, raw.style) ?? styleFallback;
  const stepBind = normalizeStateKey(raw.stepBind ?? raw.bindStep);
  return {
    type: "list",
    ...(raw.collapsed === true ? { collapsed: true } : {}),
    ...(title !== undefined ? { title } : {}),
    ...(style !== undefined ? { style } : {}),
    ...(stepBind !== undefined ? { stepBind } : {}),
    items,
  };
}

function normalizeCalloutBlock(raw: Record<string, unknown>): Record<string, unknown> | null {
  const text = firstOptionalText(
    [raw.text, raw.body, raw.message, raw.content, raw.description],
    1_000,
  );
  if (!text) return null;
  const title = toOptionalText(raw.title, 120);
  const tone = lookupLower(CALLOUT_TONE_MAP, raw.tone ?? raw.variant ?? raw.level ?? raw.kind);
  return {
    type: "callout",
    ...(tone !== undefined ? { tone } : {}),
    ...(title !== undefined ? { title } : {}),
    text,
  };
}

function extractRawCompareOptions(raw: Record<string, unknown>): unknown[] | null {
  if (Array.isArray(raw.options)) return raw.options;
  if (raw.left !== undefined || raw.right !== undefined) {
    return [raw.left, raw.middle ?? raw.center, raw.right].filter(
      (entry) => entry !== undefined && entry !== null,
    );
  }
  const fallbackArray = raw.columns ?? raw.cards ?? raw.sides ?? raw.items;
  return Array.isArray(fallbackArray) ? fallbackArray : null;
}

function normalizeCompareBlock(raw: Record<string, unknown>): Record<string, unknown> | null {
  const rawOptions = extractRawCompareOptions(raw);
  if (!rawOptions) return null;
  const options = rawOptions
    .slice(0, 4)
    .map(normalizeCompareOption)
    .filter((entry): entry is Record<string, unknown> => entry !== null);
  return options.length >= 2 ? { type: "compare", options } : null;
}

function normalizeCalculatorInput(entry: unknown): Record<string, unknown> | null {
  if (!isRecord(entry)) return null;
  const id = typeof entry.id === "string" ? entry.id.trim() : undefined;
  const label = firstOptionalText([entry.label, entry.title, entry.name], 60);
  const value = toFiniteNumber(entry.value);
  if (!id || !label || value === undefined) return null;
  const min = toFiniteNumber(entry.min);
  const max = toFiniteNumber(entry.max);
  const rawStep = toFiniteNumber(entry.step);
  const step = rawStep !== undefined && rawStep > 0 ? rawStep : undefined;
  const unit = toOptionalText(entry.unit, 12);
  return {
    id,
    label,
    value,
    ...(min !== undefined ? { min } : {}),
    ...(max !== undefined ? { max } : {}),
    ...(step !== undefined ? { step } : {}),
    ...(unit !== undefined ? { unit } : {}),
  };
}

function normalizeCalculatorOutput(entry: unknown): Record<string, unknown> | null {
  if (!isRecord(entry)) return null;
  const id =
    typeof entry.id === "string" && entry.id.trim().length > 0 ? entry.id.trim() : undefined;
  const label = firstOptionalText([entry.label, entry.title, entry.name], 60);
  const formula = toOptionalText(entry.formula, 300);
  if (!label || !formula) return null;
  const unit = toOptionalText(entry.unit, 12);
  const prefix = toOptionalText(entry.prefix, 4);
  const decimals =
    typeof entry.decimals === "number" &&
    Number.isInteger(entry.decimals) &&
    entry.decimals >= 0 &&
    entry.decimals <= 6
      ? entry.decimals
      : undefined;
  const emphasis = typeof entry.emphasis === "boolean" ? entry.emphasis : undefined;
  return {
    ...(id !== undefined ? { id } : {}),
    label,
    formula,
    ...(unit !== undefined ? { unit } : {}),
    ...(prefix !== undefined ? { prefix } : {}),
    ...(decimals !== undefined ? { decimals } : {}),
    ...(emphasis !== undefined ? { emphasis } : {}),
  };
}

interface NormalizeStreamingOptions {
  readonly allowPartialTail?: boolean | undefined;
}

function normalizeCalculatorBlock(
  raw: Record<string, unknown>,
  options?: NormalizeStreamingOptions,
): Record<string, unknown> | null {
  if (!Array.isArray(raw.inputs)) return null;
  const inputs = raw.inputs
    .slice(0, 8)
    .map(normalizeCalculatorInput)
    .filter((entry): entry is Record<string, unknown> => entry !== null);
  const rawOutputs = Array.isArray(raw.outputs) ? raw.outputs : [];
  const outputs = rawOutputs
    .slice(0, 8)
    .map(normalizeCalculatorOutput)
    .filter((entry): entry is Record<string, unknown> => entry !== null);
  if (inputs.length === 0) return null;
  if (outputs.length === 0 && !options?.allowPartialTail) return null;
  const title = toOptionalText(raw.title, 120);
  return {
    type: "calculator",
    ...(title !== undefined ? { title } : {}),
    inputs,
    outputs,
  };
}

function normalizeChoiceOption(entry: unknown): Record<string, unknown> | null {
  if (typeof entry === "string" || typeof entry === "number") {
    const label = toOptionalText(entry, 80);
    return label ? { label } : null;
  }
  if (!isRecord(entry)) return null;
  const label = firstOptionalText([entry.label, entry.title, entry.text, entry.name], 80);
  if (!label) return null;
  const description = firstOptionalText([entry.description, entry.detail, entry.subtitle], 160);
  const message = toOptionalText(entry.message, 1_000);
  return {
    label,
    ...(description !== undefined ? { description } : {}),
    ...(message !== undefined ? { message } : {}),
  };
}

function normalizeChoicesBlock(raw: Record<string, unknown>): Record<string, unknown> | null {
  const rawOptions = raw.options ?? raw.choices ?? raw.items;
  if (!Array.isArray(rawOptions)) return null;
  const options = rawOptions
    .slice(0, 6)
    .map(normalizeChoiceOption)
    .filter((entry): entry is Record<string, unknown> => entry !== null);
  if (options.length === 0) return null;
  const prompt = firstOptionalText([raw.prompt, raw.title, raw.question], 200);
  return {
    type: "choices",
    ...(prompt !== undefined ? { prompt } : {}),
    options,
  };
}

function normalizeDiagramNode(node: unknown, index: number): Record<string, unknown> | null {
  if (!isRecord(node)) return null;
  const id = firstOptionalText([node.id, node.key, node.name], 48) ?? `node-${index + 1}`;
  const label = firstOptionalText([node.label, node.title, node.text, node.name, node.id], 80);
  if (!label) return null;
  const detail = firstOptionalText(
    [node.detail, node.description, node.subtitle, node.sublabel],
    160,
  );
  const shape = lookupLower(DIAGRAM_SHAPE_MAP, node.shape);
  const tone = normalizeTone(node.tone ?? node.color ?? node.variant);
  return {
    id,
    label,
    ...(detail !== undefined ? { detail } : {}),
    ...(shape !== undefined ? { shape } : {}),
    ...(tone !== undefined ? { tone } : {}),
  };
}

function normalizeDiagramEdge(edge: unknown): Record<string, unknown> | null {
  if (!isRecord(edge)) return null;
  const from = firstOptionalText([edge.from, edge.source, edge.src, edge.start], 48);
  const to = firstOptionalText([edge.to, edge.target, edge.dst, edge.end], 48);
  if (!from || !to) return null;
  const label = firstOptionalText([edge.label, edge.title, edge.text], 80);
  const style = lookupLower(DIAGRAM_EDGE_STYLE_MAP, edge.style);
  return {
    from,
    to,
    ...(label !== undefined ? { label } : {}),
    ...(style !== undefined ? { style } : {}),
  };
}

function normalizeDiagramBlock(raw: Record<string, unknown>): Record<string, unknown> | null {
  if (!Array.isArray(raw.nodes)) return null;
  const nodes = raw.nodes
    .slice(0, 20)
    .map(normalizeDiagramNode)
    .filter((entry): entry is Record<string, unknown> => entry !== null);
  if (nodes.length === 0) return null;

  const rawEdges = Array.isArray(raw.edges)
    ? raw.edges
    : Array.isArray(raw.links)
      ? raw.links
      : Array.isArray(raw.connections)
        ? raw.connections
        : [];
  const edges = rawEdges
    .slice(0, 40)
    .map(normalizeDiagramEdge)
    .filter((entry): entry is Record<string, unknown> => entry !== null);

  const title = toOptionalText(raw.title, 120);
  const rawDir = raw.direction ?? raw.dir ?? raw.layout;
  const direction =
    typeof rawDir === "string" ? DIAGRAM_DIRECTION_MAP[rawDir.trim().toUpperCase()] : undefined;
  const activeNodeExpr = toOptionalText(raw.activeNodeExpr, 300);
  const stepBind = normalizeStateKey(raw.stepBind ?? raw.bindStep);
  return {
    type: "diagram",
    ...(title !== undefined ? { title } : {}),
    ...(direction !== undefined ? { direction } : {}),
    nodes,
    edges,
    ...(activeNodeExpr !== undefined ? { activeNodeExpr } : {}),
    ...(stepBind !== undefined ? { stepBind } : {}),
  };
}

function normalizeDonutChartBlock(raw: Record<string, unknown>): Record<string, unknown> | null {
  const rawItems = raw.items ?? raw.slices ?? raw.data ?? raw.segments;
  if (!Array.isArray(rawItems)) return null;
  const items: Array<Record<string, unknown>> = [];
  for (const entry of rawItems.slice(0, 12)) {
    if (!isRecord(entry)) continue;
    const label = firstOptionalText([entry.label, entry.name, entry.title], 60);
    const value = toFiniteNumber(entry.value ?? entry.count ?? entry.amount);
    if (!label || value === undefined || value < 0) continue;
    const tone = normalizeTone(entry.tone ?? entry.color ?? entry.variant);
    const detail = firstOptionalText([entry.detail, entry.description, entry.sublabel], 80);
    items.push({
      label,
      value,
      ...(tone !== undefined ? { tone } : {}),
      ...(detail !== undefined ? { detail } : {}),
    });
  }
  if (items.length < 2) return null;
  const title = toOptionalText(raw.title, 120);
  const unit = toOptionalText(raw.unit, 12);
  const centerLabel = firstOptionalText([raw.centerLabel, raw.totalLabel], 40);
  return {
    type: "donut-chart",
    ...(title !== undefined ? { title } : {}),
    ...(unit !== undefined ? { unit } : {}),
    ...(centerLabel !== undefined ? { centerLabel } : {}),
    items,
  };
}

function normalizeSlopeItem(entry: unknown): Record<string, unknown> | null {
  if (!isRecord(entry)) return null;
  const label = firstOptionalText([entry.label, entry.name, entry.title], 60);
  const from = toFiniteNumber(entry.from ?? entry.before ?? entry.start ?? entry.baseline);
  const to = toFiniteNumber(entry.to ?? entry.after ?? entry.end ?? entry.value);
  if (!label || from === undefined || to === undefined) return null;
  const highlight = typeof entry.highlight === "boolean" ? entry.highlight : undefined;
  return {
    label,
    from,
    to,
    ...(highlight !== undefined ? { highlight } : {}),
  };
}

function normalizeSlopeChartBlock(raw: Record<string, unknown>): Record<string, unknown> | null {
  const rawItems = raw.items ?? raw.series ?? raw.data ?? raw.rows;
  if (!Array.isArray(rawItems)) return null;
  const items = rawItems
    .slice(0, 12)
    .map(normalizeSlopeItem)
    .filter((entry): entry is Record<string, unknown> => entry !== null);
  if (items.length < 2) return null;
  const title = toOptionalText(raw.title, 120);
  const unit = toOptionalText(raw.unit, 12);
  const fromLabel =
    firstOptionalText([raw.fromLabel, raw.beforeLabel, raw.leftLabel], 40) ?? "Before";
  const toLabel = firstOptionalText([raw.toLabel, raw.afterLabel, raw.rightLabel], 40) ?? "After";
  const better = raw.better === "lower" || raw.better === "higher" ? raw.better : undefined;
  return {
    type: "slope-chart",
    ...(title !== undefined ? { title } : {}),
    ...(unit !== undefined ? { unit } : {}),
    fromLabel,
    toLabel,
    ...(better !== undefined ? { better } : {}),
    items,
  };
}

function normalizeGaugeThresholds(raw: unknown): Record<string, number> | undefined {
  if (!isRecord(raw)) return undefined;
  const warn = toFiniteNumber(raw.warn ?? raw.warning);
  const danger = toFiniteNumber(raw.danger ?? raw.critical);
  if (warn === undefined && danger === undefined) return undefined;
  return {
    ...(warn !== undefined ? { warn } : {}),
    ...(danger !== undefined ? { danger } : {}),
  };
}

function normalizeGaugeBlock(raw: Record<string, unknown>): Record<string, unknown> | null {
  const value = toFiniteNumber(raw.value ?? raw.score ?? raw.current);
  if (value === undefined) return null;
  const label = firstOptionalText([raw.label, raw.title, raw.name], 60) ?? "Score";
  const title = toOptionalText(raw.title, 120);
  const min = toFiniteNumber(raw.min);
  const max = toFiniteNumber(raw.max);
  const unit = toOptionalText(raw.unit, 12);
  const detail = firstOptionalText([raw.detail, raw.subtitle, raw.description], 120);
  const tone = normalizeTone(raw.tone ?? raw.color ?? raw.variant);
  const thresholds = normalizeGaugeThresholds(raw.thresholds);
  return {
    type: "gauge",
    ...(title !== undefined ? { title } : {}),
    label,
    value,
    ...(min !== undefined ? { min } : {}),
    ...(max !== undefined ? { max } : {}),
    ...(unit !== undefined ? { unit } : {}),
    ...(detail !== undefined ? { detail } : {}),
    ...(tone !== undefined ? { tone } : {}),
    ...(thresholds !== undefined ? { thresholds } : {}),
  };
}

function normalizeActivityHeatmapBlock(
  raw: Record<string, unknown>,
): Record<string, unknown> | null {
  const rawItems = raw.items ?? raw.data ?? raw.days ?? raw.cells;
  if (!Array.isArray(rawItems)) return null;
  const items: Array<Record<string, unknown>> = [];
  for (const entry of rawItems.slice(0, 371)) {
    if (!isRecord(entry)) continue;
    const date = firstOptionalText([entry.date, entry.day, entry.key, entry.label], 24);
    const value = toFiniteNumber(entry.value ?? entry.count ?? entry.level);
    if (!date || value === undefined || value < 0) continue;
    const label = toOptionalText(entry.label, 80);
    items.push({
      date,
      value,
      ...(label !== undefined && label !== date ? { label } : {}),
    });
  }
  if (items.length < 7) return null;
  const title = toOptionalText(raw.title, 120);
  const unit = toOptionalText(raw.unit, 24);
  return {
    type: "activity-heatmap",
    ...(title !== undefined ? { title } : {}),
    ...(unit !== undefined ? { unit } : {}),
    items,
  };
}

function normalizeTimelineItem(entry: unknown): Record<string, unknown> | null {
  if (!isRecord(entry)) return null;
  const title = firstOptionalText([entry.title, entry.label, entry.name, entry.summary], 160);
  if (!title) return null;
  const timestamp = firstOptionalText([entry.timestamp, entry.time, entry.date, entry.when], 40);
  const detail = firstOptionalText([entry.detail, entry.description, entry.body, entry.note], 400);
  const status = normalizeListStatus(entry.status ?? entry.state);
  const tone = normalizeTone(entry.tone ?? entry.color ?? entry.variant);
  const meta = firstOptionalText([entry.meta, entry.tag, entry.actor, entry.duration], 80);
  const nodeId = firstOptionalText([entry.nodeId, entry.diagramNodeId, entry.node], 48);
  return {
    title,
    ...(timestamp !== undefined ? { timestamp } : {}),
    ...(detail !== undefined ? { detail } : {}),
    ...(status !== undefined ? { status } : {}),
    ...(tone !== undefined ? { tone } : {}),
    ...(meta !== undefined ? { meta } : {}),
    ...(nodeId !== undefined ? { nodeId } : {}),
  };
}

function normalizeTimelineBlock(raw: Record<string, unknown>): Record<string, unknown> | null {
  const rawItems = raw.items ?? raw.events ?? raw.entries ?? raw.steps;
  if (!Array.isArray(rawItems)) return null;
  const items = rawItems
    .slice(0, 30)
    .map(normalizeTimelineItem)
    .filter((entry): entry is Record<string, unknown> => entry !== null);
  if (items.length === 0) return null;
  const title = toOptionalText(raw.title, 120);
  const stepBind = normalizeStateKey(raw.stepBind ?? raw.bindStep);
  return {
    type: "timeline",
    ...(title !== undefined ? { title } : {}),
    ...(stepBind !== undefined ? { stepBind } : {}),
    items,
  };
}

function normalizeJsonViewerBlock(raw: Record<string, unknown>): Record<string, unknown> | null {
  const data = raw.data !== undefined ? raw.data : raw.value !== undefined ? raw.value : raw.json;
  if (data === undefined) return null;
  const title = toOptionalText(raw.title, 120);
  const defaultExpandDepth =
    typeof raw.defaultExpandDepth === "number" &&
    Number.isInteger(raw.defaultExpandDepth) &&
    raw.defaultExpandDepth >= 0 &&
    raw.defaultExpandDepth <= 6
      ? raw.defaultExpandDepth
      : undefined;
  return {
    type: "json-viewer",
    ...(title !== undefined ? { title } : {}),
    data,
    ...(defaultExpandDepth !== undefined ? { defaultExpandDepth } : {}),
  };
}

function normalizeImageCompareSide(
  raw: unknown,
): { readonly src: string; readonly label?: string; readonly alt?: string } | null {
  if (typeof raw === "string") {
    const src = clampText(raw, 4_000);
    return src ? { src } : null;
  }
  if (!isRecord(raw)) return null;
  const src = firstOptionalText([raw.src, raw.url, raw.image], 4_000);
  if (!src) return null;
  const label = toOptionalText(raw.label, 40);
  const alt = toOptionalText(raw.alt, 120);
  return {
    src,
    ...(label !== undefined ? { label } : {}),
    ...(alt !== undefined ? { alt } : {}),
  };
}

function normalizeImageCompareBlock(raw: Record<string, unknown>): Record<string, unknown> | null {
  const before = normalizeImageCompareSide(raw.before ?? raw.left);
  const after = normalizeImageCompareSide(raw.after ?? raw.right);
  if (!before || !after) return null;
  const title = toOptionalText(raw.title, 120);
  const initialPosition = toFiniteNumber(raw.initialPosition ?? raw.position);
  const clampedPosition =
    initialPosition !== undefined ? Math.min(100, Math.max(0, initialPosition)) : undefined;
  return {
    type: "image-compare",
    ...(title !== undefined ? { title } : {}),
    before,
    after,
    ...(clampedPosition !== undefined ? { initialPosition: clampedPosition } : {}),
  };
}

function normalizeTreeTableRow(
  rawRow: unknown,
  columnsWithKeys: readonly NormalizedTableColumnEntry[],
  depth: number,
  fallbackId: string,
): Record<string, unknown> | null {
  if (!isRecord(rawRow)) return null;
  const id = firstOptionalText([rawRow.id, rawRow.key], 64) ?? fallbackId;
  const rawCells = rawRow.cells ?? rawRow.values;
  const cells = Array.isArray(rawCells)
    ? columnsWithKeys.map((_, index) => normalizeTableCell(rawCells[index]))
    : normalizeObjectTableRow(rawRow, columnsWithKeys);
  if (cells.length === 0) return null;
  const expanded = typeof rawRow.expanded === "boolean" ? rawRow.expanded : undefined;
  const rawChildren = depth < 2 && Array.isArray(rawRow.children) ? rawRow.children : undefined;
  const children = rawChildren
    ?.slice(0, 50)
    .map((child, index) =>
      normalizeTreeTableRow(child, columnsWithKeys, depth + 1, `${id}-${index}`),
    )
    .filter((entry): entry is Record<string, unknown> => entry !== null);
  return {
    id,
    cells,
    ...(depth < 2 && expanded !== undefined ? { expanded } : {}),
    ...(children && children.length > 0 ? { children } : {}),
  };
}

function normalizeTreeTableBlock(raw: Record<string, unknown>): Record<string, unknown> | null {
  const rawRows = Array.isArray(raw.rows) ? raw.rows : Array.isArray(raw.data) ? raw.data : null;
  if (!rawRows || rawRows.length === 0) return null;
  const rawCols = Array.isArray(raw.columns)
    ? raw.columns
    : Array.isArray(raw.headers)
      ? raw.headers
      : null;
  if (!rawCols || rawCols.length === 0) return null;
  const columnsWithKeys = rawCols
    .slice(0, 8)
    .map(normalizeTableColumn)
    .filter((entry): entry is NormalizedTableColumnEntry => entry !== null);
  if (columnsWithKeys.length === 0) return null;
  const rows = rawRows
    .slice(0, 100)
    .map((row, index) => normalizeTreeTableRow(row, columnsWithKeys, 0, `row-${index}`))
    .filter((entry): entry is Record<string, unknown> => entry !== null);
  if (rows.length === 0) return null;
  const title = toOptionalText(raw.title, 120);
  return {
    type: "tree-table",
    ...(title !== undefined ? { title } : {}),
    columns: columnsWithKeys.map((entry) => entry.column),
    rows,
  };
}

const STATE_KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_]{0,31}$/;

function normalizeStateKey(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  return STATE_KEY_PATTERN.test(trimmed) ? trimmed : undefined;
}

function normalizeVisualState(raw: unknown): Record<string, number | string | boolean> | undefined {
  if (!isRecord(raw)) return undefined;
  const cleaned: Record<string, number | string | boolean> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!STATE_KEY_PATTERN.test(key)) continue;
    if (typeof value === "boolean") {
      cleaned[key] = value;
    } else if (typeof value === "number" && Number.isFinite(value)) {
      cleaned[key] = value;
    } else if (typeof value === "string") {
      cleaned[key] = value.length <= 200 ? value : `${value.slice(0, 199)}…`;
    }
  }
  return Object.keys(cleaned).length > 0 ? cleaned : undefined;
}

function normalizeSegmentedOption(
  entry: unknown,
): { readonly label: string; readonly value: string | number } | null {
  if (typeof entry === "string" || typeof entry === "number") {
    const label = toOptionalText(entry, 40);
    return label ? { label, value: typeof entry === "number" ? entry : label } : null;
  }
  if (!isRecord(entry)) return null;
  const label = firstOptionalText([entry.label, entry.title, entry.name, entry.value], 40);
  if (!label) return null;
  if (typeof entry.value === "number" && Number.isFinite(entry.value)) {
    return { label, value: entry.value };
  }
  const strValue = typeof entry.value === "string" ? entry.value.slice(0, 100) : label;
  return { label, value: strValue };
}

function normalizeSliderControl(entry: Record<string, unknown>, bind: string) {
  const label = firstOptionalText([entry.label, entry.title, entry.name], 60);
  if (!label) return null;
  const min = toFiniteNumber(entry.min);
  const max = toFiniteNumber(entry.max);
  const rawStep = toFiniteNumber(entry.step);
  const step = rawStep !== undefined && rawStep > 0 ? rawStep : undefined;
  const unit = toOptionalText(entry.unit, 12);
  return {
    kind: "slider",
    bind,
    label,
    ...(min !== undefined ? { min } : {}),
    ...(max !== undefined ? { max } : {}),
    ...(step !== undefined ? { step } : {}),
    ...(unit !== undefined ? { unit } : {}),
  };
}

function normalizeSegmentedControl(entry: Record<string, unknown>, bind: string) {
  if (!Array.isArray(entry.options)) return null;
  const options = entry.options
    .slice(0, 6)
    .map(normalizeSegmentedOption)
    .filter((option): option is NonNullable<typeof option> => option !== null);
  if (options.length < 2) return null;
  const label = firstOptionalText([entry.label, entry.title], 60);
  return { kind: "segmented", bind, ...(label !== undefined ? { label } : {}), options };
}

function normalizeToggleControl(entry: Record<string, unknown>, bind: string) {
  const label = firstOptionalText([entry.label, entry.title, entry.name], 60);
  if (!label) return null;
  const detail = firstOptionalText([entry.detail, entry.description], 120);
  return { kind: "toggle", bind, label, ...(detail !== undefined ? { detail } : {}) };
}

function normalizeStepperControl(entry: Record<string, unknown>, bind: string) {
  const label = firstOptionalText([entry.label, entry.title], 60);
  const rawMin = toFiniteNumber(entry.min);
  const rawMax = toFiniteNumber(entry.max);
  const min = rawMin !== undefined ? Math.trunc(rawMin) : undefined;
  const max = rawMax !== undefined ? Math.trunc(rawMax) : undefined;
  const rawStep = toFiniteNumber(entry.step);
  const step = rawStep !== undefined && rawStep > 0 ? rawStep : undefined;
  const labels = Array.isArray(entry.labels)
    ? entry.labels
        .slice(0, 20)
        .map((item) => toOptionalText(item, 60))
        .filter((item): item is string => item !== undefined)
    : undefined;
  return {
    kind: "stepper",
    bind,
    ...(label !== undefined ? { label } : {}),
    ...(min !== undefined ? { min } : {}),
    ...(max !== undefined ? { max } : {}),
    ...(step !== undefined ? { step } : {}),
    ...(labels && labels.length > 0 ? { labels } : {}),
  };
}

function normalizeControlItem(entry: unknown): Record<string, unknown> | null {
  if (!isRecord(entry)) return null;
  const bind = normalizeStateKey(entry.bind ?? entry.key ?? entry.id);
  const rawKind = typeof entry.kind === "string" ? entry.kind.trim().toLowerCase() : "";
  if (!bind) return null;
  if (rawKind === "slider") return normalizeSliderControl(entry, bind);
  if (rawKind === "segmented") return normalizeSegmentedControl(entry, bind);
  if (rawKind === "toggle") return normalizeToggleControl(entry, bind);
  if (rawKind === "stepper") return normalizeStepperControl(entry, bind);
  return null;
}

function normalizeControlsBlock(raw: Record<string, unknown>): Record<string, unknown> | null {
  const rawItems = raw.items ?? raw.controls;
  if (!Array.isArray(rawItems)) return null;
  const items = rawItems
    .slice(0, 12)
    .map(normalizeControlItem)
    .filter((entry): entry is Record<string, unknown> => entry !== null);
  if (items.length === 0) return null;
  const title = toOptionalText(raw.title, 120);
  return {
    type: "controls",
    ...(title !== undefined ? { title } : {}),
    items,
  };
}

function normalizeDiffBlock(raw: Record<string, unknown>): Record<string, unknown> | null {
  const rawOriginal = raw.original ?? raw.before ?? raw.old;
  const rawRevised = raw.revised ?? raw.after ?? raw.updated ?? raw.new;
  if (typeof rawOriginal !== "string" || typeof rawRevised !== "string") return null;
  const original = rawOriginal.slice(0, 20_000);
  const revised = rawRevised.slice(0, 20_000);
  const title = toOptionalText(raw.title, 120);
  const filename = firstOptionalText([raw.filename, raw.file, raw.path], 160);
  const language = firstOptionalText([raw.language, raw.lang], 32);
  const originalLabel = toOptionalText(raw.originalLabel, 32);
  const revisedLabel = toOptionalText(raw.revisedLabel, 32);
  const diffLabel = toOptionalText(raw.diffLabel, 32);
  const defaultView =
    raw.defaultView === "diff" || raw.defaultView === "original" || raw.defaultView === "revised"
      ? raw.defaultView
      : undefined;
  return {
    type: "diff",
    ...(title !== undefined ? { title } : {}),
    ...(filename !== undefined ? { filename } : {}),
    ...(language !== undefined ? { language } : {}),
    original,
    revised,
    ...(originalLabel !== undefined ? { originalLabel } : {}),
    ...(revisedLabel !== undefined ? { revisedLabel } : {}),
    ...(diffLabel !== undefined ? { diffLabel } : {}),
    ...(defaultView !== undefined ? { defaultView } : {}),
  };
}

const LEAF_NORMALIZERS: Readonly<
  Record<
    Exclude<(typeof INLINE_VISUAL_BLOCK_TYPES)[number], "tabs" | "grid">,
    (
      raw: Record<string, unknown>,
      styleFallback?: "checklist" | "steps",
      options?: NormalizeStreamingOptions,
    ) => Record<string, unknown> | null
  >
> = {
  markdown: (raw) => {
    const text = firstOptionalText([raw.text, raw.content, raw.body], 8_000);
    const rowLabel = toOptionalText(raw.rowLabel, 120);
    return text ? { type: "markdown", text, ...(rowLabel ? { rowLabel } : {}) } : null;
  },
  stats: normalizeStatsBlock,
  "bar-chart": normalizeBarChartBlock,
  "line-chart": normalizeLineChartBlock,
  table: normalizeTableBlock,
  list: normalizeListBlock,
  callout: normalizeCalloutBlock,
  compare: normalizeCompareBlock,
  calculator: (raw, _styleFallback, options) => normalizeCalculatorBlock(raw, options),
  choices: normalizeChoicesBlock,
  diagram: normalizeDiagramBlock,
  "donut-chart": normalizeDonutChartBlock,
  "slope-chart": normalizeSlopeChartBlock,
  gauge: normalizeGaugeBlock,
  "activity-heatmap": normalizeActivityHeatmapBlock,
  timeline: normalizeTimelineBlock,
  "json-viewer": normalizeJsonViewerBlock,
  "image-compare": normalizeImageCompareBlock,
  "tree-table": normalizeTreeTableBlock,
  controls: normalizeControlsBlock,
  diff: normalizeDiffBlock,
};

function attachOptionalWhen(
  raw: Record<string, unknown>,
  normalized: Record<string, unknown> | null,
): Record<string, unknown> | null {
  if (!normalized) return null;
  const when = toOptionalText(raw.when, 300);
  return when !== undefined ? { ...normalized, when } : normalized;
}

function normalizeLeafBlock(
  raw: unknown,
  options?: NormalizeStreamingOptions,
): Record<string, unknown> | null {
  if (!isRecord(raw)) return null;
  const resolved = resolveBlockType(raw.type);
  if (!resolved || resolved.type === "tabs" || resolved.type === "grid") return null;
  return attachOptionalWhen(
    raw,
    LEAF_NORMALIZERS[resolved.type](raw, resolved.listStyleFallback, options),
  );
}

function normalizeGridBlock(
  raw: Record<string, unknown>,
  options?: NormalizeStreamingOptions,
): Record<string, unknown> | null {
  const rawBlocks = Array.isArray(raw.blocks)
    ? raw.blocks
    : Array.isArray(raw.items)
      ? raw.items
      : null;
  if (!rawBlocks) return null;
  const blocks = rawBlocks
    .slice(0, 6)
    .map((entry) => normalizeLeafBlock(entry, options))
    .filter((entry): entry is Record<string, unknown> => entry !== null);
  if (blocks.length === 0) return null;
  const columns = raw.columns === 2 || raw.columns === 3 ? raw.columns : undefined;
  return attachOptionalWhen(raw, {
    type: "grid",
    ...(columns !== undefined ? { columns } : {}),
    blocks,
  });
}

function normalizeTabEntry(
  tab: unknown,
  options?: NormalizeStreamingOptions,
): { readonly label: string; readonly blocks: Record<string, unknown>[] } | null {
  if (!isRecord(tab)) return null;
  const label = firstOptionalText([tab.label, tab.title, tab.name], 40);
  const rawBlocks = Array.isArray(tab.blocks)
    ? tab.blocks
    : tab.block !== undefined
      ? [tab.block]
      : null;
  if (!label || !rawBlocks) return null;
  const blocks = rawBlocks
    .slice(0, INLINE_VISUAL_MAX_BLOCKS)
    .map((entry) => normalizeLeafBlock(entry, options))
    .filter((entry): entry is Record<string, unknown> => entry !== null);
  return blocks.length > 0 ? { label, blocks } : null;
}

function normalizeBlock(
  raw: unknown,
  options?: NormalizeStreamingOptions,
): Record<string, unknown> | null {
  if (!isRecord(raw)) return null;
  const resolved = resolveBlockType(raw.type);
  if (!resolved) return null;
  if (resolved.type === "grid") return normalizeGridBlock(raw, options);
  if (resolved.type !== "tabs") return normalizeLeafBlock(raw, options);
  const rawTabs = raw.tabs ?? raw.items;
  if (!Array.isArray(rawTabs)) return null;
  const tabs = rawTabs
    .slice(0, 6)
    .map((entry) => normalizeTabEntry(entry, options))
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null);
  return tabs.length >= 2 ? attachOptionalWhen(raw, { type: "tabs", tabs }) : null;
}

function skipStringEnd(input: string, quoteIndex: number): number {
  let i = quoteIndex + 1;
  while (i < input.length) {
    const ch = input[i]!;
    if (ch === "\\") {
      i += 2;
      continue;
    }
    if (ch === '"') return i + 1;
    i += 1;
  }
  return input.length;
}

function stripJsonComments(input: string): string {
  let out = "";
  let i = 0;
  while (i < input.length) {
    const ch = input[i]!;
    if (ch === '"') {
      const end = skipStringEnd(input, i);
      out += input.slice(i, end);
      i = end;
      continue;
    }
    if (ch === "/" && input[i + 1] === "/") {
      const newline = input.indexOf("\n", i + 2);
      if (newline === -1) break;
      out += "\n";
      i = newline + 1;
      continue;
    }
    if (ch === "/" && input[i + 1] === "*") {
      const close = input.indexOf("*/", i + 2);
      if (close === -1) break;
      out += " ";
      i = close + 2;
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

function isTrailingComma(input: string, commaIndex: number): boolean {
  let i = commaIndex + 1;
  while (i < input.length && /\s/.test(input[i]!)) i += 1;
  return input[i] === "}" || input[i] === "]";
}

function stripTrailingCommas(input: string): string {
  let out = "";
  let i = 0;
  while (i < input.length) {
    const ch = input[i]!;
    if (ch === '"') {
      const end = skipStringEnd(input, i);
      out += input.slice(i, end);
      i = end;
      continue;
    }
    if (ch === "," && isTrailingComma(input, i)) {
      i += 1;
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

function parseTolerantJson(
  raw: string,
): { readonly ok: true; readonly value: unknown } | { readonly ok: false } {
  try {
    return { ok: true, value: JSON.parse(raw) };
  } catch {
    try {
      const cleaned = stripTrailingCommas(stripJsonComments(raw));
      return { ok: true, value: JSON.parse(cleaned) };
    } catch {
      return { ok: false };
    }
  }
}

function extractRawEnvelopeBlocks(raw: Record<string, unknown>): readonly unknown[] | null {
  if (Array.isArray(raw.blocks)) return raw.blocks;
  if (isRecord(raw.blocks) && resolveBlockType(raw.blocks.type) !== null) return [raw.blocks];
  if (resolveBlockType(raw.type) !== null) return [raw];
  return null;
}

function coerceVisualEnvelope(raw: unknown): {
  readonly title: string;
  readonly subtitle?: string;
  readonly footnote?: string;
  readonly state?: Record<string, number | string | boolean>;
  readonly rawBlocks: readonly unknown[];
} | null {
  if (Array.isArray(raw)) {
    if (raw.length === 0) return null;
    const firstTitle = isRecord(raw[0]) ? toOptionalText(raw[0].title, 120) : undefined;
    return { title: firstTitle ?? "Visual", rawBlocks: raw };
  }
  if (!isRecord(raw)) return null;

  const rawBlocks = extractRawEnvelopeBlocks(raw);
  if (!rawBlocks || rawBlocks.length === 0) return null;

  const firstBlockTitle = isRecord(rawBlocks[0])
    ? toOptionalText(rawBlocks[0].title, 120)
    : undefined;
  const title = toOptionalText(raw.title, 120) ?? firstBlockTitle ?? "Visual";
  const subtitle = toOptionalText(raw.subtitle, 160);
  const footnote = toOptionalText(raw.footnote, 200);
  const state = normalizeVisualState(raw.state);
  return {
    title,
    ...(subtitle !== undefined ? { subtitle } : {}),
    ...(footnote !== undefined ? { footnote } : {}),
    ...(state !== undefined ? { state } : {}),
    rawBlocks,
  };
}

function normalizeStreamingVisualObject(
  raw: unknown,
  options?: NormalizeStreamingOptions,
): {
  title: string;
  spec: InlineVisualSpec;
} | null {
  const envelope = coerceVisualEnvelope(raw);
  if (!envelope) return null;

  const normalizedBlocks = envelope.rawBlocks
    .slice(0, INLINE_VISUAL_MAX_BLOCKS)
    .map((block) => normalizeBlock(block, options))
    .filter((block): block is Record<string, unknown> => block !== null);
  if (normalizedBlocks.length === 0) return null;

  const baseEnvelope = {
    ...(envelope.state !== undefined ? { state: envelope.state } : {}),
    ...(envelope.subtitle !== undefined ? { subtitle: envelope.subtitle } : {}),
    ...(envelope.footnote !== undefined ? { footnote: envelope.footnote } : {}),
  };

  const fullSpec = decodeInlineVisualSpec(
    JSON.stringify({ ...baseEnvelope, blocks: normalizedBlocks }),
  );
  if (fullSpec) return { title: envelope.title, spec: fullSpec };

  if (normalizedBlocks.length > 1) {
    const validBlocks = normalizedBlocks.filter(
      (block) => decodeInlineVisualSpec(JSON.stringify({ blocks: [block] })) !== null,
    );
    if (validBlocks.length > 0) {
      const salvaged = decodeInlineVisualSpec(
        JSON.stringify({ ...baseEnvelope, blocks: validBlocks }),
      );
      if (salvaged) return { title: envelope.title, spec: salvaged };
    }
  }

  return null;
}

function unescapeJsonString(raw: string): string {
  try {
    return JSON.parse(`"${raw}"`) as string;
  } catch {
    return raw;
  }
}

const MAX_AUTOCLOSE_DEPTH = 32;
const COMPLETE_JSON_NUMBER = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;

type PartialJsonContainer =
  | {
      readonly kind: "object";
      expect: "key_or_end" | "colon" | "value" | "comma_or_end";
      lastCompleteEnd: number;
    }
  | {
      readonly kind: "array";
      expect: "value_or_end" | "comma_or_end";
      lastCompleteEnd: number;
    };

function skipAsciiWhitespace(input: string, index: number): number {
  let i = index;
  while (i < input.length) {
    const code = input.charCodeAt(i);
    if (code === 32 || code === 9 || code === 10 || code === 13) {
      i += 1;
      continue;
    }
    break;
  }
  return i;
}

function scanJsonStringEnd(input: string, quoteIndex: number): number {
  let i = quoteIndex + 1;
  while (i < input.length) {
    const ch = input[i]!;
    if (ch === "\\") {
      if (i + 1 >= input.length) return -1;
      if (input[i + 1] === "u") {
        if (i + 5 >= input.length) return -1;
        i += 6;
        continue;
      }
      i += 2;
      continue;
    }
    if (ch === '"') return i + 1;
    i += 1;
  }
  return -1;
}

function stripIncompleteStringEscape(slice: string): string {
  const unicodePartial = /\\u[0-9a-fA-F]{0,3}$/.exec(slice);
  if (unicodePartial) {
    let slashCount = 0;
    for (let i = unicodePartial.index - 1; i >= 0 && slice[i] === "\\"; i -= 1) {
      slashCount += 1;
    }
    if (slashCount % 2 === 0) {
      return slice.slice(0, unicodePartial.index);
    }
  }
  let trailingSlashes = 0;
  for (let i = slice.length - 1; i >= 0 && slice[i] === "\\"; i -= 1) {
    trailingSlashes += 1;
  }
  return trailingSlashes % 2 === 1 ? slice.slice(0, -1) : slice;
}

function closeContainerStack(prefix: string, stack: readonly PartialJsonContainer[]): string {
  let closing = "";
  for (let i = stack.length - 1; i >= 0; i -= 1) {
    closing += stack[i]!.kind === "object" ? "}" : "]";
  }
  return `${prefix}${closing}`;
}

function markParentValueComplete(stack: PartialJsonContainer[], endIndex: number): void {
  const parent = stack[stack.length - 1];
  if (!parent) return;
  parent.expect = "comma_or_end";
  parent.lastCompleteEnd = endIndex;
}

function matchJsonLiteral(input: string, start: number): number | null {
  for (const literal of ["true", "false", "null"] as const) {
    if (!input.startsWith(literal, start)) continue;
    const end = start + literal.length;
    const next = input[end];
    if (
      next === undefined ||
      next === "," ||
      next === "}" ||
      next === "]" ||
      next === " " ||
      next === "\t" ||
      next === "\n" ||
      next === "\r"
    ) {
      return end;
    }
  }
  return null;
}

type AutoCloseStep =
  | { readonly kind: "next"; readonly index: number }
  | { readonly kind: "value"; readonly index: number }
  | { readonly kind: "close" }
  | { readonly kind: "done"; readonly output: string };

function closeTopContainer(stack: PartialJsonContainer[], nextIndex: number): AutoCloseStep {
  stack.pop();
  markParentValueComplete(stack, nextIndex);
  return { kind: "next", index: nextIndex };
}

function stepPartialObjectContainer(
  fragment: string,
  index: number,
  top: Extract<PartialJsonContainer, { kind: "object" }>,
  stack: PartialJsonContainer[],
): AutoCloseStep {
  const ch = fragment[index]!;
  if (top.expect === "key_or_end") {
    if (ch === "}") return closeTopContainer(stack, index + 1);
    if (ch !== '"') return { kind: "close" };
    const end = scanJsonStringEnd(fragment, index);
    if (end === -1) return { kind: "close" };
    top.expect = "colon";
    return { kind: "next", index: end };
  }
  if (top.expect === "colon") {
    if (ch !== ":") return { kind: "close" };
    top.expect = "value";
    return { kind: "next", index: index + 1 };
  }
  if (top.expect === "comma_or_end") {
    if (ch === ",") {
      top.expect = "key_or_end";
      return { kind: "next", index: index + 1 };
    }
    return ch === "}" ? closeTopContainer(stack, index + 1) : { kind: "close" };
  }
  return { kind: "value", index };
}

function stepPartialArrayContainer(
  fragment: string,
  index: number,
  top: Extract<PartialJsonContainer, { kind: "array" }>,
  stack: PartialJsonContainer[],
): AutoCloseStep {
  const ch = fragment[index]!;
  if (top.expect === "comma_or_end") {
    if (ch === ",") {
      top.expect = "value_or_end";
      return { kind: "next", index: index + 1 };
    }
    return ch === "]" ? closeTopContainer(stack, index + 1) : { kind: "close" };
  }
  return ch === "]" ? closeTopContainer(stack, index + 1) : { kind: "value", index };
}

function stepPartialContainerStart(
  ch: "{" | "[",
  index: number,
  stack: PartialJsonContainer[],
): AutoCloseStep {
  if (stack.length >= MAX_AUTOCLOSE_DEPTH) return { kind: "close" };
  stack.push(
    ch === "{"
      ? { kind: "object", expect: "key_or_end", lastCompleteEnd: index + 1 }
      : { kind: "array", expect: "value_or_end", lastCompleteEnd: index + 1 },
  );
  return { kind: "next", index: index + 1 };
}

function stepPartialScalarValue(
  fragment: string,
  index: number,
  top: PartialJsonContainer,
  stack: PartialJsonContainer[],
): AutoCloseStep {
  const ch = fragment[index]!;
  if (ch === '"') {
    const end = scanJsonStringEnd(fragment, index);
    if (end === -1) {
      return {
        kind: "done",
        output: closeContainerStack(`${stripIncompleteStringEscape(fragment)}"`, stack),
      };
    }
    top.expect = "comma_or_end";
    top.lastCompleteEnd = end;
    return { kind: "next", index: end };
  }
  if (ch === "-" || (ch >= "0" && ch <= "9")) {
    let end = index + 1;
    while (end < fragment.length && /[0-9eE.+-]/.test(fragment[end]!)) end += 1;
    if (!COMPLETE_JSON_NUMBER.test(fragment.slice(index, end))) return { kind: "close" };
    top.expect = "comma_or_end";
    top.lastCompleteEnd = end;
    return { kind: "next", index: end };
  }
  const literalEnd = matchJsonLiteral(fragment, index);
  if (literalEnd === null) return { kind: "close" };
  top.expect = "comma_or_end";
  top.lastCompleteEnd = literalEnd;
  return { kind: "next", index: literalEnd };
}

export function autoClosePartialJson(fragment: string): string | null {
  let i = skipAsciiWhitespace(fragment, 0);
  if (fragment[i] !== "{") return null;

  const stack: PartialJsonContainer[] = [
    { kind: "object", expect: "key_or_end", lastCompleteEnd: i + 1 },
  ];
  i += 1;

  const closeAtLastComplete = () => {
    const top = stack[stack.length - 1];
    return top
      ? closeContainerStack(fragment.slice(0, top.lastCompleteEnd), stack)
      : fragment.slice(0, i);
  };

  while (i < fragment.length && stack.length > 0) {
    i = skipAsciiWhitespace(fragment, i);
    if (i >= fragment.length) break;
    const top = stack[stack.length - 1]!;
    const step =
      top.kind === "object"
        ? stepPartialObjectContainer(fragment, i, top, stack)
        : stepPartialArrayContainer(fragment, i, top, stack);
    if (step.kind === "next") {
      i = step.index;
      continue;
    }
    if (step.kind === "close") return closeAtLastComplete();
    if (step.kind === "done") return step.output;
    const ch = fragment[step.index]!;
    const valueStep =
      ch === "{" || ch === "["
        ? stepPartialContainerStart(ch, step.index, stack)
        : stepPartialScalarValue(fragment, step.index, top, stack);
    if (valueStep.kind === "next") {
      i = valueStep.index;
      continue;
    }
    return valueStep.kind === "done" ? valueStep.output : closeAtLastComplete();
  }

  return closeAtLastComplete();
}

function scanBlockObjectSpans(
  clean: string,
  arrayStart: number,
): {
  readonly objectSpans: ReadonlyArray<readonly [number, number]>;
  readonly lastEnd: number;
  readonly openObjStart: number;
} {
  const objectSpans: Array<readonly [number, number]> = [];
  let depth = 0;
  let objStart = -1;
  let lastEnd = -1;

  for (let i = arrayStart; i < clean.length; i += 1) {
    const ch = clean[i]!;
    if (ch === '"') {
      i = skipStringEnd(clean, i) - 1;
      continue;
    }
    if (ch === "{") {
      if (depth === 0) objStart = i;
      depth += 1;
      continue;
    }
    if (ch === "}") {
      depth -= 1;
      if (depth === 0 && objStart !== -1) {
        lastEnd = i + 1;
        objectSpans.push([objStart, lastEnd]);
        objStart = -1;
      }
      continue;
    }
    if (ch === "]" && depth === 0) break;
  }
  return { objectSpans, lastEnd, openObjStart: depth > 0 ? objStart : -1 };
}

function extractPartialJsonBlocks(clean: string): {
  readonly completedSlice: string;
  readonly objectSpans: ReadonlyArray<readonly [number, number]>;
  readonly tailSlice: string | null;
} | null {
  const blocksMatch = /"blocks"\s*:\s*\[/.exec(clean);
  if (!blocksMatch) return null;
  const arrayStart = blocksMatch.index + blocksMatch[0].length;
  const { objectSpans, lastEnd, openObjStart } = scanBlockObjectSpans(clean, arrayStart);
  const tailSlice = openObjStart !== -1 ? clean.slice(openObjStart) : null;
  if (objectSpans.length === 0 && tailSlice === null) return null;
  return {
    completedSlice: lastEnd === -1 ? "" : clean.slice(arrayStart, lastEnd),
    objectSpans,
    tailSlice,
  };
}

const SETTLED_VISUAL_CACHE_LIMIT = 200;
const settledVisualCache = new Map<string, ParsedStreamingInlineVisual | null>();
const STREAMING_PREFIX_CACHE_LIMIT = 64;
const streamingPrefixCache = new Map<string, ParsedStreamingInlineVisual | null>();

function setLruEntry<T>(cache: Map<string, T>, limit: number, key: string, value: T): void {
  if (cache.size >= limit) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, value);
}

function tryParseCompleteVisual(
  trimmed: string,
  code: string,
  isStreaming: boolean,
): ParsedStreamingInlineVisual | null {
  const parsedJson = parseTolerantJson(trimmed);
  if (!parsedJson.ok) return null;
  const result = normalizeStreamingVisualObject(parsedJson.value);
  if (!result) return null;
  const resolved: ParsedStreamingInlineVisual = { ...result, partial: false };
  if (!isStreaming) {
    setLruEntry(settledVisualCache, SETTLED_VISUAL_CACHE_LIMIT, code, resolved);
  }
  return resolved;
}

function extractPartialStateObject(clean: string): {
  readonly rawSlice: string;
  readonly value: Record<string, number | string | boolean>;
} | null {
  const match = /"state"\s*:\s*\{/.exec(clean);
  if (!match) return null;
  const start = match.index + match[0].length - 1;
  let depth = 0;
  for (let i = start; i < clean.length; i += 1) {
    const ch = clean[i]!;
    if (ch === '"') {
      i = skipStringEnd(clean, i) - 1;
      continue;
    }
    if (ch === "{") depth += 1;
    else if (ch === "}") {
      depth -= 1;
      if (depth === 0) {
        const rawSlice = clean.slice(start, i + 1);
        const parsed = parseTolerantJson(rawSlice);
        const normalized = parsed.ok ? normalizeVisualState(parsed.value) : undefined;
        return normalized ? { rawSlice, value: normalized } : null;
      }
    }
  }
  return null;
}

function parseExtractedBlockObjects(
  source: string,
  objectSpans: ReadonlyArray<readonly [number, number]>,
  autoClosedTail: string | null,
): unknown[] {
  const parsedBlocks: unknown[] = [];
  for (const [start, end] of objectSpans) {
    const parsed = parseTolerantJson(source.slice(start, end));
    if (parsed.ok) parsedBlocks.push(parsed.value);
  }
  if (autoClosedTail !== null) {
    const parsedTail = parseTolerantJson(autoClosedTail);
    if (parsedTail.ok) parsedBlocks.push(parsedTail.value);
  }
  return parsedBlocks;
}

function parsePartialStreamingVisual(
  commentStrippedStart: string,
): ParsedStreamingInlineVisual | null {
  const extracted = extractPartialJsonBlocks(commentStrippedStart);
  if (!extracted) return null;

  const autoClosedTail =
    extracted.tailSlice !== null ? autoClosePartialJson(extracted.tailSlice) : null;
  const titleMatch = /"title"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(commentStrippedStart);
  const subtitleMatch = /"subtitle"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(commentStrippedStart);
  const stateExtracted = extractPartialStateObject(commentStrippedStart);
  const prefixKey = `${titleMatch?.[1] ?? ""}\x1f${subtitleMatch?.[1] ?? ""}\x1f${stateExtracted?.rawSlice ?? ""}\x1f${extracted.completedSlice}\x1f${autoClosedTail ?? ""}`;
  const cachedPrefix = streamingPrefixCache.get(prefixKey);
  if (cachedPrefix !== undefined) {
    streamingPrefixCache.delete(prefixKey);
    streamingPrefixCache.set(prefixKey, cachedPrefix);
    return cachedPrefix;
  }

  const parsedBlocks = parseExtractedBlockObjects(
    commentStrippedStart,
    extracted.objectSpans,
    autoClosedTail,
  );
  if (parsedBlocks.length === 0) {
    setLruEntry(streamingPrefixCache, STREAMING_PREFIX_CACHE_LIMIT, prefixKey, null);
    return null;
  }

  const result = normalizeStreamingVisualObject(
    {
      ...(titleMatch?.[1] ? { title: unescapeJsonString(titleMatch[1]) } : {}),
      ...(subtitleMatch?.[1] ? { subtitle: unescapeJsonString(subtitleMatch[1]) } : {}),
      ...(stateExtracted ? { state: stateExtracted.value } : {}),
      blocks: parsedBlocks,
    },
    { allowPartialTail: true },
  );
  const resolved: ParsedStreamingInlineVisual | null = result ? { ...result, partial: true } : null;
  setLruEntry(streamingPrefixCache, STREAMING_PREFIX_CACHE_LIMIT, prefixKey, resolved);
  return resolved;
}

export function parseStreamingInlineVisual(
  code: string,
  isStreaming: boolean,
): ParsedStreamingInlineVisual | null {
  if (!isStreaming) {
    const cached = settledVisualCache.get(code);
    if (cached !== undefined) {
      settledVisualCache.delete(code);
      settledVisualCache.set(code, cached);
      return cached;
    }
  }
  const trimmed = code.trim();
  if (trimmed.length === 0) {
    if (!isStreaming) setLruEntry(settledVisualCache, SETTLED_VISUAL_CACHE_LIMIT, code, null);
    return null;
  }

  if (trimmed.startsWith("<Number ") || trimmed.startsWith("<Toggle ")) {
    const spec = compileInlineVisualMarkup(trimmed, isStreaming);
    const result = spec ? { title: "Visual", spec, partial: isStreaming } : null;
    if (!isStreaming) setLruEntry(settledVisualCache, SETTLED_VISUAL_CACHE_LIMIT, code, result);
    return result;
  }
  return parseJsonVisual(trimmed, code, isStreaming);
}

function parseJsonVisual(
  trimmed: string,
  code: string,
  isStreaming: boolean,
): ParsedStreamingInlineVisual | null {
  const hasComments = trimmed.includes("//") || trimmed.includes("/*");
  const commentStrippedStart = (hasComments ? stripJsonComments(trimmed) : trimmed).trimStart();
  if (!commentStrippedStart.startsWith("{") && !commentStrippedStart.startsWith("[")) {
    if (!isStreaming) setLruEntry(settledVisualCache, SETTLED_VISUAL_CACHE_LIMIT, code, null);
    return null;
  }

  const trimmedEnd = commentStrippedStart.trimEnd();
  const lastChar = trimmedEnd[trimmedEnd.length - 1];
  if (!isStreaming || lastChar === "}" || lastChar === "]") {
    const complete = tryParseCompleteVisual(trimmed, code, isStreaming);
    if (complete) return complete;
  }

  if (!isStreaming) {
    setLruEntry(settledVisualCache, SETTLED_VISUAL_CACHE_LIMIT, code, null);
    return null;
  }
  return parsePartialStreamingVisual(commentStrippedStart);
}
