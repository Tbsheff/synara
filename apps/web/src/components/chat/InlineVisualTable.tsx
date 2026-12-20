import type { InlineVisualBlock, InlineVisualTone, ThreadId } from "@synara/contracts";
import { motion, useReducedMotion } from "motion/react";
import type { ReactNode } from "react";

import { useTranslation } from "~/i18n";
import { ArrowUpIcon, ChatBubbleIcon } from "~/lib/icons";
import { cn } from "~/lib/utils";
import { StatusChip } from "../ui/status-chip";
import { motionTokens } from "./arc/motion-tokens";
import {
  formatVisualNumber,
  sortTableRows,
  useInlineVisualState,
  type TableCell,
  type TableSort,
} from "./inlineVisualBlocks.logic";
import {
  resolveReactiveTableRows,
  type InlineVisualReactiveScope,
} from "./inlineVisualReactive.logic";
import { InlineVisualScrollArea, InlineVisualSurface } from "./InlineVisualSurface";

type TableBlock = Extract<InlineVisualBlock, { type: "table" }>;
type TableColumn = TableBlock["columns"][number];
type ColumnFormat = TableColumn["format"];

const FOLDED_ROWS = 10;
const NARROW_ROW_CHARACTERS = 40;

const AUTO_STATUS_TONES: Readonly<Record<string, InlineVisualTone>> = {
  done: "success",
  merged: "success",
  pass: "success",
  passed: "success",
  complete: "success",
  completed: "success",
  ready: "success",
  healthy: "success",
  ok: "success",
  clean: "success",
  working: "accent",
  "still working": "accent",
  running: "accent",
  active: "accent",
  "in progress": "accent",
  "in review": "accent",
  open: "accent",
  pending: "warning",
  queued: "warning",
  waiting: "warning",
  paused: "warning",
  stale: "warning",
  warn: "warning",
  warning: "warning",
  failed: "danger",
  fail: "danger",
  error: "danger",
  blocked: "danger",
  broken: "danger",
  stuck: "danger",
};

const STATUS_COLUMN_HEADER = /\b(status|state|result|health|verdict|ci|check)\b/i;
const INLINE_TOKEN_PATTERN =
  /(\[[^\]]+\]\((?:thread:\/\/|synara:\/\/threads?\/)[^)\s]+\)|`[^`]+`|\b(?:[0-9a-f]{7,40}|[a-z0-9._-]+\/[a-z0-9._/-]+)\b|#[0-9]{2,6}\b)/g;
const THREAD_MD_LINK = /^\[([^\]]+)\]\((?:thread:\/\/|synara:\/\/threads?\/)([^)\s]+)\)$/;
const COMMIT_HASH = /^[0-9a-f]{7,40}$/;
const BRANCH_NAME = /^[a-z0-9._-]+\/[a-z0-9._/-]+$/;

function widestRowLength(block: TableBlock): number {
  return block.columns.reduce(
    (sum, column, index) =>
      sum +
      Math.max(column.label.length, ...block.rows.map((row) => String(row[index] ?? "").length)),
    0,
  );
}

function isShortNowrapColumn(
  column: TableColumn,
  rows: ReadonlyArray<ReadonlyArray<TableCell>>,
  columnIndex: number,
  isNumeric: boolean,
): boolean {
  if (isNumeric || column.tones !== undefined) return true;
  if (STATUS_COLUMN_HEADER.test(column.label)) return true;
  let maxLen = column.label.length;
  for (const row of rows) {
    const cell = row[columnIndex];
    if (typeof cell === "string") {
      if (cell.length > maxLen) maxLen = cell.length;
    }
  }
  return maxLen <= 16;
}

function SortGlyph({
  active,
  descending,
  reduced,
}: {
  readonly active: boolean;
  readonly descending: boolean;
  readonly reduced: boolean;
}) {
  return (
    <motion.span
      aria-hidden="true"
      className={cn(
        "inline-flex size-3.5 shrink-0 items-center justify-center transition-opacity duration-150",
        active
          ? "text-foreground opacity-100"
          : "text-muted-foreground/60 opacity-0 group-hover/sort:opacity-70",
      )}
      animate={{ rotate: descending ? 180 : 0 }}
      transition={reduced ? { duration: 0 } : motionTokens.spring.snappy}
    >
      <ArrowUpIcon className="size-3" strokeWidth={1.85} />
    </motion.span>
  );
}

export function InlineVisualTable({
  block,
  stateKey,
  edgeToEdge: edgeToEdgeProp,
  isStreaming: isStreamingProp,
  reactiveState,
  onOpenThread,
}: {
  readonly block: TableBlock;
  readonly stateKey: string;
  readonly edgeToEdge?: boolean;
  readonly isStreaming?: boolean;
  readonly reactiveState?: InlineVisualReactiveScope | undefined;
  readonly onOpenThread?: ((threadId: ThreadId) => void) | undefined;
}) {
  const edgeToEdge = edgeToEdgeProp ?? false;
  const isStreaming = isStreamingProp ?? false;
  const { t, formatLocale } = useTranslation();
  const reduced = useReducedMotion() ?? false;

  const [sort, setSort] = useInlineVisualState<TableSort>(`${stateKey}:sort`, null);
  const [expanded, setExpanded] = useInlineVisualState(`${stateKey}:expanded`, false);
  const reactive = resolveReactiveTableRows(block, reactiveState ?? {});
  const rows = sortTableRows(
    reactive.rows.map((entry) => entry.cells),
    sort,
    formatLocale,
  ).map((sorted) => reactive.rows[sorted.index]!);
  const foldable = rows.length > FOLDED_ROWS + 2;
  const shown = foldable && !expanded ? rows.slice(0, FOLDED_ROWS) : rows;
  const numeric = block.columns.map(
    (column, index) =>
      column.format === "number" ||
      column.format === "percent" ||
      (column.format === undefined &&
        block.rows.every((row) => row[index] === null || typeof row[index] === "number")),
  );
  const nowrapColumn = block.columns.map((column, index) =>
    isShortNowrapColumn(column, block.rows, index, numeric[index]!),
  );
  const statusColumn = block.columns.map(
    (column) => column.tones !== undefined || STATUS_COLUMN_HEADER.test(column.label),
  );

  const toggleSort = (column: number) =>
    setSort((previous) =>
      previous?.column !== column
        ? { column, direction: numeric[column] ? "desc" : "asc" }
        : previous.direction === (numeric[column] ? "desc" : "asc")
          ? { column, direction: numeric[column] ? "asc" : "desc" }
          : null,
    );

  const stacks = block.columns.length >= 3 && widestRowLength(block) > NARROW_ROW_CHARACTERS;
  const stacked = (className: string) => (stacks ? className : undefined);
  const textMinWidth = block.columns.length >= 4 ? "min-w-28" : undefined;
  const lastColumnIndex = block.columns.length - 1;
  const hasReactiveHighlight = block.highlightRowExpr !== undefined;
  const edgeStartPad = hasReactiveHighlight ? "ps-2.5" : edgeToEdge ? "ps-0" : "ps-0";
  const edgeEndPad = edgeToEdge ? "pe-0" : "pe-0";

  const tableContent = (
    <>
      <InlineVisualScrollArea>
        <table
          role="table"
          className={cn(
            "w-full border-collapse text-chat-sm tabular-nums",
            stacked("@max-lg/visual:block"),
          )}
        >
          <thead role="rowgroup" className={stacked("@max-lg/visual:block")}>
            <tr
              role="row"
              className={stacked(
                "@max-lg/visual:flex @max-lg/visual:flex-wrap @max-lg/visual:gap-x-4 @max-lg/visual:gap-y-1 @max-lg/visual:border-b @max-lg/visual:border-(--rule) @max-lg/visual:pb-2",
              )}
            >
              {block.columns.map((column, index) => {
                const active = sort?.column === index ? sort.direction : null;
                return (
                  <th
                    key={`${column.label}:${index}`}
                    role="columnheader"
                    scope="col"
                    aria-sort={
                      active === "asc" ? "ascending" : active === "desc" ? "descending" : undefined
                    }
                    className={cn(
                      "border-b border-[var(--rule)] p-0 pb-2 align-bottom text-ui-xs font-medium text-muted-foreground",
                      numeric[index]
                        ? "text-right whitespace-nowrap"
                        : nowrapColumn[index]
                          ? "text-left whitespace-nowrap"
                          : cn("text-left", textMinWidth),
                      index === 0 ? edgeStartPad : "ps-5",
                      numeric[index] && index < lastColumnIndex && !numeric[index + 1] && "pe-4",
                      index === lastColumnIndex && edgeEndPad,
                      stacked("@max-lg/visual:min-w-0 @max-lg/visual:border-0 @max-lg/visual:p-0"),
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => toggleSort(index)}
                      className={cn(
                        "group/sort inline-visual-press inline-visual-hit-target-y inline-flex cursor-pointer items-center gap-1 rounded-sm px-0 text-balance hover:text-foreground focus-visible:outline-2 focus-visible:outline-[var(--ring)]",
                        numeric[index] ? "flex-row-reverse text-right" : "text-left",
                        active && "text-foreground",
                      )}
                    >
                      <span>{column.label}</span>
                      <SortGlyph
                        active={active !== null}
                        descending={active === "desc"}
                        reduced={reduced}
                      />
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody role="rowgroup" className={stacked("@max-lg/visual:block")}>
            {shown.length === 0 ? (
              <tr role="row">
                <td
                  role="cell"
                  colSpan={block.columns.length}
                  className="py-4 text-center text-ui-xs text-muted-foreground"
                >
                  No matching rows
                </td>
              </tr>
            ) : (
              shown.map((row) => {
                const isHighlighted = reactive.highlightedIndexes.has(row.index);
                return (
                  <tr
                    key={row.index}
                    role="row"
                    data-highlighted={isHighlighted ? "true" : undefined}
                    className={cn(
                      "transition-colors duration-100 motion-reduce:transition-none",
                      isHighlighted
                        ? "bg-[color:color-mix(in_srgb,var(--chart-accent)_7%,transparent)] font-medium shadow-[inset_2px_0_0_var(--chart-accent)]"
                        : "hover:bg-[var(--visual-surface-hover)]",
                      stacked(
                        "@max-lg/visual:flex @max-lg/visual:flex-col @max-lg/visual:gap-1 @max-lg/visual:border-b @max-lg/visual:border-[var(--rule)] @max-lg/visual:py-2.5 @max-lg/visual:last:border-b-0",
                      ),
                    )}
                  >
                    {block.columns.map((column, index) => (
                      <td
                        key={index}
                        role="cell"
                        data-label={index === 0 ? undefined : column.label}
                        className={cn(
                          "py-2.5 align-middle leading-snug text-foreground",
                          index === 0 ? cn(edgeStartPad, isHighlighted && "ps-2.5") : "ps-5",
                          numeric[index] &&
                            index < lastColumnIndex &&
                            !numeric[index + 1] &&
                            "pe-4",
                          index === lastColumnIndex && edgeEndPad,
                          index === 0 && "font-medium",
                          numeric[index]
                            ? "text-right whitespace-nowrap tabular-nums"
                            : nowrapColumn[index]
                              ? "text-left whitespace-nowrap"
                              : cn(
                                  "text-left text-pretty [overflow-wrap:break-word]",
                                  textMinWidth,
                                ),
                          stacked(
                            index === 0
                              ? "@max-lg/visual:block @max-lg/visual:min-w-0 @max-lg/visual:p-0 @max-lg/visual:pb-0.5"
                              : "@max-lg/visual:grid @max-lg/visual:min-w-0 @max-lg/visual:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] @max-lg/visual:gap-x-3 @max-lg/visual:p-0 @max-lg/visual:text-left @max-lg/visual:whitespace-normal @max-lg/visual:before:text-muted-foreground @max-lg/visual:before:content-[attr(data-label)]",
                          ),
                        )}
                      >
                        <InlineVisualCellContent
                          cell={row.cells[index] ?? null}
                          column={column}
                          isStatusColumn={statusColumn[index]!}
                          isStreamingPending={
                            isStreaming &&
                            row.index === rows[rows.length - 1]?.index &&
                            (row.cells[index] === null || row.cells[index] === undefined)
                          }
                          formatLocale={formatLocale}
                          onOpenThread={onOpenThread}
                        />
                      </td>
                    ))}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </InlineVisualScrollArea>
      {foldable ? (
        <div className="mt-1 pt-2">
          <button
            type="button"
            onClick={() => setExpanded((value) => !value)}
            className="inline-visual-press inline-visual-hit-target cursor-pointer rounded-md px-1.5 py-0.5 text-chat-sm font-medium whitespace-nowrap text-muted-foreground hover:bg-[var(--visual-surface-hover)] hover:text-foreground focus-visible:outline-2 focus-visible:outline-[var(--ring)]"
          >
            {expanded ? t("chat:showFewerRows") : t("chat:showAllRows", { value0: rows.length })}
          </button>
        </div>
      ) : null}
    </>
  );

  if (edgeToEdge) {
    return (
      <section className="min-w-0">
        {block.title !== undefined ? (
          <header className="mb-2">
            <h4 className="m-0 min-w-0 text-chat-sm font-semibold tracking-[-0.01em] text-balance text-foreground">
              {block.title}
            </h4>
          </header>
        ) : null}
        {tableContent}
      </section>
    );
  }

  return <InlineVisualSurface title={block.title}>{tableContent}</InlineVisualSurface>;
}

export function InlineVisualCellContent({
  cell,
  column,
  isStatusColumn,
  isStreamingPending,
  formatLocale,
  onOpenThread,
}: {
  readonly cell: TableCell;
  readonly column: Pick<TableColumn, "label" | "format" | "tones">;
  readonly isStatusColumn?: boolean;
  readonly isStreamingPending?: boolean;
  readonly formatLocale: string;
  readonly onOpenThread?: ((threadId: ThreadId) => void) | undefined;
}) {
  if (cell === null) {
    return (
      <span
        className={cn(
          "inline-flex min-h-5 items-center",
          isStreamingPending ? "text-muted-foreground/45" : "text-muted-foreground/70",
        )}
        aria-label={isStreamingPending ? "Pending" : undefined}
      >
        —
      </span>
    );
  }
  if (typeof cell === "string") {
    const trimmed = cell.trim();
    const explicitTone = column.tones?.[cell] ?? column.tones?.[trimmed.toLowerCase()];
    if (column.tones !== undefined) {
      return <StatusPill text={cell} tone={explicitTone} />;
    }
    if (isStatusColumn) {
      const autoTone = AUTO_STATUS_TONES[trimmed.toLowerCase()];
      if (autoTone !== undefined) {
        return <StatusPill text={cell} tone={autoTone} />;
      }
    }
    return renderRichCellText(cell, onOpenThread);
  }
  return formatCell(cell, column.format, formatLocale);
}

function isMonoToken(token: string): boolean {
  const isCommit = COMMIT_HASH.test(token) && /[a-f]/.test(token) && /[0-9]/.test(token);
  const isBranch = BRANCH_NAME.test(token) && !token.startsWith("http") && token.includes("/");
  return isCommit || isBranch;
}

function renderRichToken(
  token: string,
  matchIndex: number,
  onOpenThread: ((threadId: ThreadId) => void) | undefined,
): ReactNode {
  const threadMatch = THREAD_MD_LINK.exec(token);
  if (threadMatch) {
    const label = threadMatch[1]!;
    const targetId = threadMatch[2]!;
    if (!onOpenThread) return label;
    return (
      <button
        key={`t-${matchIndex}`}
        type="button"
        title={label}
        className="chat-markdown-entity-pill chat-markdown-thread-link"
        onClick={() => onOpenThread(targetId as ThreadId)}
      >
        <ChatBubbleIcon className="chat-markdown-entity-pill__icon" aria-hidden />
        <span className="chat-markdown-entity-pill__label">{label}</span>
      </button>
    );
  }
  if (token.startsWith("`") && token.endsWith("`") && token.length > 2) {
    return (
      <code
        key={`c-${matchIndex}`}
        className="rounded bg-[var(--surface)] px-1.5 py-0.5 font-mono text-ui-xs whitespace-nowrap text-foreground"
      >
        {token.slice(1, -1)}
      </code>
    );
  }
  if (isMonoToken(token)) {
    return (
      <code
        key={`m-${matchIndex}`}
        className="rounded bg-[var(--surface)] px-1.5 py-0.5 font-mono text-ui-xs whitespace-nowrap text-foreground"
      >
        {token}
      </code>
    );
  }
  return token;
}

function renderRichCellText(
  text: string,
  onOpenThread: ((threadId: ThreadId) => void) | undefined,
): ReactNode {
  const hasCandidate = /[`/#]/.test(text) || text.includes("thread://") || /[0-9a-f]{7}/.test(text);
  if (!hasCandidate) return text;

  const parts: ReactNode[] = [];
  let cursor = 0;
  let matchIndex = 0;
  for (const match of text.matchAll(INLINE_TOKEN_PATTERN)) {
    const index = match.index ?? 0;
    const token = match[0];
    if (index > cursor) parts.push(text.slice(cursor, index));
    parts.push(renderRichToken(token, matchIndex, onOpenThread));
    cursor = index + token.length;
    matchIndex += 1;
  }

  if (parts.length === 0) return text;
  if (cursor < text.length) parts.push(text.slice(cursor));
  return parts;
}

const STATUS_DOT_CLASS_NAME: Record<InlineVisualTone, string> = {
  neutral: "bg-muted-foreground/70",
  accent: "bg-[var(--chart-accent)]",
  success: "bg-[var(--success)]",
  warning: "bg-[var(--warning)]",
  danger: "bg-[var(--destructive)]",
};

const STATUS_PILL_BG_CLASS: Record<InlineVisualTone, string> = {
  neutral: "bg-[var(--surface)] text-foreground",
  accent: "bg-[color:color-mix(in_srgb,var(--chart-accent)_11%,transparent)] text-foreground",
  success: "bg-[color:color-mix(in_srgb,var(--success)_11%,transparent)] text-foreground",
  warning: "bg-[color:color-mix(in_srgb,var(--warning)_13%,transparent)] text-foreground",
  danger: "bg-[color:color-mix(in_srgb,var(--destructive)_11%,transparent)] text-foreground",
};

function StatusPill({
  text,
  tone,
}: {
  readonly text: string;
  readonly tone: InlineVisualTone | undefined;
}) {
  const resolved = tone ?? "neutral";
  return (
    <StatusChip
      variant="pill"
      dotClassName={STATUS_DOT_CLASS_NAME[resolved]}
      className={cn(
        "inline-flex w-fit justify-self-start font-normal whitespace-nowrap",
        STATUS_PILL_BG_CLASS[resolved],
      )}
    >
      {text}
    </StatusChip>
  );
}

function formatCell(cell: TableCell, format: ColumnFormat, formatLocale: string): string {
  if (cell === null) return "—";
  if (typeof cell === "string") return cell;
  return format === "percent"
    ? formatVisualNumber(cell, { unit: "%" }, formatLocale)
    : formatVisualNumber(cell, {}, formatLocale);
}
