import { useRadioGroupKeyboardNav } from "~/hooks/useRadioGroupKeyboardNav";
import { useTranslation } from "~/i18n";
import { PlusIcon } from "~/lib/icons";
import { cn } from "~/lib/utils";

import { IconButton } from "../../ui/icon-button";
import type { HubRightPaneTab } from "./hubWorkerPane.logic";

const HUB_RIGHT_PANE_TABS: readonly HubRightPaneTab[] = ["activity", "context"];

export const HUB_HEADER_ICON_BUTTON_CLASS =
  "relative !size-7 @[380px]/hubheader:!size-8 shrink-0 rounded-lg squircle text-muted-foreground transition-[color,background-color,scale] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none hover:bg-[var(--color-background-elevated-secondary)] hover:text-foreground motion-safe:active:not-disabled:scale-[0.96] after:absolute after:-inset-y-1.5 after:-inset-x-0.5 @[380px]/hubheader:after:-inset-1 after:content-[''] pointer-coarse:after:-inset-1.5 [&_svg,&_[data-slot=central-icon]]:mx-0";

const HUB_TAB_BUTTON_BASE_CLASS =
  "relative inline-flex h-full shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap px-0.5 text-ui transition-[color,scale] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none motion-safe:active:scale-[0.96] after:absolute after:-inset-x-1.5 after:inset-y-0 after:content-[''] focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring focus-visible:rounded-sm";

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
  readonly threadsTestId?: string | undefined;
  readonly contextTestId?: string | undefined;
  readonly newThreadTestId?: string | undefined;
  readonly onSelectThreads: () => void;
  readonly onSelectContext: () => void;
  readonly onJumpToNextWaiting?: (() => void) | undefined;
  readonly onNewThread?: (() => void) | undefined;
}

export function HubPinnedTabs({
  activeTab,
  threadCount,
  waitingCount: waitingCountProp,
  threadsTabId,
  contextTabId,
  threadsPanelId,
  contextPanelId,
  threadsTestId,
  contextTestId,
  onSelectThreads,
  onSelectContext,
  onJumpToNextWaiting,
}: Omit<HubRightPaneTabBarProps, "ariaLabel" | "newThreadTestId" | "onNewThread">) {
  const waitingCount = waitingCountProp ?? 0;
  const { t } = useTranslation();
  const tabItemProps = useRadioGroupKeyboardNav<HubRightPaneTab>({
    values: HUB_RIGHT_PANE_TABS,
    value: activeTab ?? "activity",
    onValueChange: (next) => {
      if (next === "context") {
        onSelectContext();
      } else {
        onSelectThreads();
      }
    },
  });
  const hasWaitingBadge = waitingCount > 0;
  const waitingLabel = t("workspace:hubWaitingCount", { count: waitingCount });

  return (
    <div
      data-testid="hub-pinned-tabs"
      className="flex h-full shrink-0 items-stretch gap-3 @[380px]/hubheader:gap-4"
    >
      <div className="flex h-full shrink-0 items-center gap-1.5">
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
            activeTab === "activity"
              ? "font-medium text-foreground"
              : "font-normal text-muted-foreground hover:text-foreground",
          )}
        >
          <span>{t("chat:views_threads")}</span>
          {threadCount > 0 ? (
            <span className="text-ui-xs font-normal leading-none tabular-nums text-[var(--color-text-foreground-tertiary)]">
              {threadCount}
            </span>
          ) : null}
          {hasWaitingBadge && !onJumpToNextWaiting ? (
            <span
              data-testid="hub-threads-waiting-badge"
              title={waitingLabel}
              aria-label={waitingLabel}
              className="ms-0.5 inline-flex h-[18px] min-w-[18px] items-center justify-center gap-1 rounded-full bg-status-waiting/12 px-1.5 text-ui-xs font-medium leading-none text-status-waiting tabular-nums"
            >
              <span className="size-1.5 shrink-0 rounded-full bg-status-waiting" aria-hidden />
              <span>{waitingCount}</span>
            </span>
          ) : null}
          {activeTab === "activity" ? (
            <span aria-hidden className={HUB_TAB_ACTIVE_INDICATOR_CLASS} />
          ) : null}
        </button>
        {hasWaitingBadge && onJumpToNextWaiting ? (
          <button
            type="button"
            data-testid="hub-threads-waiting-badge"
            title={`${waitingLabel} — Jump to next waiting`}
            aria-label={`${waitingLabel}, jump to next waiting`}
            onClick={onJumpToNextWaiting}
            className="relative inline-flex h-5 shrink-0 cursor-pointer items-center justify-center gap-1 rounded-full bg-status-waiting/12 px-1.5 text-ui-xs font-medium leading-none text-status-waiting tabular-nums transition-[background-color,scale] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none hover:bg-status-waiting/20 motion-safe:active:scale-[0.96] after:absolute after:-inset-x-1.5 after:-inset-y-2.5 after:content-[''] focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
          >
            <span className="size-1.5 shrink-0 rounded-full bg-status-waiting" aria-hidden />
            <span>{waitingCount}</span>
          </button>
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
    </div>
  );
}

export function HubRightPaneTabBar({
  ariaLabel,
  newThreadTestId,
  onNewThread,
  ...tabs
}: HubRightPaneTabBarProps) {
  const { t } = useTranslation();
  return (
    <div className="flex h-full min-w-0 flex-1 items-center gap-1.5 @[380px]/hubheader:gap-2">
      <div
        className="flex h-full min-w-0 items-stretch gap-3 @[380px]/hubheader:gap-4 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        role="tablist"
        aria-label={ariaLabel}
      >
        <HubPinnedTabs {...tabs} />
      </div>
      {onNewThread ? (
        <div className="ml-auto flex shrink-0 items-center gap-1.5 @[380px]/hubheader:gap-2">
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
          <span aria-hidden className="h-3.5 w-px shrink-0 bg-[var(--app-surface-divider)]" />
        </div>
      ) : null}
    </div>
  );
}
