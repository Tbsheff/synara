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

export const InlineVisualStateKey = Schema.String.check(
  Schema.isPattern(/^[A-Za-z_][A-Za-z0-9_]{0,31}$/),
);
export const InlineVisualStateValue = Schema.Union([
  Schema.Finite,
  Schema.String.check(Schema.isMaxLength(200)),
  Schema.Boolean,
]);
export type InlineVisualStateValue = typeof InlineVisualStateValue.Type;

export const InlineVisualState = Schema.Record(InlineVisualStateKey, InlineVisualStateValue);
export type InlineVisualState = typeof InlineVisualState.Type;

const ConditionalBlockFields = {
  when: OptionalText(300),
};

const MarkdownBlock = Schema.Struct({
  type: Schema.Literal("markdown"),
  text: Text(8_000),
  rowLabel: OptionalText(120),
  ...ConditionalBlockFields,
});

const StatsBlock = Schema.Struct({
  type: Schema.Literal("stats"),
  items: List(
    Schema.Struct({
      label: Text(60),
      value: OptionalText(40),
      valueExpr: OptionalText(300),
      prefix: OptionalText(4),
      unit: OptionalText(12),
      decimals: Schema.optional(Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 6 }))),
      detail: OptionalText(80),
      trend: Schema.optional(Schema.Literals(["up", "down", "flat"])),
      tone: Schema.optional(InlineVisualTone),
      lead: Schema.optional(Schema.Boolean),
      sparkline: Schema.optional(List(Schema.Finite, 2, 48)),
    }),
    1,
    6,
  ),
  ...ConditionalBlockFields,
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
  ...ConditionalBlockFields,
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
  ...ConditionalBlockFields,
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
  filterExpr: OptionalText(300),
  highlightRowExpr: OptionalText(300),
  ...ConditionalBlockFields,
});

const ListBlock = Schema.Struct({
  type: Schema.Literal("list"),
  title: OptionalText(120),
  collapsed: Schema.optional(Schema.Boolean),
  style: Schema.optional(Schema.Literals(["bullets", "numbered", "checklist", "steps"])),
  stepBind: Schema.optional(InlineVisualStateKey),
  items: List(
    Schema.Struct({
      title: Text(200),
      detail: OptionalText(400),
      status: Schema.optional(Schema.Literals(["done", "current", "pending", "failed"])),
      tone: Schema.optional(InlineVisualTone),
      nodeId: OptionalText(48),
    }),
    1,
    40,
  ),
  ...ConditionalBlockFields,
});

const CalloutBlock = Schema.Struct({
  type: Schema.Literal("callout"),
  tone: Schema.optional(Schema.Literals(["info", "success", "warning", "danger"])),
  title: OptionalText(120),
  text: Text(1_000),
  ...ConditionalBlockFields,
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
  ...ConditionalBlockFields,
});

const CalculatorId = InlineVisualStateKey;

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
  ...ConditionalBlockFields,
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
  ...ConditionalBlockFields,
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
  activeNodeExpr: OptionalText(300),
  stepBind: Schema.optional(InlineVisualStateKey),
  ...ConditionalBlockFields,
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
  ...ConditionalBlockFields,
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
  ...ConditionalBlockFields,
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
  ...ConditionalBlockFields,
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
  ...ConditionalBlockFields,
});

const TimelineBlock = Schema.Struct({
  type: Schema.Literal("timeline"),
  title: OptionalText(120),
  stepBind: Schema.optional(InlineVisualStateKey),
  items: List(
    Schema.Struct({
      title: Text(160),
      timestamp: OptionalText(40),
      detail: OptionalText(400),
      status: Schema.optional(Schema.Literals(["done", "current", "pending", "failed"])),
      tone: Schema.optional(InlineVisualTone),
      meta: OptionalText(80),
      nodeId: OptionalText(48),
    }),
    1,
    30,
  ),
  ...ConditionalBlockFields,
});

const JsonViewerBlock = Schema.Struct({
  type: Schema.Literal("json-viewer"),
  title: OptionalText(120),
  data: Schema.Unknown,
  defaultExpandDepth: Schema.optional(
    Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 6 })),
  ),
  ...ConditionalBlockFields,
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
  ...ConditionalBlockFields,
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
  ...ConditionalBlockFields,
});

const SliderControlItem = Schema.Struct({
  kind: Schema.Literal("slider"),
  bind: InlineVisualStateKey,
  label: Text(60),
  min: Schema.optional(Schema.Finite),
  max: Schema.optional(Schema.Finite),
  step: Schema.optional(Schema.Finite.check(Schema.isGreaterThan(0))),
  unit: OptionalText(12),
});

const SegmentedControlOption = Schema.Struct({
  label: Text(40),
  value: Schema.Union([Schema.String.check(Schema.isMaxLength(100)), Schema.Finite]),
});

const SegmentedControlItem = Schema.Struct({
  kind: Schema.Literal("segmented"),
  bind: InlineVisualStateKey,
  label: OptionalText(60),
  options: List(SegmentedControlOption, 2, 6),
});

const ToggleControlItem = Schema.Struct({
  kind: Schema.Literal("toggle"),
  bind: InlineVisualStateKey,
  label: Text(60),
  detail: OptionalText(120),
});

const StepperControlItem = Schema.Struct({
  kind: Schema.Literal("stepper"),
  bind: InlineVisualStateKey,
  label: OptionalText(60),
  min: Schema.optional(Schema.Int),
  max: Schema.optional(Schema.Int),
  step: Schema.optional(Schema.Finite.check(Schema.isGreaterThan(0))),
  labels: Schema.optional(List(Text(60), 1, 20)),
});

export const InlineVisualControlItem = Schema.Union([
  SliderControlItem,
  SegmentedControlItem,
  ToggleControlItem,
  StepperControlItem,
]);
export type InlineVisualControlItem = typeof InlineVisualControlItem.Type;

const ControlsBlock = Schema.Struct({
  type: Schema.Literal("controls"),
  title: OptionalText(120),
  items: List(InlineVisualControlItem, 1, 12),
  ...ConditionalBlockFields,
});

const DiffBlock = Schema.Struct({
  type: Schema.Literal("diff"),
  title: OptionalText(120),
  filename: OptionalText(160),
  language: OptionalText(32),
  original: Schema.String.check(Schema.isMaxLength(20_000)),
  revised: Schema.String.check(Schema.isMaxLength(20_000)),
  originalLabel: OptionalText(32),
  revisedLabel: OptionalText(32),
  diffLabel: OptionalText(32),
  defaultView: Schema.optional(Schema.Literals(["diff", "original", "revised"])),
  ...ConditionalBlockFields,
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
  ControlsBlock,
  DiffBlock,
]);
export type InlineVisualLeafBlock = typeof InlineVisualLeafBlock.Type;

const GridBlock = Schema.Struct({
  type: Schema.Literal("grid"),
  columns: Schema.optional(Schema.Literals([2, 3])),
  blocks: List(InlineVisualLeafBlock, 1, 6),
  ...ConditionalBlockFields,
});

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
  ...ConditionalBlockFields,
});

export const InlineVisualBlock = Schema.Union([InlineVisualLeafBlock, GridBlock, TabsBlock]);
export type InlineVisualBlock = typeof InlineVisualBlock.Type;

export const InlineVisualSpec = Schema.Struct({
  state: Schema.optional(InlineVisualState),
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
  "controls",
  "diff",
  "grid",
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
  "controls",
  "diff",
  "grid",
] as const satisfies ReadonlyArray<InlineVisualBlock["type"]>;
