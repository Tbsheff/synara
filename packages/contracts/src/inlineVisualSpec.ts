import { Schema } from "effect";

export const INLINE_VISUAL_MAX_SPEC_BYTES = 64 * 1024;
export const INLINE_VISUAL_MAX_BLOCKS = 16;

const Text = (maxLength: number) =>
  Schema.Trim.check(Schema.isNonEmpty()).check(Schema.isMaxLength(maxLength));
const OptionalText = (maxLength: number) => Schema.optional(Text(maxLength));
const List = <S extends Schema.Top>(item: S, min: number, max: number) =>
  Schema.Array(item).check(Schema.isMinLength(min)).check(Schema.isMaxLength(max));

export const InlineVisualTone = Schema.Literals([
  "neutral",
  "accent",
  "success",
  "warning",
  "danger",
]);
export type InlineVisualTone = typeof InlineVisualTone.Type;

const MarkdownBlock = Schema.Struct({
  type: Schema.Literal("markdown"),
  text: Text(8_000),
});

const StatsBlock = Schema.Struct({
  type: Schema.Literal("stats"),
  items: List(
    Schema.Struct({
      label: Text(60),
      value: Text(40),
      detail: OptionalText(80),
      trend: Schema.optional(Schema.Literals(["up", "down", "flat"])),
      tone: Schema.optional(InlineVisualTone),
      lead: Schema.optional(Schema.Boolean),
      sparkline: Schema.optional(List(Schema.Finite, 2, 48)),
    }),
    1,
    6,
  ),
});

const BarChartBlock = Schema.Struct({
  type: Schema.Literal("bar-chart"),
  title: OptionalText(120),
  unit: OptionalText(12),
  items: List(
    Schema.Struct({
      label: Text(60),
      value: Schema.Finite,
      baseline: Schema.optional(Schema.Finite),
      highlight: Schema.optional(Schema.Boolean),
      detail: OptionalText(80),
    }),
    1,
    40,
  ),
  sort: Schema.optional(Schema.Literals(["none", "value"])),
  baselineLabel: OptionalText(24),
  valueLabel: OptionalText(24),
  better: Schema.optional(Schema.Literals(["lower", "higher"])),
});

const LineChartBlock = Schema.Struct({
  type: Schema.Literal("line-chart"),
  title: OptionalText(120),
  unit: OptionalText(12),
  labels: List(Text(24), 2, 200),
  series: List(
    Schema.Struct({
      name: Text(40),
      values: List(Schema.NullOr(Schema.Finite), 2, 200),
    }),
    1,
    6,
  ),
});

const TableCell = Schema.NullOr(
  Schema.Union([Schema.String.check(Schema.isMaxLength(400)), Schema.Finite]),
);

const TableBlock = Schema.Struct({
  type: Schema.Literal("table"),
  title: OptionalText(120),
  columns: List(
    Schema.Struct({
      label: Text(60),
      format: Schema.optional(Schema.Literals(["text", "number", "percent"])),
      tones: Schema.optional(Schema.Record(Schema.String, InlineVisualTone)),
    }),
    1,
    10,
  ),
  rows: List(List(TableCell, 1, 10), 1, 200),
  highlightRow: Schema.optional(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))),
});

const ListBlock = Schema.Struct({
  type: Schema.Literal("list"),
  title: OptionalText(120),
  style: Schema.optional(Schema.Literals(["bullets", "numbered", "checklist", "steps"])),
  items: List(
    Schema.Struct({
      title: Text(200),
      detail: OptionalText(400),
      status: Schema.optional(Schema.Literals(["done", "current", "pending", "failed"])),
      tone: Schema.optional(InlineVisualTone),
    }),
    1,
    40,
  ),
});

const CalloutBlock = Schema.Struct({
  type: Schema.Literal("callout"),
  tone: Schema.optional(Schema.Literals(["info", "success", "warning", "danger"])),
  title: OptionalText(120),
  text: Text(1_000),
});

const CompareBlock = Schema.Struct({
  type: Schema.Literal("compare"),
  options: List(
    Schema.Struct({
      title: Text(60),
      subtitle: OptionalText(80),
      highlight: Schema.optional(Schema.Boolean),
      points: List(
        Schema.Struct({
          label: Text(60),
          value: Text(120),
        }),
        1,
        12,
      ),
    }),
    2,
    4,
  ),
});

const CalculatorId = Schema.String.check(Schema.isPattern(/^[A-Za-z_][A-Za-z0-9_]{0,31}$/));

const CalculatorBlock = Schema.Struct({
  type: Schema.Literal("calculator"),
  title: OptionalText(120),
  inputs: List(
    Schema.Struct({
      id: CalculatorId,
      label: Text(60),
      value: Schema.Finite,
      min: Schema.optional(Schema.Finite),
      max: Schema.optional(Schema.Finite),
      step: Schema.optional(Schema.Finite.check(Schema.isGreaterThan(0))),
      unit: OptionalText(12),
    }),
    1,
    8,
  ),
  outputs: List(
    Schema.Struct({
      id: Schema.optional(CalculatorId),
      label: Text(60),
      formula: Text(300),
      unit: OptionalText(12),
      prefix: OptionalText(4),
      decimals: Schema.optional(Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 6 }))),
      emphasis: Schema.optional(Schema.Boolean),
    }),
    0,
    8,
  ),
});

const ChoicesBlock = Schema.Struct({
  type: Schema.Literal("choices"),
  prompt: OptionalText(200),
  options: List(
    Schema.Struct({
      label: Text(80),
      description: OptionalText(160),
      message: OptionalText(1_000),
    }),
    1,
    6,
  ),
});

const DiagramNode = Schema.Struct({
  id: Text(48),
  label: Text(80),
  detail: OptionalText(160),
  shape: Schema.optional(Schema.Literals(["box", "pill", "diamond"])),
  tone: Schema.optional(InlineVisualTone),
});

const DiagramEdge = Schema.Struct({
  from: Text(48),
  to: Text(48),
  label: OptionalText(80),
  style: Schema.optional(Schema.Literals(["solid", "dashed"])),
});

const DiagramBlock = Schema.Struct({
  type: Schema.Literal("diagram"),
  title: OptionalText(120),
  direction: Schema.optional(Schema.Literals(["LR", "TD"])),
  nodes: List(DiagramNode, 1, 20),
  edges: List(DiagramEdge, 0, 40),
});

const DonutChartBlock = Schema.Struct({
  type: Schema.Literal("donut-chart"),
  title: OptionalText(120),
  unit: OptionalText(12),
  centerLabel: OptionalText(40),
  items: List(
    Schema.Struct({
      label: Text(60),
      value: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0)),
      tone: Schema.optional(InlineVisualTone),
      detail: OptionalText(80),
    }),
    2,
    12,
  ),
});

const SlopeChartBlock = Schema.Struct({
  type: Schema.Literal("slope-chart"),
  title: OptionalText(120),
  unit: OptionalText(12),
  fromLabel: Text(40),
  toLabel: Text(40),
  better: Schema.optional(Schema.Literals(["lower", "higher"])),
  items: List(
    Schema.Struct({
      label: Text(60),
      from: Schema.Finite,
      to: Schema.Finite,
      highlight: Schema.optional(Schema.Boolean),
    }),
    2,
    12,
  ),
});

const GaugeBlock = Schema.Struct({
  type: Schema.Literal("gauge"),
  title: OptionalText(120),
  label: Text(60),
  value: Schema.Finite,
  min: Schema.optional(Schema.Finite),
  max: Schema.optional(Schema.Finite),
  unit: OptionalText(12),
  detail: OptionalText(120),
  tone: Schema.optional(InlineVisualTone),
  thresholds: Schema.optional(
    Schema.Struct({
      warn: Schema.optional(Schema.Finite),
      danger: Schema.optional(Schema.Finite),
    }),
  ),
});

const ActivityHeatmapBlock = Schema.Struct({
  type: Schema.Literal("activity-heatmap"),
  title: OptionalText(120),
  unit: OptionalText(24),
  items: List(
    Schema.Struct({
      date: Text(24),
      value: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0)),
      label: OptionalText(80),
    }),
    7,
    371,
  ),
});

const TimelineBlock = Schema.Struct({
  type: Schema.Literal("timeline"),
  title: OptionalText(120),
  items: List(
    Schema.Struct({
      title: Text(160),
      timestamp: OptionalText(40),
      detail: OptionalText(400),
      status: Schema.optional(Schema.Literals(["done", "current", "pending", "failed"])),
      tone: Schema.optional(InlineVisualTone),
      meta: OptionalText(80),
    }),
    1,
    30,
  ),
});

const JsonViewerBlock = Schema.Struct({
  type: Schema.Literal("json-viewer"),
  title: OptionalText(120),
  data: Schema.Unknown,
  defaultExpandDepth: Schema.optional(
    Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 6 })),
  ),
});

const ImageCompareSide = Schema.Struct({
  src: Text(4_000),
  label: OptionalText(40),
  alt: OptionalText(120),
});

const ImageCompareBlock = Schema.Struct({
  type: Schema.Literal("image-compare"),
  title: OptionalText(120),
  before: ImageCompareSide,
  after: ImageCompareSide,
  initialPosition: Schema.optional(
    Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 100 })),
  ),
});

const TreeTableLeafRow = Schema.Struct({
  id: Text(64),
  cells: List(TableCell, 1, 8),
});

const TreeTableChildRow = Schema.Struct({
  id: Text(64),
  cells: List(TableCell, 1, 8),
  expanded: Schema.optional(Schema.Boolean),
  children: Schema.optional(List(TreeTableLeafRow, 0, 50)),
});

const TreeTableRootRow = Schema.Struct({
  id: Text(64),
  cells: List(TableCell, 1, 8),
  expanded: Schema.optional(Schema.Boolean),
  children: Schema.optional(List(TreeTableChildRow, 0, 50)),
});

const TreeTableBlock = Schema.Struct({
  type: Schema.Literal("tree-table"),
  title: OptionalText(120),
  columns: List(
    Schema.Struct({
      label: Text(60),
      format: Schema.optional(Schema.Literals(["text", "number", "percent"])),
      tones: Schema.optional(Schema.Record(Schema.String, InlineVisualTone)),
    }),
    1,
    8,
  ),
  rows: List(TreeTableRootRow, 1, 100),
});

export const InlineVisualLeafBlock = Schema.Union([
  MarkdownBlock,
  StatsBlock,
  BarChartBlock,
  LineChartBlock,
  TableBlock,
  ListBlock,
  CalloutBlock,
  CompareBlock,
  CalculatorBlock,
  ChoicesBlock,
  DiagramBlock,
  DonutChartBlock,
  SlopeChartBlock,
  GaugeBlock,
  ActivityHeatmapBlock,
  TimelineBlock,
  JsonViewerBlock,
  ImageCompareBlock,
  TreeTableBlock,
]);
export type InlineVisualLeafBlock = typeof InlineVisualLeafBlock.Type;

const TabsBlock = Schema.Struct({
  type: Schema.Literal("tabs"),
  tabs: List(
    Schema.Struct({
      label: Text(40),
      blocks: List(InlineVisualLeafBlock, 1, INLINE_VISUAL_MAX_BLOCKS),
    }),
    2,
    6,
  ),
});

export const InlineVisualBlock = Schema.Union([InlineVisualLeafBlock, TabsBlock]);
export type InlineVisualBlock = typeof InlineVisualBlock.Type;

export const InlineVisualSpec = Schema.Struct({
  blocks: List(InlineVisualBlock, 1, INLINE_VISUAL_MAX_BLOCKS),
  subtitle: OptionalText(160),
  footnote: OptionalText(200),
});
export type InlineVisualSpec = typeof InlineVisualSpec.Type;

export const INLINE_VISUAL_BLOCK_TYPES = [
  "markdown",
  "stats",
  "bar-chart",
  "line-chart",
  "table",
  "list",
  "callout",
  "compare",
  "calculator",
  "choices",
  "diagram",
  "donut-chart",
  "slope-chart",
  "gauge",
  "activity-heatmap",
  "timeline",
  "json-viewer",
  "image-compare",
  "tree-table",
  "tabs",
] as const satisfies ReadonlyArray<InlineVisualBlock["type"]>;

export const INLINE_VISUAL_UNFRAMED_BLOCK_TYPES = [
  "markdown",
  "callout",
  "choices",
  "diagram",
  "bar-chart",
  "line-chart",
  "compare",
  "donut-chart",
  "slope-chart",
  "gauge",
  "activity-heatmap",
  "timeline",
  "json-viewer",
  "image-compare",
  "tree-table",
] as const satisfies ReadonlyArray<InlineVisualBlock["type"]>;
