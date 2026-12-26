import { type KeyboardEvent as ReactKeyboardEvent, type Ref, useLayoutEffect, useRef } from "react";

import { useTranslation } from "~/i18n";
import { ClockIcon, PlusIcon } from "~/lib/icons";
import { scrollTabIntoView } from "~/lib/tabStrip";
import { cn } from "~/lib/utils";

import { IconButton } from "../../ui/icon-button";
import { Menu, MenuItem, MenuTrigger } from "../../ui/menu";
import { useHorizontalWheelScroll } from "../chatHeaderControls";
import { ComposerPickerMenuPopup } from "../ComposerPickerMenuPopup";
import type { HubRightPaneTab } from "./hubWorkerPane.logic";

const HUB_RIGHT_PANE_TABS: readonly HubRightPaneTab[] = ["activity", "context"];
const HUB_RIGHT_PANE_TABS_WITH_SCHEDULED: readonly HubRightPaneTab[] = [
  ...HUB_RIGHT_PANE_TABS,
  "scheduled",
];

export const HUB_HEADER_ICON_BUTTON_CLASS =
  "relative !size-7 @[380px]/hubheader:!size-8 shrink-0 rounded-lg squircle text-muted-foreground transition-[color,background-color,scale] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none hover:bg-[var(--color-background-elevated-secondary)] hover:text-foreground motion-safe:active:not-disabled:scale-[0.96] after:absolute after:-inset-y-1.5 after:-inset-x-0.5 @[380px]/hubheader:after:-inset-1 after:content-[''] pointer-coarse:after:-inset-1.5 [&_svg,&_[data-slot=central-icon]]:mx-0";

const HUB_TAB_BUTTON_BASE_CLASS =
  "relative inline-flex h-full shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap px-0.5 text-ui transition-[color,scale] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none motion-safe:active:scale-[0.96] before:pointer-events-none before:absolute before:-inset-x-1.5 before:inset-y-1.5 before:rounded-md before:content-[''] after:absolute after:-inset-x-1.5 after:inset-y-0 after:content-[''] focus-visible:outline-hidden focus-visible:before:ring-1 focus-visible:before:ring-ring";

const HUB_TAB_ACTIVE_INDICATOR_CLASS =
  "pointer-events-none absolute inset-x-0 bottom-0 h-[1.5px] rounded-full bg-foreground transition-[scale,opacity] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] starting:scale-x-75 starting:opacity-0 motion-reduce:transition-none motion-reduce:starting:scale-x-100 motion-reduce:starting:opacity-100";

export interface HubRightPaneTabBarProps {
  readonly ariaLabel: string;
  readonly activeTab: HubRightPaneTab | null;
  readonly threadCount: number;
  readonly waitingCount?: number | undefined;
  readonly threadsTabId?: string | undefined;
  readonly contextTabId?: string | undefined;
  readonly threadsPanelId?: string | undefined;
  readonly contextPanelId?: string | undefined;
  readonly scheduledTabId?: string | undefined;
  readonly scheduledPanelId?: string | undefined;
  readonly threadsTestId?: string | undefined;
  readonly contextTestId?: string | undefined;
  readonly newThreadTestId?: string | undefined;
  readonly onSelectThreads: () => void;
  readonly onSelectContext: () => void;
  readonly onSelectScheduled?: (() => void) | undefined;
  readonly onJumpToNextWaiting?: (() => void) | undefined;
  readonly onNewThread?: (() => void) | undefined;
}

export interface HubTabKeyboardItemProps {
  readonly ref: Ref<HTMLButtonElement>;
  readonly tabIndex: number;
  readonly onKeyDown: (event: ReactKeyboardEvent<HTMLButtonElement>) => void;
}

export interface HubPinnedTabsProps extends Omit<
  HubRightPaneTabBarProps,
  "ariaLabel" | "newThreadTestId" | "onNewThread"
> {
  readonly compactNarrow?: boolean | undefined;
  readonly getTabKeyboardProps?: ((tab: HubRightPaneTab) => HubTabKeyboardItemProps) | undefined;
}

function HubThreadsWaitingBadge({
  waitingCount,
  waitingLabel,
  compactNarrow,
  onJumpToNextWaiting,
}: {
  readonly waitingCount: number;
  readonly waitingLabel: string;
  readonly compactNarrow: boolean;
  readonly onJumpToNextWaiting?: (() => void) | undefined;
}) {
  const { t } = useTranslation();
  const paddingClass = compactNarrow ? "px-1 @[360px]/docktabs:px-1.5" : "px-1.5";
  if (onJumpToNextWaiting) {
    return (
      <button
        type="button"
        data-testid="hub-threads-waiting-badge"
        title={t("workspace:hubJumpToNextWaiting", { value0: waitingLabel })}
        aria-label={t("workspace:hubJumpToNextWaiting", { value0: waitingLabel })}
        onClick={onJumpToNextWaiting}
        className={cn(
          "relative inline-flex h-5 shrink-0 cursor-pointer items-center justify-center gap-1 rounded-full bg-status-waiting/12 text-ui-xs font-medium leading-none text-status-waiting tabular-nums transition-[background-color,scale] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none hover:bg-status-waiting/20 motion-safe:active:scale-[0.96] after:absolute after:-inset-x-1.5 after:-inset-y-2.5 after:content-[''] focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring",
          paddingClass,
        )}
      >
        <span className="size-1.5 shrink-0 rounded-full bg-status-waiting" aria-hidden />
        <span>{waitingCount}</span>
      </button>
    );
  }
  return (
    <span
      data-testid="hub-threads-waiting-badge"
      title={waitingLabel}
      aria-label={waitingLabel}
      className={cn(
        "ms-0.5 inline-flex h-[18px] min-w-[18px] items-center justify-center gap-1 rounded-full bg-status-waiting/12 text-ui-xs font-medium leading-none text-status-waiting tabular-nums",
        paddingClass,
      )}
    >
      <span className="size-1.5 shrink-0 rounded-full bg-status-waiting" aria-hidden />
      <span>{waitingCount}</span>
    </span>
  );
}

export function HubPinnedTabs({
  activeTab,
  compactNarrow: compactNarrowProp,
  threadCount,
  waitingCount: waitingCountProp,
  threadsTabId,
  contextTabId,
  threadsPanelId,
  contextPanelId,
  scheduledTabId,
  scheduledPanelId,
  threadsTestId,
  contextTestId,
  onSelectThreads,
  onSelectContext,
  onSelectScheduled,
  onJumpToNextWaiting,
  getTabKeyboardProps,
}: HubPinnedTabsProps) {
  const waitingCount = waitingCountProp ?? 0;
  const compactNarrow = compactNarrowProp === true;
  const { t } = useTranslation();
  const showScheduledTab = activeTab === "scheduled" && onSelectScheduled !== undefined;
  const values = showScheduledTab ? HUB_RIGHT_PANE_TABS_WITH_SCHEDULED : HUB_RIGHT_PANE_TABS;
  const tabNodesRef = useRef(new Map<HubRightPaneTab, HTMLButtonElement>());
  const selectTab = (next: HubRightPaneTab) => {
    if (next === "context") {
      onSelectContext();
    } else if (next === "scheduled") {
      onSelectScheduled?.();
    } else {
      onSelectThreads();
    }
  };
  const standaloneTabItemProps = (itemValue: HubRightPaneTab): HubTabKeyboardItemProps => ({
    ref: (node: HTMLButtonElement | null) => {
      if (node) {
        tabNodesRef.current.set(itemValue, node);
      } else {
        tabNodesRef.current.delete(itemValue);
      }
    },
    tabIndex: itemValue === (activeTab ?? "activity") ? 0 : -1,
    onKeyDown: (event) => {
      if (values.length === 0) return;
      let nextValue: HubRightPaneTab | undefined;
      if (event.key === "ArrowRight" || event.key === "ArrowDown") {
        const currentIndex = Math.max(0, values.indexOf(itemValue));
        nextValue = values[(currentIndex + 1) % values.length];
      } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
        const currentIndex = Math.max(0, values.indexOf(itemValue));
        nextValue = values[(currentIndex - 1 + values.length) % values.length];
      } else if (event.key === "Home") {
        nextValue = values[0];
      } else if (event.key === "End") {
        nextValue = values[values.length - 1];
      } else {
        return;
      }
      event.preventDefault();
      if (nextValue === undefined || nextValue === itemValue) return;
      selectTab(nextValue);
      tabNodesRef.current.get(nextValue)?.focus();
    },
  });
  const tabItemProps = getTabKeyboardProps ?? standaloneTabItemProps;
  const hasWaitingBadge = waitingCount > 0;
  const waitingLabel = t("workspace:hubWaitingCount", { count: waitingCount });
  const compactTabTextClass = compactNarrow ? "text-ui-sm @[360px]/docktabs:text-ui" : undefined;

  return (
    <div
      data-testid="hub-pinned-tabs"
      className={cn(
        "flex h-full shrink-0 items-stretch @[380px]/hubheader:gap-4",
        compactNarrow ? "gap-2 @[360px]/docktabs:gap-3" : "gap-3",
      )}
    >
      <div
        className={cn(
          "flex h-full shrink-0 items-center",
          compactNarrow ? "gap-1 @[360px]/docktabs:gap-1.5" : "gap-1.5",
        )}
      >
        <button
          id={threadsTabId}
          type="button"
          role="tab"
          aria-selected={activeTab === "activity"}
          data-surface-tab-active={activeTab === "activity" ? "" : undefined}
          aria-controls={threadsPanelId}
          data-testid={threadsTestId}
          onClick={onSelectThreads}
          {...tabItemProps("activity")}
          className={cn(
            HUB_TAB_BUTTON_BASE_CLASS,
            compactTabTextClass,
            activeTab === "activity"
              ? "font-medium text-foreground"
              : "font-normal text-muted-foreground hover:text-foreground",
          )}
        >
          <span>{t("chat:views_threads")}</span>
          {threadCount > 0 ? (
            <span
              className={cn(
                "text-ui-xs font-normal leading-none tabular-nums text-[var(--color-text-foreground-tertiary)]",
                compactNarrow && "hidden @[360px]/docktabs:inline",
              )}
            >
              {threadCount}
            </span>
          ) : null}
          {hasWaitingBadge && !onJumpToNextWaiting ? (
            <HubThreadsWaitingBadge
              waitingCount={waitingCount}
              waitingLabel={waitingLabel}
              compactNarrow={compactNarrow}
            />
          ) : null}
          {activeTab === "activity" ? (
            <span aria-hidden className={HUB_TAB_ACTIVE_INDICATOR_CLASS} />
          ) : null}
        </button>
        {hasWaitingBadge && onJumpToNextWaiting ? (
          <HubThreadsWaitingBadge
            waitingCount={waitingCount}
            waitingLabel={waitingLabel}
            compactNarrow={compactNarrow}
            onJumpToNextWaiting={onJumpToNextWaiting}
          />
        ) : null}
      </div>
      <button
        id={contextTabId}
        type="button"
        role="tab"
        aria-selected={activeTab === "context"}
        data-surface-tab-active={activeTab === "context" ? "" : undefined}
        aria-controls={contextPanelId}
        data-testid={contextTestId}
        onClick={onSelectContext}
        {...tabItemProps("context")}
        className={cn(
          HUB_TAB_BUTTON_BASE_CLASS,
          compactTabTextClass,
          activeTab === "context"
            ? "font-medium text-foreground"
            : "font-normal text-muted-foreground hover:text-foreground",
        )}
      >
        <span>{t("workspace:hubContext")}</span>
        {activeTab === "context" ? (
          <span aria-hidden className={HUB_TAB_ACTIVE_INDICATOR_CLASS} />
        ) : null}
      </button>
      {showScheduledTab ? (
        <button
          id={scheduledTabId}
          type="button"
          role="tab"
          aria-selected
          data-surface-tab-active=""
          aria-controls={scheduledPanelId}
          data-testid="hub-panel-tab-scheduled"
          onClick={onSelectScheduled}
          {...tabItemProps("scheduled")}
          className={cn(HUB_TAB_BUTTON_BASE_CLASS, "font-medium text-foreground")}
        >
          <span>{t("workspace:hubScheduledTasks")}</span>
          <span aria-hidden className={HUB_TAB_ACTIVE_INDICATOR_CLASS} />
        </button>
      ) : null}
    </div>
  );
}

function HubTabBarAddControl({
  newThreadTestId,
  onNewThread,
  onSelectScheduled,
}: Pick<HubRightPaneTabBarProps, "newThreadTestId" | "onNewThread" | "onSelectScheduled">) {
  const { t } = useTranslation();
  if (!onSelectScheduled) {
    return (
      <IconButton
        type="button"
        size="icon-xs"
        variant="chrome"
        data-testid={newThreadTestId}
        label={t("chat:sections_newThread")}
        tooltip={t("chat:sections_newThread")}
        className={HUB_HEADER_ICON_BUTTON_CLASS}
        onClick={onNewThread}
      >
        <PlusIcon className="size-3.5" aria-hidden />
      </IconButton>
    );
  }
  return (
    <Menu modal={false}>
      <MenuTrigger
        render={
          <IconButton
            type="button"
            size="icon-xs"
            variant="chrome"
            data-testid="hub-panel-add-menu"
            label={t("workspace:hubMoreViews")}
            tooltip={t("workspace:hubMoreViews")}
            className={HUB_HEADER_ICON_BUTTON_CLASS}
          >
            <PlusIcon className="size-3.5" aria-hidden />
          </IconButton>
        }
      />
      <ComposerPickerMenuPopup align="end" side="bottom" className="w-48">
        {onNewThread ? (
          <MenuItem data-testid={newThreadTestId} onClick={onNewThread}>
            <PlusIcon className="size-3.5 shrink-0" aria-hidden />
            <span>{t("chat:sections_newThread")}</span>
          </MenuItem>
        ) : null}
        <MenuItem data-testid="hub-panel-open-scheduled" onClick={onSelectScheduled}>
          <ClockIcon className="size-3.5 shrink-0" aria-hidden />
          <span>{t("workspace:hubScheduledTasks")}</span>
        </MenuItem>
      </ComposerPickerMenuPopup>
    </Menu>
  );
}

export function HubRightPaneTabBar({
  ariaLabel,
  newThreadTestId,
  onNewThread,
  ...tabs
}: HubRightPaneTabBarProps) {
  const tablistRef = useRef<HTMLDivElement>(null);
  useHorizontalWheelScroll(tablistRef);

  useLayoutEffect(() => {
    const strip = tablistRef.current;
    if (!strip || !tabs.activeTab) return;
    const revealActiveTab = () => {
      const activeTab = strip.querySelector<HTMLElement>("[data-surface-tab-active]");
      if (activeTab) {
        scrollTabIntoView(strip, activeTab);
      }
    };
    const resizeObserver = new ResizeObserver(revealActiveTab);
    resizeObserver.observe(strip);
    const frame = window.requestAnimationFrame(revealActiveTab);
    return () => {
      window.cancelAnimationFrame(frame);
      resizeObserver.disconnect();
    };
  }, [tabs.activeTab]);

  return (
    <div className="group/hub-tabbar flex h-full min-w-0 flex-1 items-center gap-1.5 @[380px]/hubheader:gap-2">
      <div
        ref={tablistRef}
        className="flex h-full min-w-0 items-stretch gap-3 @[380px]/hubheader:gap-4 overflow-x-auto overscroll-contain scroll-fade-x [--scroll-fade-size:1rem] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        role="tablist"
        aria-label={ariaLabel}
      >
        <HubPinnedTabs {...tabs} />
      </div>
      {onNewThread || tabs.onSelectScheduled ? (
        <div className="ms-auto flex shrink-0 items-center gap-1.5 @[380px]/hubheader:gap-2">
          <HubTabBarAddControl
            newThreadTestId={newThreadTestId}
            onNewThread={onNewThread}
            onSelectScheduled={tabs.onSelectScheduled}
          />
          <span
            aria-hidden
            className="h-3.5 w-px shrink-0 bg-[var(--app-surface-divider)] group-last/hub-tabbar:hidden"
          />
        </div>
      ) : null}
    </div>
  );
}
