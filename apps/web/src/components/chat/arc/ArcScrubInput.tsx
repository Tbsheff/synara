import { useRef, type PointerEvent } from "react";

import { useTranslation } from "~/i18n";
import { cn } from "~/lib/utils";
import { formatVisualNumber } from "../inlineVisualBlocks.logic";
import styles from "./ArcScrubInput.module.css";

const TICK_INDEXES = Array.from({ length: 21 }, (_, index) => index);

function snapStep(value: number, step: number, min?: number, max?: number): number {
  const decimals = (String(step).split(".")[1] ?? "").length;
  const snapped = Number((Math.round(value / step) * step).toFixed(decimals));
  let clamped = snapped;
  if (min !== undefined) clamped = Math.max(min, clamped);
  if (max !== undefined) clamped = Math.min(max, clamped);
  return clamped;
}

export function ArcRulerSlider({
  label,
  ariaLabel,
  value,
  min,
  max,
  step,
  unit,
  onChange,
  className,
}: {
  readonly label: string;
  readonly ariaLabel: string;
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly unit?: string | undefined;
  readonly onChange: (value: number) => void;
  readonly className?: string;
}) {
  const { formatLocale } = useTranslation();
  const safeSpan = max - min || 1;
  const pct = Math.min(100, Math.max(0, ((value - min) / safeSpan) * 100));

  return (
    <label className={cn(styles.field, className)}>
      <span className={styles.header}>
        <span className={styles.label}>{label}</span>
        <span className={styles.valueBadge}>
          {formatVisualNumber(value, { unit }, formatLocale)}
        </span>
      </span>
      <span className={styles.rulerTrack}>
        <span className={styles.rulerTicks} aria-hidden="true">
          {TICK_INDEXES.map((tick) => (
            <span key={tick} className={cn(styles.tick, tick % 5 === 0 && styles.tickMajor)} />
          ))}
        </span>
        <span
          className={styles.rulerFill}
          style={{ transform: `translateY(-50%) scaleX(${pct / 100})` }}
          aria-hidden="true"
        />
        <span
          className={styles.rulerThumbTrack}
          style={{ transform: `translateX(${pct}%)` }}
          aria-hidden="true"
        >
          <span className={styles.rulerThumb} />
        </span>
        <input
          type="range"
          className={styles.rangeInput}
          aria-label={ariaLabel}
          min={min}
          max={max}
          step={step}
          value={Number.isFinite(value) ? value : min}
          onChange={(event) => onChange(event.currentTarget.valueAsNumber)}
        />
        <span className={styles.rulerFocusRing} aria-hidden="true" />
      </span>
    </label>
  );
}

export function ArcScrubInput({
  label,
  ariaLabel,
  value,
  min,
  max,
  step: stepProp,
  unit,
  onChange,
  className,
}: {
  readonly label: string;
  readonly ariaLabel: string;
  readonly value: number;
  readonly min?: number | undefined;
  readonly max?: number | undefined;
  readonly step?: number | undefined;
  readonly unit?: string | undefined;
  readonly onChange: (value: number) => void;
  readonly className?: string;
}) {
  const step = stepProp ?? 1;
  const dragRef = useRef<{ startX: number; startValue: number } | null>(null);

  const onHandlePointerDown = (event: PointerEvent<HTMLSpanElement>) => {
    event.preventDefault();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    dragRef.current = { startX: event.clientX, startValue: Number.isFinite(value) ? value : 0 };
  };

  const onHandlePointerMove = (event: PointerEvent<HTMLSpanElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const dx = event.clientX - drag.startX;
    const multiplier = event.shiftKey ? 10 : event.altKey ? 0.1 : 1;
    const delta = Math.round(dx / 6) * step * multiplier;
    onChange(snapStep(drag.startValue + delta, step, min, max));
  };

  const onHandlePointerUp = () => {
    dragRef.current = null;
  };

  return (
    <label className={cn(styles.field, className)}>
      <span className={styles.label}>{label}</span>
      <span className={styles.scrubRow}>
        <span
          className={styles.scrubHandle}
          title="Drag horizontally to scrub"
          aria-hidden="true"
          onPointerDown={onHandlePointerDown}
          onPointerMove={onHandlePointerMove}
          onPointerUp={onHandlePointerUp}
          onPointerCancel={onHandlePointerUp}
        >
          <svg
            width="12"
            height="12"
            viewBox="0 0 12 12"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.4"
          >
            <path
              d="M3.5 3.5L1.25 6L3.5 8.5M8.5 3.5L10.75 6L8.5 8.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </span>
        <input
          type="number"
          inputMode="decimal"
          aria-label={ariaLabel}
          className={styles.input}
          value={Number.isFinite(value) ? value : ""}
          min={min}
          max={max}
          step={step}
          onChange={(event) => onChange(event.currentTarget.valueAsNumber)}
        />
        {unit ? <span className={styles.unit}>{unit}</span> : null}
      </span>
    </label>
  );
}
