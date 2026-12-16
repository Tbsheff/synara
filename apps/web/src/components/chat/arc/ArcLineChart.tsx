import {
  AnimatePresence,
  animate,
  motion,
  useMotionValue,
  useMotionValueEvent,
  useReducedMotion,
  useSpring,
  useTransform,
  type MotionValue,
} from "motion/react";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type RefObject,
} from "react";

import { useTranslation } from "~/i18n";
import { cn } from "~/lib/utils";
import { formatVisualNumber, niceAxisTicks } from "../inlineVisualBlocks.logic";
import { seriesColor } from "../InlineVisualSurface";
import { motionTokens, physicalSpring } from "./motion-tokens";
import styles from "./ArcLineChart.module.css";

export interface ArcLineSeries {
  readonly key: string;
  readonly label: string;
  readonly values: ReadonlyArray<number | null>;
}

export interface ArcLineChartProps {
  readonly labels: ReadonlyArray<string>;
  readonly series: ReadonlyArray<ArcLineSeries>;
  readonly label: string;
  readonly unit?: string | undefined;
  readonly height?: number;
  readonly className?: string;
}

type SegmentPoint = readonly [x: number, value: number];
type SeriesSegments = ReadonlyArray<ReadonlyArray<SegmentPoint>>;

const TOP = 12;
const GAP = 14;
const SETTLE = physicalSpring(motionTokens.spring.smooth);
const GLIDE = physicalSpring(motionTokens.spring.snappy, 0.0001);
const FOLLOW = { stiffness: GLIDE.stiffness, damping: GLIDE.damping, restDelta: 0.01 };
const FADE_FAST = {
  duration: motionTokens.duration.instant,
  ease: [...motionTokens.ease.standard],
} as const;

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

function monotoneRun(run: ReadonlyArray<readonly [number, number]>): SegmentPoint[] {
  if (run.length <= 2) return [...run];

  const count = run.length;
  const slopes: number[] = [];
  for (let i = 0; i < count - 1; i += 1) {
    const dx = run[i + 1]![0] - run[i]![0] || 1e-6;
    slopes.push((run[i + 1]![1] - run[i]![1]) / dx);
  }
  const tangents = Array.from({ length: count }, () => 0);
  tangents[0] = slopes[0]!;
  tangents[count - 1] = slopes[count - 2]!;
  for (let i = 1; i < count - 1; i += 1) {
    const s0 = slopes[i - 1]!;
    const s1 = slopes[i]!;
    tangents[i] =
      Math.sign(s0) === Math.sign(s1)
        ? Math.sign(s0) * Math.min(Math.abs(s0), Math.abs(s1), Math.abs(s0 + s1) / 2)
        : 0;
  }

  const samplesPerSpan = Math.max(2, Math.min(12, Math.round(140 / (count - 1))));
  const out: SegmentPoint[] = [];
  for (let i = 0; i < count - 1; i += 1) {
    const [x0, y0] = run[i]!;
    const [x1, y1] = run[i + 1]!;
    const h = x1 - x0;
    const low = Math.min(y0, y1);
    const high = Math.max(y0, y1);
    for (let s = 0; s < samplesPerSpan; s += 1) {
      const t = s / samplesPerSpan;
      const t2 = t * t;
      const t3 = t2 * t;
      const y =
        (2 * t3 - 3 * t2 + 1) * y0 +
        (t3 - 2 * t2 + t) * h * tangents[i]! +
        (3 * t2 - 2 * t3) * y1 +
        (t3 - t2) * h * tangents[i + 1]!;
      out.push([x0 + t * h, clamp(y, low, high)]);
    }
  }
  out.push(run[count - 1]!);
  return out;
}

function segmentsFor(values: ReadonlyArray<number | null>): SeriesSegments {
  const last = Math.max(1, values.length - 1);
  const runs: Array<Array<readonly [number, number]>> = [];
  let current: Array<readonly [number, number]> = [];
  values.forEach((value, index) => {
    if (value === null || !Number.isFinite(value)) {
      if (current.length > 0) {
        runs.push(current);
        current = [];
      }
      return;
    }
    current.push([values.length === 1 ? 0.5 : index / last, value]);
  });
  if (current.length > 0) runs.push(current);
  return runs.map(monotoneRun);
}

function valueAtSegments(segments: SeriesSegments, x: number): number | null {
  for (const run of segments) {
    if (run.length === 0) continue;
    const first = run[0]!;
    const last = run[run.length - 1]!;
    if (x < first[0] - 1e-4 || x > last[0] + 1e-4) continue;
    if (run.length === 1) return first[1];
    let lo = 0;
    let hi = run.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (run[mid]![0] < x) lo = mid;
      else hi = mid;
    }
    const [x0, y0] = run[lo]!;
    const [x1, y1] = run[hi]!;
    return x1 === x0 ? y1 : y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
  }
  return null;
}

function axisPicks(count: number, width: number): number[] {
  if (count <= 0 || width <= 0) return [];
  if (count === 1) return [0];
  const room = Math.max(2, Math.floor(width / 72));
  const stride = Math.ceil(count / room);
  const picks: number[] = [];
  for (let i = count - 1; i >= 0; i -= stride) picks.push(i);
  picks.reverse();
  if (picks[0] !== 0 && picks[0]! >= stride) picks.unshift(0);
  return picks;
}

function computeVisibleTicks(visible: ReadonlyArray<ArcLineSeries>) {
  const nums: number[] = [];
  for (const entry of visible) {
    for (const value of entry.values) {
      if (typeof value === "number" && Number.isFinite(value)) nums.push(value);
    }
  }
  if (nums.length === 0) return { min: 0, max: 100, ticks: [0, 50, 100] };
  const ticks = niceAxisTicks(Math.min(...nums), Math.max(...nums), 4);
  return { min: ticks[0]!, max: ticks[ticks.length - 1]!, ticks };
}

function nextScrubIndex(
  key: string,
  previous: number | null,
  count: number,
): number | null | undefined {
  if (count <= 0) return undefined;
  const last = count - 1;
  switch (key) {
    case "ArrowRight":
    case "ArrowUp":
      return previous === null ? 0 : Math.min(last, previous + 1);
    case "ArrowLeft":
    case "ArrowDown":
      return previous === null ? last : Math.max(0, previous - 1);
    case "Home":
      return 0;
    case "End":
      return last;
    case "Escape":
      return null;
    default:
      return undefined;
  }
}

type ScaleValues = { readonly min: MotionValue<number>; readonly max: MotionValue<number> };

function useRowY(value: number, scale: ScaleValues, height: number) {
  return useTransform(() => {
    const span = scale.max.get() - scale.min.get() || 1;
    return Math.round(TOP + (1 - (value - scale.min.get()) / span) * (height - TOP)) + 0.5;
  });
}

function Gridline({
  value,
  scale,
  height,
}: {
  readonly value: number;
  readonly scale: ScaleValues;
  readonly height: number;
}) {
  const y = useRowY(value, scale, height);
  return (
    <motion.line
      className={styles.grid}
      x1={0}
      x2="100%"
      y1={y}
      y2={y}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, transition: FADE_FAST }}
      transition={{
        duration: motionTokens.duration.standard,
        ease: [...motionTokens.ease.standard],
      }}
    />
  );
}

function TickLabel({
  value,
  scale,
  height,
  format,
}: {
  readonly value: number;
  readonly scale: ScaleValues;
  readonly height: number;
  readonly format: (value: number) => string;
}) {
  const y = useRowY(value, scale, height);
  return (
    <motion.span
      className={styles.tick}
      style={{ y }}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, transition: FADE_FAST }}
      transition={{
        duration: motionTokens.duration.standard,
        ease: [...motionTokens.ease.standard],
      }}
    >
      <span className={styles.tickText}>{format(value)}</span>
    </motion.span>
  );
}

function LineChartTopBar({
  label,
  unit,
  series,
  hidden,
  singleSeries,
  singleLatestValue,
  scrubbing,
  activeLabel,
  formatReading,
  onToggleSeries,
}: {
  readonly label: string;
  readonly unit: string | undefined;
  readonly series: ReadonlyArray<ArcLineSeries>;
  readonly hidden: ReadonlyArray<string>;
  readonly singleSeries: boolean;
  readonly singleLatestValue: number | null | undefined;
  readonly scrubbing: boolean;
  readonly activeLabel: string;
  readonly formatReading: (value: number | null | undefined) => string;
  readonly onToggleSeries: (key: string) => void;
}) {
  if (series.length <= 1 && !unit && singleLatestValue === undefined) return null;
  return (
    <div className={styles.topBar}>
      {singleSeries && singleLatestValue !== undefined ? (
        <div className={styles.readout}>
          {!scrubbing ? (
            <span className={styles.readoutValue}>{formatReading(singleLatestValue)}</span>
          ) : null}
          <span className={styles.readoutLabel}>
            {scrubbing ? `Scrubbing · ${activeLabel}` : activeLabel}
          </span>
        </div>
      ) : null}
      {series.length > 1 || unit ? (
        <div className={styles.legend} role="group" aria-label={`${label} series`}>
          {series.length > 1
            ? series.map((entry, idx) => (
                <button
                  key={entry.key}
                  type="button"
                  className={styles.toggle}
                  aria-pressed={!hidden.includes(entry.key)}
                  onClick={() => onToggleSeries(entry.key)}
                  style={{ "--series": seriesColor(idx) } as CSSProperties}
                >
                  <span className={styles.swatch} aria-hidden="true" />
                  <span className={styles.toggleLabel}>{entry.label}</span>
                </button>
              ))
            : null}
          {unit ? <span className={styles.unitTag}>({unit})</span> : null}
        </div>
      ) : null}
    </div>
  );
}

function LineChartTooltip({
  tipRef,
  tipX,
  tipY,
  scrubbing,
  activeLabel,
  activeIdx,
  series,
  visible,
  formatReading,
}: {
  readonly tipRef: RefObject<HTMLDivElement | null>;
  readonly tipX: MotionValue<number>;
  readonly tipY: MotionValue<number>;
  readonly scrubbing: boolean;
  readonly activeLabel: string;
  readonly activeIdx: number;
  readonly series: ReadonlyArray<ArcLineSeries>;
  readonly visible: ReadonlyArray<ArcLineSeries>;
  readonly formatReading: (value: number | null | undefined) => string;
}) {
  return (
    <motion.div
      ref={tipRef}
      className={styles.tooltip}
      style={{ x: tipX, y: tipY }}
      aria-hidden={!scrubbing}
    >
      {scrubbing ? (
        <>
          <p className={styles.tipTitle}>{activeLabel}</p>
          {visible.map((entry) => {
            const idx = series.indexOf(entry);
            return (
              <p
                key={entry.key}
                className={styles.tipRow}
                style={{ "--series": seriesColor(idx) } as CSSProperties}
              >
                {series.length > 1 ? <span className={styles.tipSwatch} /> : null}
                {series.length > 1 ? <span className={styles.tipName}>{entry.label}</span> : null}
                <span className={styles.tipValue}>{formatReading(entry.values[activeIdx])}</span>
              </p>
            );
          })}
        </>
      ) : null}
    </motion.div>
  );
}

interface PainterRefs {
  readonly widthRef: RefObject<number>;
  readonly tipSizeRef: RefObject<{ w: number; h: number }>;
  readonly crosshairRef: RefObject<SVGLineElement | null>;
  readonly lineRefs: RefObject<Map<string, SVGPathElement>>;
  readonly areaRefs: RefObject<Map<string, SVGPathElement>>;
  readonly dotRefs: RefObject<Map<string, SVGCircleElement>>;
  readonly groupRefs: RefObject<Map<string, SVGGElement>>;
  readonly liveRef: RefObject<{
    series: ReadonlyArray<ArcLineSeries>;
    hidden: ReadonlyArray<string>;
    segmentsByKey: Map<string, SeriesSegments>;
    singleSeries: boolean;
  }>;
}

function paintLineChartFrame(
  refs: PainterRefs,
  height: number,
  lo: number,
  hi: number,
  at: number,
  tipTargetX: MotionValue<number>,
  tipTargetY: MotionValue<number>,
) {
  const w = refs.widthRef.current;
  if (w <= 0) return;
  const { series, hidden, segmentsByKey, singleSeries } = refs.liveRef.current;
  const span = hi - lo || 1;
  const toY = (value: number) => TOP + (1 - (value - lo) / span) * (height - TOP);
  const baselineY = toY(clamp(0, lo, hi));
  const dotYs: number[] = [];

  for (const entry of series) {
    const segs = segmentsByKey.get(entry.key) ?? [];
    const isHidden = hidden.includes(entry.key);
    const linePath = segs
      .map((run) =>
        run.length === 1
          ? `M${(run[0]![0] * w).toFixed(1)},${toY(run[0]![1]).toFixed(1)}h0.1`
          : `M${run.map(([rx, rv]) => `${(rx * w).toFixed(1)},${toY(rv).toFixed(1)}`).join("L")}`,
      )
      .join("");
    refs.lineRefs.current.get(entry.key)?.setAttribute("d", linePath);

    if (singleSeries) {
      const areaPath = segs
        .filter((run) => run.length >= 2)
        .map((run) => {
          const pts = run
            .map(([rx, rv]) => `${(rx * w).toFixed(1)},${toY(rv).toFixed(1)}`)
            .join("L");
          const startX = (run[0]![0] * w).toFixed(1);
          const endX = (run[run.length - 1]![0] * w).toFixed(1);
          return `M${pts}L${endX},${baselineY.toFixed(1)}L${startX},${baselineY.toFixed(1)}Z`;
        })
        .join("");
      refs.areaRefs.current.get(entry.key)?.setAttribute("d", areaPath);
    }

    const group = refs.groupRefs.current.get(entry.key);
    if (group) group.style.opacity = isHidden ? "0" : "1";

    const dot = refs.dotRefs.current.get(entry.key);
    if (dot) {
      const val = valueAtSegments(segs, at);
      if (val !== null && !isHidden) {
        const cy = toY(val);
        dot.setAttribute("cx", (at * w).toFixed(1));
        dot.setAttribute("cy", cy.toFixed(1));
        dot.style.visibility = "visible";
        dotYs.push(cy);
      } else {
        dot.style.visibility = "hidden";
      }
    }
  }

  const cx = Math.round(at * w) + 0.5;
  refs.crosshairRef.current?.setAttribute("x1", String(cx));
  refs.crosshairRef.current?.setAttribute("x2", String(cx));

  const { w: tw, h: th } = refs.tipSizeRef.current;
  let x = cx + GAP;
  if (x + tw > w) x = cx - GAP - tw;
  tipTargetX.set(clamp(x, 0, Math.max(0, w - tw)));
  const middle = dotYs.length
    ? dotYs.reduce((sum, value) => sum + value, 0) / dotYs.length
    : height / 2;
  tipTargetY.set(clamp(middle - th / 2, 0, Math.max(0, height - th)));
}

export function ArcLineChart({
  labels,
  series,
  label,
  unit,
  height: heightProp,
  className,
}: ArcLineChartProps) {
  const height = heightProp ?? 204;
  const { formatLocale } = useTranslation();
  const reduced = useReducedMotion() ?? false;
  const plotRef = useRef<HTMLDivElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const crosshairRef = useRef<SVGLineElement>(null);
  const lineRefs = useRef(new Map<string, SVGPathElement>());
  const areaRefs = useRef(new Map<string, SVGPathElement>());
  const dotRefs = useRef(new Map<string, SVGCircleElement>());
  const groupRefs = useRef(new Map<string, SVGGElement>());
  const cursorAnimRef = useRef<{ stop: () => void } | null>(null);

  const count = labels.length;
  const last = Math.max(0, count - 1);
  const empty = count === 0;
  const singleSeries = series.length === 1;

  const [hidden, setHidden] = useState<string[]>([]);
  const [active, setActive] = useState<number | null>(null);
  const [plotWidth, setPlotWidth] = useState(0);

  const visible = useMemo(
    () => series.filter((entry) => !hidden.includes(entry.key)),
    [series, hidden],
  );
  const allHidden = !empty && visible.length === 0;
  const index = active === null || empty ? null : Math.min(active, last);
  const scrubbing = index !== null && !allHidden;

  const segmentsByKey = useMemo(
    () => new Map(series.map((entry) => [entry.key, segmentsFor(entry.values)])),
    [series],
  );
  const ticksInfo = useMemo(() => computeVisibleTicks(visible), [visible]);

  const scaleMin = useMotionValue(ticksInfo.min);
  const scaleMax = useMotionValue(ticksInfo.max);
  const scale = useMemo(() => ({ min: scaleMin, max: scaleMax }), [scaleMin, scaleMax]);

  const widthRef = useRef(0);
  const tipSizeRef = useRef({ w: 140, h: 64 });
  const cursor = useMotionValue(1);
  const tipTargetX = useMotionValue(0);
  const tipTargetY = useMotionValue(0);
  const tipSpringX = useSpring(tipTargetX, FOLLOW);
  const tipSpringY = useSpring(tipTargetY, FOLLOW);
  const liveRef = useRef({ series, hidden, segmentsByKey, singleSeries });

  const paint = useCallback(() => {
    paintLineChartFrame(
      { widthRef, tipSizeRef, crosshairRef, lineRefs, areaRefs, dotRefs, groupRefs, liveRef },
      height,
      scaleMin.get(),
      scaleMax.get(),
      cursor.get(),
      tipTargetX,
      tipTargetY,
    );
  }, [cursor, height, scaleMax, scaleMin, tipTargetX, tipTargetY]);

  useLayoutEffect(() => {
    liveRef.current = { series, hidden, segmentsByKey, singleSeries };
    paint();
  }, [series, hidden, segmentsByKey, singleSeries, paint]);

  useMotionValueEvent(cursor, "change", paint);
  useMotionValueEvent(scaleMin, "change", paint);
  useMotionValueEvent(scaleMax, "change", paint);

  useLayoutEffect(() => {
    const plot = plotRef.current;
    const tip = tipRef.current;
    if (!plot) return;
    const read = () => {
      widthRef.current = plot.clientWidth;
      setPlotWidth(plot.clientWidth);
      if (tip) tipSizeRef.current = { w: tip.offsetWidth || 140, h: tip.offsetHeight || 64 };
      paint();
    };
    read();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(read);
    observer.observe(plot);
    if (tip) observer.observe(tip);
    return () => {
      observer.disconnect();
      cursorAnimRef.current?.stop();
    };
  }, [paint]);

  useEffect(() => {
    if (reduced) {
      scaleMin.jump(ticksInfo.min);
      scaleMax.jump(ticksInfo.max);
      return;
    }
    const controls = [
      animate(scaleMin, ticksInfo.min, SETTLE),
      animate(scaleMax, ticksInfo.max, SETTLE),
    ];
    return () => controls.forEach((control) => control.stop());
  }, [reduced, scaleMax, scaleMin, ticksInfo.max, ticksInfo.min]);

  const selectIndex = (next: number | null) => {
    cursorAnimRef.current?.stop();
    if (next !== null) {
      const to = last > 0 ? next / last : 0.5;
      if (reduced || index === null) {
        cursor.jump(to);
        tipSpringX.jump(tipTargetX.get());
        tipSpringY.jump(tipTargetY.get());
      } else {
        cursorAnimRef.current = animate(cursor, to, GLIDE);
      }
    }
    setActive(next);
  };

  const toggleSeries = (key: string) => {
    setHidden((previous) =>
      previous.includes(key) ? previous.filter((item) => item !== key) : [...previous, key],
    );
  };

  const pointAt = (clientX: number) => {
    const rect = plotRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || last < 1) return 0;
    return clamp(Math.round(((clientX - rect.left) / rect.width) * last), 0, last);
  };

  const onPointerMove = (event: PointerEvent<SVGSVGElement>) => {
    if (!empty && (event.pointerType === "mouse" || event.buttons)) {
      selectIndex(pointAt(event.clientX));
    }
  };

  const onPointerDown = (event: PointerEvent<SVGSVGElement>) => {
    if (empty) return;
    if (event.pointerType !== "mouse") event.currentTarget.setPointerCapture?.(event.pointerId);
    selectIndex(pointAt(event.clientX));
  };

  const onKeyDown = (event: KeyboardEvent<SVGSVGElement>) => {
    const next = nextScrubIndex(event.key, index, count);
    if (next === undefined) return;
    if (event.key !== "Escape") event.preventDefault();
    selectIndex(next);
  };

  const formatTick = useCallback(
    (value: number) => formatVisualNumber(value, {}, formatLocale),
    [formatLocale],
  );
  const formatReading = (value: number | null | undefined) =>
    formatVisualNumber(value ?? Number.NaN, { unit }, formatLocale);

  const activeIdx = index ?? last;
  const activeLabel = labels[activeIdx] ?? "";
  const picks = useMemo(() => axisPicks(count, plotWidth), [count, plotWidth]);
  const tipX = reduced ? tipTargetX : tipSpringX;
  const tipY = reduced ? tipTargetY : tipSpringY;
  const singleLatestValue =
    singleSeries && !allHidden ? series[0]?.values[index ?? last] : undefined;

  return (
    <div className={cn(styles.figure, className)}>
      <LineChartTopBar
        label={label}
        unit={unit}
        series={series}
        hidden={hidden}
        singleSeries={singleSeries}
        singleLatestValue={singleLatestValue}
        scrubbing={scrubbing}
        activeLabel={activeLabel}
        formatReading={formatReading}
        onToggleSeries={toggleSeries}
      />

      <div className={styles.chart} data-scrubbing={scrubbing || undefined}>
        <div ref={plotRef} className={styles.plot} style={{ height }}>
          <svg
            className={styles.svg}
            width="100%"
            height={height}
            tabIndex={empty ? -1 : 0}
            role="img"
            aria-label={label}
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
          >
            <AnimatePresence initial={false}>
              {ticksInfo.ticks.slice(1).map((tick) => (
                <Gridline key={tick} value={tick} scale={scale} height={height} />
              ))}
            </AnimatePresence>
            <line
              className={styles.baseline}
              x1={0}
              x2="100%"
              y1={height - 0.5}
              y2={height - 0.5}
            />
            <line ref={crosshairRef} className={styles.crosshair} y1={TOP - 4} y2={height} />
            <g>
              {series.map((entry, idx) => (
                <g
                  key={entry.key}
                  ref={(node) => {
                    if (node) groupRefs.current.set(entry.key, node);
                    else groupRefs.current.delete(entry.key);
                  }}
                  style={{ "--series": seriesColor(idx) } as CSSProperties}
                >
                  {singleSeries ? (
                    <path
                      ref={(node) => {
                        if (node) areaRefs.current.set(entry.key, node);
                        else areaRefs.current.delete(entry.key);
                      }}
                      className={styles.area}
                    />
                  ) : null}
                  <path
                    ref={(node) => {
                      if (node) lineRefs.current.set(entry.key, node);
                      else lineRefs.current.delete(entry.key);
                    }}
                    className={styles.line}
                  />
                </g>
              ))}
            </g>
            {series.map((entry, idx) => (
              <circle
                key={entry.key}
                ref={(node) => {
                  if (node) dotRefs.current.set(entry.key, node);
                  else dotRefs.current.delete(entry.key);
                }}
                className={styles.dot}
                r={4}
                data-hidden={hidden.includes(entry.key) || undefined}
                style={{ "--series": seriesColor(idx) } as CSSProperties}
              />
            ))}
          </svg>

          <LineChartTooltip
            tipRef={tipRef}
            tipX={tipX}
            tipY={tipY}
            scrubbing={scrubbing}
            activeLabel={activeLabel}
            activeIdx={activeIdx}
            series={series}
            visible={visible}
            formatReading={formatReading}
          />

          {allHidden ? <p className={styles.message}>Choose a series to show</p> : null}
        </div>

        <div className={styles.gutter} aria-hidden="true">
          <AnimatePresence initial={false}>
            {ticksInfo.ticks.map((tick) => (
              <TickLabel
                key={tick}
                value={tick}
                scale={scale}
                height={height}
                format={formatTick}
              />
            ))}
          </AnimatePresence>
        </div>

        <div className={styles.axis} aria-hidden="true">
          {picks.map((at) => {
            const share = last > 0 ? at / last : 0.5;
            return (
              <span
                key={`${labels[at]}:${at}`}
                className={cn(styles.axisLabel, index === at && styles.axisLabelActive)}
                style={{ left: `${share * 100}%`, transform: `translateX(${-share * 100}%)` }}
              >
                {labels[at]}
              </span>
            );
          })}
        </div>
      </div>

      {!empty ? (
        <div
          className={styles.srOnly}
          role="region"
          aria-label={`${label}: ${labels.map((pointLabel, rowIndex) => `${pointLabel} ${visible.map((entry) => `${entry.label} ${formatReading(entry.values[rowIndex])}`).join(", ")}`).join("; ")}`}
        />
      ) : null}
    </div>
  );
}
