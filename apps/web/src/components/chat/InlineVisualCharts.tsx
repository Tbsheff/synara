import type { InlineVisualBlock } from "@synara/contracts";
import {
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";

import { cn } from "~/lib/utils";
import { createResizeDragDeferral } from "~/lib/panelResize";

import {
  axisLabelIndexes,
  barDomains,
  barSpan,
  formatVisualNumber,
  isImprovement,
  niceAxisTicks,
  percentChange,
  type BarDomain,
} from "./inlineVisualBlocks.logic";
import {
  InlineVisualSurface,
  SeriesSwatch,
  seriesColor,
  toneTextClassName,
} from "./InlineVisualSurface";
import { useTranslation } from "~/i18n";

type BarChartBlock = Extract<InlineVisualBlock, { type: "bar-chart" }>;
type BarItem = BarChartBlock["items"][number];
type LineChartBlock = Extract<InlineVisualBlock, { type: "line-chart" }>;

export function InlineVisualBarChart({ block }: { readonly block: BarChartBlock }) {
  const { t, formatLocale } = useTranslation();
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  const items = useMemo(
    () =>
      block.sort === "value" ? block.items.toSorted((a, b) => b.value - a.value) : block.items,
    [block.items, block.sort],
  );
  const compared = items.some((item) => item.baseline !== undefined);
  const domains = useMemo(() => barDomains(items), [items]);
  const anyHighlight = items.some((item) => item.highlight);
  const hoveredItem = hoveredIndex !== null ? items[hoveredIndex] : undefined;

  const hoverReadout = useMemo(() => {
    if (!hoveredItem) return null;
    if (hoveredItem.baseline !== undefined) {
      const diff = hoveredItem.value - hoveredItem.baseline;
      const prefix = diff > 0 ? "+" : "";
      return `${hoveredItem.label}: ${prefix}${formatVisualNumber(diff, { unit: block.unit }, formatLocale)}`;
    }
    return `${hoveredItem.label}: ${formatVisualNumber(hoveredItem.value, { unit: block.unit }, formatLocale)}`;
  }, [hoveredItem, block.unit, formatLocale]);

  return (
    <InlineVisualSurface
      title={block.title}
      aside={
        compared || hoverReadout !== null ? (
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-chat-sm text-muted-foreground tabular-nums">
            {hoverReadout !== null ? (
              <span className="font-medium text-foreground">{hoverReadout}</span>
            ) : null}
            {compared ? (
              <>
                <span className="flex items-center gap-1.5">
                  <span aria-hidden className="h-2 w-3 rounded-full bg-[var(--chart-muted)]" />
                  {block.baselineLabel ?? t("chat:toolCallDetails_before")}
                </span>
                <span className="flex items-center gap-1.5">
                  <span aria-hidden className="h-2 w-3 rounded-full bg-[var(--chart-accent)]" />
                  {block.valueLabel ?? t("chat:toolCallDetails_after")}
                </span>
              </>
            ) : null}
          </span>
        ) : null
      }
    >
      <div
        role="list"
        className={cn(
          "flex flex-col gap-1.5 @md/visual:grid @md/visual:items-center @md/visual:gap-x-4 @md/visual:gap-y-1.5",
          compared
            ? "@md/visual:grid-cols-[fit-content(36%)_minmax(5rem,1fr)_max-content_max-content]"
            : "@md/visual:grid-cols-[fit-content(40%)_minmax(6rem,1fr)_max-content]",
        )}
        onPointerLeave={() => setHoveredIndex(null)}
      >
        {items.map((item, index) => (
          <BarRow
            key={`${item.label}:${index}`}
            item={item}
            domain={domains[index]!}
            compared={compared}
            dimmed={anyHighlight && !item.highlight}
            hovered={hoveredIndex === index}
            mutedBySiblingHover={
              items.length > 1 && hoveredIndex !== null && hoveredIndex !== index
            }
            unit={block.unit}
            better={block.better}
            onHover={() => setHoveredIndex(index)}
            onBlur={() => setHoveredIndex((previous) => (previous === index ? null : previous))}
          />
        ))}
      </div>
    </InlineVisualSurface>
  );
}

function BarRow({
  item,
  domain,
  compared,
  dimmed,
  hovered,
  mutedBySiblingHover,
  unit,
  better,
  onHover,
  onBlur,
}: {
  readonly item: BarItem;
  readonly domain: BarDomain;
  readonly compared: boolean;
  readonly dimmed: boolean;
  readonly hovered: boolean;
  readonly mutedBySiblingHover: boolean;
  readonly unit: string | undefined;
  readonly better: BarChartBlock["better"];
  readonly onHover: () => void;
  readonly onBlur: () => void;
}) {
  const { formatLocale } = useTranslation();

  const emphasized = item.highlight || compared || hovered;
  return (
    <div
      role="listitem"
      tabIndex={0}
      onPointerEnter={onHover}
      onFocus={onHover}
      onBlur={onBlur}
      className={cn(
        "grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 gap-y-1.5 rounded-lg px-2.5 py-1.5 transition-[opacity,background-color] duration-150 outline-none focus-visible:ring-1 focus-visible:ring-[var(--ring)] motion-reduce:transition-none @md/visual:grid-cols-subgrid @md/visual:items-center",
        compared ? "@md/visual:col-span-4" : "@md/visual:col-span-3",
        hovered && "bg-[var(--visual-surface-hover)]",
        mutedBySiblingHover && "opacity-60",
      )}
    >
      <span className="min-w-0 text-chat-sm text-pretty [overflow-wrap:anywhere]">
        <span
          className={cn(
            "transition-colors duration-100",
            emphasized ? "text-foreground" : "text-muted-foreground",
            (item.highlight || hovered) && "font-medium",
          )}
        >
          {item.label}
        </span>
        {item.detail ? (
          <span className="block text-muted-foreground opacity-80">{item.detail}</span>
        ) : null}
      </span>
      <span className="col-start-2 row-start-1 flex items-baseline justify-end gap-2 text-chat-sm whitespace-nowrap tabular-nums @md/visual:contents">
        <span
          className={cn(
            "text-right @md/visual:col-start-3 @md/visual:row-start-1",
            item.highlight || hovered ? "font-medium text-foreground" : "text-muted-foreground",
          )}
        >
          {item.baseline !== undefined ? (
            <>
              {formatVisualNumber(item.baseline, {}, formatLocale)} →{" "}
              <span className="font-medium text-foreground">
                {formatVisualNumber(item.value, { unit }, formatLocale)}
              </span>
            </>
          ) : (
            formatVisualNumber(item.value, { unit }, formatLocale)
          )}
        </span>
        {item.baseline !== undefined ? (
          <ChangeBadge baseline={item.baseline} value={item.value} better={better} />
        ) : null}
      </span>
      <Track
        domain={domain}
        className="col-span-2 @md/visual:col-span-1 @md/visual:col-start-2 @md/visual:row-start-1"
      >
        {item.baseline !== undefined ? (
          <BarFill value={item.baseline} domain={domain} color="var(--chart-muted)" />
        ) : null}
        <BarFill
          value={item.value}
          domain={domain}
          color={dimmed && !compared ? "var(--chart-muted)" : "var(--chart-accent)"}
        />
        {item.baseline !== undefined && item.baseline > 0 && item.value !== item.baseline ? (
          <span
            aria-hidden
            className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-[var(--background)] opacity-85"
            style={{ left: `${barSpan(item.baseline, domain).size + barSpan(0, domain).zero}%` }}
          />
        ) : null}
      </Track>
    </div>
  );
}

const MIN_BAR = "3px";

function Track({
  domain,
  className,
  children,
}: {
  readonly domain: BarDomain;
  readonly className?: string;
  readonly children: ReactNode;
}) {
  return (
    <span
      className={cn(
        "relative block h-2.5 min-w-0 overflow-hidden rounded-full bg-[var(--chart-grid)]",
        className,
      )}
    >
      {children}
      {domain.min < 0 ? (
        <span
          aria-hidden
          className="absolute inset-y-0 border-s border-foreground/40"
          style={{ left: `${barSpan(0, domain).zero}%` }}
        />
      ) : null}
    </span>
  );
}

function BarFill({
  value,
  domain,
  color,
}: {
  readonly value: number;
  readonly domain: BarDomain;
  readonly color: string;
}) {
  const span = barSpan(value, domain);
  const length = value === 0 ? "0px" : `max(${span.size}%, ${MIN_BAR})`;
  return (
    <span
      className="absolute inset-y-0 rounded-full"
      style={
        value < 0
          ? { right: `${100 - span.zero}%`, width: length, background: color }
          : { left: `${span.start}%`, width: length, background: color }
      }
    />
  );
}

function changeDecimals(change: number): number {
  const size = Math.abs(change);
  return size < 10 || (size >= 99.5 && size < 100) ? 1 : 0;
}

function ChangeBadge({
  baseline,
  value,
  better,
}: {
  readonly baseline: number;
  readonly value: number;
  readonly better: BarChartBlock["better"];
}) {
  const { formatLocale } = useTranslation();

  const change = percentChange(baseline, value);
  if (change === null) return <span className="@md/visual:col-start-4" />;
  const improved = isImprovement(change, better);
  return (
    <span
      className={cn(
        "text-chat-sm font-medium whitespace-nowrap tabular-nums @md/visual:col-start-4 @md/visual:row-start-1 @md/visual:justify-self-end",
        improved === null
          ? "text-muted-foreground"
          : toneTextClassName(improved ? "success" : "danger"),
      )}
    >
      {change > 0 ? "+" : ""}
      {formatVisualNumber(change, { decimals: changeDecimals(change), unit: "%" }, formatLocale)}
    </span>
  );
}

const PLOT_TOP = 10;
const PLOT_RIGHT_MIN = 10;
const MARKED_POINTS = 16;

interface LineChartGeometry {
  readonly ticks: readonly number[];
  readonly tickLabels: readonly string[];
  readonly tickYs: readonly number[];
  readonly plotLeft: number;
  readonly plotWidth: number;
  readonly plotHeight: number;
  readonly height: number;
  readonly count: number;
  readonly xs: readonly number[];
  readonly yAt: (value: number) => number;
  readonly labelIndexes: ReadonlySet<number>;
  readonly single: boolean;
  readonly linePaths: readonly string[];
  readonly areaPathD: string;
}

function computeLineChartGeometry(
  block: LineChartBlock,
  width: number,
  font: { readonly shorthand: string; readonly size: number },
  formatLocale: string,
): LineChartGeometry {
  const values = block.series.flatMap((series) =>
    series.values.filter((value): value is number => value !== null),
  );
  const ticks = niceAxisTicks(Math.min(...values), Math.max(...values));
  const low = ticks[0]!;
  const high = ticks[ticks.length - 1]!;
  const tickLabels = ticks.map((tick) => formatVisualNumber(tick, {}, formatLocale));
  const measure = (text: string) => measureTextWidth(text, font.shorthand, font.size);
  const plotLeft = Math.ceil(Math.max(...tickLabels.map(measure))) + 12;
  const lastLabelWidth = measure(block.labels[block.labels.length - 1] ?? "");
  const plotRight = Math.max(PLOT_RIGHT_MIN, Math.min(28, Math.ceil(lastLabelWidth * 0.15)));
  const plotWidth = Math.max(0, width - plotLeft - plotRight);
  const height = Math.round(Math.min(244, Math.max(164, width * 0.36)));
  const plotBottom = Math.ceil(font.size * 2.1);
  const plotHeight = height - PLOT_TOP - plotBottom;
  const count = block.labels.length;
  const xAt = (index: number) => plotLeft + (count === 1 ? 0 : (index / (count - 1)) * plotWidth);
  const yAt = (value: number) =>
    PLOT_TOP + plotHeight - ((value - low) / (high - low || 1)) * plotHeight;
  const widestLabel = Math.max(...block.labels.map(measure));
  const labelIndexes = axisLabelIndexes(count, plotWidth, widestLabel * 1.45 + 14);
  const single = block.series.length === 1;
  const linePaths = block.series.map((series) => linePath(series.values, xAt, yAt));
  const areaPathD = single
    ? areaPath(block.series[0]!.values, xAt, yAt, yAt(Math.max(low, Math.min(0, high))))
    : "";
  const xs = Array.from({ length: count }, (_, index) => xAt(index));
  const tickYs = ticks.map((tick) => yAt(tick));
  return {
    ticks,
    tickLabels,
    tickYs,
    plotLeft,
    plotWidth,
    plotHeight,
    height,
    count,
    xs,
    yAt,
    labelIndexes,
    single,
    linePaths,
    areaPathD,
  };
}

function nextScrubIndex(
  key: string,
  previous: number | null,
  count: number,
): number | null | undefined {
  switch (key) {
    case "ArrowRight":
      return previous === null ? 0 : Math.min(count - 1, previous + 1);
    case "ArrowLeft":
      return previous === null ? count - 1 : Math.max(0, previous - 1);
    case "Home":
      return 0;
    case "End":
      return count - 1;
    case "Escape":
      return null;
    default:
      return undefined;
  }
}

function LineChartLegend({
  block,
  hoveredSeries,
  onHoverSeries,
}: {
  readonly block: LineChartBlock;
  readonly hoveredSeries: number | null;
  readonly onHoverSeries: (index: number | null) => void;
}) {
  if (block.series.length <= 1 && !block.unit) return null;
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
      {block.series.length > 1
        ? block.series.map((series, index) => (
            <button
              key={series.name}
              type="button"
              onPointerEnter={() => onHoverSeries(index)}
              onPointerLeave={() => onHoverSeries(null)}
              onFocus={() => onHoverSeries(index)}
              onBlur={() => onHoverSeries(null)}
              className={cn(
                "inline-visual-press inline-visual-hit-target-y flex cursor-pointer items-center gap-1.5 rounded-md px-1.5 py-0.5 text-chat-sm whitespace-nowrap text-muted-foreground hover:bg-[var(--visual-surface-hover)] hover:text-foreground focus-visible:outline-2 focus-visible:outline-[var(--ring)]",
                hoveredSeries !== null && hoveredSeries !== index && "opacity-40",
              )}
            >
              <SeriesSwatch index={index} />
              {series.name}
            </button>
          ))
        : null}
      {block.unit ? (
        <span className="text-ui-xs text-muted-foreground/80">({block.unit})</span>
      ) : null}
    </span>
  );
}

function LineChartTooltip({
  block,
  hover,
  hoverX,
  width,
  hoveredSeries,
  singleDelta,
  formatLocale,
}: {
  readonly block: LineChartBlock;
  readonly hover: number;
  readonly hoverX: number;
  readonly width: number;
  readonly hoveredSeries: number | null;
  readonly singleDelta: string | null;
  readonly formatLocale: string;
}) {
  return (
    <div
      className="inline-visual-popover pointer-events-none absolute top-1 z-10 max-w-[min(16rem,72%)] min-w-28 rounded-xl bg-popover/95 px-3 py-2 backdrop-blur-xs"
      style={hoverX > width / 2 ? { right: width - hoverX + 12 } : { left: hoverX + 12 }}
    >
      <div className="mb-1 flex items-baseline justify-between gap-3">
        <span className="text-ui-xs font-medium text-muted-foreground">{block.labels[hover]}</span>
        {singleDelta !== null ? (
          <span className="text-ui-2xs text-muted-foreground tabular-nums">{singleDelta}</span>
        ) : null}
      </div>
      {block.series.map((series, seriesIndex) => (
        <div
          key={series.name}
          className={cn(
            "flex items-center gap-2",
            hoveredSeries !== null && hoveredSeries !== seriesIndex && "opacity-45",
          )}
        >
          {block.series.length > 1 ? <SeriesSwatch index={seriesIndex} /> : null}
          {block.series.length > 1 ? (
            <span className="min-w-0 flex-1 truncate text-muted-foreground">{series.name}</span>
          ) : null}
          <span className="font-semibold whitespace-nowrap text-foreground tabular-nums">
            {formatVisualNumber(
              series.values[hover] ?? Number.NaN,
              { unit: block.unit },
              formatLocale,
            )}
          </span>
        </div>
      ))}
    </div>
  );
}

export function InlineVisualLineChart({ block }: { readonly block: LineChartBlock }) {
  const { formatLocale } = useTranslation();

  const containerRef = useRef<HTMLDivElement>(null);
  const gradientId = useId();
  const [width, setWidth] = useState(0);
  const [font, setFont] = useState({ shorthand: "", size: 13 });
  const [hover, setHover] = useState<number | null>(null);
  const [hoveredSeries, setHoveredSeries] = useState<number | null>(null);

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (container === null) return;
    const readFont = () => {
      const style = getComputedStyle(container);
      const size = Number.parseFloat(style.fontSize) || 13;
      setFont((previous) =>
        previous.shorthand === style.font && previous.size === size
          ? previous
          : { shorthand: style.font, size },
      );
    };
    setWidth(container.clientWidth);
    readFont();
    let latestWidth = container.clientWidth;
    let rafId: number | null = null;
    const commitWidth = () => {
      rafId = null;
      const next = Math.round(latestWidth);
      setWidth((previous) => (previous === next ? previous : next));
    };
    const deferred = createResizeDragDeferral(() => {
      if (rafId === null) {
        rafId = window.requestAnimationFrame(commitWidth);
      }
    });
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return;
      latestWidth = entry.contentRect.width;
      deferred.run();
    });
    observer.observe(container);
    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      observer.disconnect();
      deferred.dispose();
    };
  }, []);

  const geometry = useMemo(
    () => computeLineChartGeometry(block, width, font, formatLocale),
    [block, width, font, formatLocale],
  );
  const {
    ticks,
    tickLabels,
    tickYs,
    plotLeft,
    plotWidth,
    plotHeight,
    height,
    count,
    xs,
    yAt,
    labelIndexes,
    single,
    linePaths,
    areaPathD,
  } = geometry;

  const x = (index: number) => xs[index] ?? plotLeft;

  const onPointerMove = (event: PointerEvent<SVGSVGElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    const offset = event.clientX - bounds.left - plotLeft;
    const index = Math.round((offset / (plotWidth || 1)) * (count - 1));
    setHover(Math.min(count - 1, Math.max(0, index)));
  };

  const onKeyDown = (event: KeyboardEvent<SVGSVGElement>) => {
    const next = nextScrubIndex(event.key, hover, count);
    if (next === undefined) return;
    if (event.key !== "Escape") event.preventDefault();
    setHover(next);
  };

  const singleDelta = useMemo(() => {
    if (!single || hover === null || hover === 0) return null;
    const current = block.series[0]?.values[hover];
    const previous = block.series[0]?.values[hover - 1];
    if (typeof current !== "number" || typeof previous !== "number") return null;
    const diff = current - previous;
    return `${diff > 0 ? "+" : ""}${formatVisualNumber(diff, { unit: block.unit }, formatLocale)}`;
  }, [single, hover, block.series, block.unit, formatLocale]);

  return (
    <InlineVisualSurface
      title={block.title}
      aside={
        <LineChartLegend
          block={block}
          hoveredSeries={hoveredSeries}
          onHoverSeries={setHoveredSeries}
        />
      }
    >
      <div ref={containerRef} className="relative text-chat-sm [contain:layout_style]">
        {width > 0 ? (
          <svg
            width={width}
            height={height}
            viewBox={`0 0 ${width} ${height}`}
            tabIndex={0}
            className="block touch-pan-y overflow-visible rounded-lg outline-none focus-visible:ring-1 focus-visible:ring-[var(--ring)]"
            role="img"
            aria-label={block.title ?? block.series.map((series) => series.name).join(", ")}
            onPointerMove={onPointerMove}
            onPointerLeave={() => setHover(null)}
            onKeyDown={onKeyDown}
            onBlur={() => setHover(null)}
          >
            {single ? (
              <defs>
                <linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0%" stopColor={seriesColor(0)} stopOpacity={0.18} />
                  <stop offset="100%" stopColor={seriesColor(0)} stopOpacity={0} />
                </linearGradient>
              </defs>
            ) : null}
            {ticks.map((tick, index) => {
              const ty = tickYs[index]!;
              const isBase = index === 0 || tick === 0;
              return (
                <g key={tick}>
                  <line
                    x1={plotLeft}
                    x2={plotLeft + plotWidth}
                    y1={ty}
                    y2={ty}
                    stroke={isBase ? "var(--rule)" : "var(--chart-grid)"}
                    strokeDasharray={isBase ? undefined : "2 3"}
                  />
                  <text
                    x={plotLeft - 10}
                    y={ty}
                    dy="0.32em"
                    textAnchor="end"
                    className="fill-muted-foreground tabular-nums"
                  >
                    {tickLabels[index]}
                  </text>
                </g>
              );
            })}
            {block.labels.map((label, index) =>
              labelIndexes.has(index) ? (
                <text
                  key={`${label}:${index}`}
                  x={x(index)}
                  y={height - font.size * 0.45}
                  textAnchor={index === 0 ? "start" : index === count - 1 ? "end" : "middle"}
                  className={cn(
                    "transition-colors duration-100",
                    hover === index ? "fill-foreground font-medium" : "fill-muted-foreground",
                  )}
                >
                  {label}
                </text>
              ) : null,
            )}
            {single ? <path d={areaPathD} fill={`url(#${gradientId})`} /> : null}
            {block.series.map((series, seriesIndex) => (
              <path
                key={series.name}
                d={linePaths[seriesIndex]}
                fill="none"
                stroke={seriesColor(seriesIndex)}
                strokeOpacity={hoveredSeries !== null && hoveredSeries !== seriesIndex ? 0.22 : 1}
                strokeWidth={hoveredSeries === seriesIndex ? 2.5 : 2}
                strokeLinejoin="round"
                strokeLinecap="round"
                className="transition-[stroke-opacity,stroke-width] duration-150 motion-reduce:transition-none"
              />
            ))}
            {count <= MARKED_POINTS
              ? block.series.map((series, seriesIndex) => (
                  <path
                    key={series.name}
                    d={pointsPath(series.values, x, yAt, 2.5, hover)}
                    fill={seriesColor(seriesIndex)}
                    fillOpacity={hoveredSeries !== null && hoveredSeries !== seriesIndex ? 0.22 : 1}
                  />
                ))
              : null}
            {hover !== null ? (
              <g>
                <line
                  x1={x(hover)}
                  x2={x(hover)}
                  y1={PLOT_TOP}
                  y2={PLOT_TOP + plotHeight}
                  stroke="var(--rule)"
                  strokeDasharray="3 3"
                />
                {block.series.map((series, seriesIndex) => {
                  const value = series.values[hover];
                  return typeof value !== "number" ? null : (
                    <g
                      key={series.name}
                      style={{
                        opacity: hoveredSeries !== null && hoveredSeries !== seriesIndex ? 0.28 : 1,
                      }}
                    >
                      <circle
                        cx={x(hover)}
                        cy={yAt(value)}
                        r={7}
                        fill={seriesColor(seriesIndex)}
                        fillOpacity={0.18}
                      />
                      <circle
                        cx={x(hover)}
                        cy={yAt(value)}
                        r={3.5}
                        fill="var(--background)"
                        stroke={seriesColor(seriesIndex)}
                        strokeWidth={2}
                      />
                    </g>
                  );
                })}
              </g>
            ) : null}
          </svg>
        ) : (
          <div style={{ height: 164 }} />
        )}
        {hover !== null ? (
          <LineChartTooltip
            block={block}
            hover={hover}
            hoverX={x(hover)}
            width={width}
            hoveredSeries={hoveredSeries}
            singleDelta={singleDelta}
            formatLocale={formatLocale}
          />
        ) : null}
      </div>
    </InlineVisualSurface>
  );
}

function pointsPath(
  values: ReadonlyArray<number | null>,
  x: (index: number) => number,
  y: (value: number) => number,
  r: number,
  skip: number | null,
): string {
  let path = "";
  values.forEach((value, index) => {
    if (value === null || index === skip) return;
    const cx = x(index);
    const cy = y(value);
    path += `M${(cx - r).toFixed(1)},${cy.toFixed(1)}a${r},${r} 0 1,0 ${2 * r},0a${r},${r} 0 1,0 ${-2 * r},0`;
  });
  return path;
}

let measureContext: CanvasRenderingContext2D | null | undefined;
const TEXT_WIDTH_CACHE_MAX = 512;
const textWidthCache = new Map<string, number>();

function measureTextWidth(text: string, font: string, size: number): number {
  const key = `${font}\x1f${size}\x1f${text}`;
  const cached = textWidthCache.get(key);
  if (cached !== undefined) return cached;

  measureContext ??= document.createElement("canvas").getContext("2d");
  const measured =
    measureContext === null || font === ""
      ? text.length * size * 0.6
      : ((measureContext.font = font), measureContext.measureText(text).width);

  if (textWidthCache.size >= TEXT_WIDTH_CACHE_MAX) {
    const oldest = textWidthCache.keys().next().value;
    if (oldest !== undefined) textWidthCache.delete(oldest);
  }
  textWidthCache.set(key, measured);
  return measured;
}

function areaPath(
  values: ReadonlyArray<number | null>,
  x: (index: number) => number,
  y: (value: number) => number,
  baseline: number,
): string {
  let path = "";
  let runStart: number | null = null;
  const close = (end: number) => {
    if (runStart === null) return;
    path += `L${x(end).toFixed(1)},${baseline.toFixed(1)}L${x(runStart).toFixed(1)},${baseline.toFixed(1)}Z`;
    runStart = null;
  };
  values.forEach((value, index) => {
    if (value === null) {
      close(index - 1);
      return;
    }
    path += `${runStart === null ? "M" : "L"}${x(index).toFixed(1)},${y(value).toFixed(1)}`;
    runStart ??= index;
  });
  close(values.length - 1);
  return path;
}

function linePath(
  values: ReadonlyArray<number | null>,
  x: (index: number) => number,
  y: (value: number) => number,
): string {
  let path = "";
  let drawing = false;
  values.forEach((value, index) => {
    if (value === null) {
      drawing = false;
      return;
    }
    path += `${drawing ? "L" : "M"}${x(index).toFixed(1)},${y(value).toFixed(1)}`;
    drawing = true;
  });
  return path;
}
