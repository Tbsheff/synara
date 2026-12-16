import type { InlineVisualTone } from "@synara/contracts";
import { useMemo, useState, type ReactNode } from "react";

import { useTranslation } from "~/i18n";
import { ChevronRightIcon } from "~/lib/icons";
import { cn } from "~/lib/utils";
import { formatVisualNumber, type TableCell } from "../inlineVisualBlocks.logic";
import { InlineVisualScrollArea } from "../InlineVisualSurface";
import styles from "./ArcTreeTable.module.css";

export interface ArcTreeTableColumn {
  readonly label: string;
  readonly format?: "text" | "number" | "percent" | undefined;
  readonly tones?: Readonly<Record<string, InlineVisualTone>> | undefined;
}

export interface ArcTreeRow {
  readonly id: string;
  readonly cells: ReadonlyArray<TableCell>;
  readonly expanded?: boolean | undefined;
  readonly children?: ReadonlyArray<ArcTreeRow> | undefined;
}

interface FlatTreeRow {
  readonly row: ArcTreeRow;
  readonly depth: number;
  readonly hasChildren: boolean;
}

export function ArcTreeTable({
  columns,
  rows,
  renderCell,
  className,
}: {
  readonly columns: ReadonlyArray<ArcTreeTableColumn>;
  readonly rows: ReadonlyArray<ArcTreeRow>;
  readonly renderCell?: (cell: TableCell, column: ArcTreeTableColumn) => ReactNode;
  readonly className?: string;
}) {
  const { formatLocale } = useTranslation();

  const initialExpanded = useMemo(() => {
    const ids = new Set<string>();
    const visit = (list: ReadonlyArray<ArcTreeRow>) => {
      for (const row of list) {
        if (row.expanded && row.children && row.children.length > 0) ids.add(row.id);
        if (row.children) visit(row.children);
      }
    };
    visit(rows);
    return ids;
  }, [rows]);

  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(initialExpanded));

  const toggle = (id: string) => {
    setExpanded((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const visibleRows = useMemo(() => {
    const out: FlatTreeRow[] = [];
    const walk = (list: ReadonlyArray<ArcTreeRow>, depth: number) => {
      for (const row of list) {
        const hasChildren = Boolean(row.children && row.children.length > 0);
        out.push({ row, depth, hasChildren });
        if (hasChildren && expanded.has(row.id)) {
          walk(row.children!, depth + 1);
        }
      }
    };
    walk(rows, 0);
    return out;
  }, [rows, expanded]);

  const numeric = useMemo(
    () =>
      columns.map(
        (column, index) =>
          column.format === "number" ||
          column.format === "percent" ||
          (column.format === undefined &&
            visibleRows.every(
              ({ row }) => row.cells[index] === null || typeof row.cells[index] === "number",
            )),
      ),
    [columns, visibleRows],
  );

  const defaultRender = (cell: TableCell, column: ArcTreeTableColumn) => {
    if (cell === null) return "—";
    if (typeof cell === "string") return cell;
    return column.format === "percent"
      ? formatVisualNumber(cell, { unit: "%" }, formatLocale)
      : formatVisualNumber(cell, {}, formatLocale);
  };

  return (
    <InlineVisualScrollArea {...(className !== undefined ? { className } : {})}>
      <table role="treegrid" className={styles.table}>
        <thead>
          <tr>
            {columns.map((column, index) => (
              <th
                key={`${column.label}:${index}`}
                scope="col"
                className={cn(styles.th, numeric[index] && styles.thNumeric)}
              >
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {visibleRows.map(({ row, depth, hasChildren }) => {
            const isOpen = expanded.has(row.id);
            return (
              <tr
                key={row.id}
                className={styles.row}
                aria-level={depth + 1}
                aria-expanded={hasChildren ? isOpen : undefined}
              >
                {columns.map((column, colIndex) => {
                  const cell = row.cells[colIndex] ?? null;
                  const rendered = renderCell
                    ? renderCell(cell, column)
                    : defaultRender(cell, column);
                  return (
                    <td
                      key={colIndex}
                      className={cn(styles.td, numeric[colIndex] && styles.tdNumeric)}
                    >
                      {colIndex === 0 ? (
                        <div
                          className={cn(
                            styles.primaryCell,
                            depth === 1 && styles.depth1,
                            depth >= 2 && styles.depth2,
                          )}
                        >
                          {hasChildren ? (
                            <button
                              type="button"
                              className={cn(styles.expander, isOpen && styles.expanderOpen)}
                              aria-label={isOpen ? "Collapse row" : "Expand row"}
                              onClick={() => toggle(row.id)}
                            >
                              <ChevronRightIcon
                                className="size-3.5"
                                strokeWidth={2}
                                aria-hidden="true"
                              />
                            </button>
                          ) : (
                            <span className={styles.expanderSpacer} aria-hidden="true" />
                          )}
                          <span className="min-w-0 truncate">{rendered}</span>
                        </div>
                      ) : (
                        rendered
                      )}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </InlineVisualScrollArea>
  );
}
