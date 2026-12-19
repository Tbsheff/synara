import { InlineVisualSpec, type InlineVisualBlock } from "@synara/contracts";
import { Schema } from "effect";
import { useCallback, useState, useSyncExternalStore } from "react";
import { getFormatLocale } from "~/i18n";

const decodeSpec = Schema.decodeUnknownOption(Schema.fromJsonString(InlineVisualSpec));
const SPEC_DECODE_CACHE_LIMIT = 200;
const decodedSpecCache = new Map<string, InlineVisualSpec | null>();

export function decodeInlineVisualSpec(source: string): InlineVisualSpec | null {
  const cached = decodedSpecCache.get(source);
  if (cached !== undefined) {
    decodedSpecCache.delete(source);
    decodedSpecCache.set(source, cached);
    return cached;
  }
  const decoded = decodeSpec(source);
  const value = decoded._tag === "Some" ? decoded.value : null;
  if (decodedSpecCache.size >= SPEC_DECODE_CACHE_LIMIT) {
    const oldest = decodedSpecCache.keys().next().value;
    if (oldest !== undefined) decodedSpecCache.delete(oldest);
  }
  decodedSpecCache.set(source, value);
  return value;
}

const formatters = new Map<string, Intl.NumberFormat>();
const DEFAULT_NUMBER_LOCALE = new Intl.NumberFormat().resolvedOptions().locale;
function numberFormat(
  minimumFractionDigits: number,
  maximumFractionDigits: number,
  locale: string | undefined,
) {
  const resolvedLocale = locale ?? DEFAULT_NUMBER_LOCALE;
  const key = `${resolvedLocale}:${minimumFractionDigits}:${maximumFractionDigits}`;
  let format = formatters.get(key);
  if (format === undefined) {
    format = new Intl.NumberFormat(resolvedLocale, {
      minimumFractionDigits,
      maximumFractionDigits,
    });
    formatters.set(key, format);
  }
  return format;
}

export function formatVisualNumber(
  value: number,
  options: {
    readonly decimals?: number | undefined;
    readonly prefix?: string | undefined;
    readonly unit?: string | undefined;
  } = {},
  locale = getFormatLocale(),
): string {
  if (!Number.isFinite(value)) return "—";
  const maximum = options.decimals ?? (Number.isInteger(value) ? 0 : Math.abs(value) < 1 ? 4 : 2);
  const minimum = options.decimals ?? 0;
  const sign = value < 0 ? "-" : "";
  const digits = numberFormat(minimum, maximum, locale).format(Math.abs(value));
  const unit = options.unit ? (options.unit === "%" ? "%" : ` ${options.unit}`) : "";
  return `${sign}${options.prefix ?? ""}${digits}${unit}`;
}

function computeAxisStep(
  span: number,
  targetCount: number,
): { readonly step: number; readonly stepDecimals: number } {
  const rough = span / Math.max(1, targetCount);
  const exp = Math.floor(Math.log10(rough));
  const magnitude = 10 ** exp;
  const factor = [1, 2, 2.5, 5, 10].find((candidate) => candidate * magnitude >= rough) ?? 10;
  return {
    step: factor * magnitude,
    stepDecimals: Math.max(0, -exp + (factor === 2.5 ? 1 : 0)),
  };
}

function cleanAxisTick(raw: number, stepDecimals: number): number {
  const cleaned =
    stepDecimals <= 100 && Math.abs(raw) < 1e20 ? Number(raw.toFixed(stepDecimals)) : raw;
  return cleaned === 0 ? 0 : cleaned;
}

export function niceAxisTicks(min: number, max: number, targetCount = 4): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [0];
  if (min > max) [min, max] = [max, min];
  if (min === max) {
    const pad = min === 0 ? 1 : Math.abs(min) * 0.1;
    min -= pad;
    max += pad;
  }
  const { step, stepDecimals } = computeAxisStep(max - min, targetCount);
  const rawStart = Math.floor(min / step) * step;
  const start = rawStart > min ? rawStart - step : rawStart;
  const ticks: number[] = [];
  for (let index = 0; index <= 20; index += 1) {
    const value = start + step * index;
    if (ticks.length > 0 && value > max + step * 1e-9) break;
    const tick = cleanAxisTick(value, stepDecimals);
    if (ticks.length > 0 && tick <= ticks[ticks.length - 1]!) break;
    ticks.push(tick);
  }
  const last = ticks[ticks.length - 1];
  if (last !== undefined && last < max) {
    const next = cleanAxisTick(start + step * ticks.length, stepDecimals);
    ticks.push(next > last ? next : max);
  }
  return ticks.length > 0 ? ticks : [min, max];
}

export interface BarDomain {
  readonly min: number;
  readonly max: number;
}

const ROW_SCALE_SPREAD = 10;

export function barDomains(
  items: ReadonlyArray<{ readonly value: number; readonly baseline?: number | undefined }>,
): ReadonlyArray<BarDomain> {
  const rows = items.map((item) => ({
    min: Math.min(0, item.value, item.baseline ?? 0),
    max: Math.max(0, item.value, item.baseline ?? 0),
  }));
  const sizes = rows.map((row) => Math.max(-row.min, row.max)).filter((size) => size > 0);
  const perRow =
    items.length > 1 &&
    items.every((item) => item.baseline !== undefined) &&
    sizes.length > 0 &&
    Math.max(...sizes) / Math.min(...sizes) >= ROW_SCALE_SPREAD;
  if (perRow) return rows;
  const shared = {
    min: Math.min(0, ...rows.map((row) => row.min)),
    max: Math.max(0, ...rows.map((row) => row.max)),
  };
  return rows.map(() => shared);
}

export function percentChange(baseline: number, value: number): number | null {
  return baseline === 0 ? null : ((value - baseline) / Math.abs(baseline)) * 100;
}

export function isImprovement(
  change: number | null,
  better: "lower" | "higher" | undefined,
): boolean | null {
  if (change === null || change === 0 || better === undefined) return null;
  return better === "lower" ? change < 0 : change > 0;
}

export function barSpan(
  value: number,
  domain: BarDomain,
): { readonly start: number; readonly size: number; readonly zero: number } {
  // Normalize first so opposite, finite extreme values cannot overflow the span.
  const scale = Math.max(Math.abs(domain.min), Math.abs(domain.max)) || 1;
  const low = domain.min / scale;
  const range = domain.max / scale - low || 1;
  return {
    start: ((Math.min(0, value) / scale - low) / range) * 100,
    size: (Math.abs(value / scale) / range) * 100,
    zero: (-low / range) * 100,
  };
}

export function axisLabelIndexes(count: number, plotWidth: number, minGap: number): Set<number> {
  if (count <= 1) return new Set([0]);
  const perIndex = plotWidth / (count - 1);
  const step = perIndex > 0 ? Math.max(1, Math.ceil(minGap / perIndex)) : count - 1;
  const indexes: number[] = [];
  for (let index = 0; index < count; index += step) indexes.push(index);
  const last = count - 1;
  if (indexes[indexes.length - 1] !== last) {
    if (indexes.length > 1 && last - indexes[indexes.length - 1]! < step) indexes.pop();
    indexes.push(last);
  }
  return new Set(indexes);
}

export type TableCell = string | number | null;
export type TableSort = { readonly column: number; readonly direction: "asc" | "desc" } | null;

function compareTableCells(a: string | number, b: string | number, locale: string): number {
  const aIsNumber = typeof a === "number";
  const bIsNumber = typeof b === "number";
  if (aIsNumber && bIsNumber) {
    if (Number.isNaN(a) || Number.isNaN(b)) {
      return Number.isNaN(a) === Number.isNaN(b) ? 0 : Number.isNaN(a) ? 1 : -1;
    }
    return a < b ? -1 : a > b ? 1 : 0;
  }
  if (aIsNumber !== bIsNumber) {
    return aIsNumber ? -1 : 1;
  }
  return String(a).localeCompare(String(b), locale, { numeric: true });
}

export function sortTableRows(
  rows: ReadonlyArray<ReadonlyArray<TableCell>>,
  sort: TableSort,
  locale = getFormatLocale(),
): ReadonlyArray<{ readonly index: number; readonly cells: ReadonlyArray<TableCell> }> {
  const indexed = rows.map((cells, index) => ({ index, cells }));
  if (sort === null) return indexed;
  const direction = sort.direction === "asc" ? 1 : -1;
  return indexed.toSorted((left, right) => {
    const a = left.cells[sort.column] ?? null;
    const b = right.cells[sort.column] ?? null;
    if (a === null || b === null) return a === b ? left.index - right.index : a === null ? 1 : -1;
    const order = compareTableCells(a, b, locale);
    return order === 0 ? left.index - right.index : order * direction;
  });
}

export interface InlineVisualExportLabels {
  readonly before: string;
  readonly after: string;
  readonly value: string;
  readonly change: string;
}

const markdownCell = (value: string | number | null | undefined): string =>
  value === null || value === undefined
    ? ""
    : String(value)
        .replace(/\s*\n\s*/g, " ")
        .replace(
          /(\\*)(\|)/g,
          (_, slashes: string, pipe: string) => `${slashes}${slashes}\\${pipe}`,
        );

const formatTableMarkdownCell = (
  cell: TableCell | undefined,
  format: "text" | "number" | "percent" | undefined,
): TableCell | undefined => (typeof cell === "number" && format === "percent" ? `${cell}%` : cell);

function markdownTable(
  header: ReadonlyArray<string>,
  rows: ReadonlyArray<ReadonlyArray<string | number | null | undefined>>,
  numeric: ReadonlyArray<boolean> = [],
): string {
  const align = header.map((_, index) => (numeric[index] ? "---:" : "---"));
  return [
    `| ${header.map(markdownCell).join(" | ")} |`,
    `| ${align.join(" | ")} |`,
    ...rows.map((row) => `| ${header.map((_, index) => markdownCell(row[index])).join(" | ")} |`),
  ].join("\n");
}

const withUnit = (label: string, unit: string | undefined) => (unit ? `${label} (${unit})` : label);

const titled = (title: string | undefined, body: string) =>
  title === undefined ? body : `**${title}**\n\n${body}`;

function barChartMarkdown(
  block: Extract<InlineVisualBlock, { type: "bar-chart" }>,
  labels: InlineVisualExportLabels,
): string {
  const compared = block.items.some((item) => item.baseline !== undefined);
  const table = compared
    ? markdownTable(
        [
          "",
          withUnit(block.baselineLabel ?? labels.before, block.unit),
          withUnit(block.valueLabel ?? labels.after, block.unit),
          labels.change,
        ],
        block.items.map((item) => {
          const change =
            item.baseline === undefined ? null : percentChange(item.baseline, item.value);
          return [
            item.label,
            item.baseline,
            item.value,
            change === null ? null : `${change > 0 ? "+" : ""}${change.toFixed(1)}%`,
          ];
        }),
        [false, true, true, true],
      )
    : markdownTable(
        ["", withUnit(block.valueLabel ?? labels.value, block.unit)],
        block.items.map((item) => [item.label, item.value]),
        [false, true],
      );
  return titled(block.title, table);
}

function listBlockMarkdown(block: Extract<InlineVisualBlock, { type: "list" }>): string {
  return titled(
    block.title,
    block.items
      .map((item, index) => {
        const marker =
          block.style === "numbered" || block.style === "steps"
            ? `${index + 1}.`
            : block.style === "checklist"
              ? `- [${item.status === "done" ? "x" : " "}]`
              : "-";
        return `${marker} ${item.title}${item.detail ? ` - ${item.detail}` : ""}`;
      })
      .join("\n"),
  );
}

function treeTableMarkdown(block: Extract<InlineVisualBlock, { type: "tree-table" }>): string {
  const flatRows: Array<ReadonlyArray<string | number | null>> = [];
  const pushRow = (
    row: {
      readonly cells: ReadonlyArray<string | number | null>;
      readonly children?:
        | ReadonlyArray<{
            readonly cells: ReadonlyArray<string | number | null>;
            readonly children?:
              | ReadonlyArray<{
                  readonly cells: ReadonlyArray<string | number | null>;
                }>
              | undefined;
          }>
        | undefined;
    },
    depth: number,
  ) => {
    const prefix = depth > 0 ? `${"  ".repeat(depth)}↳ ` : "";
    flatRows.push(
      row.cells.map((cell, index) => {
        const formatted = formatTableMarkdownCell(cell, block.columns[index]?.format) ?? null;
        return index === 0 && typeof formatted === "string" ? `${prefix}${formatted}` : formatted;
      }),
    );
    row.children?.forEach((child) => pushRow(child, depth + 1));
  };
  block.rows.forEach((row) => pushRow(row, 0));
  return titled(
    block.title,
    markdownTable(
      block.columns.map((column) => column.label),
      flatRows,
      block.columns.map((column) => column.format === "number" || column.format === "percent"),
    ),
  );
}

const BLOCK_MARKDOWN_HANDLERS: {
  [K in InlineVisualBlock["type"]]: (
    block: Extract<InlineVisualBlock, { type: K }>,
    labels: InlineVisualExportLabels,
  ) => string;
} = {
  markdown: (block) => block.text,
  stats: (block) =>
    block.items
      .map(
        (item) =>
          `- **${item.label}:** ${item.value ?? item.valueExpr ?? "—"}${item.detail ? ` (${item.detail})` : ""}`,
      )
      .join("\n"),
  "bar-chart": barChartMarkdown,
  "line-chart": (block) =>
    titled(
      block.title === undefined ? undefined : withUnit(block.title, block.unit),
      markdownTable(
        [
          "",
          ...block.series.map((series) =>
            block.title === undefined ? withUnit(series.name, block.unit) : series.name,
          ),
        ],
        block.labels.map((label, index) => [
          label,
          ...block.series.map((series) => series.values[index] ?? null),
        ]),
        [false, ...block.series.map(() => true)],
      ),
    ),
  table: (block) =>
    titled(
      block.title,
      markdownTable(
        block.columns.map((column) => column.label),
        block.rows.map((row) =>
          row.map((cell, index) => formatTableMarkdownCell(cell, block.columns[index]?.format)),
        ),
        block.columns.map((column) => column.format === "number" || column.format === "percent"),
      ),
    ),
  list: listBlockMarkdown,
  callout: (block) =>
    `> ${block.title ? `**${block.title}** ` : ""}${block.text.replace(/\n/g, "\n> ")}`,
  compare: (block) => {
    const points = [
      ...new Set(block.options.flatMap((option) => option.points.map((point) => point.label))),
    ];
    return markdownTable(
      ["", ...block.options.map((option) => option.title)],
      points.map((point) =>
        [point].concat(
          block.options.map(
            (option) => option.points.find((entry) => entry.label === point)?.value ?? "",
          ),
        ),
      ),
    );
  },
  calculator: (block) =>
    titled(
      block.title,
      [
        ...block.inputs.map(
          (input) => `- ${input.label}: ${input.value}${input.unit ? ` ${input.unit}` : ""}`,
        ),
        ...block.outputs.map((output) => `- ${output.label} = ${output.formula}`),
      ].join("\n"),
    ),
  choices: () => "",
  diagram: (block) => {
    const dir = block.direction ?? "LR";
    const lines = [
      "```mermaid",
      `flowchart ${dir}`,
      ...block.nodes.map((node) => `  ${node.id}["${node.label}"]`),
      ...block.edges.map((edge) =>
        edge.label
          ? `  ${edge.from} ${edge.style === "dashed" ? "-.->" : "-->"}|${edge.label}| ${edge.to}`
          : `  ${edge.from} ${edge.style === "dashed" ? "-.->" : "-->"} ${edge.to}`,
      ),
      "```",
    ];
    return titled(block.title, lines.join("\n"));
  },
  "donut-chart": (block, labels) => {
    const total = block.items.reduce((sum, item) => sum + item.value, 0);
    return titled(
      block.title,
      markdownTable(
        ["", withUnit(labels.value, block.unit), "Share"],
        block.items.map((item) => [
          item.label,
          item.value,
          total > 0 ? `${((item.value / total) * 100).toFixed(1)}%` : "0%",
        ]),
        [false, true, true],
      ),
    );
  },
  "slope-chart": (block) =>
    titled(
      block.title,
      markdownTable(
        ["", withUnit(block.fromLabel, block.unit), withUnit(block.toLabel, block.unit)],
        block.items.map((item) => [item.label, item.from, item.to]),
        [false, true, true],
      ),
    ),
  gauge: (block) => {
    const min = block.min ?? 0;
    const max = block.max ?? 100;
    const unitSuffix = block.unit ? (block.unit === "%" ? "%" : ` ${block.unit}`) : "";
    return titled(
      block.title,
      `- **${block.label}:** ${block.value}${unitSuffix} (${min}–${max})${block.detail ? ` — ${block.detail}` : ""}`,
    );
  },
  "activity-heatmap": (block, labels) =>
    titled(
      block.title,
      markdownTable(
        ["Date", withUnit(labels.value, block.unit)],
        block.items.map((item) => [item.date, item.value]),
        [false, true],
      ),
    ),
  timeline: (block) =>
    titled(
      block.title,
      block.items
        .map(
          (item) =>
            `- ${item.timestamp ? `\`${item.timestamp}\` ` : ""}**${item.title}**${item.detail ? ` — ${item.detail}` : ""}`,
        )
        .join("\n"),
    ),
  "json-viewer": (block) => {
    let pretty = "";
    try {
      pretty = JSON.stringify(block.data, null, 2) ?? "null";
    } catch {
      pretty = String(block.data);
    }
    return titled(block.title, `\`\`\`json\n${pretty}\n\`\`\``);
  },
  "image-compare": (block, labels) =>
    titled(
      block.title,
      `- **${block.before.label ?? labels.before}:** ${block.before.alt ?? block.before.src}\n- **${block.after.label ?? labels.after}:** ${block.after.alt ?? block.after.src}`,
    ),
  "tree-table": treeTableMarkdown,
  controls: () => "",
  diff: (block) => {
    const lang = block.language ?? "";
    const heading = block.title ?? block.filename;
    return titled(heading, `\`\`\`${lang}\n${block.revised}\n\`\`\``);
  },
  grid: (block, labels) =>
    block.blocks
      .map((child) => blockMarkdown(child, labels))
      .filter(Boolean)
      .join("\n\n"),
  tabs: (block, labels) =>
    block.tabs
      .map((tab) =>
        [`#### ${tab.label}`, ...tab.blocks.map((child) => blockMarkdown(child, labels))]
          .filter(Boolean)
          .join("\n\n"),
      )
      .join("\n\n"),
};

function blockMarkdown(block: InlineVisualBlock, labels: InlineVisualExportLabels): string {
  return (
    BLOCK_MARKDOWN_HANDLERS[block.type] as (
      entry: InlineVisualBlock,
      exportLabels: InlineVisualExportLabels,
    ) => string
  )(block, labels);
}

export function inlineVisualToMarkdown(
  spec: InlineVisualSpec,
  title: string,
  labels: InlineVisualExportLabels,
): string {
  return [
    `### ${title}`,
    spec.subtitle,
    ...spec.blocks.map((block) => blockMarkdown(block, labels)),
    spec.footnote === undefined ? undefined : `_${spec.footnote}_`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

const READER_STATE_MAX = 2_000;
const readerState = new Map<string, unknown>();
const readerListeners = new Map<string, Set<() => void>>();

export function clearInlineVisualReaderStateForTests(): void {
  readerState.clear();
  readerListeners.clear();
}

function pruneReaderState(): void {
  if (readerState.size <= READER_STATE_MAX) return;
  for (const key of readerState.keys()) {
    if (readerListeners.has(key)) continue;
    readerState.delete(key);
    if (readerState.size <= READER_STATE_MAX) return;
  }
}

export function useInlineVisualState<T>(
  key: string,
  initial: T | (() => T),
): readonly [T, (next: T | ((previous: T) => T)) => void] {
  const [fallback] = useState(initial);
  const getSnapshot = useCallback(
    () => (readerState.has(key) ? (readerState.get(key) as T) : fallback),
    [key, fallback],
  );
  const subscribe = useCallback(
    (listener: () => void) => {
      const listeners = readerListeners.get(key) ?? new Set<() => void>();
      listeners.add(listener);
      readerListeners.set(key, listeners);
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) {
          readerListeners.delete(key);
          pruneReaderState();
        }
      };
    },
    [key],
  );
  const value = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const update = useCallback(
    (next: T | ((previous: T) => T)) => {
      const resolved =
        typeof next === "function" ? (next as (previous: T) => T)(getSnapshot()) : next;
      readerState.delete(key);
      readerState.set(key, resolved);
      pruneReaderState();
      readerListeners.get(key)?.forEach((listener) => listener());
    },
    [key, getSnapshot],
  );
  return [value, update] as const;
}
