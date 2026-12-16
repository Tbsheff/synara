import {
  INLINE_VISUAL_DEFAULT_HEIGHT,
  INLINE_VISUAL_UNFRAMED_BLOCK_TYPES,
  type InlineVisualActivityPayload,
  type InlineVisualBlock,
  type InlineVisualLeafBlock,
  type InlineVisualSpec,
  type ThreadId,
} from "@synara/contracts";
import { INLINE_VISUAL_SERIES_COLORS } from "@synara/shared/inlineVisual";
import { useQuery } from "@tanstack/react-query";
import { memo, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";

import { useTheme } from "~/hooks/useTheme";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  CheckIcon,
  CircleAlertIcon,
  CircleCheckIcon,
  InfoIcon,
  Maximize2,
  MinusIcon,
  TriangleAlertIcon,
  XIcon,
} from "~/lib/icons";
import { inlineVisualQueryOptions } from "~/lib/providerReactQuery";
import { cn } from "~/lib/utils";

import ChatMarkdown from "../ChatMarkdown";
import { SegmentedPicker } from "../SegmentedPicker";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { CopyTextButton } from "../ui/copyTextButton";
import { Dialog, DialogPanel, DialogPopup, DialogTitle } from "../ui/dialog";
import { ComposerChoiceRow } from "./ComposerChoiceRow";
import { InlineVisualCalculator } from "./InlineVisualCalculator";
import { InlineVisualBarChart, InlineVisualLineChart } from "./InlineVisualCharts";
import { InlineVisualDiagram } from "./InlineVisualDiagram";
import { InlineVisualSurface, toneColor, toneTextClassName } from "./InlineVisualSurface";
import { InlineVisualTable } from "./InlineVisualTable";
import {
  decodeInlineVisualSpec,
  inlineVisualToMarkdown,
  useInlineVisualState,
} from "./inlineVisualBlocks.logic";
import { InlineVisualEmbedContext, InsideInlineVisualContext } from "./inlineVisualEmbedContext";
import { useTranslation } from "~/i18n";

export interface InlineVisualBlocksActions {
  readonly cwd: string | undefined;
  readonly onSendChoice?: ((message: string) => void) | undefined;
  readonly onOpenThread?: ((threadId: ThreadId) => void) | undefined;
}

const SERIES_STYLE_BY_THEME: Readonly<Record<"light" | "dark", CSSProperties>> = {
  light: Object.fromEntries(
    INLINE_VISUAL_SERIES_COLORS.light.map((color, index) => [`--series-${index + 2}`, color]),
  ) as CSSProperties,
  dark: Object.fromEntries(
    INLINE_VISUAL_SERIES_COLORS.dark.map((color, index) => [`--series-${index + 2}`, color]),
  ) as CSSProperties,
};

export const InlineVisualSpecView = memo(function InlineVisualSpecView({
  visualId,
  title,
  spec,
  actions,
}: {
  readonly visualId: string;
  readonly title: string;
  readonly spec: InlineVisualSpec;
  readonly actions: InlineVisualBlocksActions;
}) {
  const { resolvedTheme } = useTheme();
  const seriesStyle = SERIES_STYLE_BY_THEME[resolvedTheme];
  const isPanelled = spec.blocks.some((block) => !UNFRAMED_BLOCK_TYPES.has(block.type));
  return (
    <VisualFigure title={title} style={seriesStyle}>
      {isPanelled ? (
        <PanelledVisual
          visualId={visualId}
          title={title}
          spec={spec}
          actions={actions}
          seriesStyle={seriesStyle}
        />
      ) : (
        <div className="flex min-w-0 flex-col gap-3">
          {spec.subtitle ? (
            <p className="m-0 text-chat-sm text-pretty text-muted-foreground">{spec.subtitle}</p>
          ) : null}
          {spec.blocks.map((block, index) => (
            <Block key={index} block={block} stateKey={`${visualId}:${index}`} actions={actions} />
          ))}
          {spec.footnote ? (
            <figcaption className="m-0 text-ui-xs text-pretty text-muted-foreground">
              {spec.footnote}
            </figcaption>
          ) : null}
        </div>
      )}
    </VisualFigure>
  );
});

export function InlineVisualBlocks({
  threadId,
  visual,
  actions,
}: {
  readonly threadId: ThreadId;
  readonly visual: InlineVisualActivityPayload;
  readonly actions: InlineVisualBlocksActions;
}) {
  const { t } = useTranslation();

  const source = useQuery(inlineVisualQueryOptions({ threadId, visualId: visual.visualId }));
  const spec = useMemo(
    () => (source.data === undefined ? undefined : decodeInlineVisualSpec(source.data)),
    [source.data],
  );

  if (spec === undefined) {
    return source.isError ? (
      <BlocksNotice
        title={visual.title}
        message={t("chat:visualUnavailable")}
        {...((source.error as { retryable?: boolean } | null)?.retryable === false
          ? {}
          : { onRetry: () => void source.refetch() })}
      />
    ) : (
      <div
        role="status"
        aria-label={t("chat:loading", { value0: visual.title })}
        className="inline-visual-card animate-pulse rounded-2xl"
        style={{ height: visual.height || INLINE_VISUAL_DEFAULT_HEIGHT }}
      />
    );
  }
  if (spec === null) {
    return <BlocksNotice title={visual.title} message={t("chat:thisVisualNeedsANewerSynara")} />;
  }
  return (
    <InlineVisualSpecView
      visualId={visual.visualId}
      title={visual.title}
      spec={spec}
      actions={actions}
    />
  );
}

const UNFRAMED_BLOCK_TYPES: ReadonlySet<InlineVisualBlock["type"]> = new Set(
  INLINE_VISUAL_UNFRAMED_BLOCK_TYPES,
);

function VisualFigure({
  title,
  style,
  children,
}: {
  readonly title: string;
  readonly style: CSSProperties;
  readonly children: ReactNode;
}) {
  return (
    <figure
      className="inline-visual-blocks @container/visual m-0 flex min-w-0 flex-col gap-4 text-chat"
      style={style}
      aria-label={title}
      data-inline-visual-blocks=""
    >
      <InsideInlineVisualContext.Provider value={true}>
        <InlineVisualEmbedContext.Provider value={null}>
          {children}
        </InlineVisualEmbedContext.Provider>
      </InsideInlineVisualContext.Provider>
    </figure>
  );
}

function PanelledVisual({
  visualId,
  title,
  spec,
  actions,
  seriesStyle,
}: {
  readonly visualId: string;
  readonly title: string;
  readonly spec: InlineVisualSpec;
  readonly actions: InlineVisualBlocksActions;
  readonly seriesStyle: CSSProperties;
}) {
  const { t } = useTranslation();

  const [expanded, setExpanded] = useState(false);
  const indexed = spec.blocks.map((block, index) => ({ block, index }));
  const sections = indexed.filter((entry) => entry.block.type !== "choices");
  const panel = (inDialog: boolean) => (
    <VisualPanel
      title={title}
      spec={spec}
      inDialog={inDialog}
      onExpand={inDialog ? undefined : () => setExpanded(true)}
    >
      {sections.map(({ block, index }) => (
        <PanelSection
          key={index}
          block={block}
          stateKey={`${visualId}:${index}`}
          actions={actions}
        />
      ))}
    </VisualPanel>
  );
  return (
    <>
      {panel(false)}
      {indexed
        .filter((entry) => entry.block.type === "choices")
        .map(({ block, index }) => (
          <Block key={index} block={block} stateKey={`${visualId}:${index}`} actions={actions} />
        ))}
      <Dialog open={expanded} onOpenChange={setExpanded}>
        <DialogPopup
          className="max-w-[min(64rem,calc(100vw-2rem))] gap-0 overflow-hidden p-0"
          bottomStickOnMobile={false}
          aria-label={t("chat:expandVisual")}
        >
          <DialogPanel className="p-0" scrollFade={false}>
            <VisualFigure title={title} style={seriesStyle}>
              {panel(true)}
            </VisualFigure>
          </DialogPanel>
        </DialogPopup>
      </Dialog>
    </>
  );
}

function VisualPanel({
  title,
  spec,
  inDialog,
  onExpand,
  children,
}: {
  readonly title: string;
  readonly spec: InlineVisualSpec;
  readonly inDialog: boolean;
  readonly onExpand: (() => void) | undefined;
  readonly children: ReactNode;
}) {
  const { t } = useTranslation();

  const before = t("chat:toolCallDetails_before");
  const after = t("chat:toolCallDetails_after");
  const value = t("chat:visualValue");
  const change = t("chat:visualChange");
  const data = useMemo(
    () => inlineVisualToMarkdown(spec, title, { before, after, value, change }),
    [spec, title, before, after, value, change],
  );
  const heading =
    "m-0 min-w-0 text-chat font-semibold tracking-[-0.015em] text-balance text-foreground";
  return (
    <section
      className={cn("min-w-0 overflow-hidden", !inDialog && "inline-visual-panel rounded-2xl")}
    >
      <header className={cn("px-(--visual-inset) pt-4 pb-3", inDialog && "pe-12")}>
        {inDialog ? (
          <DialogTitle className={heading}>{title}</DialogTitle>
        ) : (
          <h3 className={heading}>{title}</h3>
        )}
        {spec.subtitle ? (
          <p className="m-0 mt-1 text-chat-sm text-pretty text-muted-foreground">{spec.subtitle}</p>
        ) : null}
      </header>
      <div className="flex flex-col divide-y divide-[var(--rule)] border-t border-[var(--rule)]">
        {children}
      </div>
      <footer className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-[var(--rule)] py-2 ps-(--visual-inset) pe-3">
        <span className="min-w-0 flex-1 basis-48 text-ui-xs text-pretty text-muted-foreground">
          {spec.footnote}
        </span>
        <span className="ms-auto flex shrink-0 items-center gap-2 text-muted-foreground">
          <CopyTextButton text={data} label={t("chat:visualData")} />
          {onExpand ? (
            <Button
              size="xs"
              variant="ghost"
              className="inline-visual-press inline-visual-hit-target-y gap-1 whitespace-nowrap"
              onClick={onExpand}
            >
              <Maximize2 className="-ms-0.5 size-3" strokeWidth={1.75} />
              {t("chat:expandVisual")}
            </Button>
          ) : null}
        </span>
      </footer>
    </section>
  );
}

function PanelSection({
  block,
  stateKey,
  actions,
}: {
  readonly block: InlineVisualBlock;
  readonly stateKey: string;
  readonly actions: InlineVisualBlocksActions;
}) {
  if (block.type === "stats") return <StatsBlock block={block} edgeToEdge />;
  if (block.type === "table") {
    return <InlineVisualTable block={block} stateKey={stateKey} edgeToEdge />;
  }
  return (
    <div className="min-w-0 px-(--visual-inset) py-4">
      <Block block={block} stateKey={stateKey} actions={actions} />
    </div>
  );
}

function BlocksNotice(props: {
  readonly title: string;
  readonly message: string;
  readonly onRetry?: () => void;
}) {
  const { t } = useTranslation();

  return (
    <div
      className="inline-visual-card flex items-center gap-2 rounded-xl px-3 py-2 text-muted-foreground text-ui-sm"
      role="status"
    >
      <span className="max-w-[40%] truncate font-medium text-foreground">{props.title}</span>
      <span className="min-w-0 flex-1">{props.message}</span>
      {props.onRetry ? (
        <Button size="xs" variant="outline" onClick={props.onRetry}>
          {t("common:common_retry")}
        </Button>
      ) : null}
    </div>
  );
}

function Block({
  block,
  stateKey,
  actions,
}: {
  readonly block: InlineVisualBlock;
  readonly stateKey: string;
  readonly actions: InlineVisualBlocksActions;
}) {
  if (block.type === "tabs")
    return <TabsBlock block={block} stateKey={stateKey} actions={actions} />;
  return <LeafBlock block={block} stateKey={stateKey} actions={actions} />;
}

function LeafBlock({
  block,
  stateKey,
  actions,
}: {
  readonly block: InlineVisualLeafBlock;
  readonly stateKey: string;
  readonly actions: InlineVisualBlocksActions;
}) {
  switch (block.type) {
    case "markdown":
      return (
        <div className="inline-visual-markdown">
          <ChatMarkdown
            text={block.text}
            cwd={actions.cwd}
            isStreaming={false}
            {...(actions.onOpenThread ? { onOpenThread: actions.onOpenThread } : {})}
          />
        </div>
      );
    case "stats":
      return <StatsBlock block={block} />;
    case "bar-chart":
      return <InlineVisualBarChart block={block} />;
    case "line-chart":
      return <InlineVisualLineChart block={block} />;
    case "table":
      return <InlineVisualTable block={block} stateKey={stateKey} />;
    case "list":
      return <ListBlock block={block} stateKey={stateKey} actions={actions} />;
    case "callout":
      return <CalloutBlock block={block} />;
    case "compare":
      return <CompareBlock block={block} />;
    case "calculator":
      return <InlineVisualCalculator block={block} stateKey={stateKey} />;
    case "choices":
      return <ChoicesBlock block={block} stateKey={stateKey} onSendChoice={actions.onSendChoice} />;
    case "diagram":
      return <InlineVisualDiagram block={block} />;
  }
}

type BlockOf<T extends InlineVisualBlock["type"]> = Extract<InlineVisualBlock, { type: T }>;

type StatItem = BlockOf<"stats">["items"][number];

function StatsBlock({
  block,
  edgeToEdge: edgeToEdgeProp,
}: {
  readonly block: BlockOf<"stats">;
  readonly edgeToEdge?: boolean;
}) {
  const edgeToEdge = edgeToEdgeProp ?? false;
  const lead = block.items.find((item) => item.lead);
  const rest = block.items.filter((item) => item !== lead);
  const rows = rest.some((item) => item.detail || item.trend) ? 3 : 2;
  return (
    <div
      className={cn(
        "flex min-w-0 flex-col divide-y divide-[var(--rule)]",
        !edgeToEdge && "inline-visual-panel overflow-hidden rounded-2xl",
      )}
    >
      {lead ? <LeadStat item={lead} /> : null}
      {rest.length > 0 ? (
        <div className="inline-visual-stats" data-count={rest.length}>
          {rest.map((item, index) => (
            <div
              key={`${item.label}:${index}`}
              className="grid min-w-0 grid-rows-subgrid gap-y-1 px-(--visual-inset) pt-3 pb-3.5"
              style={{ gridRow: `span ${rows}` }}
            >
              <span className="text-chat-sm font-medium text-pretty text-muted-foreground">
                {item.label}
              </span>
              <span
                className={cn(
                  "inline-visual-stat-value self-start font-semibold text-balance text-foreground tabular-nums [overflow-wrap:anywhere]",
                  item.tone === "accent" && toneTextClassName("accent"),
                )}
              >
                {item.value}
              </span>
              {item.detail || item.trend ? <StatDetail item={item} /> : null}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function LeadStat({ item }: { readonly item: StatItem }) {
  return (
    <div className="flex min-w-0 flex-col gap-1 px-(--visual-inset) pt-3.5 pb-4">
      <span className="text-chat-sm font-medium text-pretty text-muted-foreground">
        {item.label}
      </span>
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-4 gap-y-1">
        <span
          className={cn(
            "inline-visual-lead-value font-semibold text-balance text-foreground tabular-nums [overflow-wrap:anywhere]",
            item.tone === "accent" && toneTextClassName("accent"),
          )}
        >
          {item.value}
        </span>
        {item.detail || item.trend ? (
          <StatDetail item={item} className="max-w-[42ch] flex-1 basis-48" />
        ) : null}
      </div>
    </div>
  );
}

function StatDetail({ item, className }: { readonly item: StatItem; readonly className?: string }) {
  const { t } = useTranslation();

  return (
    <span
      className={cn(
        "flex min-w-0 items-start gap-1 text-chat-sm text-pretty tabular-nums",
        toneTextClassName(item.tone === "accent" ? undefined : item.tone),
        className,
      )}
    >
      {item.trend === "up" ? (
        <ArrowUpIcon
          className="mt-[0.2em] size-3.5 shrink-0"
          strokeWidth={2}
          aria-label={t("computer:up")}
        />
      ) : item.trend === "down" ? (
        <ArrowDownIcon
          className="mt-[0.2em] size-3.5 shrink-0"
          strokeWidth={2}
          aria-label={t("computer:down")}
        />
      ) : item.trend === "flat" ? (
        <MinusIcon
          className="mt-[0.2em] size-3.5 shrink-0"
          strokeWidth={2}
          aria-label={t("chat:flat")}
        />
      ) : null}
      {item.detail ? <span className="min-w-0">{item.detail}</span> : null}
    </span>
  );
}

function InlineVisualDetail({
  text,
  actions,
}: {
  readonly text: string;
  readonly actions: InlineVisualBlocksActions;
}) {
  if (!text.includes("](")) {
    return text;
  }
  return (
    <span className="inline-visual-detail inline-block max-w-full [&_.chat-markdown_p]:m-0 [&_.chat-markdown_p]:leading-snug">
      <ChatMarkdown
        text={text}
        cwd={actions.cwd}
        isStreaming={false}
        {...(actions.onOpenThread ? { onOpenThread: actions.onOpenThread } : {})}
      />
    </span>
  );
}

function ListBlock({
  block,
  stateKey,
  actions,
}: {
  readonly block: BlockOf<"list">;
  readonly stateKey: string;
  readonly actions: InlineVisualBlocksActions;
}) {
  const { t } = useTranslation();

  const style = block.style ?? "bullets";
  const [checked, setChecked] = useInlineVisualState<ReadonlyArray<boolean>>(stateKey, () =>
    block.items.map((item) => item.status === "done"),
  );
  const doneCount = style === "checklist" ? checked.filter(Boolean).length : 0;
  const content =
    style === "steps" ? (
      <ol className="m-0 flex list-none flex-col p-0">
        {block.items.map((item, index) => (
          <li key={index} className="relative flex gap-3 pb-4 last:pb-0">
            {index < block.items.length - 1 ? (
              <span
                aria-hidden
                className="absolute top-6 bottom-0.5 left-[0.6875rem] w-px bg-[var(--rule)]"
              />
            ) : null}
            <StepMarker status={item.status} />
            <div className="min-w-0 pt-0.5">
              <div
                className={cn(
                  "leading-snug text-pretty",
                  item.status === "current"
                    ? "font-semibold text-foreground"
                    : item.status === "pending"
                      ? "text-muted-foreground"
                      : "font-medium text-foreground",
                )}
              >
                {item.title}
              </div>
              {item.detail ? (
                <div className="mt-0.5 text-chat-sm leading-snug text-pretty text-muted-foreground">
                  <InlineVisualDetail text={item.detail} actions={actions} />
                </div>
              ) : null}
            </div>
          </li>
        ))}
      </ol>
    ) : style === "checklist" ? (
      <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
        {block.items.map((item, index) => (
          <li key={index}>
            <label className="flex cursor-pointer items-start gap-2.5 rounded-lg px-2.5 py-2 transition-colors duration-100 hover:bg-[var(--visual-surface-hover)]">
              <Checkbox
                className="mt-[0.18em]"
                checked={checked[index] ?? false}
                onCheckedChange={(next) =>
                  setChecked((previous) =>
                    block.items.map((_, at) => (at === index ? next : (previous[at] ?? false))),
                  )
                }
              />
              <span className="min-w-0">
                <span
                  className={cn(
                    "leading-snug text-pretty transition-colors duration-150",
                    checked[index]
                      ? "text-muted-foreground line-through decoration-muted-foreground/50"
                      : "text-foreground",
                  )}
                >
                  {item.title}
                </span>
                {item.detail ? (
                  <span className="mt-0.5 block text-chat-sm leading-snug text-pretty text-muted-foreground">
                    <InlineVisualDetail text={item.detail} actions={actions} />
                  </span>
                ) : null}
              </span>
            </label>
          </li>
        ))}
      </ul>
    ) : (
      <ListTag numbered={style === "numbered"}>
        {block.items.map((item, index) => (
          <li key={index} className="flex gap-2.5">
            <span
              aria-hidden
              className={cn(
                "shrink-0 tabular-nums",
                style === "numbered"
                  ? "min-w-4 font-medium text-muted-foreground"
                  : "mt-[0.58em] size-1.5 rounded-full bg-[var(--chart-muted)]",
              )}
              style={
                style === "numbered" ? undefined : { background: toneColor(item.tone) ?? undefined }
              }
            >
              {style === "numbered" ? t("chat:symbol3", { value0: index + 1 }) : null}
            </span>
            <span className="min-w-0">
              <span
                className={cn(
                  "leading-snug text-pretty",
                  item.tone && item.tone !== "neutral"
                    ? cn("font-medium", toneTextClassName(item.tone))
                    : "text-foreground",
                )}
              >
                {item.title}
              </span>
              {item.detail ? (
                <span className="mt-0.5 block text-chat-sm leading-snug text-pretty text-muted-foreground">
                  <InlineVisualDetail text={item.detail} actions={actions} />
                </span>
              ) : null}
            </span>
          </li>
        ))}
      </ListTag>
    );
  return block.title !== undefined || style === "steps" || style === "checklist" ? (
    <InlineVisualSurface
      title={block.title}
      aside={
        style === "checklist" && block.title !== undefined ? (
          <span className="flex items-center gap-2 text-chat-sm text-muted-foreground tabular-nums">
            <span
              aria-hidden
              className="h-1.5 w-12 overflow-hidden rounded-full bg-[var(--chart-grid)]"
            >
              <span
                className="block h-full rounded-full bg-[var(--chart-accent)] transition-[width] duration-200 motion-reduce:transition-none"
                style={{
                  width: `${block.items.length > 0 ? Math.round((doneCount / block.items.length) * 100) : 0}%`,
                }}
              />
            </span>
            <span>
              {doneCount}/{block.items.length}
            </span>
          </span>
        ) : null
      }
    >
      {content}
    </InlineVisualSurface>
  ) : (
    content
  );
}

function ListTag({
  numbered,
  children,
}: {
  readonly numbered: boolean;
  readonly children: ReactNode;
}) {
  const className = "m-0 flex list-none flex-col gap-2 p-0";
  return numbered ? (
    <ol className={className}>{children}</ol>
  ) : (
    <ul className={className}>{children}</ul>
  );
}

function StepMarker({ status }: { readonly status: BlockOf<"list">["items"][number]["status"] }) {
  const { t } = useTranslation();

  const base =
    "relative z-10 flex size-[1.375rem] shrink-0 items-center justify-center rounded-full";
  switch (status) {
    case "done":
      return (
        <span className={cn(base, "bg-[var(--success)] text-[var(--background)]")}>
          <CheckIcon className="size-3" strokeWidth={2.25} aria-label={t("chat:done")} />
        </span>
      );
    case "failed":
      return (
        <span className={cn(base, "bg-[var(--destructive)] text-[var(--background)]")}>
          <XIcon className="size-3" strokeWidth={2.25} aria-label={t("common:failed")} />
        </span>
      );
    case "current":
      return (
        <span
          className={cn(
            base,
            "border-2 border-[var(--chart-accent)] bg-[var(--background)] shadow-[0_0_0_3px_color-mix(in_srgb,var(--chart-accent)_16%,transparent)]",
          )}
          aria-label={t("common:current")}
        >
          <span className="size-2 rounded-full bg-[var(--chart-accent)]" />
        </span>
      );
    default:
      return (
        <span
          className={cn(base, "border border-[var(--chart-muted)] bg-[var(--background)]")}
          aria-label={t("chat:pending")}
        />
      );
  }
}

const CALLOUT_ICONS = {
  info: InfoIcon,
  success: CircleCheckIcon,
  warning: TriangleAlertIcon,
  danger: CircleAlertIcon,
} as const;

function CalloutBlock({ block }: { readonly block: BlockOf<"callout"> }) {
  const tone = block.tone ?? "info";
  const Icon = CALLOUT_ICONS[tone];
  const color = toneColor(tone)!;
  return (
    <aside
      className="inline-visual-card flex gap-3 rounded-xl px-4 py-3"
      style={{
        boxShadow: `inset 2px 0 0 ${color}, var(--visual-card-shadow)`,
      }}
    >
      <Icon
        className="mt-[0.18em] size-4 shrink-0"
        strokeWidth={1.75}
        style={{ color }}
        aria-hidden
      />
      <div className="min-w-0">
        {block.title ? (
          <div className="font-semibold tracking-[-0.01em] text-balance text-foreground">
            {block.title}
          </div>
        ) : null}
        <div
          className={cn(
            "leading-relaxed text-pretty break-words",
            block.title ? "mt-0.5 text-chat-sm text-muted-foreground" : "text-foreground",
          )}
        >
          {block.text}
        </div>
      </div>
    </aside>
  );
}

function CompareBlock({ block }: { readonly block: BlockOf<"compare"> }) {
  const { t } = useTranslation();

  const rows = 1 + Math.max(...block.options.map((option) => option.points.length));
  return (
    <div className="inline-visual-compare" data-count={block.options.length}>
      {block.options.map((option, index) => (
        <InlineVisualSurface
          key={`${option.title}:${index}`}
          card
          highlighted={option.highlight ?? false}
          className="grid grid-rows-subgrid gap-y-2"
          style={{ gridRow: `span ${rows}` }}
        >
          <div className="min-w-0 pb-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="min-w-0 font-semibold tracking-[-0.012em] text-balance text-foreground">
                {option.title}
              </span>
              {option.highlight ? (
                <span className="inline-flex shrink-0 items-center gap-1 text-ui-xs font-medium whitespace-nowrap text-[color:color-mix(in_srgb,var(--chart-accent)_82%,var(--foreground))]">
                  <span aria-hidden className="size-1.5 rounded-full bg-[var(--chart-accent)]" />
                  {t("chat:recommended")}
                </span>
              ) : null}
            </div>
            {option.subtitle ? (
              <div className="mt-0.5 text-chat-sm text-pretty text-muted-foreground">
                {option.subtitle}
              </div>
            ) : null}
          </div>
          <dl className="m-0 contents">
            {option.points.map((point, pointIndex) => (
              <div
                key={`${point.label}:${pointIndex}`}
                className="min-w-0 border-t border-[var(--rule)] pt-2"
              >
                <dt className="text-ui-xs font-medium text-muted-foreground">{point.label}</dt>
                <dd className="m-0 mt-0.5 leading-snug text-pretty break-words text-foreground">
                  {point.value}
                </dd>
              </div>
            ))}
          </dl>
        </InlineVisualSurface>
      ))}
    </div>
  );
}

function ChoicesBlock({
  block,
  stateKey,
  onSendChoice,
}: {
  readonly block: BlockOf<"choices">;
  readonly stateKey: string;
  readonly onSendChoice: ((message: string) => void) | undefined;
}) {
  const [chosen, setChosen] = useInlineVisualState<number | null>(stateKey, null);
  // A selection is consumed synchronously before React commits its disabled state.
  const selectionPending = useRef(false);
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      {block.prompt ? (
        <div className="text-chat-sm font-medium text-pretty text-muted-foreground">
          {block.prompt}
        </div>
      ) : null}
      <div className="flex min-w-0 flex-col gap-0.5">
        {block.options.map((option, index) => (
          <ComposerChoiceRow
            key={`${option.label}:${index}`}
            shortcut={index + 1}
            label={option.label}
            description={option.description ?? null}
            {...(chosen === null ? {} : { selected: chosen === index })}
            disabled={onSendChoice === undefined || (chosen !== null && chosen !== index)}
            onSelect={() => {
              if (onSendChoice === undefined || chosen !== null || selectionPending.current) return;
              selectionPending.current = true;
              setChosen(index);
              onSendChoice(option.message ?? option.label);
            }}
          />
        ))}
      </div>
    </div>
  );
}

function compactTabs(tabs: BlockOf<"tabs">["tabs"]): boolean {
  return tabs.length <= 3 && tabs.every((tab) => tab.label.length <= 12);
}

function TabsBlock({
  block,
  stateKey,
  actions,
}: {
  readonly block: BlockOf<"tabs">;
  readonly stateKey: string;
  readonly actions: InlineVisualBlocksActions;
}) {
  const { t } = useTranslation();

  const [active, setActive] = useInlineVisualState(stateKey, "0");
  const parsedActive = Number(active);
  const activeIndex =
    Number.isInteger(parsedActive) && parsedActive >= 0 && parsedActive < block.tabs.length
      ? parsedActive
      : 0;
  const activeValue = String(activeIndex);
  return (
    <div className="flex min-w-0 flex-col gap-3.5">
      <SegmentedPicker
        value={activeValue}
        options={block.tabs.map((entry, index) => ({ value: String(index), label: entry.label }))}
        onValueChange={setActive}
        ariaLabel={t("chat:views")}
        {...(compactTabs(block.tabs) ? { className: "max-w-md" } : { variant: "buttons" as const })}
      />
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] items-start [contain:layout_style]">
        {block.tabs.map((tab, tabIndex) => {
          const isActive = tabIndex === activeIndex;
          return (
            <div
              key={tabIndex}
              role={isActive ? "tabpanel" : undefined}
              aria-hidden={!isActive || undefined}
              inert={!isActive}
              data-tab-panel={tabIndex}
              data-active={isActive ? "true" : "false"}
              className={cn(
                "col-start-1 row-start-1 flex min-w-0 flex-col gap-4",
                isActive ? "visible" : "invisible pointer-events-none opacity-0 select-none",
              )}
            >
              {tab.blocks.map((child, index) => (
                <LeafBlock
                  key={`${tabIndex}:${index}`}
                  block={child}
                  stateKey={`${stateKey}:${tabIndex}:${index}`}
                  actions={actions}
                />
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}
