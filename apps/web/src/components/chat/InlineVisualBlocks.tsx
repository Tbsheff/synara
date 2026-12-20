import {
  INLINE_VISUAL_UNFRAMED_BLOCK_TYPES,
  type InlineVisualActivityPayload,
  type InlineVisualBlock,
  type InlineVisualLeafBlock,
  type InlineVisualSpec,
  type InlineVisualStateValue,
  type ThreadId,
} from "@synara/contracts";
import { INLINE_VISUAL_SERIES_COLORS, isCollapsedVisualList } from "@synara/shared/inlineVisual";
import { useQuery } from "@tanstack/react-query";
import {
  memo,
  useCallback,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";

import { useTheme } from "~/hooks/useTheme";
import { useTranslation } from "~/i18n";
import { CheckIcon, ChevronLeftIcon, ChevronRightIcon, Maximize2, XIcon } from "~/lib/icons";
import { inlineVisualQueryOptions } from "~/lib/providerReactQuery";
import { cn } from "~/lib/utils";
import ChatMarkdown from "../ChatMarkdown";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../ui/collapsible";
import { DisclosureChevron } from "../ui/DisclosureChevron";
import { Dialog, DialogPanel, DialogPopup, DialogTitle } from "../ui/dialog";
import { ArcActivityHeatmap } from "./arc/ArcActivityHeatmap";
import { ArcAlert } from "./arc/ArcAlert";
import { ArcComparisonTable } from "./arc/ArcComparisonTable";
import { ArcCopyButton } from "./arc/ArcCopyButton";
import { ArcDonutChart } from "./arc/ArcDonutChart";
import { ArcGauge } from "./arc/ArcGauge";
import { ArcImageCompare } from "./arc/ArcImageCompare";
import { ArcJsonViewer } from "./arc/ArcJsonViewer";
import { ArcMetricStrip } from "./arc/ArcMetricStrip";
import { ArcRadioCards } from "./arc/ArcRadioCards";
import { ArcSlopeChart } from "./arc/ArcSlopeChart";
import { ArcTabs } from "./arc/ArcTabs";
import { ArcTextShimmer } from "./arc/ArcTextShimmer";
import { ArcTimeline } from "./arc/ArcTimeline";
import { ArcTreeTable } from "./arc/ArcTreeTable";
import { InlineVisualCalculator } from "./InlineVisualCalculator";
import { InlineVisualBarChart, InlineVisualLineChart } from "./InlineVisualCharts";
import { InlineVisualControls } from "./InlineVisualControls";
import { InlineVisualDiagram } from "./InlineVisualDiagram";
import { InlineVisualDiff } from "./InlineVisualDiff";
import { InlineVisualSurface, toneColor, toneTextClassName } from "./InlineVisualSurface";
import { InlineVisualCellContent, InlineVisualTable } from "./InlineVisualTable";
import {
  decodeInlineVisualSpec,
  inlineVisualToMarkdown,
  useInlineVisualState,
} from "./inlineVisualBlocks.logic";
import { InlineVisualEmbedContext, InsideInlineVisualContext } from "./inlineVisualEmbedContext";
import {
  collectStepNodeIdsByBind,
  evaluateInlineVisualWhen,
  interpolateReactiveText,
  mergeInlineVisualReactiveState,
  resolveDiagramActiveNodeId,
  resolveReactiveDiagramBlock,
  resolveReactiveStatItems,
  resolveSynchronizedStepIndex,
  resolveSynchronizedStepStatus,
  type InlineVisualReactiveScope,
} from "./inlineVisualReactive.logic";

interface InlineVisualReactiveBinding {
  readonly state: InlineVisualReactiveScope;
  readonly defaults: Readonly<Record<string, InlineVisualStateValue>> | undefined;
  readonly stepNodeIdsByBind: ReadonlyMap<string, ReadonlyArray<string | undefined>>;
  readonly isStreaming: boolean;
  readonly setValue: (key: string, value: InlineVisualStateValue) => void;
  readonly resetKeys: (keys: ReadonlyArray<string>) => void;
}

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
function isBlockPanelled(block: InlineVisualBlock): boolean {
  if (block.type === "grid") {
    return block.blocks.some(isBlockPanelled);
  }
  return !UNFRAMED_BLOCK_TYPES.has(block.type) && !isCollapsedVisualList(block);
}

function hasVisualHeading(spec: InlineVisualSpec, title: string) {
  const only = spec.blocks.length === 1 ? spec.blocks[0] : undefined;
  return (
    title.trim().length > 0 &&
    title !== "Visual" &&
    !(only && "title" in only && only.title === title)
  );
}

export const InlineVisualSpecView = memo(function InlineVisualSpecView({
  visualId,
  title,
  spec,
  actions,
  isStreaming: isStreamingProp,
}: {
  readonly visualId: string;
  readonly title: string;
  readonly spec: InlineVisualSpec;
  readonly actions: InlineVisualBlocksActions;
  readonly isStreaming?: boolean;
}) {
  const isStreaming = isStreamingProp ?? false;
  const { resolvedTheme } = useTheme();
  const seriesStyle = SERIES_STYLE_BY_THEME[resolvedTheme];
  const [stateOverrides, setStateOverrides] = useInlineVisualState<
    Readonly<Record<string, InlineVisualStateValue>>
  >(`${visualId}:state`, () => ({}));
  const reactiveState = useMemo(
    () => mergeInlineVisualReactiveState(spec.state, stateOverrides),
    [spec.state, stateOverrides],
  );
  const setReactiveValue = useCallback(
    (key: string, value: InlineVisualStateValue) => {
      setStateOverrides((previous) => ({ ...previous, [key]: value }));
    },
    [setStateOverrides],
  );
  const resetReactiveKeys = useCallback(
    (keys: ReadonlyArray<string>) => {
      setStateOverrides((previous) => {
        const next: Record<string, InlineVisualStateValue> = { ...previous };
        for (const key of keys) delete next[key];
        return next;
      });
    },
    [setStateOverrides],
  );
  const stepNodeIdsByBind = useMemo(() => collectStepNodeIdsByBind(spec.blocks), [spec.blocks]);
  const reactive = useMemo<InlineVisualReactiveBinding>(
    () => ({
      state: reactiveState,
      defaults: spec.state,
      stepNodeIdsByBind,
      isStreaming,
      setValue: setReactiveValue,
      resetKeys: resetReactiveKeys,
    }),
    [
      reactiveState,
      spec.state,
      stepNodeIdsByBind,
      isStreaming,
      setReactiveValue,
      resetReactiveKeys,
    ],
  );
  const isPanelled = spec.blocks.some(isBlockPanelled);
  const showUnframedTitle = !isPanelled && hasVisualHeading(spec, title);
  return (
    <VisualFigure title={title} style={seriesStyle}>
      {isPanelled ? (
        <PanelledVisual
          visualId={visualId}
          title={title}
          spec={spec}
          actions={actions}
          reactive={reactive}
          seriesStyle={seriesStyle}
        />
      ) : (
        <div className="flex min-w-0 flex-col gap-3">
          {showUnframedTitle || spec.subtitle ? (
            <header className="min-w-0">
              {showUnframedTitle ? (
                <h3 className="m-0 min-w-0 text-ui-lg font-semibold tracking-[-0.018em] text-balance text-foreground">
                  {title}
                </h3>
              ) : null}
              {spec.subtitle ? (
                <p
                  className={cn(
                    "m-0 text-chat-sm text-pretty text-muted-foreground",
                    showUnframedTitle && "mt-0.5",
                  )}
                >
                  {spec.subtitle}
                </p>
              ) : null}
            </header>
          ) : null}
          {spec.blocks.map((block, index) => (
            <Block
              key={index}
              block={block}
              stateKey={`${visualId}:${index}`}
              actions={actions}
              reactive={reactive}
            />
          ))}
          {spec.footnote ? (
            <figcaption className="m-0 text-ui-xs text-pretty text-muted-foreground/85">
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
      <div role="status" aria-label={t("chat:loading", { value0: visual.title })} className="py-2">
        <ArcTextShimmer>{t("chat:loading", { value0: visual.title })}</ArcTextShimmer>
      </div>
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
      className="inline-visual-blocks @container/visual m-0 flex min-w-0 flex-col gap-5 overflow-x-clip text-chat"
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
  reactive,
  seriesStyle,
}: {
  readonly visualId: string;
  readonly title: string;
  readonly spec: InlineVisualSpec;
  readonly actions: InlineVisualBlocksActions;
  readonly reactive: InlineVisualReactiveBinding;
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
          reactive={reactive}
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
          <Block
            key={index}
            block={block}
            stateKey={`${visualId}:${index}`}
            actions={actions}
            reactive={reactive}
          />
        ))}
      <Dialog open={expanded} onOpenChange={setExpanded}>
        <DialogPopup
          className="max-w-[min(64rem,calc(100vw-2rem))] gap-0 overflow-hidden p-5"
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
  const copyLabel = t("settings:copy", { value0: t("chat:visualData") });
  const copiedLabel = t("common:copied", { value0: t("chat:visualData") });
  const heading =
    "m-0 min-w-0 text-ui-lg font-semibold tracking-[-0.018em] text-balance text-foreground";

  return (
    <section className="group/visual flex min-w-0 flex-col gap-4">
      <header className={cn("flex items-start justify-between gap-3", inDialog && "pe-8")}>
        <div className="min-w-0 flex-1">
          {inDialog ? (
            <DialogTitle className={heading}>{title}</DialogTitle>
          ) : hasVisualHeading(spec, title) ? (
            <h3 className={heading}>{title}</h3>
          ) : null}
          {spec.subtitle ? (
            <p className="m-0 mt-0.5 text-chat-sm text-pretty text-muted-foreground">
              {spec.subtitle}
            </p>
          ) : null}
        </div>
        <div
          className={cn(
            "flex shrink-0 items-center gap-1 text-muted-foreground transition-opacity duration-150 motion-reduce:transition-none",
            !inDialog &&
              "opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/visual:opacity-100 [@media(hover:hover)]:group-focus-within/visual:opacity-100",
          )}
        >
          <ArcCopyButton
            value={data}
            label={copyLabel}
            copiedLabel={copiedLabel}
            iconOnly
            size={14}
          />
          {onExpand ? (
            <button
              type="button"
              aria-label={t("chat:expandVisual")}
              title={t("chat:expandVisual")}
              onClick={onExpand}
              className="inline-visual-press inline-visual-hit-target-y inline-flex size-[26px] cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-[var(--visual-surface-hover)] hover:text-foreground focus-visible:outline-2 focus-visible:outline-[var(--ring)]"
            >
              <Maximize2 className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </header>
      <div className="flex min-w-0 flex-col gap-5">{children}</div>
      {spec.footnote ? (
        <figcaption className="m-0 text-ui-xs text-pretty text-muted-foreground/85">
          {spec.footnote}
        </figcaption>
      ) : null}
    </section>
  );
}

function PanelSection({
  block,
  stateKey,
  actions,
  reactive,
}: {
  readonly block: InlineVisualBlock;
  readonly stateKey: string;
  readonly actions: InlineVisualBlocksActions;
  readonly reactive: InlineVisualReactiveBinding;
}) {
  const { formatLocale } = useTranslation();
  if (!evaluateInlineVisualWhen(block.when, reactive.state)) return null;
  if (block.type === "stats") {
    return (
      <ArcMetricStrip items={resolveReactiveStatItems(block.items, reactive.state, formatLocale)} />
    );
  }
  if (block.type === "table") {
    return (
      <InlineVisualTable
        block={block}
        stateKey={stateKey}
        edgeToEdge
        isStreaming={reactive.isStreaming}
        reactiveState={reactive.state}
        onOpenThread={actions.onOpenThread}
      />
    );
  }
  return <Block block={block} stateKey={stateKey} actions={actions} reactive={reactive} />;
}

function BlocksNotice(props: {
  readonly title: string;
  readonly message: string;
  readonly onRetry?: () => void;
}) {
  const { t } = useTranslation();

  return (
    <div
      className="flex flex-wrap items-center gap-2 border-s-2 border-[var(--rule)] py-1.5 ps-3 text-chat-sm wrap-anywhere text-muted-foreground"
      role="status"
    >
      {props.title !== "Visual" ? (
        <span className="max-w-full font-medium text-foreground">{props.title}</span>
      ) : null}
      <span className="min-w-0 flex-[1_1_10rem]">{props.message}</span>
      {props.onRetry ? (
        <Button size="xs" variant="outline" onClick={props.onRetry}>
          {t("common:common_retry")}
        </Button>
      ) : null}
    </div>
  );
}

function GridBlock({
  block,
  stateKey,
  actions,
  reactive,
}: {
  readonly block: BlockOf<"grid">;
  readonly stateKey: string;
  readonly actions: InlineVisualBlocksActions;
  readonly reactive: InlineVisualReactiveBinding;
}) {
  const cols = block.columns ?? 2;
  const visibleChildren = block.blocks
    .map((child, childIndex) => ({ child, childIndex }))
    .filter(({ child }) => evaluateInlineVisualWhen(child.when, reactive.state));
  if (visibleChildren.length === 0) return null;
  const balancesVertically =
    visibleChildren.some(({ child }) => child.type === "diagram") &&
    visibleChildren.some(
      ({ child }) =>
        child.type === "stats" || child.type === "markdown" || child.type === "callout",
    );
  return (
    <div
      data-inline-visual-grid={cols}
      className={cn(
        "grid min-w-0 gap-x-6 gap-y-5",
        balancesVertically ? "items-center" : "items-start",
        cols === 3 ? "@md/visual:grid-cols-2 @2xl/visual:grid-cols-3" : "@lg/visual:grid-cols-2",
      )}
    >
      {visibleChildren.map(({ child, childIndex }) => (
        <div key={childIndex} className="min-w-0">
          <LeafBlock
            block={child}
            stateKey={`${stateKey}:g:${childIndex}`}
            actions={actions}
            reactive={reactive}
          />
        </div>
      ))}
    </div>
  );
}

function Block({
  block,
  stateKey,
  actions,
  reactive,
}: {
  readonly block: InlineVisualBlock;
  readonly stateKey: string;
  readonly actions: InlineVisualBlocksActions;
  readonly reactive: InlineVisualReactiveBinding;
}) {
  if (!evaluateInlineVisualWhen(block.when, reactive.state)) return null;
  if (block.type === "tabs") {
    return <TabsBlock block={block} stateKey={stateKey} actions={actions} reactive={reactive} />;
  }
  if (block.type === "grid") {
    return <GridBlock block={block} stateKey={stateKey} actions={actions} reactive={reactive} />;
  }
  return <LeafBlock block={block} stateKey={stateKey} actions={actions} reactive={reactive} />;
}

type ArcExtendedBlock = Extract<
  InlineVisualLeafBlock,
  {
    type:
      | "donut-chart"
      | "slope-chart"
      | "gauge"
      | "activity-heatmap"
      | "timeline"
      | "json-viewer"
      | "image-compare"
      | "tree-table";
  }
>;

function StepNavAside({
  activeStep,
  totalSteps,
  onStepChange,
}: {
  readonly activeStep: number;
  readonly totalSteps: number;
  readonly onStepChange: (next: number) => void;
}) {
  return (
    <div className="flex shrink-0 items-center gap-2">
      <span className="text-ui-xs font-medium text-muted-foreground tabular-nums">
        {activeStep + 1} / {totalSteps}
      </span>
      <div className="inline-flex items-center gap-1.5">
        <Button
          type="button"
          size="xs"
          variant="outline"
          disabled={activeStep <= 0}
          aria-label="Previous step"
          onClick={() => onStepChange(Math.max(0, activeStep - 1))}
          className="inline-visual-press h-7 gap-1 px-2.5 text-ui-xs disabled:opacity-40"
        >
          <ChevronLeftIcon className="-ms-0.5 size-3.5" strokeWidth={1.75} aria-hidden="true" />
          <span>Prev</span>
        </Button>
        <Button
          type="button"
          size="xs"
          variant="outline"
          disabled={activeStep >= totalSteps - 1}
          aria-label="Next step"
          onClick={() => onStepChange(Math.min(totalSteps - 1, activeStep + 1))}
          className="inline-visual-press h-7 gap-1 px-2.5 text-ui-xs disabled:opacity-40"
        >
          <span>Next</span>
          <ChevronRightIcon className="-me-0.5 size-3.5" strokeWidth={1.75} aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}

function TimelineVisualBlock({
  block,
  actions,
  reactive,
}: {
  readonly block: BlockOf<"timeline">;
  readonly actions: InlineVisualBlocksActions;
  readonly reactive: InlineVisualReactiveBinding;
}) {
  const activeStep = resolveSynchronizedStepIndex(
    block.stepBind,
    block.items.length,
    reactive.state,
  );
  const items =
    activeStep === null
      ? block.items
      : block.items.map((item, index) => ({
          ...item,
          status: resolveSynchronizedStepStatus(index, activeStep, item.status),
        }));
  const stepBind = block.stepBind;
  return (
    <InlineVisualSurface
      title={block.title}
      aside={
        activeStep !== null && stepBind !== undefined ? (
          <StepNavAside
            activeStep={activeStep}
            totalSteps={block.items.length}
            onStepChange={(next) => reactive.setValue(stepBind, next)}
          />
        ) : null
      }
    >
      <ArcTimeline
        items={items}
        activeIndex={activeStep ?? undefined}
        onSelectIndex={
          stepBind !== undefined ? (index) => reactive.setValue(stepBind, index) : undefined
        }
        renderDetail={(text) => <InlineVisualDetail text={text} actions={actions} />}
      />
    </InlineVisualSurface>
  );
}

function ArcExtendedLeafBlock({
  block,
  actions,
  reactive,
}: {
  readonly block: ArcExtendedBlock;
  readonly actions: InlineVisualBlocksActions;
  readonly reactive: InlineVisualReactiveBinding;
}) {
  const { formatLocale } = useTranslation();
  switch (block.type) {
    case "donut-chart":
      return (
        <InlineVisualSurface title={block.title}>
          <ArcDonutChart
            items={block.items}
            label={block.title ?? "Breakdown"}
            unit={block.unit}
            centerLabel={block.centerLabel}
          />
        </InlineVisualSurface>
      );
    case "slope-chart":
      return (
        <InlineVisualSurface title={block.title}>
          <ArcSlopeChart
            items={block.items}
            label={block.title ?? `${block.fromLabel} to ${block.toLabel}`}
            fromLabel={block.fromLabel}
            toLabel={block.toLabel}
            unit={block.unit}
            better={block.better}
          />
        </InlineVisualSurface>
      );
    case "gauge":
      return (
        <InlineVisualSurface title={block.title}>
          <ArcGauge
            label={block.label}
            value={block.value}
            min={block.min}
            max={block.max}
            unit={block.unit}
            detail={block.detail}
            tone={block.tone}
            thresholds={block.thresholds}
          />
        </InlineVisualSurface>
      );
    case "activity-heatmap":
      return (
        <InlineVisualSurface title={block.title}>
          <ArcActivityHeatmap
            items={block.items}
            label={block.title ?? "Activity"}
            unit={block.unit}
          />
        </InlineVisualSurface>
      );
    case "timeline":
      return <TimelineVisualBlock block={block} actions={actions} reactive={reactive} />;
    case "json-viewer":
      return (
        <InlineVisualSurface title={block.title}>
          <ArcJsonViewer data={block.data} defaultExpandDepth={block.defaultExpandDepth ?? 2} />
        </InlineVisualSurface>
      );
    case "image-compare":
      return (
        <InlineVisualSurface title={block.title}>
          <ArcImageCompare
            before={block.before}
            after={block.after}
            initialPosition={block.initialPosition ?? 50}
          />
        </InlineVisualSurface>
      );
    case "tree-table":
      return (
        <InlineVisualSurface title={block.title}>
          <ArcTreeTable
            columns={block.columns}
            rows={block.rows}
            renderCell={(cell, column) => (
              <InlineVisualCellContent
                cell={cell}
                column={column}
                formatLocale={formatLocale}
                onOpenThread={actions.onOpenThread}
              />
            )}
          />
        </InlineVisualSurface>
      );
  }
}

function LeafBlock({
  block,
  stateKey,
  actions,
  reactive,
}: {
  readonly block: InlineVisualLeafBlock;
  readonly stateKey: string;
  readonly actions: InlineVisualBlocksActions;
  readonly reactive: InlineVisualReactiveBinding;
}) {
  const { formatLocale } = useTranslation();
  if (!evaluateInlineVisualWhen(block.when, reactive.state)) return null;
  switch (block.type) {
    case "markdown":
      if (block.rowLabel !== undefined) {
        return (
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-chat wrap-anywhere">
            <span className="text-muted-foreground">{block.rowLabel}</span>
            <output
              aria-label={block.rowLabel}
              className="min-w-0 text-end font-medium tabular-nums"
            >
              {interpolateReactiveText(block.text, reactive.state, formatLocale)}
            </output>
          </div>
        );
      }
      return (
        <div className="inline-visual-markdown">
          <ChatMarkdown
            text={interpolateReactiveText(block.text, reactive.state, formatLocale)}
            cwd={actions.cwd}
            isStreaming={false}
            {...(actions.onOpenThread ? { onOpenThread: actions.onOpenThread } : {})}
          />
        </div>
      );
    case "stats":
      return (
        <ArcMetricStrip
          items={resolveReactiveStatItems(block.items, reactive.state, formatLocale)}
        />
      );
    case "bar-chart":
      return <InlineVisualBarChart block={block} />;
    case "line-chart":
      return <InlineVisualLineChart block={block} />;
    case "table":
      return (
        <InlineVisualTable
          block={block}
          stateKey={stateKey}
          isStreaming={reactive.isStreaming}
          reactiveState={reactive.state}
          onOpenThread={actions.onOpenThread}
        />
      );
    case "list":
      return <ListBlock block={block} stateKey={stateKey} actions={actions} reactive={reactive} />;
    case "callout":
      return (
        <ArcAlert
          tone={block.tone ?? "info"}
          title={
            block.title !== undefined
              ? interpolateReactiveText(block.title, reactive.state, formatLocale)
              : undefined
          }
          text={interpolateReactiveText(block.text, reactive.state, formatLocale)}
        />
      );
    case "compare":
      return <ArcComparisonTable options={block.options} />;
    case "calculator":
      return <InlineVisualCalculator block={block} stateKey={stateKey} />;
    case "choices":
      return <ChoicesBlock block={block} stateKey={stateKey} onSendChoice={actions.onSendChoice} />;
    case "diagram":
      return (
        <InlineVisualDiagram
          block={resolveReactiveDiagramBlock(block, reactive.state, formatLocale)}
          activeNodeId={resolveDiagramActiveNodeId(
            block,
            reactive.state,
            reactive.stepNodeIdsByBind,
          )}
        />
      );
    case "controls":
      return (
        <InlineVisualControls
          block={block}
          state={reactive.state}
          defaults={reactive.defaults}
          onSetValue={reactive.setValue}
          onResetKeys={reactive.resetKeys}
        />
      );
    case "diff":
      return <InlineVisualDiff block={block} stateKey={stateKey} />;
    default:
      return <ArcExtendedLeafBlock block={block} actions={actions} reactive={reactive} />;
  }
}

type BlockOf<T extends InlineVisualBlock["type"]> = Extract<InlineVisualBlock, { type: T }>;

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
    <span className="inline-visual-detail inline-block max-w-full align-top [&_.chat-markdown]:text-inherit [&_.chat-markdown_p]:m-0 [&_.chat-markdown_p]:leading-snug">
      <ChatMarkdown
        text={text}
        cwd={actions.cwd}
        isStreaming={false}
        {...(actions.onOpenThread ? { onOpenThread: actions.onOpenThread } : {})}
      />
    </span>
  );
}

function StepsListContent({
  block,
  activeStep,
  actions,
  onSelectStep,
}: {
  readonly block: BlockOf<"list">;
  readonly activeStep: number | null;
  readonly actions: InlineVisualBlocksActions;
  readonly onSelectStep: ((index: number) => void) | undefined;
}) {
  return (
    <ol className="m-0 flex list-none flex-col p-0">
      {block.items.map((item, index) => {
        const status =
          activeStep === null
            ? item.status
            : resolveSynchronizedStepStatus(index, activeStep, item.status);
        const isCurrent = status === "current";
        const isDone = status === "done";
        const hasNext = index < block.items.length - 1;
        const body = (
          <>
            <div
              className={cn(
                "leading-snug text-pretty transition-colors duration-150",
                isCurrent
                  ? onSelectStep
                    ? "font-medium text-foreground"
                    : "font-semibold text-foreground"
                  : isDone
                    ? "font-medium text-foreground/80"
                    : "font-medium text-muted-foreground",
              )}
            >
              <InlineVisualDetail text={item.title} actions={actions} />
            </div>
            {item.detail ? (
              <div
                className={cn(
                  "mt-0.5 text-chat-sm leading-snug text-pretty transition-colors duration-150",
                  isCurrent ? "text-foreground/75" : "text-muted-foreground",
                )}
              >
                <InlineVisualDetail text={item.detail} actions={actions} />
              </div>
            ) : null}
          </>
        );
        return (
          <li
            key={index}
            aria-current={activeStep === index ? "step" : undefined}
            className="flex items-stretch gap-3"
          >
            <div className="flex w-6 shrink-0 flex-col items-center pt-1.5">
              <StepMarker status={status} />
              {hasNext ? (
                <span
                  aria-hidden
                  className="mt-1.5 mb-0.5 w-px flex-1 transition-colors duration-150"
                  style={{
                    background: isDone
                      ? "color-mix(in srgb, var(--success) 48%, var(--rule))"
                      : "var(--rule)",
                  }}
                />
              ) : null}
            </div>
            {onSelectStep ? (
              <div className={cn("min-w-0 flex-1", hasNext && "pb-2.5")}>
                <button
                  type="button"
                  onClick={() => onSelectStep(index)}
                  className={cn(
                    "w-full min-w-0 cursor-pointer rounded-lg px-2.5 py-1.5 text-left transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-[var(--ring)]",
                    isCurrent
                      ? "bg-[color:color-mix(in_srgb,var(--chart-accent)_7%,transparent)] ring-1 ring-[color:color-mix(in_srgb,var(--chart-accent)_22%,transparent)]"
                      : "hover:bg-[var(--visual-surface-hover)]",
                  )}
                >
                  {body}
                </button>
              </div>
            ) : (
              <div className={cn("min-w-0 flex-1 pt-1", hasNext && "pb-3.5")}>{body}</div>
            )}
          </li>
        );
      })}
    </ol>
  );
}

function ListBlock({
  block,
  stateKey,
  actions,
  reactive,
}: {
  readonly block: BlockOf<"list">;
  readonly stateKey: string;
  readonly actions: InlineVisualBlocksActions;
  readonly reactive: InlineVisualReactiveBinding;
}) {
  const { t } = useTranslation();

  const style = block.style ?? "bullets";
  const [open, setOpen] = useInlineVisualState(`${stateKey}:disclosure`, false);
  const [checkedOverrides, setCheckedOverrides] = useInlineVisualState<
    Readonly<Record<number, boolean>>
  >(stateKey, () => ({}));
  const isItemChecked = (index: number) =>
    checkedOverrides[index] ?? block.items[index]?.status === "done";
  const doneCount =
    style === "checklist" ? block.items.filter((_, index) => isItemChecked(index)).length : 0;
  const activeStep =
    style === "steps"
      ? resolveSynchronizedStepIndex(block.stepBind, block.items.length, reactive.state)
      : null;
  const stepBind = block.stepBind;
  const content =
    style === "steps" ? (
      <StepsListContent
        block={block}
        activeStep={activeStep}
        actions={actions}
        onSelectStep={
          stepBind !== undefined ? (index) => reactive.setValue(stepBind, index) : undefined
        }
      />
    ) : style === "checklist" ? (
      <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
        {block.items.map((item, index) => (
          <li key={index}>
            <label className="flex cursor-pointer items-start gap-2.5 rounded-lg px-2 py-1.5 transition-colors duration-100 hover:bg-[var(--visual-surface-hover)]">
              <Checkbox
                className="mt-[0.18em]"
                checked={isItemChecked(index)}
                onCheckedChange={(next) =>
                  setCheckedOverrides((previous) => ({ ...previous, [index]: next }))
                }
              />
              <span className="min-w-0">
                <span
                  className={cn(
                    "leading-snug text-pretty transition-colors duration-150",
                    isItemChecked(index)
                      ? "text-muted-foreground line-through decoration-muted-foreground/50"
                      : "text-foreground",
                  )}
                >
                  <InlineVisualDetail text={item.title} actions={actions} />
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
                <InlineVisualDetail text={item.title} actions={actions} />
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
  if (isCollapsedVisualList(block)) {
    return (
      <Collapsible open={open} onOpenChange={setOpen}>
        <CollapsibleTrigger className="flex min-h-8 max-w-full items-center gap-1.5 rounded-sm text-left text-chat-sm font-medium text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring">
          <DisclosureChevron open={open} />
          <span className="min-w-0 wrap-anywhere">{block.title}</span>
          <span className="font-normal tabular-nums">({block.items.length})</span>
        </CollapsibleTrigger>
        <CollapsiblePanel>
          <div className="pt-1 pl-5 wrap-anywhere">{content}</div>
        </CollapsiblePanel>
      </Collapsible>
    );
  }
  const aside =
    style === "steps" && activeStep !== null && stepBind !== undefined ? (
      <StepNavAside
        activeStep={activeStep}
        totalSteps={block.items.length}
        onStepChange={(next) => reactive.setValue(stepBind, next)}
      />
    ) : style === "checklist" && block.title !== undefined ? (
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
    ) : null;
  return block.title !== undefined || style === "steps" || style === "checklist" ? (
    <InlineVisualSurface title={block.title} aside={aside}>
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
    <ArcRadioCards
      prompt={block.prompt}
      options={block.options}
      selectedIndex={chosen}
      disabled={onSendChoice === undefined}
      onSelect={(index) => {
        if (onSendChoice === undefined || chosen !== null || selectionPending.current) return;
        const option = block.options[index];
        if (!option) return;
        selectionPending.current = true;
        setChosen(index);
        onSendChoice(option.message ?? option.label);
      }}
    />
  );
}

function TabsBlock({
  block,
  stateKey,
  actions,
  reactive,
}: {
  readonly block: BlockOf<"tabs">;
  readonly stateKey: string;
  readonly actions: InlineVisualBlocksActions;
  readonly reactive: InlineVisualReactiveBinding;
}) {
  const { t } = useTranslation();
  const [active, setActive] = useInlineVisualState(stateKey, "0");

  const tabs = block.tabs.map((entry, tabIndex) => {
    const value = String(tabIndex);
    return {
      value,
      label: entry.label,
      content: entry.blocks.map((child, blockIndex) => (
        <LeafBlock
          key={`${value}:${blockIndex}`}
          block={child}
          stateKey={`${stateKey}:${value}:${blockIndex}`}
          actions={actions}
          reactive={reactive}
        />
      )),
    };
  });

  return (
    <ArcTabs value={active} onValueChange={setActive} tabs={tabs} ariaLabel={t("chat:views")} />
  );
}
