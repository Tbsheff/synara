import type { InlineVisualTone } from "@synara/contracts";
import { useMemo, useState } from "react";

import { useTranslation } from "~/i18n";
import { cn } from "~/lib/utils";
import { formatVisualNumber } from "../inlineVisualBlocks.logic";
import { seriesColor, toneColor } from "../InlineVisualSurface";
import styles from "./ArcDonutChart.module.css";

export interface ArcDonutItem {
  readonly label: string;
  readonly value: number;
  readonly tone?: InlineVisualTone | undefined;
  readonly detail?: string | undefined;
}

const SIZE = 164;
const CX = SIZE / 2;
const CY = SIZE / 2;
const R = 62;
const STROKE = 18;
const CIRCUMFERENCE = 2 * Math.PI * R;

function computeDonutSlices(items: ReadonlyArray<ArcDonutItem>) {
  const sum = items.reduce((acc, item) => acc + Math.max(0, item.value), 0);
  let offset = 0;
  const gap = items.length > 1 ? 2.5 : 0;
  const slices = items.map((item, index) => {
    const share = sum > 0 ? Math.max(0, item.value) / sum : 0;
    const length = Math.max(0, share * CIRCUMFERENCE - gap);
    const start = offset;
    offset += share * CIRCUMFERENCE;
    const color =
      item.tone && item.tone !== "neutral"
        ? (toneColor(item.tone) ?? seriesColor(index))
        : seriesColor(index);
    return { item, index, share, length, start, color };
  });
  return { total: sum, slices };
}

export function ArcDonutChart({
  items,
  label,
  unit,
  centerLabel: centerLabelProp,
  className,
}: {
  readonly items: ReadonlyArray<ArcDonutItem>;
  readonly label: string;
  readonly unit?: string | undefined;
  readonly centerLabel?: string | undefined;
  readonly className?: string;
}) {
  const centerLabel = centerLabelProp ?? "Total";
  const { formatLocale } = useTranslation();
  const [active, setActive] = useState<number | null>(null);

  const { total, slices } = useMemo(() => computeDonutSlices(items), [items]);

  const activeSlice = active !== null ? slices[active] : null;
  const centerValueText = activeSlice
    ? formatVisualNumber(activeSlice.item.value, { unit }, formatLocale)
    : formatVisualNumber(total, { unit }, formatLocale);
  const centerSubText = activeSlice
    ? `${activeSlice.item.label} · ${Math.round(activeSlice.share * 100)}%`
    : centerLabel;

  return (
    <div className={cn(styles.root, className)} onPointerLeave={() => setActive(null)}>
      <div className={styles.ringWrap}>
        <svg className={styles.svg} viewBox={`0 0 ${SIZE} ${SIZE}`} role="img" aria-label={label}>
          <circle className={styles.track} cx={CX} cy={CY} r={R} strokeWidth={STROKE} />
          <g transform={`rotate(-90 ${CX} ${CY})`}>
            {slices.map((slice) => {
              const isActive = active === slice.index;
              const isDim = active !== null && !isActive;
              return (
                <circle
                  key={`${slice.item.label}:${slice.index}`}
                  className={styles.slice}
                  cx={CX}
                  cy={CY}
                  r={R}
                  stroke={slice.color}
                  strokeWidth={isActive ? STROKE + 3 : STROKE}
                  strokeDasharray={`${slice.length.toFixed(2)} ${CIRCUMFERENCE.toFixed(2)}`}
                  strokeDashoffset={(-slice.start).toFixed(2)}
                  opacity={isDim ? 0.34 : 1}
                  tabIndex={0}
                  aria-label={`${slice.item.label}: ${formatVisualNumber(slice.item.value, { unit }, formatLocale)} (${Math.round(slice.share * 100)}%)`}
                  onPointerEnter={() => setActive(slice.index)}
                  onFocus={() => setActive(slice.index)}
                  onBlur={() => setActive(null)}
                />
              );
            })}
          </g>
        </svg>
        <div className={styles.center}>
          <span className={styles.centerValue}>{centerValueText}</span>
          <span className={styles.centerLabel}>{centerSubText}</span>
        </div>
      </div>

      <div className={styles.legend}>
        {slices.map((slice) => {
          const isActive = active === slice.index;
          const isDim = active !== null && !isActive;
          return (
            <button
              key={`${slice.item.label}:${slice.index}`}
              type="button"
              className={cn(
                styles.legendRow,
                isActive && styles.legendRowActive,
                isDim && styles.legendRowDim,
              )}
              onPointerEnter={() => setActive(slice.index)}
              onFocus={() => setActive(slice.index)}
              onBlur={() => setActive(null)}
            >
              <span
                className={styles.swatch}
                style={{ background: slice.color }}
                aria-hidden="true"
              />
              <span className={styles.name}>{slice.item.label}</span>
              <span className={styles.val}>
                {formatVisualNumber(slice.item.value, { unit }, formatLocale)}
              </span>
              <span className={styles.share}>{Math.round(slice.share * 100)}%</span>
            </button>
          );
        })}
      </div>

      <div className={styles.srOnly} role="table" aria-label={`${label} data`}>
        <div role="rowgroup">
          <div role="row">
            <span role="columnheader">Category</span>
            <span role="columnheader">Value</span>
            <span role="columnheader">Share</span>
          </div>
        </div>
        <div role="rowgroup">
          {slices.map((slice) => (
            <div key={`${slice.item.label}:${slice.index}`} role="row">
              <span role="rowheader">{slice.item.label}</span>
              <span role="cell">
                {formatVisualNumber(slice.item.value, { unit }, formatLocale)}
              </span>
              <span role="cell">{Math.round(slice.share * 100)}%</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
