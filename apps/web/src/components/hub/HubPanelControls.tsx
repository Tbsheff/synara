import type { ComponentProps, ReactNode } from "react";

import { useTranslation } from "~/i18n";
import { CentralIcon } from "~/lib/central-icons";
import { cn } from "~/lib/utils";

import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import "./hubShell.css";

const HUB_PANEL_BUTTON_CLASS =
  "hub-focus relative inline-flex h-7 shrink-0 cursor-pointer items-center justify-center rounded-[8px] text-hub-ink [-webkit-app-region:no-drag] hover:bg-hub-ghost";

const UNREAD_NOTCH_MASK = "radial-gradient(circle at 18px 2px, transparent 4px, #000 4.5px)";

function HubPanelButton({
  tooltip,
  className,
  ...props
}: ComponentProps<"button"> & { readonly tooltip: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button type="button" className={cn(HUB_PANEL_BUTTON_CLASS, className)} {...props} />
        }
      />
      <TooltipPopup side="bottom" className="hub-tooltip hub-shell-tooltip">
        <span className="flex flex-col whitespace-nowrap">{tooltip}</span>
      </TooltipPopup>
    </Tooltip>
  );
}

function HubTooltipLine({
  label,
  shortcut,
}: {
  readonly label: string;
  readonly shortcut?: string | null | undefined;
}) {
  return (
    <span className="flex items-center gap-2">
      {label}
      {shortcut ? <span className="opacity-60">{shortcut}</span> : null}
    </span>
  );
}

export function HubExpandButton({
  expanded,
  shortcut,
  onClick,
}: {
  readonly expanded: boolean;
  readonly shortcut?: string | null | undefined;
  readonly onClick: () => void;
}) {
  const { t } = useTranslation();
  const label = expanded ? t("workspace:hubShowChat") : t("workspace:hubExpandPanel");
  return (
    <HubPanelButton
      aria-label={label}
      aria-pressed={expanded}
      tooltip={<HubTooltipLine label={label} shortcut={shortcut} />}
      className={expanded ? "gap-1.5 px-2 text-hub font-hub-label" : "w-7"}
      onClick={onClick}
    >
      <CentralIcon name={expanded ? "minimize-45" : "expand-45"} className="m-0.5 size-4" />
      {expanded ? label : null}
    </HubPanelButton>
  );
}

export function HubSidePanelToggle({
  open,
  unreadCount,
  waitingCount = 0,
  showUnreadDot,
  shortcut,
  onClick,
}: {
  readonly open: boolean;
  readonly unreadCount: number;
  readonly waitingCount?: number;
  readonly showUnreadDot: boolean;
  readonly shortcut?: string | null | undefined;
  readonly onClick: () => void;
}) {
  const { t } = useTranslation();
  const unreadLabel =
    showUnreadDot && unreadCount > 0
      ? t("workspace:hubUnreadThreadCount", { count: unreadCount })
      : null;
  const waitingLabel =
    waitingCount > 0 ? t("workspace:hubWaitingCount", { count: waitingCount }) : null;
  const label = t("workspace:hubToggleSidePanel");
  const showDot = Boolean(unreadLabel ?? waitingLabel);
  return (
    <HubPanelButton
      aria-label={waitingLabel ? `${label}, ${waitingLabel}` : label}
      aria-description={unreadLabel ?? undefined}
      aria-pressed={open}
      data-hub-side-panel-toggle=""
      data-chat-dock-toggle={open ? undefined : ""}
      tooltip={
        <>
          <HubTooltipLine
            label={open ? t("workspace:hubHideSidePanel") : t("workspace:hubShowSidePanel")}
            shortcut={shortcut}
          />
          {waitingLabel ? <span className="opacity-60">{waitingLabel}</span> : null}
          {unreadLabel ? <span className="opacity-60">{unreadLabel}</span> : null}
        </>
      }
      className="w-7"
      onClick={onClick}
    >
      <span className="flex size-5" style={showDot ? { maskImage: UNREAD_NOTCH_MASK } : undefined}>
        <CentralIcon name="sidebar-simple-right-wide" className="size-5" />
      </span>
      {showDot ? (
        <span
          aria-hidden
          data-hub-unread-dot=""
          className="absolute top-[3px] left-[19px] size-1.5 rounded-full bg-hub-accent"
        />
      ) : null}
    </HubPanelButton>
  );
}
