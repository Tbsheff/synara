import { useRadioGroupKeyboardNav } from "~/hooks/useRadioGroupKeyboardNav";
import { useTranslation } from "~/i18n";
import { PlusIcon } from "~/lib/icons";
import { cn } from "~/lib/utils";

import {
  CHAT_HEADER_CONTROL_CLASS_NAME,
  CHAT_SURFACE_CONTROL_ACTIVE_CLASS_NAME,
  CHAT_SURFACE_CONTROL_HOVER_CLASS_NAME,
  CHAT_SURFACE_CONTROL_IDLE_TEXT_CLASS_NAME,
  DOCK_HEADER_ICON_BUTTON_CLASS,
} from "../chatHeaderControls";
import { CountBadge } from "../../ui/count-badge";
import { IconButton } from "../../ui/icon-button";
import type { HubRightPaneTab } from "./hubWorkerPane.logic";

const HUB_RIGHT_PANE_TABS: readonly HubRightPaneTab[] = ["activity", "context"];

export interface HubRightPaneTabBarProps {
  readonly ariaLabel: string;
  readonly activeTab: HubRightPaneTab;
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
  readonly onNewThread?: (() => void) | undefined;
}

export function HubRightPaneTabBar({
  ariaLabel,
  activeTab,
  threadCount,
  waitingCount = 0,
  threadsTabId,
  contextTabId,
  threadsPanelId,
  contextPanelId,
  threadsTestId,
  contextTestId,
  newThreadTestId,
  onSelectThreads,
  onSelectContext,
  onNewThread,
}: HubRightPaneTabBarProps) {
  const { t } = useTranslation();
  const tabItemProps = useRadioGroupKeyboardNav<HubRightPaneTab>({
    values: HUB_RIGHT_PANE_TABS,
    value: activeTab,
    onValueChange: (next) => {
      if (next === "context") {
        onSelectContext();
      } else {
        onSelectThreads();
      }
    },
  });
  const threadsNav = tabItemProps("activity");
  const contextNav = tabItemProps("context");
  const hasWaitingBadge = waitingCount > 0;
  const hasCountBadge = threadCount > 0 || hasWaitingBadge;
  const waitingLabel = t("workspace:hubWaitingCount", { count: waitingCount });

  return (
    <div className="flex min-w-0 flex-1 items-center gap-1">
      <div
        className="flex min-w-0 items-center gap-0.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        role="tablist"
        aria-label={ariaLabel}
      >
        <button
          ref={threadsNav.ref}
          id={threadsTabId}
          type="button"
          role="tab"
          tabIndex={threadsNav.tabIndex}
          aria-selected={activeTab === "activity"}
          aria-controls={threadsPanelId}
          data-testid={threadsTestId}
          onKeyDown={threadsNav.onKeyDown}
          onClick={onSelectThreads}
          className={cn(
            CHAT_HEADER_CONTROL_CLASS_NAME,
            "inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap text-ui transition-[color,background-color,transform] duration-150 ease-out motion-reduce:transition-none motion-safe:active:scale-[0.96] focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring",
            hasCountBadge ? "ps-2 pe-1.5" : "px-2",
            activeTab === "activity"
              ? cn(CHAT_SURFACE_CONTROL_ACTIVE_CLASS_NAME, "font-medium")
              : cn(
                  CHAT_SURFACE_CONTROL_IDLE_TEXT_CLASS_NAME,
                  CHAT_SURFACE_CONTROL_HOVER_CLASS_NAME,
                ),
          )}
        >
          <span>{t("chat:views_threads")}</span>
          <CountBadge
            count={threadCount}
            className={cn(
              "inline-flex h-4 min-w-4 items-center justify-center leading-none tabular-nums",
              activeTab === "activity" && "text-foreground",
            )}
          />
          {hasWaitingBadge ? (
            <span
              data-testid="hub-threads-waiting-badge"
              title={waitingLabel}
              aria-label={waitingLabel}
              className="inline-flex h-4 min-w-4 items-center justify-center gap-1 rounded-full bg-amber-500/14 ps-1.5 pe-1.5 text-ui-xs font-medium leading-none text-amber-700 tabular-nums shadow-[0_0_0_1px_oklch(0.75_0.16_75/0.22)] dark:bg-amber-400/18 dark:text-amber-300 dark:shadow-[0_0_0_1px_oklch(0.82_0.15_80/0.28)]"
            >
              <span
                className="size-1.5 shrink-0 rounded-full bg-amber-500 dark:bg-amber-300"
                aria-hidden
              />
              <span>{waitingCount}</span>
            </span>
          ) : null}
        </button>
        <button
          ref={contextNav.ref}
          id={contextTabId}
          type="button"
          role="tab"
          tabIndex={contextNav.tabIndex}
          aria-selected={activeTab === "context"}
          aria-controls={contextPanelId}
          data-testid={contextTestId}
          onKeyDown={contextNav.onKeyDown}
          onClick={onSelectContext}
          className={cn(
            CHAT_HEADER_CONTROL_CLASS_NAME,
            "inline-flex cursor-pointer items-center whitespace-nowrap px-2 text-ui transition-[color,background-color,transform] duration-150 ease-out motion-reduce:transition-none motion-safe:active:scale-[0.96] focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring",
            activeTab === "context"
              ? cn(CHAT_SURFACE_CONTROL_ACTIVE_CLASS_NAME, "font-medium")
              : cn(
                  CHAT_SURFACE_CONTROL_IDLE_TEXT_CLASS_NAME,
                  CHAT_SURFACE_CONTROL_HOVER_CLASS_NAME,
                ),
          )}
        >
          <span>{t("workspace:hubContext")}</span>
        </button>
      </div>
      {onNewThread ? (
        <IconButton
          type="button"
          size="icon-xs"
          variant="chrome"
          data-testid={newThreadTestId}
          label={t("chat:sections_newThread")}
          tooltip={t("chat:sections_newThread")}
          className={cn(
            DOCK_HEADER_ICON_BUTTON_CLASS,
            "transition-[color,background-color,transform] duration-150 ease-out motion-safe:active:scale-[0.96]",
          )}
          onClick={onNewThread}
        >
          <PlusIcon className="size-3.5" aria-hidden />
        </IconButton>
      ) : null}
    </div>
  );
}
