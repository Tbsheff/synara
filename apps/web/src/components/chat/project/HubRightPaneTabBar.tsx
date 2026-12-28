import {
  type KeyboardEvent as ReactKeyboardEvent,
  type Ref,
  type RefObject,
  useLayoutEffect,
  useRef,
} from "react";

import { useTranslation } from "~/i18n";
import { CentralIcon } from "~/lib/central-icons";
import { BookIcon, ClockIcon, PlusIcon } from "~/lib/icons";
import { scrollTabIntoView } from "~/lib/tabStrip";

import "../../hub/hubShell.css";
import { IconButton } from "../../ui/icon-button";
import { Menu, MenuItem, MenuTrigger } from "../../ui/menu";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../../ui/tooltip";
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

export const HUB_PANEL_TAB_CLASS =
  "hub-focus relative inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[8px] pl-[9px] pr-2.5 text-hub [-webkit-app-region:no-drag]";

export interface HubRightPaneTabBarProps {
  readonly ariaLabel: string;
  readonly activeTab: HubRightPaneTab | null;
  readonly threadCount: number;
  readonly waitingCount?: number | undefined;
  readonly showWaitingOnThreadsTab?: boolean | undefined;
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
  readonly badgeCount?: number | undefined;
  readonly getTabKeyboardProps?: ((tab: HubRightPaneTab) => HubTabKeyboardItemProps) | undefined;
}

function HubThreadsWaitingBadge({
  waitingCount,
  waitingLabel,
  onJumpToNextWaiting,
}: {
  readonly waitingCount: number;
  readonly waitingLabel: string;
  readonly onJumpToNextWaiting?: (() => void) | undefined;
}) {
  const { t } = useTranslation();
  if (onJumpToNextWaiting) {
    return (
      <button
        type="button"
        data-testid="hub-threads-waiting-badge"
        title={t("workspace:hubJumpToNextWaiting", { value0: waitingLabel })}
        aria-label={t("workspace:hubJumpToNextWaiting", { value0: waitingLabel })}
        onClick={onJumpToNextWaiting}
        className="relative inline-flex h-5 shrink-0 cursor-pointer items-center justify-center rounded-md px-1 text-ui-xs font-medium leading-none text-status-waiting tabular-nums transition-[background-color,scale] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none hover:bg-foreground/[0.06] motion-safe:active:scale-[0.96] after:absolute after:-inset-x-2 after:-inset-y-2.5 after:content-[''] focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
      >
        <span>{waitingCount}</span>
      </button>
    );
  }
  return (
    <span
      data-testid="hub-threads-waiting-badge"
      title={waitingLabel}
      aria-label={waitingLabel}
      className="ms-0.5 inline-flex items-center text-ui-xs font-medium leading-none text-status-waiting tabular-nums"
    >
      <span>{waitingCount}</span>
    </span>
  );
}

const HUB_TAB_PADDING_PX = 19;
const HUB_TAB_ICON_AND_GAP_PX = 26;
const HUB_TAB_SPACING_PX = 3;
const HUB_TAB_CLOSE_ROOM_PX = 22;

export function useHubTabIconFit(ref: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const strip = ref.current;
    if (!strip) return;
    const fit = () => {
      let needed = -HUB_TAB_SPACING_PX;
      for (const tab of strip.querySelectorAll<HTMLElement>("[data-hub-panel-tab]")) {
        const label = tab.querySelector<HTMLElement>("[data-hub-tab-label]");
        const badge = tab.querySelector<HTMLElement>("[data-hub-tab-badge]");
        const closeRoom = tab.querySelector("[data-hub-tab-close]") ? HUB_TAB_CLOSE_ROOM_PX : 0;
        needed +=
          (label?.offsetWidth ?? 0) +
          (badge ? badge.offsetWidth + 6 : 0) +
          closeRoom +
          HUB_TAB_PADDING_PX +
          HUB_TAB_ICON_AND_GAP_PX +
          HUB_TAB_SPACING_PX;
      }
      const trailing = strip.querySelector<HTMLElement>("[data-hub-tab-trailing]");
      needed += trailing ? trailing.offsetWidth + 4 : 0;
      strip.toggleAttribute("data-hub-icons-hidden", needed > strip.clientWidth);
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(strip);
    return () => observer.disconnect();
  });
}

export function HubPinnedTabs({
  activeTab,
  badgeCount,
  threadCount,
  waitingCount: waitingCountProp,
  showWaitingOnThreadsTab,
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
  const showWaitingBadge =
    badgeCount === undefined &&
    waitingCount > 0 &&
    (showWaitingOnThreadsTab === true || activeTab !== "activity");
  const waitingLabel = t("workspace:hubWaitingCount", { count: waitingCount });

  return (
    <div data-testid="hub-pinned-tabs" className="flex h-full shrink-0 items-center gap-[3px]">
      <button
        id={threadsTabId}
        type="button"
        role="tab"
        aria-selected={activeTab === "activity"}
        data-surface-tab-active={activeTab === "activity" ? "" : undefined}
        aria-controls={threadsPanelId}
        data-testid={threadsTestId}
        data-hub-panel-tab=""
        onClick={onSelectThreads}
        {...tabItemProps("activity")}
        className={HUB_PANEL_TAB_CLASS}
      >
        <CentralIcon name="list-bullets-square" className="size-5" data-hub-tab-icon="" />
        <span data-hub-tab-label="">{t("chat:views_threads")}</span>
        {threadCount > 0 ? <span className="sr-only">{threadCount}</span> : null}
        {badgeCount !== undefined && badgeCount > 0 ? (
          <>
            <span aria-hidden data-testid="hub-threads-waiting-badge" data-hub-tab-badge="">
              {badgeCount > 9 ? "9+" : badgeCount}
            </span>
            <span className="sr-only">{t("workspace:hubWaitingCount", { count: badgeCount })}</span>
          </>
        ) : null}
        {showWaitingBadge && !onJumpToNextWaiting ? (
          <HubThreadsWaitingBadge waitingCount={waitingCount} waitingLabel={waitingLabel} />
        ) : null}
      </button>
      {showWaitingBadge && onJumpToNextWaiting ? (
        <HubThreadsWaitingBadge
          waitingCount={waitingCount}
          waitingLabel={waitingLabel}
          onJumpToNextWaiting={onJumpToNextWaiting}
        />
      ) : null}
      <button
        id={contextTabId}
        type="button"
        role="tab"
        aria-selected={activeTab === "context"}
        data-surface-tab-active={activeTab === "context" ? "" : undefined}
        aria-controls={contextPanelId}
        data-testid={contextTestId}
        data-hub-panel-tab=""
        onClick={onSelectContext}
        {...tabItemProps("context")}
        className={HUB_PANEL_TAB_CLASS}
      >
        <BookIcon className="m-px size-[18px] shrink-0" data-hub-tab-icon="" aria-hidden />
        <span data-hub-tab-label="">{t("workspace:hubContext")}</span>
      </button>
      {showScheduledTab ? (
        <div
          data-hub-panel-tab=""
          data-hub-closable=""
          data-surface-tab-active=""
          className="relative flex shrink-0"
        >
          <Tooltip>
            <TooltipTrigger
              render={
                <button
                  id={scheduledTabId}
                  type="button"
                  role="tab"
                  aria-selected
                  aria-controls={scheduledPanelId}
                  data-testid="hub-panel-tab-scheduled"
                  onClick={onSelectScheduled}
                  {...tabItemProps("scheduled")}
                  className={HUB_PANEL_TAB_CLASS}
                />
              }
            >
              <ClockIcon className="m-px size-[18px] shrink-0" data-hub-tab-icon="" aria-hidden />
              <span data-hub-tab-label="">{t("workspace:hubScheduledTab")}</span>
            </TooltipTrigger>
            <TooltipPopup side="bottom" className="hub-tooltip hub-shell-tooltip">
              {t("workspace:hubScheduledTab")}
            </TooltipPopup>
          </Tooltip>
          <button
            type="button"
            data-hub-tab-close=""
            aria-label={t("common:closeNamedItem", { title: t("workspace:hubScheduledTab") })}
            onClick={onSelectThreads}
            className="hub-focus"
          >
            <CentralIcon name="cross-small" className="size-4" />
          </button>
        </div>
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
  const rowRef = useRef<HTMLDivElement>(null);
  useHubTabIconFit(rowRef);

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
    <div
      ref={rowRef}
      data-hub-tabs=""
      className="group/hub-tabbar flex h-full min-w-0 flex-1 items-center gap-1.5 @[380px]/hubheader:gap-2"
    >
      <div
        ref={tablistRef}
        className="flex h-full min-w-0 items-stretch overflow-x-auto overscroll-contain px-px scroll-fade-x [--scroll-fade-size:1rem] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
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
