import {
  INLINE_VISUAL_BLOCK_TYPES,
  INLINE_VISUAL_MAX_BLOCKS,
  type InlineVisualSpec,
  type InlineVisualTone,
} from "@synara/contracts";
import { decodeInlineVisualSpec } from "./inlineVisualBlocks.logic";

export interface ParsedStreamingInlineVisual {
  readonly title: string;
  readonly spec: InlineVisualSpec;
  readonly partial: boolean;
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

function normalizeTableCell(value: unknown): string | number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string") return value.length <= 400 ? value : `${value.slice(0, 399)}…`;
  if (typeof value === "boolean") return String(value);
  try {
    const serialized = JSON.stringify(value);
    if (typeof serialized !== "string") return null;
    return serialized.length <= 400 ? serialized : `${serialized.slice(0, 399)}…`;
  } catch {
    return null;
  }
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

function normalizeStatsBlock(raw: Record<string, unknown>): Record<string, unknown> | null {
  const rawItems = raw.items ?? raw.stats ?? raw.metrics;
  if (!Array.isArray(rawItems)) return null;
  const items: Array<Record<string, unknown>> = [];
  for (const item of rawItems.slice(0, 6)) {
    if (!isRecord(item)) continue;
    const label = firstOptionalText([item.label, item.title, item.name, item.metric], 60);
    const value = firstOptionalText([item.value, item.stat, item.figure, item.count], 40);
    if (!label || !value) continue;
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
    items.push({
      label,
      value,
      ...(detail !== undefined ? { detail } : {}),
      ...(trend !== undefined ? { trend } : {}),
      ...(tone !== undefined ? { tone } : {}),
      ...(lead !== undefined ? { lead } : {}),
    });
  }
  return items.length > 0 ? { type: "stats", items } : null;
}

function normalizeBarChartItem(item: unknown): Record<string, unknown> | null {
  if (!isRecord(item)) return null;
  const label = firstOptionalText([item.label, item.title, item.name], 60);
  const value = toFiniteNumber(item.value);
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
  const rawItems = raw.items ?? raw.data;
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

function normalizeLineChartBlock(raw: Record<string, unknown>): Record<string, unknown> | null {
  if (!Array.isArray(raw.labels) || !Array.isArray(raw.series)) return null;
  const labels = raw.labels
    .slice(0, 200)
    .map((label) => toOptionalText(label, 24))
    .filter((label): label is string => label !== undefined);
  if (labels.length < 2) return null;

  const series: Array<{ readonly name: string; readonly values: Array<number | null> }> = [];
  for (const entry of raw.series.slice(0, 6)) {
    if (!isRecord(entry)) continue;
    const name = firstOptionalText([entry.name, entry.label, entry.title], 40);
    const rawValues = entry.values ?? entry.data;
    if (!name || !Array.isArray(rawValues)) continue;
    const values: Array<number | null> = [];
    for (let i = 0; i < labels.length; i += 1) {
      values.push(toFiniteNumber(rawValues[i]) ?? null);
    }
    series.push({ name, values });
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
  readonly key: string;
  readonly column: {
    readonly label: string;
    readonly format?: "text" | "number" | "percent";
    readonly tones?: Record<string, InlineVisualTone>;
  };
}

function normalizeTableColumn(col: unknown): NormalizedTableColumnEntry | null {
  if (typeof col === "string" || typeof col === "number") {
    const label = toOptionalText(col, 60);
    return label ? { key: String(col), column: { label } } : null;
  }
  if (!isRecord(col)) return null;
  const label = firstOptionalText([col.label, col.title, col.name, col.header, col.key], 60);
  if (!label) return null;
  const format =
    col.format === "text" || col.format === "number" || col.format === "percent"
      ? col.format
      : undefined;
  const tones = normalizeToneRecord(col.tones);
  const key = typeof col.key === "string" ? col.key : typeof col.id === "string" ? col.id : label;
  return {
    key,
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

function normalizeTableRow(
  rawRow: unknown,
  columnsWithKeys: readonly NormalizedTableColumnEntry[],
): Array<string | number | null> | null {
  if (Array.isArray(rawRow)) {
    const row: Array<string | number | null> = [];
    for (let i = 0; i < columnsWithKeys.length; i += 1) {
      row.push(normalizeTableCell(rawRow[i]));
    }
    return row;
  }
  if (!isRecord(rawRow)) return null;
  const lowered = new Map<string, unknown>();
  for (const [key, value] of Object.entries(rawRow)) {
    lowered.set(key.toLowerCase(), value);
  }
  return columnsWithKeys.map(({ key, column }) => {
    const cell =
      key in rawRow
        ? rawRow[key]
        : column.label in rawRow
          ? rawRow[column.label]
          : (lowered.get(key.toLowerCase()) ?? lowered.get(column.label.toLowerCase()));
    return normalizeTableCell(cell);
  });
}

function extractRawTableColumns(
  raw: Record<string, unknown>,
  rawRows: readonly unknown[],
): unknown[] | null {
  if (Array.isArray(raw.columns)) return raw.columns;
  if (Array.isArray(raw.headers)) return raw.headers;
  if (Array.isArray(raw.cols)) return raw.cols;
  return isRecord(rawRows[0]) ? Object.keys(rawRows[0]) : null;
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
  return {
    type: "table",
    ...(title !== undefined ? { title } : {}),
    columns: columnsWithKeys.map((entry) => entry.column),
    rows,
    ...(highlightRow !== undefined ? { highlightRow } : {}),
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
  return {
    title,
    ...(detail !== undefined ? { detail } : {}),
    ...(status !== undefined ? { status } : {}),
    ...(tone !== undefined ? { tone } : {}),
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
  return {
    type: "list",
    ...(title !== undefined ? { title } : {}),
    ...(style !== undefined ? { style } : {}),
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

function normalizeCalculatorBlock(raw: Record<string, unknown>): Record<string, unknown> | null {
  if (!Array.isArray(raw.inputs) || !Array.isArray(raw.outputs)) return null;
  const inputs = raw.inputs
    .slice(0, 8)
    .map(normalizeCalculatorInput)
    .filter((entry): entry is Record<string, unknown> => entry !== null);
  const outputs = raw.outputs
    .slice(0, 8)
    .map(normalizeCalculatorOutput)
    .filter((entry): entry is Record<string, unknown> => entry !== null);
  if (inputs.length === 0 || outputs.length === 0) return null;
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
  return {
    type: "diagram",
    ...(title !== undefined ? { title } : {}),
    ...(direction !== undefined ? { direction } : {}),
    nodes,
    edges,
  };
}

function normalizeLeafBlock(raw: unknown): Record<string, unknown> | null {
  if (!isRecord(raw)) return null;
  const resolved = resolveBlockType(raw.type);
  if (!resolved || resolved.type === "tabs") return null;

  switch (resolved.type) {
    case "markdown": {
      const text = firstOptionalText([raw.text, raw.content, raw.body], 8_000);
      return text ? { type: "markdown", text } : null;
    }
    case "stats":
      return normalizeStatsBlock(raw);
    case "bar-chart":
      return normalizeBarChartBlock(raw);
    case "line-chart":
      return normalizeLineChartBlock(raw);
    case "table":
      return normalizeTableBlock(raw);
    case "list":
      return normalizeListBlock(raw, resolved.listStyleFallback);
    case "callout":
      return normalizeCalloutBlock(raw);
    case "compare":
      return normalizeCompareBlock(raw);
    case "calculator":
      return normalizeCalculatorBlock(raw);
    case "choices":
      return normalizeChoicesBlock(raw);
    case "diagram":
      return normalizeDiagramBlock(raw);
  }
}

function normalizeTabEntry(
  tab: unknown,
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
    .map(normalizeLeafBlock)
    .filter((entry): entry is Record<string, unknown> => entry !== null);
  return blocks.length > 0 ? { label, blocks } : null;
}

function normalizeBlock(raw: unknown): Record<string, unknown> | null {
  if (!isRecord(raw)) return null;
  const resolved = resolveBlockType(raw.type);
  if (!resolved) return null;
  if (resolved.type !== "tabs") return normalizeLeafBlock(raw);
  const rawTabs = raw.tabs ?? raw.items;
  if (!Array.isArray(rawTabs)) return null;
  const tabs = rawTabs
    .slice(0, 6)
    .map(normalizeTabEntry)
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null);
  return tabs.length >= 2 ? { type: "tabs", tabs } : null;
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
  return {
    title,
    ...(subtitle !== undefined ? { subtitle } : {}),
    ...(footnote !== undefined ? { footnote } : {}),
    rawBlocks,
  };
}

function normalizeStreamingVisualObject(raw: unknown): {
  title: string;
  spec: InlineVisualSpec;
} | null {
  const envelope = coerceVisualEnvelope(raw);
  if (!envelope) return null;

  const normalizedBlocks = envelope.rawBlocks
    .slice(0, INLINE_VISUAL_MAX_BLOCKS)
    .map(normalizeBlock)
    .filter((block): block is Record<string, unknown> => block !== null);
  if (normalizedBlocks.length === 0) return null;

  const baseEnvelope = {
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

function extractCompletedBlocksFromPartialJson(trimmed: string): unknown[] {
  const clean = stripJsonComments(trimmed);
  const blocksMatch = /"blocks"\s*:\s*\[/.exec(clean);
  if (!blocksMatch) return [];
  const completed: unknown[] = [];
  let depth = 0;
  let objStart = -1;
  let i = blocksMatch.index + blocksMatch[0].length;

  while (i < clean.length) {
    const ch = clean[i]!;
    if (ch === '"') {
      i = skipStringEnd(clean, i);
      continue;
    }
    if (ch === "{") {
      if (depth === 0) objStart = i;
      depth += 1;
    } else if (ch === "}") {
      depth -= 1;
      if (depth === 0 && objStart !== -1) {
        const parsed = parseTolerantJson(clean.slice(objStart, i + 1));
        if (parsed.ok) completed.push(parsed.value);
        objStart = -1;
      }
    } else if (ch === "]" && depth === 0) {
      break;
    }
    i += 1;
  }
  return completed;
}

const SETTLED_VISUAL_CACHE_LIMIT = 200;
const settledVisualCache = new Map<string, ParsedStreamingInlineVisual | null>();

function setSettledVisualCache(code: string, value: ParsedStreamingInlineVisual | null): void {
  if (settledVisualCache.size >= SETTLED_VISUAL_CACHE_LIMIT) {
    const oldest = settledVisualCache.keys().next().value;
    if (oldest !== undefined) settledVisualCache.delete(oldest);
  }
  settledVisualCache.set(code, value);
}

export function parseStreamingInlineVisual(
  code: string,
  isStreaming: boolean,
): ParsedStreamingInlineVisual | null {
  if (!isStreaming) {
    const cached = settledVisualCache.get(code);
    if (cached !== undefined) return cached;
  }
  const trimmed = code.trim();
  const commentStrippedStart = stripJsonComments(trimmed).trimStart();
  if (!commentStrippedStart.startsWith("{") && !commentStrippedStart.startsWith("[")) {
    if (!isStreaming) setSettledVisualCache(code, null);
    return null;
  }

  const parsedJson = parseTolerantJson(trimmed);
  if (parsedJson.ok) {
    const result = normalizeStreamingVisualObject(parsedJson.value);
    if (result) {
      const resolved: ParsedStreamingInlineVisual = { ...result, partial: false };
      if (!isStreaming) setSettledVisualCache(code, resolved);
      return resolved;
    }
  }

  if (!isStreaming) {
    setSettledVisualCache(code, null);
    return null;
  }

  const titleMatch = /"title"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(commentStrippedStart);
  const subtitleMatch = /"subtitle"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(commentStrippedStart);
  const completedBlocks = extractCompletedBlocksFromPartialJson(trimmed);
  if (completedBlocks.length === 0) return null;

  const result = normalizeStreamingVisualObject({
    ...(titleMatch?.[1] ? { title: unescapeJsonString(titleMatch[1]) } : {}),
    ...(subtitleMatch?.[1] ? { subtitle: unescapeJsonString(subtitleMatch[1]) } : {}),
    blocks: completedBlocks,
  });
  return result ? { ...result, partial: true } : null;
}
