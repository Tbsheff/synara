import type { ProjectId, ThreadId } from "@synara/contracts";
import { Link } from "@tanstack/react-router";
import { useRef } from "react";

import { getFormatLocale, useTranslation } from "~/i18n";
import { runHubLifecycleAction } from "~/lib/hubActions";
import { EllipsisIcon, PinFilledIcon, PinIcon } from "~/lib/icons";
import { cn } from "~/lib/utils";
import type { SidebarThreadSummary } from "~/types";
import { resolveCoordinatorAppearance } from "./chat/group/coordinatorAppearance";
import { HubIconTile } from "./hub/HubIconTile";
import { HubMenuPopup } from "./hub/HubMenuPopup";
import { HubTooltip } from "./hub/HubTooltip";
import { HUB_SECONDARY_BUTTON_CLASS } from "./hub/hubStyles";
import { HubCardMenu, useHubPin, type HubMenuProject } from "./HubMenuItems";
import {
  formatHubTime,
  formatHubTimestamp,
  HUBS_PAGE_ICON_BUTTON_CLASS,
  type HubRow,
} from "./HubsPage.logic";
import { Menu, MenuItem, MenuTrigger } from "./ui/menu";

const REVEALED_ON_HOVER_CLASS =
  "opacity-0 group-focus-within/hub-card:opacity-100 group-hover/hub-card:opacity-100 data-popup-open:opacity-100 pointer-coarse:opacity-100";

const TITLE_CLASS = "block min-w-0 truncate text-start text-hub font-hub-label text-hub-ink";

export interface HubsPageCardProps {
  readonly row: HubRow;
  readonly nowMs: number;
  readonly onOpenThread: (threadId: ThreadId) => void;
  readonly onOpenSettings: (projectId: ProjectId, mode: "onboarding" | "edit") => void;
  readonly onDelete: (hub: HubMenuProject) => void;
}

export function HubsPageCard({
  row,
  nowMs,
  onOpenThread,
  onOpenSettings,
  onDelete,
}: HubsPageCardProps) {
  const { t } = useTranslation();
  const { hub, summary, archived } = row;
  const openRef = useRef<HTMLElement>(null);
  const appearance = resolveCoordinatorAppearance({
    coordinatorIcon: summary?.coordinatorIcon,
    coordinatorColor: summary?.coordinatorColor,
  });

  return (
    <li className="hub-list-card group/hub-card relative flex h-16 min-w-0 items-center gap-3 rounded-[12px] px-4">
      <HubIconTile appearance={appearance} size="lg" />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex min-w-0">
          <HubCardTitle row={row} openRef={openRef} onOpenSettings={onOpenSettings} />
        </div>
        <div className="flex min-w-0 items-center gap-1.5 text-hub-sm leading-[calc(17/13)] text-hub-ink-2">
          <HubCardState row={row} onOpenThread={onOpenThread} />
          {row.lastActivityAt ? (
            <HubCardTime
              iso={row.lastActivityAt}
              nowMs={nowMs}
              onOpen={() => openRef.current?.click()}
            />
          ) : null}
        </div>
      </div>
      <div className="relative z-1 flex shrink-0 items-center">
        <Menu keepOpenOnSubmenuInteraction>
          <MenuTrigger
            className={cn(HUBS_PAGE_ICON_BUTTON_CLASS, REVEALED_ON_HOVER_CLASS)}
            aria-label={t("workspace:hubMoreOptionsFor", { name: hub.name })}
          >
            <EllipsisIcon />
          </MenuTrigger>
          <HubCardMenu
            hub={hub}
            summary={summary}
            coordinator={row.coordinator}
            onOpenSettings={onOpenSettings}
            onDelete={onDelete}
          />
        </Menu>
        {archived ? (
          <button
            type="button"
            className={HUB_SECONDARY_BUTTON_CLASS}
            aria-label={t("workspace:unarchive", { value0: hub.name })}
            onClick={() => void runHubLifecycleAction("unarchive", hub)}
          >
            {t("workspace:detail_unarchive")}
          </button>
        ) : summary?.configured ? (
          <HubPinButton hub={hub} />
        ) : null}
      </div>
    </li>
  );
}

function HubCardTitle({
  row: { hub, summary, archived },
  openRef,
  onOpenSettings,
}: {
  readonly row: HubRow;
  readonly openRef: React.RefObject<HTMLElement | null>;
  readonly onOpenSettings: HubsPageCardProps["onOpenSettings"];
}) {
  if (archived) return <span className={TITLE_CLASS}>{hub.name}</span>;
  const openClass = cn("hub-list-open cursor-pointer", TITLE_CLASS);
  const threadId = summary?.coordinatorThreadId;
  return threadId ? (
    <Link
      ref={openRef as React.RefObject<HTMLAnchorElement | null>}
      to="/$threadId"
      params={{ threadId }}
      className={openClass}
    >
      {hub.name}
    </Link>
  ) : (
    <button
      ref={openRef as React.RefObject<HTMLButtonElement | null>}
      type="button"
      className={openClass}
      onClick={() => onOpenSettings(hub.id, "onboarding")}
    >
      {hub.name}
    </button>
  );
}

function HubCardTime({
  iso,
  nowMs,
  onOpen,
}: {
  readonly iso: string;
  readonly nowMs: number;
  readonly onOpen: () => void;
}) {
  const locale = getFormatLocale();
  return (
    <HubTooltip label={formatHubTimestamp(iso, locale)} side="bottom">
      <time
        dateTime={iso}
        className="relative z-1 min-w-0 cursor-pointer truncate"
        onClick={onOpen}
      >
        {formatHubTime(iso, nowMs, locale)}
      </time>
    </HubTooltip>
  );
}

function HubPinButton({ hub }: { readonly hub: HubMenuProject }) {
  const { t } = useTranslation();
  const { pinned, togglePinned } = useHubPin(hub.id);
  return (
    <HubTooltip label={pinned ? t("workspace:hubUnpin") : t("workspace:hubPin")} side="top">
      <button
        type="button"
        aria-label={t("workspace:hubPinNamed", { name: hub.name })}
        aria-pressed={pinned}
        className={cn(
          HUBS_PAGE_ICON_BUTTON_CLASS,
          pinned ? "bg-hub-ghost hover:bg-[var(--hub-pressed)]" : REVEALED_ON_HOVER_CLASS,
        )}
        onClick={togglePinned}
      >
        {pinned ? <PinFilledIcon /> : <PinIcon />}
      </button>
    </HubTooltip>
  );
}

function HubCardState({
  row,
  onOpenThread,
}: {
  readonly row: HubRow;
  readonly onOpenThread: (threadId: ThreadId) => void;
}) {
  const { t } = useTranslation();
  const state = hubStateKey(row);
  const [firstWaiting] = row.waiting;
  return (
    <>
      {firstWaiting ? (
        <HubCardWaiting first={firstWaiting} waiting={row.waiting} onOpenThread={onOpenThread} />
      ) : null}
      {state ? (
        <>
          <span className="shrink-0">{t(state)}</span>
          <span aria-hidden>·</span>
        </>
      ) : null}
    </>
  );
}

function hubStateKey({ archived, summary }: HubRow) {
  if (archived) return "workspace:hubsArchivedTab";
  if (!summary?.configured) return "workspace:hubNotSetUp";
  if (summary.pausedAt != null) return "workspace:hubPaused";
  return summary.coordinatorStatus === "running" ? "workspace:status_working" : null;
}

const WAITING_CLASS =
  "hub-focus relative z-1 flex shrink-0 cursor-pointer items-center gap-1.5 rounded-[4px] font-hub-label text-status-waiting after:absolute after:-inset-x-1 after:-inset-y-1 hover:underline";

const WAITING_DOT = <span aria-hidden className="size-1.5 rounded-full bg-status-waiting" />;

function HubCardWaiting({
  first,
  waiting,
  onOpenThread,
}: {
  readonly first: SidebarThreadSummary;
  readonly waiting: readonly SidebarThreadSummary[];
  readonly onOpenThread: (threadId: ThreadId) => void;
}) {
  const { t } = useTranslation();
  if (waiting.length === 1) {
    const reason = t(waitingReasonKey(first));
    return (
      <HubTooltip label={first.title} side="bottom">
        <button
          type="button"
          aria-label={`${reason}: ${first.title}`}
          className={WAITING_CLASS}
          onClick={() => onOpenThread(first.id)}
        >
          {WAITING_DOT}
          {reason}
        </button>
      </HubTooltip>
    );
  }
  return (
    <Menu>
      <MenuTrigger className={WAITING_CLASS}>
        {WAITING_DOT}
        {t("workspace:hubWaitingCount", { count: waiting.length })}
      </MenuTrigger>
      <HubMenuPopup align="start" side="bottom">
        {waiting.map((thread) => (
          <MenuItem key={thread.id} onClick={() => onOpenThread(thread.id)}>
            <span className="min-w-0 flex-1 truncate">{thread.title}</span>
            <span className="ms-4 shrink-0 text-hub-sm font-normal text-status-waiting">
              {t(waitingReasonKey(thread))}
            </span>
          </MenuItem>
        ))}
      </HubMenuPopup>
    </Menu>
  );
}

function waitingReasonKey(thread: SidebarThreadSummary) {
  if (thread.hasPendingApprovals) return "workspace:hubReviewPermission";
  return thread.hasPendingUserInput ? "workspace:hubAnswerQuestion" : "workspace:hubReviewThread";
}
