import type { InlineVisualBlock, InlineVisualTone } from "@synara/contracts";

import { ArrowDownIcon, ArrowUpIcon } from "~/lib/icons";
import { cn } from "~/lib/utils";

import {
  formatVisualNumber,
  sortTableRows,
  useInlineVisualState,
  type TableCell,
  type TableSort,
} from "./inlineVisualBlocks.logic";
import { StatusChip } from "../ui/status-chip";
import { InlineVisualScrollArea, InlineVisualSurface } from "./InlineVisualSurface";
import { useTranslation } from "~/i18n";

type TableBlock = Extract<InlineVisualBlock, { type: "table" }>;
type TableColumn = TableBlock["columns"][number];
type ColumnFormat = TableColumn["format"];

const FOLDED_ROWS = 10;
const NARROW_ROW_CHARACTERS = 40;

function widestRowLength(block: TableBlock): number {
  return block.columns.reduce(
    (sum, column, index) =>
      sum +
      Math.max(column.label.length, ...block.rows.map((row) => String(row[index] ?? "").length)),
    0,
  );
}

export function InlineVisualTable({
  block,
  stateKey,
  edgeToEdge: edgeToEdgeProp,
}: {
  readonly block: TableBlock;
  readonly stateKey: string;
  readonly edgeToEdge?: boolean;
}) {
  const edgeToEdge = edgeToEdgeProp ?? false;
  const { t, formatLocale } = useTranslation();

  const [sort, setSort] = useInlineVisualState<TableSort>(`${stateKey}:sort`, null);
  const [expanded, setExpanded] = useInlineVisualState(`${stateKey}:expanded`, false);
  const rows = sortTableRows(block.rows, sort, formatLocale);
  const foldable = rows.length > FOLDED_ROWS + 2;
  const shown = foldable && !expanded ? rows.slice(0, FOLDED_ROWS) : rows;
  const numeric = block.columns.map(
    (column, index) =>
      column.format === "number" ||
      column.format === "percent" ||
      (column.format === undefined &&
        block.rows.every((row) => row[index] === null || typeof row[index] === "number")),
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
  const edgeStartPad = edgeToEdge ? "ps-(--visual-inset)" : "ps-2.5";
  const edgeEndPad = edgeToEdge ? "pe-(--visual-inset)" : "pe-2.5";
  const stackedRowXPad = edgeToEdge
    ? "@max-lg/visual:px-(--visual-inset)"
    : "@max-lg/visual:px-2.5";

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
                cn(
                  "@max-lg/visual:flex @max-lg/visual:flex-wrap @max-lg/visual:gap-x-4 @max-lg/visual:gap-y-1 @max-lg/visual:border-b @max-lg/visual:border-(--rule) @max-lg/visual:pb-2",
                  stackedRowXPad,
                  edgeToEdge && !block.title && "@max-lg/visual:pt-3",
                ),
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
                      "border-b border-[var(--rule)] p-0 pb-2.5 align-bottom font-medium text-muted-foreground",
                      edgeToEdge && (block.title ? "pt-1" : "pt-3"),
                      numeric[index]
                        ? "text-right whitespace-nowrap"
                        : cn("text-left", textMinWidth),
                      index === 0 ? edgeStartPad : "ps-4",
                      index === lastColumnIndex && edgeEndPad,
                      stacked("@max-lg/visual:min-w-0 @max-lg/visual:border-0 @max-lg/visual:p-0"),
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => toggleSort(index)}
                      className={cn(
                        "inline-visual-press inline-visual-hit-target-y inline-flex cursor-pointer items-center gap-1 rounded-sm px-0 text-balance hover:text-foreground focus-visible:outline-2 focus-visible:outline-[var(--ring)]",
                        numeric[index] ? "flex-row-reverse text-right" : "text-left",
                        active && "text-foreground",
                      )}
                    >
                      <span>{column.label}</span>
                      {active === "asc" ? (
                        <ArrowUpIcon className="size-3 shrink-0" strokeWidth={1.75} aria-hidden />
                      ) : active === "desc" ? (
                        <ArrowDownIcon className="size-3 shrink-0" strokeWidth={1.75} aria-hidden />
                      ) : null}
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody role="rowgroup" className={stacked("@max-lg/visual:block")}>
            {shown.map((row) => {
              const isHighlighted = row.index === block.highlightRow;
              return (
                <tr
                  key={row.index}
                  role="row"
                  className={cn(
                    "border-b border-[var(--rule)] transition-colors duration-100 last:border-b-0",
                    isHighlighted
                      ? "bg-[color:color-mix(in_srgb,var(--chart-accent)_7%,transparent)] font-medium shadow-[inset_2px_0_0_var(--chart-accent)]"
                      : "hover:bg-[var(--visual-surface-hover)]",
                    stacked(
                      cn(
                        "@max-lg/visual:flex @max-lg/visual:flex-col @max-lg/visual:gap-1 @max-lg/visual:py-2.5",
                        stackedRowXPad,
                      ),
                    ),
                  )}
                >
                  {block.columns.map((column, index) => (
                    <td
                      key={index}
                      role="cell"
                      data-label={index === 0 ? undefined : column.label}
                      className={cn(
                        "py-2.5 align-top leading-snug text-foreground",
                        index === 0 ? edgeStartPad : "ps-4",
                        index === lastColumnIndex && edgeEndPad,
                        index === 0 && "font-medium",
                        numeric[index]
                          ? "text-right whitespace-nowrap tabular-nums"
                          : cn("text-left text-pretty [overflow-wrap:break-word]", textMinWidth),
                        stacked(
                          index === 0
                            ? "@max-lg/visual:block @max-lg/visual:min-w-0 @max-lg/visual:p-0 @max-lg/visual:pb-0.5"
                            : "@max-lg/visual:grid @max-lg/visual:min-w-0 @max-lg/visual:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] @max-lg/visual:gap-x-3 @max-lg/visual:p-0 @max-lg/visual:text-left @max-lg/visual:whitespace-normal @max-lg/visual:before:text-muted-foreground @max-lg/visual:before:content-[attr(data-label)]",
                        ),
                      )}
                    >
                      <TableCellContent
                        cell={row.cells[index] ?? null}
                        column={column}
                        formatLocale={formatLocale}
                      />
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </InlineVisualScrollArea>
      {foldable ? (
        <div
          className={cn(
            "border-t border-[var(--rule)]",
            edgeToEdge ? "px-(--visual-inset) py-2" : "mt-1 pt-2",
          )}
        >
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
          <header className="px-(--visual-inset) pt-3.5 pb-1.5">
            <h4 className="m-0 min-w-0 text-chat font-semibold tracking-[-0.012em] text-balance text-foreground">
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

function TableCellContent({
  cell,
  column,
  formatLocale,
}: {
  readonly cell: TableCell;
  readonly column: TableColumn;
  readonly formatLocale: string;
}) {
  if (column.tones !== undefined && typeof cell === "string") {
    const tone = column.tones[cell] ?? column.tones[cell.trim().toLowerCase()];
    return <StatusPill text={cell} tone={tone} />;
  }
  return formatCell(cell, column.format, formatLocale);
}

const STATUS_DOT_CLASS_NAME: Record<InlineVisualTone, string> = {
  neutral: "bg-muted-foreground/70",
  accent: "bg-[var(--chart-accent)]",
  success: "bg-[var(--success)]",
  warning: "bg-[var(--warning)]",
  danger: "bg-[var(--destructive)]",
};

function StatusPill({
  text,
  tone,
}: {
  readonly text: string;
  readonly tone: InlineVisualTone | undefined;
}) {
  return (
    <StatusChip
      variant="pill"
      dotClassName={STATUS_DOT_CLASS_NAME[tone ?? "neutral"]}
      className="w-fit justify-self-start bg-[var(--surface)] font-normal whitespace-nowrap text-foreground"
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
