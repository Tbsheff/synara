import { useLayoutEffect, useMemo, useRef, useState } from "react";

import { useTranslation } from "~/i18n";
import { cn } from "~/lib/utils";
import { formatVisualNumber, isImprovement, percentChange } from "../inlineVisualBlocks.logic";
import { seriesColor } from "../InlineVisualSurface";
import styles from "./ArcSlopeChart.module.css";

export interface ArcSlopeItem {
  readonly label: string;
  readonly from: number;
  readonly to: number;
  readonly highlight?: boolean | undefined;
}

function relaxLabels(
  targets: ReadonlyArray<number>,
  minGap: number,
  top: number,
  bottom: number,
): number[] {
  const entries = targets.map((y, index) => ({ index, y }));
  entries.sort((a, b) => a.y - b.y);
  for (let i = 1; i < entries.length; i += 1) {
    if (entries[i]!.y - entries[i - 1]!.y < minGap) {
      entries[i]!.y = entries[i - 1]!.y + minGap;
    }
  }
  const last = entries[entries.length - 1];
  if (last && last.y > bottom) {
    const overflow = last.y - bottom;
    entries.forEach((entry) => {
      entry.y = Math.max(top, entry.y - overflow);
    });
  }
  const result = Array.from({ length: targets.length }, () => 0);
  entries.forEach((entry) => {
    result[entry.index] = entry.y;
  });
  return result;
}

export function ArcSlopeChart({
  items,
  label,
  fromLabel,
  toLabel,
  unit,
  better,
  className,
}: {
  readonly items: ReadonlyArray<ArcSlopeItem>;
  readonly label: string;
  readonly fromLabel: string;
  readonly toLabel: string;
  readonly unit?: string | undefined;
  readonly better?: "lower" | "higher" | undefined;
  readonly className?: string;
}) {
  const { formatLocale } = useTranslation();
  const hostRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(460);
  const [active, setActive] = useState<number | null>(null);

  useLayoutEffect(() => {
    const node = hostRef.current;
    if (!node) return;
    const read = () => setWidth(Math.max(280, node.clientWidth));
    read();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(read);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const height = Math.max(176, items.length * 32 + 44);
  const topPad = 32;
  const bottomPad = 18;
  const sidePad = Math.min(148, Math.max(96, width * 0.28));
  const xLeft = sidePad;
  const xRight = width - sidePad;
  const anyHighlight = items.some((item) => item.highlight);

  const layout = useMemo(() => {
    const values = items.flatMap((item) => [item.from, item.to]);
    const min = Math.min(...values);
    const max = Math.max(...values);
    const span = max - min || 1;
    const yAt = (value: number) =>
      topPad + (1 - (value - min) / span) * (height - topPad - bottomPad);
    const rawLeft = items.map((item) => yAt(item.from));
    const rawRight = items.map((item) => yAt(item.to));
    const leftLabelYs = relaxLabels(rawLeft, 18, topPad, height - bottomPad);
    const rightLabelYs = relaxLabels(rawRight, 18, topPad, height - bottomPad);
    return items.map((item, index) => {
      const change = percentChange(item.from, item.to);
      const improved = isImprovement(change, better);
      const color =
        improved === true
          ? "var(--success)"
          : improved === false
            ? "var(--destructive)"
            : item.highlight
              ? "var(--chart-accent)"
              : anyHighlight
                ? "var(--chart-muted)"
                : seriesColor(index);
      return {
        item,
        index,
        y1: rawLeft[index]!,
        y2: rawRight[index]!,
        leftLabelY: leftLabelYs[index]!,
        rightLabelY: rightLabelYs[index]!,
        color,
      };
    });
  }, [items, height, better, anyHighlight]);

  return (
    <div
      ref={hostRef}
      className={cn(styles.root, className)}
      onPointerLeave={() => setActive(null)}
    >
      <svg className={styles.svg} width={width} height={height} role="img" aria-label={label}>
        <text x={xLeft} y={14} textAnchor="middle" className={styles.colHeader}>
          {fromLabel}
        </text>
        <text x={xRight} y={14} textAnchor="middle" className={styles.colHeader}>
          {toLabel}
        </text>
        <line x1={xLeft} x2={xLeft} y1={24} y2={height - 8} className={styles.axisLine} />
        <line x1={xRight} x2={xRight} y1={24} y2={height - 8} className={styles.axisLine} />

        {layout.map((entry) => {
          const isActive = active === entry.index;
          const isDim = active !== null && !isActive;
          const fromText = formatVisualNumber(entry.item.from, { unit }, formatLocale);
          const toText = formatVisualNumber(entry.item.to, { unit }, formatLocale);
          return (
            <g
              key={`${entry.item.label}:${entry.index}`}
              className={styles.slopeGroup}
              style={{ opacity: isDim ? 0.24 : 1 }}
              tabIndex={0}
              aria-label={`${entry.item.label}: ${fromText} to ${toText}`}
              onPointerEnter={() => setActive(entry.index)}
              onFocus={() => setActive(entry.index)}
              onBlur={() => setActive(null)}
            >
              <line
                x1={xLeft}
                y1={entry.y1}
                x2={xRight}
                y2={entry.y2}
                stroke="transparent"
                strokeWidth={14}
              />
              <line
                x1={xLeft}
                y1={entry.y1}
                x2={xRight}
                y2={entry.y2}
                stroke={entry.color}
                strokeWidth={isActive || entry.item.highlight ? 2.5 : 1.75}
                className={styles.slopeLine}
              />
              <circle cx={xLeft} cy={entry.y1} r={isActive ? 4.5 : 3.5} fill={entry.color} />
              <circle cx={xRight} cy={entry.y2} r={isActive ? 4.5 : 3.5} fill={entry.color} />
              <text
                x={xLeft - 10}
                y={entry.leftLabelY}
                dy="0.32em"
                textAnchor="end"
                className={styles.slopeValue}
              >
                {fromText}
              </text>
              <text
                x={xRight + 10}
                y={entry.rightLabelY}
                dy="0.32em"
                textAnchor="start"
                className={styles.slopeLabel}
              >
                {entry.item.label} · <tspan className={styles.slopeValue}>{toText}</tspan>
              </text>
            </g>
          );
        })}
      </svg>

      <div className={styles.srOnly} role="table" aria-label={`${label} data`}>
        <div role="rowgroup">
          <div role="row">
            <span role="columnheader">Metric</span>
            <span role="columnheader">{fromLabel}</span>
            <span role="columnheader">{toLabel}</span>
          </div>
        </div>
        <div role="rowgroup">
          {items.map((item, idx) => (
            <div key={`${item.label}:${idx}`} role="row">
              <span role="rowheader">{item.label}</span>
              <span role="cell">{formatVisualNumber(item.from, { unit }, formatLocale)}</span>
              <span role="cell">{formatVisualNumber(item.to, { unit }, formatLocale)}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
