import { type MouseEvent, type ReactNode, useId } from "react";

import { HubIconButton } from "~/components/hub/HubIconButton";
import { HubPrChip, HubPrStateIcon } from "~/components/hub/HubPrChip";
import { HubStatusIcon, type HubStatus } from "~/components/hub/HubStatusIcon";
import { Checkbox } from "~/components/ui/checkbox";
import { useTranslation } from "~/i18n";
import { EllipsisIcon, Undo2Icon } from "~/lib/icons";
import { cn } from "~/lib/utils";

import type { GroupThreadRow as GroupThreadRowData } from "./groupOverview.logic";
import { HubArtifactThumbnail } from "./HubArtifactPreview";
import type { HubArtifact } from "./hubArtifacts.logic";
import {
  formatHubThreadTime,
  resolveHubPullRequestChips,
  resolveHubThreadStatusBadge,
} from "./hubThreads.logic";

const MAX_ROW_THUMBNAILS = 3;

const ROW_CLASS =
  "hub-thread-row relative mx-2 grid grid-cols-[1rem_minmax(0,1fr)_auto] gap-x-3.5 rounded-[8px] py-2.5 pe-[11px] text-hub";
const ROW_TITLE_CLASS =
  "line-clamp-2 text-hub font-hub-label text-pretty wrap-anywhere text-hub-ink";
const ROW_SUMMARY_CLASS = "line-clamp-2 text-hub text-pretty wrap-anywhere text-hub-ink-2";
const ROW_ICON_BUTTON_CLASS = "!size-6 rounded-[6px]";

const rowIndent = (depth: number) => ({ paddingInlineStart: `${12 + depth * 20}px` });

export interface HubThreadRowActions {
  readonly onHover: (row: GroupThreadRowData) => void;
  readonly onPointerDown: (row: GroupThreadRowData) => void;
  readonly onOpen: (row: GroupThreadRowData) => void;
  readonly onOpenMenu: (row: GroupThreadRowData, anchor: HubMenuAnchor) => void;
  readonly onReopen: (row: GroupThreadRowData) => void;
  readonly onSelect: (row: GroupThreadRowData, selected: boolean) => void;
  readonly onOpenArtifact: (artifact: HubArtifact) => void;
  readonly onOpenPullRequest?: ((url: string) => void) | undefined;
}

export type HubMenuAnchor =
  | { readonly kind: "button"; readonly element: HTMLElement }
  | { readonly kind: "point"; readonly x: number; readonly y: number };

export function HubThreadRow({
  row,
  depth,
  namesState,
  active,
  selecting,
  selected,
  menuOpen,
  attachmentsHidden,
  artifacts,
  artifactRoot,
  actions,
}: {
  readonly row: GroupThreadRowData;
  readonly depth: number;
  readonly namesState: boolean;
  readonly active: boolean;
  readonly selecting: boolean;
  readonly selected: boolean;
  readonly menuOpen: boolean;
  readonly attachmentsHidden: boolean;
  readonly artifacts: readonly HubArtifact[];
  readonly artifactRoot: string | null;
  readonly actions: HubThreadRowActions;
}) {
  const { t } = useTranslation();
  const titleId = useId();
  const detailId = useId();
  const title = row.thread.title.trim() || t("workspace:searchPalette_untitledThread");
  const resolved = row.state === "resolved";
  const failed = row.lineTone === "error";
  const line = row.line?.kind === "key" ? t(row.line.key) : row.line?.text;
  const showChips = !resolved && !attachmentsHidden && row.pullRequests.length > 0;
  const showThumbnails =
    !resolved && !attachmentsHidden && artifactRoot !== null && artifacts.length > 0;
  const openContextMenu = (event: MouseEvent) => {
    event.preventDefault();
    actions.onOpenMenu(row, { kind: "point", x: event.clientX, y: event.clientY });
  };
  return (
    <div
      data-thread-depth={depth}
      data-active={active || undefined}
      data-selecting={selecting || undefined}
      data-menu-open={menuOpen || undefined}
      style={rowIndent(depth)}
      className={cn(
        ROW_CLASS,
        "hover:bg-hub-fill",
        (active || menuOpen || selected) && "bg-hub-fill",
      )}
      onContextMenu={openContextMenu}
    >
      <RowStatus
        state={failed && row.state === "waiting" ? "failed" : row.state}
        selectLabel={resolved ? undefined : t("workspace:hubSelectThread", { title })}
        selected={selected}
        onSelect={(next) => actions.onSelect(row, next)}
      />
      <button
        type="button"
        data-hub-thread-row=""
        aria-current={active ? "true" : undefined}
        aria-labelledby={titleId}
        aria-describedby={detailId}
        className="hub-thread-main col-start-2 row-start-1 flex min-w-0 cursor-pointer flex-col text-start outline-none after:absolute after:inset-0 after:rounded-[8px] focus-visible:after:shadow-[inset_0_0_0_1px_var(--hub-accent)]"
        title={
          row.taskLine ? t("workspace:symbol3", { value0: title, value1: row.taskLine }) : title
        }
        onPointerEnter={() => actions.onHover(row)}
        onFocus={() => actions.onHover(row)}
        onPointerDown={() => actions.onPointerDown(row)}
        onClick={() => actions.onOpen(row)}
      >
        <span
          id={titleId}
          className={cn(
            ROW_TITLE_CLASS,
            resolved &&
              "font-normal text-hub-ink-2 transition-colors duration-60 [.hub-thread-row:hover_&]:text-hub-ink",
          )}
        >
          {title}
        </span>
        <span id={detailId} className="flex min-w-0 flex-col">
          {namesState ? (
            <span className="sr-only">
              {t(
                failed
                  ? "workspace:hubWorkState_failed"
                  : resolveHubThreadStatusBadge(row.state).labelKey,
              )}
            </span>
          ) : null}
          {line && !resolved ? (
            <span data-hub-thread-line="" title={line} className={ROW_SUMMARY_CLASS}>
              {failed ? (
                <span className="me-1.5 font-hub-label text-hub-danger">
                  {t("workspace:hubWorkState_failed")}
                </span>
              ) : null}
              {line}
            </span>
          ) : null}
        </span>
      </button>
      <RowTrailing row={row} title={title} menuOpen={menuOpen} actions={actions} />
      {showChips || showThumbnails ? (
        <span aria-hidden className="hub-thread-line col-start-1 row-start-1" data-part="stem" />
      ) : null}
      {showChips ? (
        <>
          <span
            aria-hidden
            data-part={showThumbnails ? "branch" : "elbow"}
            className={cn("hub-thread-line col-start-1 row-start-2", !showThumbnails && "h-5")}
          />
          <RowPullRequests row={row} onOpenPullRequest={actions.onOpenPullRequest} />
        </>
      ) : null}
      {showThumbnails ? (
        <>
          <span
            aria-hidden
            data-part="elbow"
            className="hub-thread-line col-start-1 row-start-3 h-[54px]"
          />
          <div className="relative z-10 col-span-2 col-start-2 row-start-3 flex w-fit flex-wrap gap-2 pt-2">
            {artifacts.slice(0, MAX_ROW_THUMBNAILS).map((artifact) => (
              <HubArtifactThumbnail
                key={artifact.relativePath}
                artifact={artifact}
                root={artifactRoot}
                onOpen={actions.onOpenArtifact}
              />
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
}

function RowStatus({
  state,
  selectLabel,
  selected,
  onSelect,
}: {
  readonly state: HubStatus;
  readonly selectLabel?: string | undefined;
  readonly selected: boolean;
  readonly onSelect: (selected: boolean) => void;
}) {
  return (
    <span className="hub-thread-status relative z-10 col-start-1 row-start-1 -mx-0.5 grid h-lh w-5 place-items-center [&>*]:col-start-1 [&>*]:row-start-1">
      {selectLabel ? (
        <Checkbox
          aria-label={selectLabel}
          checked={selected}
          onCheckedChange={onSelect}
          className="hub-thread-select z-1 size-4 cursor-pointer sm:size-4"
        />
      ) : null}
      <HubStatusIcon state={state} />
    </span>
  );
}

function RowTrailing({
  row,
  title,
  menuOpen,
  actions,
}: {
  readonly row: GroupThreadRowData;
  readonly title: string;
  readonly menuOpen: boolean;
  readonly actions: HubThreadRowActions;
}) {
  const { t, formatLocale } = useTranslation();
  const timestamp = row.thread.updatedAt ?? row.thread.createdAt;
  const reopens = row.state === "resolved" && row.canReopen;
  return (
    <span className="hub-thread-trailing col-start-3 row-start-1 flex h-lh min-w-[18px] items-center justify-end ps-0.5">
      {reopens ? (
        <HubIconButton
          label={t("workspace:hubRowReopen")}
          className={cn(
            ROW_ICON_BUTTON_CLASS,
            "hub-thread-more absolute! end-[7px] top-2 z-10 text-hub-ink-2",
          )}
          onClick={() => actions.onReopen(row)}
        >
          <Undo2Icon className="size-4!" aria-hidden />
        </HubIconButton>
      ) : (
        <HubIconButton
          label={t("workspace:hubActionsFor", { name: title })}
          tooltip={t("workspace:threadActions")}
          data-testid="hub-thread-menu"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          className={cn(
            ROW_ICON_BUTTON_CLASS,
            "hub-thread-more absolute! end-[5px] top-2 z-10",
            menuOpen && "bg-hub-ghost",
          )}
          onClick={(event) =>
            actions.onOpenMenu(row, { kind: "button", element: event.currentTarget })
          }
        >
          <EllipsisIcon className="size-[13px]!" strokeWidth={2.6} aria-hidden />
        </HubIconButton>
      )}
      {row.unread ? (
        <span className="hub-thread-when absolute end-3 top-[17px] size-1.5 rounded-full bg-hub-accent">
          <span className="sr-only">{t("workspace:hubUnread")}</span>
        </span>
      ) : null}
      <time
        dateTime={timestamp}
        className={cn(
          "hub-thread-when text-hub-sm leading-[17px] whitespace-nowrap text-hub-ink-2",
          row.unread && "invisible",
        )}
      >
        {formatHubThreadTime(timestamp, Date.now(), formatLocale)}
      </time>
    </span>
  );
}

function RowPullRequests({
  row,
  onOpenPullRequest,
}: {
  readonly row: GroupThreadRowData;
  readonly onOpenPullRequest?: ((url: string) => void) | undefined;
}) {
  const { t } = useTranslation();
  return (
    <span
      role="group"
      aria-label={t("workspace:hubPullRequestCount", { count: row.pullRequests.length })}
      className="col-span-2 col-start-2 row-start-2 flex w-fit flex-wrap gap-x-3 gap-y-1 pt-2.5"
    >
      {resolveHubPullRequestChips(row.pullRequests).map((chip) =>
        chip.kind === "single" ? (
          <HubPrChip
            key={chip.pullRequest.url}
            number={chip.pullRequest.number}
            state={chip.pullRequest.state}
            url={chip.pullRequest.url}
            title={chip.pullRequest.title}
            onOpen={onOpenPullRequest}
            className="relative z-10"
          />
        ) : (
          <span key={chip.state} className="flex h-5 items-center gap-1 text-hub text-hub-ink-2">
            <HubPrStateIcon state={chip.state} />
            {t(`workspace:hubPrGroup_${chip.state}`, { number: chip.count })}
          </span>
        ),
      )}
    </span>
  );
}

export function HubQuietRow({
  state,
  title,
  summary,
  onOpen,
  children,
}: {
  readonly state: HubStatus;
  readonly title: string;
  readonly summary?: string | null | undefined;
  readonly onOpen?: (() => void) | undefined;
  readonly children?: ReactNode;
}) {
  const body = (
    <>
      <span className={ROW_TITLE_CLASS}>{title}</span>
      {summary ? <span className={ROW_SUMMARY_CLASS}>{summary}</span> : null}
    </>
  );
  return (
    <div style={rowIndent(0)} className={cn(ROW_CLASS, onOpen && "hover:bg-hub-fill")}>
      <span className="grid h-lh place-items-center">
        <HubStatusIcon state={state} />
      </span>
      <div className="col-span-2 flex min-w-0 flex-col items-start">
        {onOpen ? (
          <button
            type="button"
            title={title}
            onClick={onOpen}
            className="flex min-w-0 cursor-pointer flex-col text-start outline-none after:absolute after:inset-0 after:rounded-[8px] focus-visible:after:shadow-[inset_0_0_0_1px_var(--hub-accent)]"
          >
            {body}
          </button>
        ) : (
          body
        )}
        {children}
      </div>
    </div>
  );
}
