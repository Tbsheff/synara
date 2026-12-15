import { useTranslation } from "~/i18n";
import { PlusIcon } from "~/lib/icons";
import { cn } from "~/lib/utils";

import { DOCK_HEADER_ICON_BUTTON_CLASS } from "../chatHeaderControls";
import { IconButton } from "../../ui/icon-button";
import type { HubRightPaneTab } from "./hubWorkerPane.logic";

export interface HubRightPaneTabBarProps {
  readonly ariaLabel: string;
  readonly activeTab: HubRightPaneTab;
  readonly threadCount: number;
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
  threadsTestId,
  contextTestId,
  newThreadTestId,
  onSelectThreads,
  onSelectContext,
  onNewThread,
}: HubRightPaneTabBarProps) {
  const { t } = useTranslation();

  return (
    <div className="flex min-w-0 items-center gap-1">
      <div className="flex min-w-0 items-center gap-1" role="tablist" aria-label={ariaLabel}>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "activity"}
          data-testid={threadsTestId}
          onClick={onSelectThreads}
          className={cn(
            "inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-ui transition-colors focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring",
            activeTab === "activity"
              ? "bg-[var(--sidebar-selected)] font-medium text-foreground"
              : "text-muted-foreground hover:bg-[var(--color-background-button-secondary-hover)] hover:text-foreground",
          )}
        >
          <span>Threads</span>
          {threadCount > 0 ? (
            <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-info/90 px-1.5 text-ui-xs font-semibold tabular-nums text-white">
              {threadCount}
            </span>
          ) : null}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "context"}
          data-testid={contextTestId}
          onClick={onSelectContext}
          className={cn(
            "inline-flex h-7 cursor-pointer items-center rounded-md px-2 text-ui transition-colors focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring",
            activeTab === "context"
              ? "bg-[var(--sidebar-selected)] font-medium text-foreground"
              : "text-muted-foreground hover:bg-[var(--color-background-button-secondary-hover)] hover:text-foreground",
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
          label={t("workspace:primaryActions_newThread")}
          tooltip={t("workspace:primaryActions_newThread")}
          className={DOCK_HEADER_ICON_BUTTON_CLASS}
          onClick={onNewThread}
        >
          <PlusIcon className="size-3.5" />
        </IconButton>
      ) : null}
    </div>
  );
}
