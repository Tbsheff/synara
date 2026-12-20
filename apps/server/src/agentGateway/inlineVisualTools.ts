import { createHash } from "node:crypto";
import { rm } from "node:fs/promises";

import {
  INLINE_VISUAL_DEFAULT_HEIGHT,
  INLINE_VISUAL_BLOCK_TYPES,
  INLINE_VISUAL_EMBED_FENCE,
  INLINE_VISUAL_MAX_HEIGHT,
  INLINE_VISUAL_MAX_HTML_BYTES,
  INLINE_VISUAL_MAX_SPEC_BYTES,
  INLINE_VISUAL_MAX_TITLE_LENGTH,
  INLINE_VISUAL_MIN_HEIGHT,
  INLINE_VISUAL_TOOL_NAME,
  INLINE_VISUAL_UNFRAMED_BLOCK_TYPES,
  InlineVisualSpec,
  type InlineVisualActivityPayload,
  type InlineVisualBlock,
  type InlineVisualFormat,
  type InlineVisualState,
} from "@synara/contracts";
import { isCollapsedVisualList } from "@synara/shared/inlineVisual";
import {
  compileInlineVisualExpression,
  compileInlineVisualFormula,
} from "@synara/shared/inlineVisualFormula";
import { Effect, Schema, Semaphore } from "effect";

import { writeInlineVisual } from "../inlineVisualStore.ts";
import { stableGatewayDigest } from "./creationUtils.ts";
import { mcpToolResultError, mcpToolResultJson } from "./protocol.ts";
import { ToolInputError, errorText, readNumberArg } from "./toolInput.ts";
import type { ToolEntry } from "./toolRuntime.ts";

export const INLINE_VISUALS_PER_TURN_LIMIT = 6;
const TRACKED_TURNS_MAX = 512;

const DESCRIPTION = [
  "Show a finished visual - stats, a chart, a table, a comparison, a checklist, a small calculator, or follow-up choices - inside your reply, as part of the answer. Use it only when a visual reads faster than text. For a standalone local website, use html with website=local. For an explicit artifact or sharing request prefer synara_write_artifact when available, otherwise use html with website=share. Website cards use their own full-page styling and open beside the chat. Never include secrets. The following inline layout guidance applies only to ordinary visuals.",
  `Call it before writing the reply. The result gives a short \`\`\`${INLINE_VISUAL_EMBED_FENCE} fenced block: write that block in your reply on its own lines exactly where the visual belongs, like a paragraph, with your text before and after it. A visual you do not place shows above the reply.`,
  "The reader sees the visual, so keep the text around it brief: state the key finding in words and do not describe the visual or say where it is.",
  "Send blocks: a list of components the app draws with its own design system, in its font size. Use blocks for everything they can express. Data blocks share one panel headed by the title, with an optional subtitle line under it and an optional footnote (where the data comes from) at its foot; the reader can copy the data or expand the panel. Prose, callouts, and choices alone show without a panel.",
  "Block types (field? is optional): " +
    "markdown {text, rowLabel?} short prose, lists, links, or a code fence. Set rowLabel to show a plain value beside its label. " +
    "stats {items:[{label, value, detail?, trend?: up|down|flat, tone?, lead?, sparkline?: number[]}]} 1-6 headline numbers in a strip; lead: true sets the one number that answers the question large above the rest (at most one); optional sparkline draws an inline trendline. " +
    "bar-chart {title?, unit?, items:[{label, value, baseline?, highlight?, detail?}], sort?: none|value, baselineLabel?, valueLabel?, better?: lower|higher} vertical or before/after comparison bars; highlight the one that matters; detail is a short line under the label. For before/after, give each item its old value as baseline and its new value as value instead of separate before and after bars; name them with baselineLabel and valueLabel, and set better so changes are colored. " +
    "line-chart {title?, unit?, labels:[x labels], series:[{name, values:[number|null, one per label]}]} trends over time. " +
    "donut-chart {title?, unit?, centerLabel?, items:[{label, value, tone?, detail?}]} category breakdowns and proportions. " +
    "slope-chart {title?, unit?, fromLabel, toLabel, better?: lower|higher, items:[{label, from, to, highlight?}]} before vs after multi-metric shifts. " +
    "gauge {title?, label, value, min?, max?, unit?, detail?, tone?, thresholds?: {warn?, danger?}} single score, quota, or utilization against a range. " +
    "activity-heatmap {title?, unit?, items:[{date, value, label?}]} time-series intensity grid. " +
    "timeline {title?, items:[{title, timestamp?, detail?, status?: done|current|pending|failed, tone?, meta?}]} chronological events, milestones, and traces. " +
    "json-viewer {title?, data, defaultExpandDepth?} collapsible structured JSON inspection. " +
    "image-compare {title?, before:{src, label?, alt?}, after:{src, label?, alt?}, initialPosition?} interactive before/after screenshot slider. " +
    "tree-table {title?, columns:[{label, format?: text|number|percent, tones?: {cell text: tone}}], rows:[{id, cells, expanded?, children?}]} expandable hierarchical or grouped tables. " +
    "table {title?, columns:[{label, format?: text|number|percent, tones?: {cell text: tone}}], rows:[[cell per column]], highlightRow?} cells are strings, numbers, or null; tones makes a status column whose cells show as colored pills, such as {Merged: success, Blocked: danger}. " +
    "list {title?, collapsed?: true for optional evidence under a title (bullets or numbered only), style?: bullets|numbered|checklist|steps, items:[{title, detail?, status?: done|current|pending|failed, tone?}]} a checklist the reader can tick, or steps on a progress rail. " +
    "callout {tone?: info|success|warning|danger, title?, text} one important note. " +
    "compare {options:[{title, subtitle?, highlight?, points:[{label, value}]}]} 2-4 options side by side; use the same point labels in each and highlight the recommended one. " +
    "calculator {title?, inputs:[{id, label, value, min?, max?, step?, unit?}], outputs:[{id?, label, formula, prefix?, unit?, decimals?, emphasis?}]} live results as the reader edits inputs; formulas use input ids and the ids of outputs above them, + - * / % ^, parentheses, and min max round floor ceil abs sqrt. " +
    "choices {prompt?, options:[{label, description?, message?}]} 1-6 next steps; a click sends message (default label) as the reader's next message. " +
    "diff {title?, filename?, language?, original, revised, defaultView?: diff|original|revised} interactive Diff / Original / Revised code or text comparison. " +
    "controls {title?, items:[{kind: slider|segmented|toggle|stepper, bind, ...}]} interactive controls bound to top-level state keys; pair with when expressions on blocks, stats valueExpr, diagram activeNodeExpr or stepBind (synchronized with list style=steps / timeline stepBind + item nodeId), table filterExpr/highlightRowExpr, and {{expr}} interpolation in markdown/callout/stats. " +
    "grid {columns?: 2|3, blocks:[...]} responsive side-by-side leaf blocks (diagrams stay unframed). " +
    "tabs {tabs:[{label, blocks:[...]}]} 2-6 views of the same subject; tabs hold any leaf block.",
  "tone is neutral, accent, success, warning, or danger: accent marks the one thing that matters, the rest are statuses. Keep every label, value, detail, and table cell to a few words; sentences belong in your reply, not in the visual. Put units in unit instead of every value. Show the fewest blocks that answer the question, in the order the reader should read them: the answer first (a lead stat), then detail.",
  "Send html instead of blocks only for what blocks cannot draw, such as a diagram, a map, or a custom interactive view: one complete, self-contained HTML document with inline <style> and <script>.",
  "Network loads are blocked: fetch, remote URLs, external scripts, fonts, and images do not load. Draw with inline SVG, canvas, or HTML, and embed images as data: URIs.",
  "Link clicks open http(s) URLs in the reader's browser. Navigating the frame stops the visual; the page cannot open windows or show dialogs, and storage is in-memory only.",
  "Placement: borderless on the chat background, left-aligned with your reply text, as wide as the reply column (728px on desktop, about 360px on phones). Start the page with a short h3 when it needs a heading. No outer card, border, padding, banner, or page background.",
  "Base styles already match the app: text at --font-size, h1-h4, p, small, hr, tables, and buttons, inputs, selects, checkboxes, and ranges with a visible focus ring. Helpers: class num right-aligns numbers; muted is secondary text; a .segmented group of buttons with aria-pressed is a segmented control; .tag with data-tone accent, success, warning, or danger is a status tag.",
  "Theme variables on :root follow the app's theme live: --background --foreground --muted-foreground --secondary --border --rule (hairlines) --surface (a faint panel fill) --primary --primary-foreground --success --warning --destructive --ring --radius --font-sans --font-mono --font-size, and for data --chart-accent --chart-muted --chart-grid --series-1 to --series-6.",
  'Use one accent (--chart-accent) for what matters and --chart-muted for the rest. Size by content, not the column: draw inline SVG at its viewBox size (max-width:100%;height:auto) and never use preserveAspectRatio="none". Keep text at the inherited size and never under 11px.',
  "Diagrams: nodes are rounded boxes with --surface fill and a --rule outline, edges in --muted-foreground with arrowheads, at most one highlighted node in --chart-accent; lay them out left to right and stack them below about 560px.",
  "Let content set the page's height: no 100vh; the frame grows to fit. Respect prefers-reduced-motion.",
].join(" ");

interface InlineVisualDraft {
  readonly title: string;
  readonly format: InlineVisualFormat;
  readonly source: string;
  readonly height: number;
  readonly byteLength: number;
}

const decodeSpec = Schema.decodeUnknownSync(InlineVisualSpec);

function readInlineVisualHtmlDraft(
  args: Record<string, unknown>,
  title: string,
): InlineVisualDraft {
  const html = args.html;
  if (typeof html !== "string" || html.trim().length === 0) {
    throw new ToolInputError('Argument "html" must be a non-empty HTML document.');
  }
  const byteLength = Buffer.byteLength(html, "utf8");
  if (byteLength > INLINE_VISUAL_MAX_HTML_BYTES) {
    throw new ToolInputError(
      `The page is ${Math.ceil(byteLength / 1024)} KiB; the limit is ${INLINE_VISUAL_MAX_HTML_BYTES / 1024} KiB. Remove embedded data or simplify the page.`,
    );
  }
  const requestedHeight = readNumberArg(args, "height");
  const websitePayloadBytes = args.website
    ? Buffer.byteLength(
        JSON.stringify({
          artifactId: "0".repeat(32),
          title,
          language: "html",
          source: html.trim(),
        }),
      )
    : 0;
  if (args.website && (html.includes("\0") || websitePayloadBytes > INLINE_VISUAL_MAX_HTML_BYTES)) {
    throw new ToolInputError(
      "A local website must fit in 256 KiB including JSON escaping and contain no null bytes.",
    );
  }
  return {
    title,
    format: args.website ? "website" : "html",
    source: html,
    height: clampHeight(requestedHeight),
    byteLength,
  };
}

function readInlineVisualDraft(args: Record<string, unknown>): InlineVisualDraft {
  const rawTitle = args.title;
  if (typeof rawTitle !== "string") {
    throw new ToolInputError('Argument "title" must be a non-empty string.');
  }
  const title = rawTitle
    .replace(/\p{Cc}+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (title.length === 0) {
    throw new ToolInputError('Argument "title" must be a non-empty string.');
  }
  if (title.length > INLINE_VISUAL_MAX_TITLE_LENGTH) {
    throw new ToolInputError(
      `Argument "title" must be at most ${INLINE_VISUAL_MAX_TITLE_LENGTH} characters.`,
    );
  }
  const hasBlocks = args.blocks !== undefined && args.blocks !== null;
  const hasHtml = args.html !== undefined && args.html !== null;
  if (hasBlocks === hasHtml) {
    throw new ToolInputError('Send exactly one of "blocks" or "html".');
  }
  if (
    args.website !== undefined &&
    (hasBlocks || (args.website !== "local" && args.website !== "share"))
  ) {
    throw new ToolInputError("A local website requires HTML and website=local or share.");
  }
  const subtitle = readSpecLine(args, "subtitle", 160);
  const footnote = readSpecLine(args, "footnote", 200);
  const hasState = args.state !== undefined && args.state !== null;
  if (hasHtml && (subtitle !== undefined || footnote !== undefined)) {
    throw new ToolInputError('"subtitle" and "footnote" go with blocks; put them in the HTML.');
  }
  if (hasHtml && hasState) {
    throw new ToolInputError('"state" goes with blocks; put state in the HTML.');
  }
  if (!hasBlocks) return readInlineVisualHtmlDraft(args, title);

  const { blocks, state } = readSpecBlocks(args.blocks, args.state);
  const source = JSON.stringify({
    ...(state !== undefined ? { state } : {}),
    blocks,
    subtitle,
    footnote,
  });
  const byteLength = Buffer.byteLength(source, "utf8");
  if (byteLength > INLINE_VISUAL_MAX_SPEC_BYTES) {
    throw new ToolInputError(
      `The blocks are ${Math.ceil(byteLength / 1024)} KiB; the limit is ${INLINE_VISUAL_MAX_SPEC_BYTES / 1024} KiB. Show fewer rows or points.`,
    );
  }
  return {
    title,
    format: "components",
    source,
    height: estimateSpecHeight(blocks, subtitle !== undefined),
    byteLength,
  };
}

function clampHeight(height: number | undefined): number {
  return Math.min(
    INLINE_VISUAL_MAX_HEIGHT,
    Math.max(INLINE_VISUAL_MIN_HEIGHT, Math.round(height ?? INLINE_VISUAL_DEFAULT_HEIGHT)),
  );
}

function readSpecLine(
  args: Record<string, unknown>,
  name: "subtitle" | "footnote",
  maxLength: number,
): string | undefined {
  const raw = args[name];
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== "string") throw new ToolInputError(`Argument "${name}" must be a string.`);
  const line = raw
    .replace(/\p{Cc}+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (line.length === 0) return undefined;
  if (line.length > maxLength) {
    throw new ToolInputError(`Argument "${name}" must be at most ${maxLength} characters.`);
  }
  return line;
}

function assertExpressionValid(
  source: string | undefined,
  label: string,
  fail: (message: string) => never,
): void {
  if (source === undefined) return;
  const compiled = compileInlineVisualExpression(source);
  if (!compiled.ok) fail(`${label}: ${compiled.error}`);
}

function validateCalculatorBlock(
  block: Extract<InlineVisualBlock, { type: "calculator" }>,
  fail: (message: string) => never,
): void {
  if (block.outputs.length === 0) fail("calculator requires at least one output");
  const ids = new Set<string>();
  for (const input of block.inputs) {
    if (ids.has(input.id)) fail(`id "${input.id}" is used twice`);
    ids.add(input.id);
    if (input.min !== undefined && input.max !== undefined && input.min > input.max) {
      fail(`input "${input.id}" has min above max`);
    }
  }
  block.outputs.forEach((output) => {
    const compiled = compileInlineVisualFormula(output.formula, ids);
    if (!compiled.ok) fail(`formula of "${output.label}": ${compiled.error}`);
    if (output.id !== undefined) {
      if (ids.has(output.id)) fail(`id "${output.id}" is used twice`);
      ids.add(output.id);
    }
  });
}

function validateBlock(block: InlineVisualBlock, path: string): void {
  const fail = (message: string): never => {
    throw new ToolInputError(`Invalid blocks: ${message}\n  at ${path}`);
  };
  assertExpressionValid(block.when, "when expression", fail);
  switch (block.type) {
    case "stats":
      if (block.items.filter((item) => item.lead).length > 1) {
        fail("only one stats item can be lead");
      }
      block.items.forEach((item) => {
        if (item.value === undefined && item.valueExpr === undefined) {
          fail(`stats item "${item.label}" requires value or valueExpr`);
        }
        assertExpressionValid(item.valueExpr, `valueExpr of "${item.label}"`, fail);
      });
      break;
    case "line-chart":
      block.series.forEach((series, index) => {
        if (series.values.length !== block.labels.length) {
          fail(
            `series ${index} "${series.name}" has ${series.values.length} values for ${block.labels.length} labels`,
          );
        }
      });
      break;
    case "table":
      block.rows.forEach((row, index) => {
        if (row.length !== block.columns.length) {
          fail(`row ${index} has ${row.length} cells for ${block.columns.length} columns`);
        }
      });
      if (block.highlightRow !== undefined && block.highlightRow >= block.rows.length) {
        fail(`highlightRow ${block.highlightRow} is past the last row`);
      }
      assertExpressionValid(block.filterExpr, "filterExpr", fail);
      assertExpressionValid(block.highlightRowExpr, "highlightRowExpr", fail);
      break;
    case "diagram":
      assertExpressionValid(block.activeNodeExpr, "activeNodeExpr", fail);
      break;
    case "calculator":
      validateCalculatorBlock(block, fail);
      break;
    case "grid":
      block.blocks.forEach((child, index) => validateBlock(child, `${path}.blocks[${index}]`));
      break;
    case "tabs":
      block.tabs.forEach((tab, tabIndex) =>
        tab.blocks.forEach((child, index) =>
          validateBlock(child, `${path}.tabs[${tabIndex}].blocks[${index}]`),
        ),
      );
      break;
  }
}

function readSpecBlocks(
  rawBlocks: unknown,
  rawState?: unknown,
): {
  readonly blocks: ReadonlyArray<InlineVisualBlock>;
  readonly state: InlineVisualState | undefined;
} {
  let decoded: {
    readonly blocks: ReadonlyArray<InlineVisualBlock>;
    readonly state?: InlineVisualState | undefined;
  };
  try {
    decoded = decodeSpec({
      blocks: rawBlocks,
      ...(rawState !== undefined && rawState !== null ? { state: rawState } : {}),
    });
  } catch (error) {
    throw new ToolInputError(
      `Invalid blocks: ${errorText(error)}\nBlock types: ${INLINE_VISUAL_BLOCK_TYPES.join(", ")}.`,
    );
  }
  decoded.blocks.forEach((block, index) => validateBlock(block, `blocks[${index}]`));
  return { blocks: decoded.blocks, state: decoded.state };
}

const UNFRAMED_BLOCK_TYPES: ReadonlySet<InlineVisualBlock["type"]> = new Set(
  INLINE_VISUAL_UNFRAMED_BLOCK_TYPES,
);

const ESTIMATE_GAP = 16;

function estimateLeafBlockHeight(
  block: Exclude<InlineVisualBlock, { type: "tabs" | "grid" }>,
): number {
  const titled = "title" in block && block.title !== undefined ? 28 : 0;
  const estimators: {
    [K in typeof block.type]: (entry: Extract<typeof block, { type: K }>) => number;
  } = {
    markdown: (entry) => 24 * Math.max(1, Math.ceil(entry.text.length / 90)),
    stats: (entry) =>
      (entry.items.some((item) => !item.lead) ? 88 : 0) +
      (entry.items.some((item) => item.lead) ? 100 : 0),
    "bar-chart": (entry) => {
      const rowHeight = entry.items.some((item) => item.baseline !== undefined) ? 40 : 28;
      return (
        titled + entry.items.reduce((sum, item) => sum + rowHeight + (item.detail ? 18 : 0), 0)
      );
    },
    "line-chart": () => titled + 220,
    table: (entry) => titled + 36 + Math.min(entry.rows.length, 12) * 34,
    list: (entry) =>
      isCollapsedVisualList(entry)
        ? 32
        : titled + entry.items.length * (entry.items.some((item) => item.detail) ? 48 : 30),
    callout: () => 64,
    compare: (entry) => 72 + Math.max(...entry.options.map((option) => option.points.length)) * 28,
    calculator: (entry) => titled + 32 + entry.inputs.length * 52 + entry.outputs.length * 32,
    choices: (entry) => (entry.prompt ? 28 : 0) + entry.options.length * 36,
    diagram: (entry) => titled + Math.min(480, Math.max(180, entry.nodes.length * 44)),
    "donut-chart": () => titled + 220,
    "slope-chart": (entry) => titled + Math.max(180, entry.items.length * 36),
    gauge: () => titled + 180,
    "activity-heatmap": () => titled + 170,
    timeline: (entry) => titled + entry.items.length * 52,
    "json-viewer": () => titled + 220,
    "image-compare": () => titled + 300,
    "tree-table": (entry) => titled + 40 + Math.min(entry.rows.length, 12) * 36,
    controls: (entry) => titled + Math.max(56, Math.ceil(entry.items.length / 2) * 56),
    diff: (entry) =>
      titled +
      72 +
      Math.min(20, Math.max(entry.original.split("\n").length, entry.revised.split("\n").length)) *
        20,
  };
  return (estimators[block.type] as (entry: typeof block) => number)(block);
}

function estimateBlockHeight(block: InlineVisualBlock): number {
  if (block.type === "grid") {
    const cols = block.columns ?? 2;
    const heights = block.blocks.map(estimateLeafBlockHeight);
    let total = 0;
    for (let i = 0; i < heights.length; i += cols) {
      total += Math.max(...heights.slice(i, i + cols)) + (i > 0 ? ESTIMATE_GAP : 0);
    }
    return total;
  }
  if (block.type !== "tabs") return estimateLeafBlockHeight(block);
  return (
    44 +
    Math.max(
      ...block.tabs.map((tab) =>
        tab.blocks.reduce(
          (sum, child) => sum + estimateLeafBlockHeight(child) + ESTIMATE_GAP,
          -ESTIMATE_GAP,
        ),
      ),
    )
  );
}

function estimateSpecHeight(
  blocks: ReadonlyArray<InlineVisualBlock>,
  hasSubtitle: boolean,
): number {
  const PANEL_HEADER = 52;
  const SUBTITLE = 20;
  const PANEL_FOOTER = 36;
  const SECTION_PADDING = 32;
  if (
    blocks.every((block) => UNFRAMED_BLOCK_TYPES.has(block.type) || isCollapsedVisualList(block))
  ) {
    return clampHeight(
      blocks.reduce((sum, block) => sum + estimateBlockHeight(block) + ESTIMATE_GAP, -ESTIMATE_GAP),
    );
  }
  const height = blocks.reduce(
    (sum, block) =>
      sum +
      estimateBlockHeight(block) +
      (block.type === "choices" ? ESTIMATE_GAP : block.type === "stats" ? 0 : SECTION_PADDING),
    PANEL_HEADER + (hasSubtitle ? SUBTITLE : 0) + PANEL_FOOTER,
  );
  return clampHeight(height);
}

export interface AppendInlineVisualActivityInput {
  readonly threadId: string;
  readonly turnId: string;
  readonly digest: string;
  readonly payload: InlineVisualActivityPayload;
}

export interface InlineVisualToolsInput {
  readonly attachmentsDir: string;
  readonly appendVisualActivity: (
    input: AppendInlineVisualActivityInput,
  ) => Effect.Effect<void, unknown>;
}

export function makeAgentGatewayInlineVisualTools(
  input: InlineVisualToolsInput,
): ReadonlyArray<ToolEntry> {
  // Hold creation through append and rollback: overlapping retries must never delete a document a successful publication references.
  const publicationLock = Semaphore.makeUnsafe(1);
  const visualsByTurn = new Map<string, Set<string>>();
  const turnVisuals = (key: string) => {
    let visuals = visualsByTurn.get(key);
    if (visuals === undefined) {
      while (visualsByTurn.size >= TRACKED_TURNS_MAX) {
        visualsByTurn.delete(visualsByTurn.keys().next().value!);
      }
      visuals = new Set();
      visualsByTurn.set(key, visuals);
    }
    return visuals;
  };

  const showVisual: ToolEntry = {
    requiredCapability: "thread:write",
    requiresActiveTurn: true,
    definition: {
      name: INLINE_VISUAL_TOOL_NAME,
      description: DESCRIPTION,
      inputSchema: {
        type: "object",
        properties: {
          title: {
            type: "string",
            minLength: 1,
            maxLength: INLINE_VISUAL_MAX_TITLE_LENGTH,
            description: "Short name for the visual; also its accessible name.",
          },
          blocks: {
            type: "array",
            minItems: 1,
            description: `Components to draw, in reading order (see the tool description). At most ${INLINE_VISUAL_MAX_SPEC_BYTES / 1024} KiB as JSON. Send this or html.`,
            items: {
              type: "object",
              properties: { type: { type: "string", enum: [...INLINE_VISUAL_BLOCK_TYPES] } },
              required: ["type"],
            },
          },
          state: {
            type: "object",
            description:
              "blocks only: initial reactive state map (number, string, or boolean values) shared by controls and block expressions.",
            additionalProperties: {
              type: ["number", "string", "boolean"],
            },
          },
          subtitle: {
            type: "string",
            maxLength: 160,
            description:
              "blocks only: one line under the title, such as what was measured and against what.",
          },
          footnote: {
            type: "string",
            maxLength: 200,
            description:
              "blocks only: where the data comes from, such as the machine, run count, or PRs, shown at the foot of the visual.",
          },
          html: {
            type: "string",
            minLength: 1,
            description: `Only when blocks cannot express the visual: one complete, self-contained HTML document, at most ${INLINE_VISUAL_MAX_HTML_BYTES / 1024} KiB.`,
          },
          website: {
            type: "string",
            enum: ["local", "share"],
            description:
              "Use for standalone self-contained HTML websites only. local creates a local website card. share also explains how to unlock publishing when Artifacts is unavailable. Neither option uploads the page.",
          },
          height: {
            type: "integer",
            minimum: INLINE_VISUAL_MIN_HEIGHT,
            maximum: INLINE_VISUAL_MAX_HEIGHT,
            description: `html only: expected height in CSS pixels at the 728px column. Space is reserved at this height until the page reports its own. Defaults to ${INLINE_VISUAL_DEFAULT_HEIGHT}.`,
          },
        },
        required: ["title"],
        additionalProperties: false,
      },
      annotations: {
        title: "Show a visual",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    handler: (args, context) =>
      Effect.gen(function* () {
        const draft = yield* Effect.try({
          try: () => readInlineVisualDraft(args),
          catch: (cause) => cause,
        });
        const turnId = context.callerTurnId;
        if (turnId === null) {
          return yield* Effect.fail(
            new ToolInputError("Visuals can only be shown during an active turn."),
          );
        }
        const sha256 = createHash("sha256").update(draft.source, "utf8").digest("hex");
        const digest = stableGatewayDigest({
          kind: "inline-visual",
          website: args.website,
          threadId: context.callerThreadId,
          turnId,
          sha256,
          title: draft.title,
          height: draft.height,
        });
        const visualId = `vis_${digest}`;
        const turnKey = `${context.callerThreadId}\u0000${turnId}`;
        const published = turnVisuals(turnKey);
        if (!published.has(visualId) && published.size >= INLINE_VISUALS_PER_TURN_LIMIT) {
          return yield* Effect.fail(
            new ToolInputError(
              `This turn already shows ${INLINE_VISUALS_PER_TURN_LIMIT} visuals. Combine them into one visual instead.`,
            ),
          );
        }

        const stored = yield* Effect.tryPromise({
          try: () =>
            writeInlineVisual({
              attachmentsDir: input.attachmentsDir,
              threadId: context.callerThreadId,
              visualId,
              html: draft.source,
            }),
          catch: (cause) =>
            new ToolInputError(`The visual could not be saved: ${errorText(cause)}`),
        });
        const discardNewFile = Effect.promise(() =>
          stored.existed ? Promise.resolve() : rm(stored.filePath, { force: true }),
        );

        yield* context.assertCallerTurnActive().pipe(Effect.tapError(() => discardNewFile));
        yield* input
          .appendVisualActivity({
            threadId: context.callerThreadId,
            turnId,
            digest,
            payload: {
              visualId,
              format: draft.format,
              ...(draft.format === "website"
                ? { artifactId: digest, shareRequested: args.website === "share" }
                : {}),
              title: draft.title,
              height: draft.height,
              byteLength: draft.byteLength,
              sha256,
            },
          })
          .pipe(
            Effect.tapError(() => discardNewFile),
            Effect.mapError(
              (cause) => new ToolInputError(`The visual could not be shown: ${errorText(cause)}`),
            ),
          );
        published.add(visualId);
        const embed = `\`\`\`${INLINE_VISUAL_EMBED_FENCE}\n${visualId}\n\`\`\``;
        return mcpToolResultJson({
          visualId,
          title: draft.title,
          embed,
          message:
            draft.format === "website"
              ? "A local website card is ready. The original stays local. Use synara_read_website to retrieve it. Only the creator can publish from Share."
              : `Place the visual in your reply by writing this block on its own lines where it belongs:\n${embed}\nState the key finding in words around it; do not describe the visual or say where it is.`,
        });
      }).pipe(
        publicationLock.withPermit,
        Effect.catch((error) => Effect.succeed(mcpToolResultError(errorText(error)))),
      ),
  };

  return [showVisual];
}
