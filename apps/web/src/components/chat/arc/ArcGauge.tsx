import type { InlineVisualTone } from "@synara/contracts";
import { motion, useReducedMotion } from "motion/react";

import { useTranslation } from "~/i18n";
import { cn } from "~/lib/utils";
import { formatVisualNumber } from "../inlineVisualBlocks.logic";
import { toneColor } from "../InlineVisualSurface";
import { ArcAnimatedCounter } from "./ArcAnimatedCounter";
import { motionTokens } from "./motion-tokens";
import styles from "./ArcGauge.module.css";

const W = 220;
const H = 124;
const CX = W / 2;
const CY = 110;
const R = 88;
const STROKE = 12;
const ARC_PATH = `M ${CX - R} ${CY} A ${R} ${R} 0 0 1 ${CX + R} ${CY}`;

export function ArcGauge({
  label,
  value,
  min: minProp,
  max: maxProp,
  unit,
  detail,
  tone,
  thresholds,
  className,
}: {
  readonly label: string;
  readonly value: number;
  readonly min?: number | undefined;
  readonly max?: number | undefined;
  readonly unit?: string | undefined;
  readonly detail?: string | undefined;
  readonly tone?: InlineVisualTone | undefined;
  readonly thresholds?:
    | { readonly warn?: number | undefined; readonly danger?: number | undefined }
    | undefined;
  readonly className?: string;
}) {
  const min = minProp ?? 0;
  const max = maxProp ?? 100;
  const { formatLocale } = useTranslation();
  const reduced = useReducedMotion() ?? false;
  const span = max - min || 1;
  const ratio = Math.min(1, Math.max(0, (value - min) / span));

  let resolvedTone: InlineVisualTone = tone ?? "accent";
  if (!tone && thresholds) {
    if (thresholds.danger !== undefined && value >= thresholds.danger) resolvedTone = "danger";
    else if (thresholds.warn !== undefined && value >= thresholds.warn) resolvedTone = "warning";
    else resolvedTone = "success";
  }
  const strokeColor = toneColor(resolvedTone) ?? "var(--chart-accent)";
  const unitSuffix = unit ? (unit === "%" ? "%" : ` ${unit}`) : "";

  return (
    <div
      className={cn(styles.root, className)}
      role="meter"
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      aria-valuetext={`${formatVisualNumber(value, { unit }, formatLocale)}`}
    >
      <div className={styles.arcWrap}>
        <svg className={styles.svg} viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
          <path className={styles.track} d={ARC_PATH} strokeWidth={STROKE} />
          <motion.path
            className={styles.fill}
            d={ARC_PATH}
            stroke={strokeColor}
            strokeWidth={STROKE}
            initial={reduced ? { pathLength: ratio } : { pathLength: 0 }}
            animate={{ pathLength: ratio }}
            transition={reduced ? { duration: 0 } : motionTokens.spring.smooth}
          />
        </svg>
        <div className={styles.readout}>
          <ArcAnimatedCounter
            value={value}
            suffix={unitSuffix}
            locale={formatLocale}
            className={styles.value}
          />
          <span className={styles.label}>{label}</span>
        </div>
      </div>
      <div className={styles.bounds} aria-hidden="true">
        <span>{formatVisualNumber(min, { unit }, formatLocale)}</span>
        <span>{formatVisualNumber(max, { unit }, formatLocale)}</span>
      </div>
      {detail ? <p className={styles.detail}>{detail}</p> : null}
    </div>
  );
}
