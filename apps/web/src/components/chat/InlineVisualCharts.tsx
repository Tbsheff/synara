import type { InlineVisualBlock } from "@synara/contracts";
import { useMemo, useState, type ReactNode } from "react";

import { useTranslation } from "~/i18n";
import { cn } from "~/lib/utils";
import { ArcBarChart } from "./arc/ArcBarChart";
import { ArcLineChart } from "./arc/ArcLineChart";
import {
  barDomains,
  barSpan,
  formatVisualNumber,
  isImprovement,
  percentChange,
  type BarDomain,
} from "./inlineVisualBlocks.logic";
import { InlineVisualSurface, toneTextClassName } from "./InlineVisualSurface";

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
  const hasNegative = items.some((item) => item.value < 0);
  const hasLongLabels = items.some((item) => item.label.length > 14);

  const useVerticalArcBars =
    !compared && !hasNegative && !hasLongLabels && items.length >= 2 && items.length <= 24;

  const arcData = useMemo(
    () =>
      items.map((item, index) => ({
        key: `${item.label}:${index}`,
        label: item.label,
        value: item.value,
        highlight: item.highlight,
        detail: item.detail,
      })),
    [items],
  );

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

  if (useVerticalArcBars) {
    return (
      <InlineVisualSurface title={block.title}>
        <ArcBarChart
          data={arcData}
          label={block.title ?? t("chat:visualValue")}
          unit={block.unit}
        />
      </InlineVisualSurface>
    );
  }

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
        "grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 gap-y-1.5 rounded-lg px-2 py-1.5 transition-[opacity,background-color] duration-150 outline-none focus-visible:ring-1 focus-visible:ring-[var(--ring)] motion-reduce:transition-none @md/visual:grid-cols-subgrid @md/visual:items-center",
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

export function InlineVisualLineChart({ block }: { readonly block: LineChartBlock }) {
  const arcSeries = useMemo(
    () =>
      block.series.map((series, index) => ({
        key: `${series.name}:${index}`,
        label: series.name,
        values: series.values,
      })),
    [block.series],
  );
  const label = block.title ?? block.series.map((series) => series.name).join(", ");

  return (
    <InlineVisualSurface title={block.title}>
      <ArcLineChart labels={block.labels} series={arcSeries} label={label} unit={block.unit} />
    </InlineVisualSurface>
  );
}
