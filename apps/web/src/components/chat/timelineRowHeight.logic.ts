import { fnv1a32 } from "../../lib/diffTheme";
import { getChatTranscriptUserMessageLineHeightPx } from "./chatTypography";
import type { MessagesTimelineRow } from "./MessagesTimeline.logic";
import { USER_MESSAGE_COLLAPSED_MAX_LINES } from "./userMessageCollapse";

export const DEFAULT_TIMELINE_ROW_WIDTH_PX = 736;
const MAX_TEXT_SAMPLE_CHARS = 4096;

export interface TimelineRowHeightLayout {
  readonly rowWidthPx: number;
  readonly chatFontSizePx: number;
  readonly fontKey?: string;
}

const GLYPH_WIDTH_EM = 0.5;
const PROSE_LINE_HEIGHT_EM = 1.7;
const PARAGRAPH_GAP_EM = 1.4;
const CODE_LINE_HEIGHT_EM = 1.55;
const CODE_BLOCK_CHROME_PX = 72;
const MERMAID_BLOCK_BASE_PX = 240;
const MERMAID_LINE_HEIGHT_PX = 18;
const MERMAID_BLOCK_MAX_PX = 440;
const TABLE_CHROME_PX = 24;
const TABLE_ROW_HEIGHT_EM = 2.85;
const SYNARA_UI_CARD_CHROME_PX = 92;
const SYNARA_UI_DEFAULT_HEIGHT_PX = 240;
const INLINE_VISUAL_DEFAULT_HEIGHT_PX = 240;
const INLINE_VISUAL_CHROME_PX = 16;
const USER_BUBBLE_WIDTH_RATIO = 0.75;
const USER_CHROME_PX = 64;
const USER_SHOW_MORE_EM = 1.625;
const USER_SHOW_MORE_MARGIN_PX = 4;
const ASSISTANT_CHROME_PX = 50;
const TURN_HEADER_PX = 30;
const CHANGED_FILES_CARD_PX = 50;
const CHANGED_FILE_ROW_PX = 42;
const MAX_ESTIMATED_CHANGED_FILE_ROWS = 8;
const ATTACHMENT_STRIP_PX = 140;
const WORK_ROW_PX = 38;
const WORK_ENTRY_PX = 38;
const MAX_ESTIMATED_WORK_ENTRIES = 4;
const MESSAGE_SEGMENT_CHROME_PX = 22;
const PROPOSED_PLAN_CHROME_PX = 96;
const USER_INPUT_ROW_PX = 72;
const USER_INPUT_EXCHANGE_PX = 56;
const WORKING_ROW_PX = 40;
const WORKTREE_SETUP_ROW_PX = 48;
const WORKTREE_SETUP_STEP_PX = 32;
const MIN_ROW_HEIGHT_PX = 24;

function isMarkdownTableRow(sample: string, lineStart: number, lineEnd: number): boolean {
  if (lineEnd - lineStart < 3) return false;
  if (sample.charCodeAt(lineStart) !== 124 || sample.charCodeAt(lineEnd - 1) !== 124) return false;
  return sample.indexOf("|", lineStart + 1) < lineEnd - 1;
}

function isMarkdownTableDivider(sample: string, lineStart: number, lineEnd: number): boolean {
  let hasDash = false;
  for (let i = lineStart; i < lineEnd; i += 1) {
    const code = sample.charCodeAt(i);
    if (code === 45) {
      hasDash = true;
    } else if (code !== 124 && code !== 58 && code !== 32 && code !== 9) {
      return false;
    }
  }
  return hasDash;
}

function countPartialEntries(
  slice: string,
  pattern: RegExp,
  fallback: number,
  max: number,
): number {
  const count = slice.match(pattern)?.length ?? 0;
  return Math.min(max, Math.max(fallback, count));
}

function sliceBetweenKeys(source: string, startKey: string, endKey?: string): string {
  const start = source.indexOf(startKey);
  if (start === -1) return "";
  if (endKey === undefined) return source.slice(start);
  const end = source.indexOf(endKey, start);
  return end > start ? source.slice(start, end) : source.slice(start);
}

function estimateDiagramPartialHeight(blockText: string): number {
  if (!/"type"\s*:\s*"diagram"/.test(blockText)) return 0;
  const nodesSlice = sliceBetweenKeys(blockText, '"nodes"', '"edges"') || blockText;
  const nodeCount = countPartialEntries(nodesSlice, /"id"\s*:/g, 1, 20);
  return /"direction"\s*:\s*"TD"/.test(blockText) ? Math.min(540, 140 + nodeCount * 58) : 210;
}

function estimateTablePartialHeight(blockText: string): number {
  if (!/"type"\s*:\s*"table"/.test(blockText)) return 0;
  const rowsSlice = sliceBetweenKeys(blockText, '"rows"');
  const arrayRows = rowsSlice.match(/\[\s*(?:"|-?\d|true|false|null)/g)?.length ?? 0;
  const objectRows = rowsSlice.match(/\{\s*"/g)?.length ?? 0;
  return 88 + Math.min(12, Math.max(1, arrayRows || objectRows || 1)) * 38;
}

function estimateCalculatorPartialHeight(blockText: string): number {
  if (!/"type"\s*:\s*"calculator"/.test(blockText)) return 0;
  const inputsSlice = sliceBetweenKeys(blockText, '"inputs"', '"outputs"');
  const outputsSlice = sliceBetweenKeys(blockText, '"outputs"');
  const inputCount = countPartialEntries(inputsSlice, /"id"\s*:/g, 1, 8);
  const outputCount = outputsSlice ? countPartialEntries(outputsSlice, /"formula"\s*:/g, 1, 8) : 0;
  return 48 + Math.max(inputCount * 52, outputCount * 42);
}

function estimateCollectionPartialHeight(blockText: string): number {
  let total = 0;
  if (/"type"\s*:\s*"bar-chart"/.test(blockText)) {
    const itemsSlice = sliceBetweenKeys(blockText, '"items"') || blockText;
    total += 64 + countPartialEntries(itemsSlice, /"value"\s*:/g, 1, 12) * 34;
  }
  if (/"type"\s*:\s*"list"/.test(blockText)) {
    const itemsSlice = sliceBetweenKeys(blockText, '"items"') || blockText;
    total += 44 + countPartialEntries(itemsSlice, /"(?:title|label|text)"\s*:/g, 1, 12) * 38;
  }
  return total;
}

function estimateStaticSynaraUiHeight(blockText: string): number {
  let total = 0;
  if (/"type"\s*:\s*"(line-chart|compare|tabs|diff)"/.test(blockText)) total += 260;
  if (/"type"\s*:\s*"stats"/.test(blockText)) total += 110;
  if (/"type"\s*:\s*"controls"/.test(blockText)) total += 86;
  if (/"type"\s*:\s*"choices"/.test(blockText)) total += 150;
  if (/"type"\s*:\s*"callout"/.test(blockText)) total += 96;
  return total;
}

function estimateSynaraUiBlockHeight(blockText: string): number {
  const contentHeight =
    estimateDiagramPartialHeight(blockText) +
    estimateTablePartialHeight(blockText) +
    estimateCalculatorPartialHeight(blockText) +
    estimateCollectionPartialHeight(blockText) +
    estimateStaticSynaraUiHeight(blockText);
  if (contentHeight === 0) {
    return SYNARA_UI_CARD_CHROME_PX + SYNARA_UI_DEFAULT_HEIGHT_PX;
  }
  const isDiagramOnly =
    /"type"\s*:\s*"diagram"/.test(blockText) &&
    !/"type"\s*:\s*"(table|bar-chart|line-chart|compare|calculator|tabs|stats|list|choices|callout)"/.test(
      blockText,
    );
  return (isDiagramOnly ? 44 : SYNARA_UI_CARD_CHROME_PX) + contentHeight;
}

interface TextHeightScanState {
  proseLines: number;
  blankLines: number;
  codeLines: number;
  codeBlocks: number;
  tableRows: number;
  tableBlocks: number;
  synaraUiHeight: number;
  mermaidHeight: number;
  inCode: boolean;
  inSynaraUi: boolean;
  inMermaid: boolean;
  mermaidLines: number;
  synaraUiStart: number;
  inTable: boolean;
}

function estimateMermaidFenceHeight(mermaidLines: number): number {
  return (
    CODE_BLOCK_CHROME_PX +
    Math.min(MERMAID_BLOCK_MAX_PX, MERMAID_BLOCK_BASE_PX + mermaidLines * MERMAID_LINE_HEIGHT_PX)
  );
}

function handleTextFenceLine(
  state: TextHeightScanState,
  sample: string,
  lineStart: number,
  lineEnd: number,
  newline: number,
): void {
  state.inTable = false;
  if (!state.inCode) {
    const fenceInfo = sample
      .slice(lineStart + 3, lineEnd)
      .trim()
      .toLowerCase();
    state.inCode = true;
    if (fenceInfo === "synara-ui") {
      state.inSynaraUi = true;
      state.synaraUiStart = newline === -1 ? sample.length : newline + 1;
    } else if (fenceInfo === "mermaid") {
      state.inMermaid = true;
      state.mermaidLines = 0;
    } else {
      state.codeBlocks += 1;
    }
    return;
  }
  if (state.inSynaraUi) {
    state.synaraUiHeight += estimateSynaraUiBlockHeight(
      sample.slice(state.synaraUiStart, lineStart),
    );
    state.inSynaraUi = false;
  } else if (state.inMermaid) {
    state.mermaidHeight += estimateMermaidFenceHeight(state.mermaidLines);
    state.inMermaid = false;
  }
  state.inCode = false;
}

function handleTextContentLine(
  state: TextHeightScanState,
  sample: string,
  lineStart: number,
  lineEnd: number,
  newline: number,
  charsPerLine: number,
): void {
  if (state.inSynaraUi) {
    if (newline === -1)
      state.synaraUiHeight += estimateSynaraUiBlockHeight(sample.slice(state.synaraUiStart));
    return;
  }
  if (state.inMermaid) {
    state.mermaidLines += 1;
    if (newline === -1) state.mermaidHeight += estimateMermaidFenceHeight(state.mermaidLines);
    return;
  }
  if (state.inCode) {
    state.codeLines += 1;
    return;
  }
  if (lineEnd === lineStart) {
    state.inTable = false;
    state.blankLines += 1;
    return;
  }
  if (isMarkdownTableRow(sample, lineStart, lineEnd)) {
    if (!state.inTable) {
      state.tableBlocks += 1;
      state.inTable = true;
    }
    if (!isMarkdownTableDivider(sample, lineStart, lineEnd)) state.tableRows += 1;
    return;
  }
  state.inTable = false;
  state.proseLines += Math.ceil((lineEnd - lineStart) / charsPerLine);
}

function estimateTextHeight(text: string, widthPx: number, fontSizePx: number): number {
  const sample = text.length > MAX_TEXT_SAMPLE_CHARS ? text.slice(0, MAX_TEXT_SAMPLE_CHARS) : text;
  const charsPerLine = Math.max(8, Math.floor(widthPx / (fontSizePx * GLYPH_WIDTH_EM)));
  const state: TextHeightScanState = {
    proseLines: 0,
    blankLines: 0,
    codeLines: 0,
    codeBlocks: 0,
    tableRows: 0,
    tableBlocks: 0,
    synaraUiHeight: 0,
    mermaidHeight: 0,
    inCode: false,
    inSynaraUi: false,
    inMermaid: false,
    mermaidLines: 0,
    synaraUiStart: 0,
    inTable: false,
  };
  let start = 0;
  while (start <= sample.length) {
    const newline = sample.indexOf("\n", start);
    const end = newline === -1 ? sample.length : newline;
    let lineStart = start;
    let lineEnd = end;
    while (lineStart < lineEnd && sample.charCodeAt(lineStart) <= 32) lineStart += 1;
    while (lineEnd > lineStart && sample.charCodeAt(lineEnd - 1) <= 32) lineEnd -= 1;
    if (sample.startsWith("```", lineStart)) {
      handleTextFenceLine(state, sample, lineStart, lineEnd, newline);
    } else {
      handleTextContentLine(state, sample, lineStart, lineEnd, newline, charsPerLine);
    }
    if (newline === -1) break;
    start = newline + 1;
  }
  const sampledHeight =
    state.proseLines * fontSizePx * PROSE_LINE_HEIGHT_EM +
    state.blankLines * fontSizePx * PARAGRAPH_GAP_EM +
    state.codeLines * fontSizePx * CODE_LINE_HEIGHT_EM +
    state.codeBlocks * CODE_BLOCK_CHROME_PX +
    state.tableRows * fontSizePx * TABLE_ROW_HEIGHT_EM +
    state.tableBlocks * TABLE_CHROME_PX +
    state.synaraUiHeight +
    state.mermaidHeight;
  return sampledHeight * (sample.length > 0 ? text.length / sample.length : 1);
}

function estimateWorkEntriesHeight(entryCount: number): number {
  return entryCount > 0
    ? WORK_ROW_PX + WORK_ENTRY_PX * Math.min(entryCount - 1, MAX_ESTIMATED_WORK_ENTRIES)
    : 0;
}

function estimateMessageRowHeight(
  row: Extract<MessagesTimelineRow, { kind: "message" }>,
  rowWidthPx: number,
  chatFontSizePx: number,
): number {
  const { message } = row;
  if (message.role === "user") {
    const clampPx =
      USER_MESSAGE_COLLAPSED_MAX_LINES * getChatTranscriptUserMessageLineHeightPx(chatFontSizePx);
    const textPx = estimateTextHeight(
      message.text,
      rowWidthPx * USER_BUBBLE_WIDTH_RATIO,
      chatFontSizePx,
    );
    return (
      USER_CHROME_PX +
      (textPx > clampPx
        ? clampPx + USER_SHOW_MORE_MARGIN_PX + chatFontSizePx * USER_SHOW_MORE_EM
        : textPx) +
      ((message.attachments?.length ?? 0) > 0 ? ATTACHMENT_STRIP_PX : 0)
    );
  }
  const changedFiles = row.assistantTurnDiffSummary?.files.length ?? 0;
  return (
    ASSISTANT_CHROME_PX +
    estimateTextHeight(message.text, rowWidthPx, chatFontSizePx) +
    (row.turnHeader ? TURN_HEADER_PX : 0) +
    (changedFiles > 0
      ? CHANGED_FILES_CARD_PX +
        CHANGED_FILE_ROW_PX * Math.min(changedFiles, MAX_ESTIMATED_CHANGED_FILE_ROWS)
      : 0) +
    estimateWorkEntriesHeight(row.leadingWorkEntries?.length ?? 0) +
    estimateWorkEntriesHeight(row.inlineWorkEntries?.length ?? 0)
  );
}

export function estimateTimelineRowHeight(
  row: MessagesTimelineRow,
  layout: TimelineRowHeightLayout,
): number {
  const { rowWidthPx, chatFontSizePx } = layout;
  let height: number;
  switch (row.kind) {
    case "message":
      height = estimateMessageRowHeight(row, rowWidthPx, chatFontSizePx);
      break;
    case "message-segment":
      height =
        MESSAGE_SEGMENT_CHROME_PX +
        estimateTextHeight(
          row.message.textSegments?.[row.segmentIndex]?.text ?? row.message.text,
          rowWidthPx,
          chatFontSizePx,
        );
      break;
    case "work":
      height = estimateWorkEntriesHeight(Math.max(1, row.groupedEntries.length));
      break;
    case "proposed-plan":
      height =
        PROPOSED_PLAN_CHROME_PX +
        estimateTextHeight(row.proposedPlan.planMarkdown, rowWidthPx, chatFontSizePx);
      break;
    case "user-input":
      height = USER_INPUT_ROW_PX + USER_INPUT_EXCHANGE_PX * row.entry.userInputExchange.length;
      break;
    case "working":
    case "working-header":
      height = WORKING_ROW_PX;
      break;
    case "worktree-setup":
      height = WORKTREE_SETUP_ROW_PX + WORKTREE_SETUP_STEP_PX * row.steps.length;
      break;
    case "inline-visual":
      height =
        (row.visual.height > 0 ? row.visual.height : INLINE_VISUAL_DEFAULT_HEIGHT_PX) +
        INLINE_VISUAL_CHROME_PX;
      break;
    default:
      height = 90;
  }
  return Math.max(MIN_ROW_HEIGHT_PX, Math.round(height));
}

const MAX_REMEMBERED_ROW_HEIGHTS = 20_000;

interface RememberedRowHeightEntry {
  readonly height: number;
  readonly contentKey: string;
}

const rememberedRowHeights = new Map<string, RememberedRowHeightEntry>();
const textHashByObject = new WeakMap<object, string>();

export interface TimelineRowHeightCacheOptions {
  readonly namespace?: string | undefined;
  readonly canRememberRow?: (row: MessagesTimelineRow) => boolean;
}

function stableTextDigest(owner: object, text: string): string {
  const cached = textHashByObject.get(owner);
  if (cached !== undefined) return cached;
  const digest = `${text.length}:${fnv1a32(text).toString(36)}`;
  textHashByObject.set(owner, digest);
  return digest;
}

function messageRowContentKey(
  row: Extract<MessagesTimelineRow, { kind: "message" }>,
): string | null {
  if (row.message.streaming || row.assistantCopyStreaming || row.assistantTurnInProgress) {
    return null;
  }
  const diffSummary = row.assistantTurnDiffSummary;
  const diffKey = diffSummary ? `${diffSummary.turnId}:${diffSummary.files.length}` : "";
  return [
    "m",
    row.message.role,
    stableTextDigest(row.message, row.message.text),
    row.message.updatedAt ?? "",
    row.message.attachments?.length ?? 0,
    row.showAssistantCopyButton ? 1 : 0,
    row.turnHeader ? 1 : 0,
    row.turnEndMarker ? 1 : 0,
    diffKey,
    row.leadingWorkEntries?.length ?? 0,
    row.inlineWorkEntries?.length ?? 0,
    row.collapsedTurnItems?.length ?? 0,
    row.connectorProposalIds?.length ?? 0,
  ].join("|");
}

function workRowContentKey(row: Extract<MessagesTimelineRow, { kind: "work" }>): string | null {
  if (row.groupedEntries.length === 0) {
    return null;
  }
  let signature = `w|${row.groupedEntries.length}`;
  for (const entry of row.groupedEntries) {
    if (entry.toolStatus === "running") {
      return null;
    }
    signature += `|${entry.id}:${entry.toolStatus ?? ""}:${entry.label.length}:${entry.detail?.length ?? 0}:${entry.preview?.length ?? 0}`;
  }
  return signature;
}

function resolveCacheableRowContentKey(row: MessagesTimelineRow): string | null {
  switch (row.kind) {
    case "message":
      return messageRowContentKey(row);
    case "message-segment": {
      if (row.message.streaming) {
        return null;
      }
      const segmentText = row.message.textSegments?.[row.segmentIndex]?.text ?? row.message.text;
      return `ms|${row.segmentIndex}|${segmentText.length}:${fnv1a32(segmentText).toString(36)}`;
    }
    case "work":
      return workRowContentKey(row);
    case "proposed-plan":
      return `pp|${stableTextDigest(row.proposedPlan, row.proposedPlan.planMarkdown)}|${row.proposedPlan.updatedAt ?? ""}|${row.proposedPlan.implementedAt ?? ""}`;
    case "user-input":
      return `ui|${row.entry.id}|${row.entry.userInputExchange.length}`;
    case "inline-visual":
      return `iv|${row.visual.visualId}|${row.visual.format}|${row.visual.height}`;
    default:
      return null;
  }
}

function rowHeightCacheKey(
  namespace: string,
  rowId: string,
  layout: TimelineRowHeightLayout,
): string {
  return `${namespace.length}:${namespace}:${Math.round(layout.rowWidthPx)}:${layout.chatFontSizePx}:${layout.fontKey ?? ""}:${rowId}`;
}

export function rememberTimelineRowHeight(
  rowId: string,
  layout: TimelineRowHeightLayout,
  heightPx: number,
  options: { namespace?: string | undefined; row: MessagesTimelineRow; allowed?: boolean },
): void {
  if (!(heightPx > 0) || !options.namespace || options.allowed === false) return;
  const contentKey = resolveCacheableRowContentKey(options.row);
  if (contentKey === null) return;
  const key = rowHeightCacheKey(options.namespace, rowId, layout);
  rememberedRowHeights.delete(key);
  rememberedRowHeights.set(key, {
    height: heightPx,
    contentKey,
  });
  if (rememberedRowHeights.size > MAX_REMEMBERED_ROW_HEIGHTS) {
    const oldest = rememberedRowHeights.keys().next().value;
    if (oldest !== undefined) rememberedRowHeights.delete(oldest);
  }
}

export type TimelineRowHeightEstimateCache = WeakMap<
  MessagesTimelineRow,
  { layoutKey: string; height: number }
>;

export function estimateCachedTimelineRowHeight(
  estimates: TimelineRowHeightEstimateCache,
  row: MessagesTimelineRow,
  layout: TimelineRowHeightLayout,
  options: TimelineRowHeightCacheOptions = {},
): number {
  if (options.namespace && (options.canRememberRow?.(row) ?? true)) {
    const contentKey = resolveCacheableRowContentKey(row);
    if (contentKey !== null) {
      const key = rowHeightCacheKey(options.namespace, row.id, layout);
      const remembered = rememberedRowHeights.get(key);
      if (remembered && remembered.contentKey === contentKey) {
        rememberedRowHeights.delete(key);
        rememberedRowHeights.set(key, remembered);
        return remembered.height;
      }
    }
  }
  const layoutKey = `${Math.round(layout.rowWidthPx)}:${layout.chatFontSizePx}:${layout.fontKey ?? ""}`;
  const cached = estimates.get(row);
  if (cached?.layoutKey === layoutKey) return cached.height;
  const height = estimateTimelineRowHeight(row, layout);
  estimates.set(row, { layoutKey, height });
  return height;
}

export function createTimelineRowHeightEstimator(
  getLayout: () => TimelineRowHeightLayout,
  options: TimelineRowHeightCacheOptions = {},
): (row: MessagesTimelineRow) => number {
  const estimates: TimelineRowHeightEstimateCache = new WeakMap();
  return (row) => estimateCachedTimelineRowHeight(estimates, row, getLayout(), options);
}
