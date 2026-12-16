import {
  animate,
  motion,
  useMotionValue,
  useReducedMotion,
  useTransform,
  type MotionValue,
} from "motion/react";
import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from "react";

import { useTranslation } from "~/i18n";
import { cn } from "~/lib/utils";
import { formatVisualNumber, niceAxisTicks } from "../inlineVisualBlocks.logic";
import { ArcAnimatedCounter } from "./ArcAnimatedCounter";
import { motionTokens, physicalSpring } from "./motion-tokens";
import styles from "./ArcBarChart.module.css";

export interface ArcBarDatum {
  readonly key: string;
  readonly label: string;
  readonly value: number;
  readonly highlight?: boolean | undefined;
  readonly detail?: string | undefined;
}

export interface ArcBarChartProps {
  readonly data: ReadonlyArray<ArcBarDatum>;
  readonly label: string;
  readonly unit?: string | undefined;
  readonly height?: number;
  readonly showAverage?: boolean;
  readonly className?: string;
}

const TOP = 12;
const FILL = 0.58;
const MAX_BAR = 32;
const RADIUS = 4;
const GLIDE = physicalSpring(motionTokens.spring.snappy);
const FADE_FAST = {
  duration: motionTokens.duration.instant,
  ease: [...motionTokens.ease.standard],
} as const;

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
const fmt2 = (value: number) => value.toFixed(2);

function barPath(x: number, w: number, h: number, base: number): string {
  if (w <= 0 || h <= 0.5) return `M${x.toFixed(2)} ${base}H${(x + Math.max(w, 0)).toFixed(2)}Z`;
  const r = Math.min(RADIUS, w / 2, h);
  const top = base - h;
  return `M${fmt2(x)} ${base}V${fmt2(top + r)}A${fmt2(r)} ${fmt2(r)} 0 0 1 ${fmt2(x + r)} ${fmt2(top)}H${fmt2(x + w - r)}A${fmt2(r)} ${fmt2(r)} 0 0 1 ${fmt2(x + w)} ${fmt2(top + r)}V${base}Z`;
}

function nextBarKeyIndex(
  key: string,
  index: number | null,
  last: number,
): number | null | undefined {
  switch (key) {
    case "Escape":
      return null;
    case "ArrowRight":
    case "ArrowUp":
      return index === null ? 0 : Math.min(last, index + 1);
    case "ArrowLeft":
    case "ArrowDown":
      return index === null ? last : Math.max(0, index - 1);
    case "Home":
      return 0;
    case "End":
      return last;
    default:
      return undefined;
  }
}

function BarGutter({
  ticks,
  height,
  top,
  meanY,
  average,
  showMean,
  formatLocale,
}: {
  readonly ticks: ReadonlyArray<number>;
  readonly height: number;
  readonly top: number;
  readonly meanY: number;
  readonly average: number;
  readonly showMean: boolean;
  readonly formatLocale: string;
}) {
  const yAt = (value: number) => Math.round(height - (value / (top || 1)) * (height - TOP)) + 0.5;
  return (
    <div className={styles.gutter} aria-hidden="true">
      {ticks.map((tick) => {
        const y = yAt(tick);
        const hideNearMean = showMean && Math.abs(y - meanY) < 12;
        return (
          <span
            key={tick}
            className={styles.tick}
            style={{ transform: `translateY(${y}px)`, opacity: hideNearMean ? 0 : 1 }}
          >
            <span className={styles.tickText}>{formatVisualNumber(tick, {}, formatLocale)}</span>
          </span>
        );
      })}
      {showMean ? (
        <span className={styles.meanLabel} style={{ transform: `translateY(${meanY}px)` }}>
          <span className={styles.tickText}>
            Avg {formatVisualNumber(Math.round(average), {}, formatLocale)}
          </span>
        </span>
      ) : null}
    </div>
  );
}

function BarPlotSvg({
  data,
  label,
  ticks,
  top,
  height,
  plotWidth,
  meanY,
  showMean,
  activeIndex,
  scrubbing,
  cursorX,
  reduced,
}: {
  readonly data: ReadonlyArray<ArcBarDatum>;
  readonly label: string;
  readonly ticks: ReadonlyArray<number>;
  readonly top: number;
  readonly height: number;
  readonly plotWidth: number;
  readonly meanY: number;
  readonly showMean: boolean;
  readonly activeIndex: number | null;
  readonly scrubbing: boolean;
  readonly cursorX: MotionValue<number>;
  readonly reduced: boolean;
}) {
  const count = Math.max(1, data.length);
  const slotWidth = plotWidth / count;
  const barWidth = Math.min(slotWidth * FILL, MAX_BAR);
  const anyHighlight = data.some((item) => item.highlight);
  const yAt = (value: number) => Math.round(height - (value / (top || 1)) * (height - TOP)) + 0.5;

  return (
    <svg className={styles.svg} width="100%" height={height} role="img" aria-label={label}>
      {ticks.slice(1).map((tick) => {
        const y = yAt(tick);
        return <line key={tick} className={styles.grid} x1={0} x2="100%" y1={y} y2={y} />;
      })}
      <motion.line
        className={styles.cursor}
        x1={cursorX}
        x2={cursorX}
        y1={TOP}
        y2={height}
        initial={false}
        animate={{ opacity: scrubbing ? 1 : 0 }}
        transition={reduced ? { duration: 0 } : FADE_FAST}
      />
      {data.map((item, idx) => {
        const center = (idx + 0.5) * slotWidth;
        const h = Math.max(2, (item.value / (top || 1)) * (height - TOP));
        return (
          <path
            key={item.key}
            className={cn(
              styles.bar,
              item.highlight && styles.barHighlight,
              anyHighlight && !item.highlight && styles.barMuted,
            )}
            data-active={activeIndex === idx || undefined}
            d={barPath(center - barWidth / 2, barWidth, h, height)}
          />
        );
      })}
      <line className={styles.baseline} x1={0} x2="100%" y1={height - 0.5} y2={height - 0.5} />
      {showMean ? <line className={styles.mean} x1={0} x2="100%" y1={meanY} y2={meanY} /> : null}
    </svg>
  );
}

function formatBarMeta(activeItem: ArcBarDatum | null, total: number): string {
  if (!activeItem) return `Avg across ${total}`;
  return activeItem.detail ? `${activeItem.label} · ${activeItem.detail}` : activeItem.label;
}

function formatBarUnitSuffix(unit: string | undefined): string {
  if (!unit) return "";
  return unit === "%" ? "%" : ` ${unit}`;
}

function BarAxisLabels({
  data,
  plotWidth,
  activeIndex,
}: {
  data: readonly ArcBarDatum[];
  plotWidth: number;
  activeIndex: number | null;
}) {
  if (plotWidth <= 0 || data.length === 0)
    return <div className={styles.axis} aria-hidden="true" />;
  const slotWidth = plotWidth / data.length;
  const last = data.length - 1;
  const labelStride = Math.max(1, Math.ceil(data.length / Math.max(2, Math.floor(plotWidth / 64))));
  return (
    <div className={styles.axis} aria-hidden="true">
      {data.map((item, idx) => {
        if (idx % labelStride !== 0 && idx !== last) return null;
        return (
          <span
            key={item.key}
            className={cn(styles.axisLabel, activeIndex === idx && styles.axisLabelActive)}
            style={{ left: `${(idx + 0.5) * slotWidth}px`, transform: "translateX(-50%)" }}
          >
            {item.label}
          </span>
        );
      })}
    </div>
  );
}

export function ArcBarChart({
  data,
  label,
  unit,
  height: heightProp,
  showAverage: showAverageProp,
  className,
}: ArcBarChartProps) {
  const height = heightProp ?? 172;
  const showAverage = showAverageProp ?? true;
  const { formatLocale } = useTranslation();
  const reduced = useReducedMotion() ?? false;
  const plotRef = useRef<HTMLDivElement>(null);
  const animRef = useRef<{ stop: () => void } | null>(null);
  const [plotWidth, setPlotWidth] = useState(0);
  const [active, setActive] = useState<number | null>(null);

  const count = Math.max(1, data.length);
  const last = Math.max(0, data.length - 1);
  const average =
    data.length > 0 ? data.reduce((sum, item) => sum + item.value, 0) / data.length : 0;
  const peak = data.reduce((max, item) => Math.max(max, item.value), 0);
  const ticks = useMemo(() => niceAxisTicks(0, Math.max(peak, 1), 4), [peak]);
  const top = ticks[ticks.length - 1] ?? 1;

  useLayoutEffect(() => {
    const node = plotRef.current;
    if (!node) return;
    const read = () => setPlotWidth(node.clientWidth);
    read();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(read);
    observer.observe(node);
    return () => {
      observer.disconnect();
      animRef.current?.stop();
    };
  }, []);

  const index = active === null || data.length === 0 ? null : Math.min(active, last);
  const scrubbing = index !== null;
  const activeItem = scrubbing ? (data[index] ?? null) : null;
  const shownValue = activeItem ? activeItem.value : average;

  const cursorSlot = useMotionValue(0);
  const cursorX = useTransform(() =>
    plotWidth > 0 ? Math.round((cursorSlot.get() + 0.5) * (plotWidth / count)) + 0.5 : 0,
  );

  const selectIndex = (next: number | null) => {
    animRef.current?.stop();
    if (next !== null) {
      if (reduced || index === null) cursorSlot.jump(next);
      else animRef.current = animate(cursorSlot, next, GLIDE);
    }
    setActive(next);
  };

  const pointAt = (clientX: number) => {
    const rect = plotRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return last;
    return clamp(Math.floor(((clientX - rect.left) / rect.width) * count), 0, last);
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== "mouse") event.currentTarget.setPointerCapture?.(event.pointerId);
    selectIndex(pointAt(event.clientX));
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse" || event.buttons) selectIndex(pointAt(event.clientX));
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (data.length === 0) return;
    const next = nextBarKeyIndex(event.key, index, last);
    if (next === undefined) return;
    event.preventDefault();
    selectIndex(next);
  };

  const meanY = Math.round(height - (average / (top || 1)) * (height - TOP)) + 0.5;
  const showMean = showAverage && data.length >= 2;
  const unitSuffix = formatBarUnitSuffix(unit);
  const formattedReading = formatVisualNumber(shownValue, { unit }, formatLocale);

  return (
    <div className={cn(styles.figure, className)}>
      <div className={styles.header}>
        <div className={styles.readout}>
          <ArcAnimatedCounter
            value={shownValue}
            suffix={unitSuffix}
            decimals={Number.isInteger(shownValue) ? 0 : 1}
            locale={formatLocale}
            className={styles.readoutValue}
          />
          <span className={styles.readoutMeta}>{formatBarMeta(activeItem, data.length)}</span>
        </div>
      </div>

      <div className={styles.chart} data-scrubbing={scrubbing || undefined}>
        <div ref={plotRef} className={styles.plot} style={{ height }}>
          {plotWidth > 0 ? (
            <BarPlotSvg
              data={data}
              label={label}
              ticks={ticks}
              top={top}
              height={height}
              plotWidth={plotWidth}
              meanY={meanY}
              showMean={showMean}
              activeIndex={index}
              scrubbing={scrubbing}
              cursorX={cursorX}
              reduced={reduced}
            />
          ) : null}
        </div>

        <BarGutter
          ticks={ticks}
          height={height}
          top={top}
          meanY={meanY}
          average={average}
          showMean={showMean}
          formatLocale={formatLocale}
        />

        <BarAxisLabels data={data} plotWidth={plotWidth} activeIndex={index} />

        <div
          className={styles.scrubber}
          role="slider"
          tabIndex={0}
          aria-label={label}
          aria-orientation="horizontal"
          aria-valuemin={1}
          aria-valuemax={count}
          aria-valuenow={(index ?? last) + 1}
          aria-valuetext={
            activeItem ? `${activeItem.label}: ${formattedReading}` : formattedReading
          }
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={(event) => {
            if (event.pointerType !== "mouse") selectIndex(null);
          }}
          onPointerCancel={() => selectIndex(null)}
          onPointerLeave={(event) => {
            if (event.pointerType === "mouse") selectIndex(null);
          }}
          onKeyDown={onKeyDown}
          onBlur={() => selectIndex(null)}
        />
      </div>

      <div className={styles.srOnly} role="table" aria-label={`${label} data`}>
        <div role="rowgroup">
          <div role="row">
            <span role="columnheader">Category</span>
            <span role="columnheader">{label}</span>
          </div>
        </div>
        <div role="rowgroup">
          {data.map((item) => (
            <div key={item.key} role="row">
              <span role="rowheader">{item.label}</span>
              <span role="cell">{formatVisualNumber(item.value, { unit }, formatLocale)}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
