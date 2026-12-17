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

function estimateSynaraUiBlockHeight(blockText: string): number {
  let contentHeight = 0;
  if (/"type"\s*:\s*"diagram"/.test(blockText)) {
    const nodeCount = blockText.match(/"id"\s*:/g)?.length ?? 3;
    const isTd = /"direction"\s*:\s*"TD"/.test(blockText);
    contentHeight += isTd ? Math.min(540, 140 + nodeCount * 58) : 210;
  }
  if (/"type"\s*:\s*"table"/.test(blockText)) {
    const rowsIndex = blockText.indexOf('"rows"');
    const rowsSlice = rowsIndex === -1 ? "" : blockText.slice(rowsIndex);
    const rowCount = Math.min(12, Math.max(2, (rowsSlice.match(/\],/g)?.length ?? 2) + 1));
    contentHeight += 88 + rowCount * 38;
  }
  if (/"type"\s*:\s*"(bar-chart|line-chart|compare|calculator|tabs)"/.test(blockText)) {
    contentHeight += 260;
  }
  if (/"type"\s*:\s*"stats"/.test(blockText)) {
    contentHeight += 110;
  }
  if (/"type"\s*:\s*"(list|choices)"/.test(blockText)) {
    contentHeight += 150;
  }
  if (/"type"\s*:\s*"callout"/.test(blockText)) {
    contentHeight += 96;
  }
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

function estimateTextHeight(text: string, widthPx: number, fontSizePx: number): number {
  const sample = text.length > MAX_TEXT_SAMPLE_CHARS ? text.slice(0, MAX_TEXT_SAMPLE_CHARS) : text;
  const charsPerLine = Math.max(8, Math.floor(widthPx / (fontSizePx * GLYPH_WIDTH_EM)));
  let proseLines = 0;
  let blankLines = 0;
  let codeLines = 0;
  let codeBlocks = 0;
  let tableRows = 0;
  let tableBlocks = 0;
  let synaraUiHeight = 0;
  let mermaidHeight = 0;
  let inCode = false;
  let inSynaraUi = false;
  let inMermaid = false;
  let mermaidLines = 0;
  let synaraUiStart = 0;
  let inTable = false;
  let start = 0;
  while (start <= sample.length) {
    const newline = sample.indexOf("\n", start);
    const end = newline === -1 ? sample.length : newline;
    let lineStart = start;
    let lineEnd = end;
    while (lineStart < lineEnd && sample.charCodeAt(lineStart) <= 32) lineStart += 1;
    while (lineEnd > lineStart && sample.charCodeAt(lineEnd - 1) <= 32) lineEnd -= 1;
    if (sample.startsWith("```", lineStart)) {
      inTable = false;
      if (!inCode) {
        const fenceInfo = sample
          .slice(lineStart + 3, lineEnd)
          .trim()
          .toLowerCase();
        inCode = true;
        if (fenceInfo === "synara-ui") {
          inSynaraUi = true;
          synaraUiStart = newline === -1 ? sample.length : newline + 1;
        } else if (fenceInfo === "mermaid") {
          inMermaid = true;
          mermaidLines = 0;
        } else {
          codeBlocks += 1;
        }
      } else {
        if (inSynaraUi) {
          synaraUiHeight += estimateSynaraUiBlockHeight(sample.slice(synaraUiStart, lineStart));
          inSynaraUi = false;
        } else if (inMermaid) {
          mermaidHeight +=
            CODE_BLOCK_CHROME_PX +
            Math.min(
              MERMAID_BLOCK_MAX_PX,
              MERMAID_BLOCK_BASE_PX + mermaidLines * MERMAID_LINE_HEIGHT_PX,
            );
          inMermaid = false;
        }
        inCode = false;
      }
    } else if (inSynaraUi) {
      if (newline === -1) {
        synaraUiHeight += estimateSynaraUiBlockHeight(sample.slice(synaraUiStart));
      }
    } else if (inMermaid) {
      mermaidLines += 1;
      if (newline === -1) {
        mermaidHeight +=
          CODE_BLOCK_CHROME_PX +
          Math.min(
            MERMAID_BLOCK_MAX_PX,
            MERMAID_BLOCK_BASE_PX + mermaidLines * MERMAID_LINE_HEIGHT_PX,
          );
      }
    } else if (inCode) {
      codeLines += 1;
    } else if (lineEnd === lineStart) {
      inTable = false;
      blankLines += 1;
    } else if (isMarkdownTableRow(sample, lineStart, lineEnd)) {
      if (!inTable) {
        tableBlocks += 1;
        inTable = true;
      }
      if (!isMarkdownTableDivider(sample, lineStart, lineEnd)) {
        tableRows += 1;
      }
    } else {
      inTable = false;
      proseLines += Math.ceil((lineEnd - lineStart) / charsPerLine);
    }
    if (newline === -1) break;
    start = newline + 1;
  }
  const sampledHeight =
    proseLines * fontSizePx * PROSE_LINE_HEIGHT_EM +
    blankLines * fontSizePx * PARAGRAPH_GAP_EM +
    codeLines * fontSizePx * CODE_LINE_HEIGHT_EM +
    codeBlocks * CODE_BLOCK_CHROME_PX +
    tableRows * fontSizePx * TABLE_ROW_HEIGHT_EM +
    tableBlocks * TABLE_CHROME_PX +
    synaraUiHeight +
    mermaidHeight;
  return sampledHeight * (sample.length > 0 ? text.length / sample.length : 1);
}

function estimateWorkEntriesHeight(entryCount: number): number {
  return entryCount > 0
    ? WORK_ROW_PX + WORK_ENTRY_PX * Math.min(entryCount - 1, MAX_ESTIMATED_WORK_ENTRIES)
    : 0;
}

export function estimateTimelineRowHeight(
  row: MessagesTimelineRow,
  layout: TimelineRowHeightLayout,
): number {
  const { rowWidthPx, chatFontSizePx } = layout;
  let height: number;
  switch (row.kind) {
    case "message": {
      const { message } = row;
      if (message.role === "user") {
        const clampPx =
          USER_MESSAGE_COLLAPSED_MAX_LINES *
          getChatTranscriptUserMessageLineHeightPx(chatFontSizePx);
        const textPx = estimateTextHeight(
          message.text,
          rowWidthPx * USER_BUBBLE_WIDTH_RATIO,
          chatFontSizePx,
        );
        height =
          USER_CHROME_PX +
          (textPx > clampPx
            ? clampPx + USER_SHOW_MORE_MARGIN_PX + chatFontSizePx * USER_SHOW_MORE_EM
            : textPx) +
          ((message.attachments?.length ?? 0) > 0 ? ATTACHMENT_STRIP_PX : 0);
        break;
      }
      const changedFiles = row.assistantTurnDiffSummary?.files.length ?? 0;
      height =
        ASSISTANT_CHROME_PX +
        estimateTextHeight(message.text, rowWidthPx, chatFontSizePx) +
        (row.turnHeader ? TURN_HEADER_PX : 0) +
        (changedFiles > 0
          ? CHANGED_FILES_CARD_PX +
            CHANGED_FILE_ROW_PX * Math.min(changedFiles, MAX_ESTIMATED_CHANGED_FILE_ROWS)
          : 0) +
        estimateWorkEntriesHeight(row.leadingWorkEntries?.length ?? 0) +
        estimateWorkEntriesHeight(row.inlineWorkEntries?.length ?? 0);
      break;
    }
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
