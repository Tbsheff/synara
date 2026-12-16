import { useMemo, useState } from "react";

import { useTranslation } from "~/i18n";
import { cn } from "~/lib/utils";
import { formatVisualNumber } from "../inlineVisualBlocks.logic";
import { InlineVisualScrollArea } from "../InlineVisualSurface";
import styles from "./ArcActivityHeatmap.module.css";

export interface ArcHeatmapItem {
  readonly date: string;
  readonly value: number;
  readonly label?: string | undefined;
}

const LEVEL_CLASSES = [
  styles.level0,
  styles.level1,
  styles.level2,
  styles.level3,
  styles.level4,
] as const;

function intensityLevel(value: number, max: number): 0 | 1 | 2 | 3 | 4 {
  if (value <= 0 || max <= 0) return 0;
  const ratio = value / max;
  if (ratio <= 0.25) return 1;
  if (ratio <= 0.5) return 2;
  if (ratio <= 0.75) return 3;
  return 4;
}

export function ArcActivityHeatmap({
  items,
  label,
  unit,
  className,
}: {
  readonly items: ReadonlyArray<ArcHeatmapItem>;
  readonly label: string;
  readonly unit?: string | undefined;
  readonly className?: string;
}) {
  const { formatLocale } = useTranslation();
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  const { total, cells } = useMemo(() => {
    let peak = 0;
    let sum = 0;
    for (const item of items) {
      if (item.value > peak) peak = item.value;
      sum += item.value;
    }
    return {
      total: sum,
      cells: items.map((item, index) => ({
        item,
        index,
        level: intensityLevel(item.value, peak),
      })),
    };
  }, [items]);

  const active = activeIndex !== null ? cells[activeIndex]?.item : null;

  return (
    <div className={cn(styles.root, className)} onPointerLeave={() => setActiveIndex(null)}>
      <div className={styles.topBar}>
        <div className={styles.readout}>
          {active ? (
            <>
              <span>{formatVisualNumber(active.value, { unit }, formatLocale)}</span>{" "}
              <span className={styles.readoutMuted}>on {active.label ?? active.date}</span>
            </>
          ) : (
            <>
              <span>{formatVisualNumber(total, { unit }, formatLocale)}</span>{" "}
              <span className={styles.readoutMuted}>across {items.length} periods</span>
            </>
          )}
        </div>
        <div className={styles.scale} aria-hidden="true">
          <span>Less</span>
          {LEVEL_CLASSES.map((levelClass, idx) => (
            <span key={idx} className={cn(styles.scaleCell, levelClass)} />
          ))}
          <span>More</span>
        </div>
      </div>

      <InlineVisualScrollArea>
        <div className={styles.grid} role="grid" aria-label={label}>
          {cells.map((cell) => {
            const valText = formatVisualNumber(cell.item.value, { unit }, formatLocale);
            return (
              <button
                key={`${cell.item.date}:${cell.index}`}
                type="button"
                className={cn(
                  styles.cell,
                  LEVEL_CLASSES[cell.level],
                  activeIndex === cell.index && styles.cellActive,
                )}
                aria-label={`${cell.item.label ?? cell.item.date}: ${valText}`}
                onPointerEnter={() => setActiveIndex(cell.index)}
                onFocus={() => setActiveIndex(cell.index)}
                onBlur={() => setActiveIndex(null)}
              />
            );
          })}
        </div>
      </InlineVisualScrollArea>
    </div>
  );
}
