import type { AutomationDefinition, ContextMenuItem, ProjectId, ThreadId } from "@synara/contracts";
import { useEffect, useId, useMemo, useRef, type ReactNode } from "react";
import { renderStaticMarkup } from "~/lib/renderStaticMarkup";
import { useThreadDetailPrewarm } from "~/threadDetailPrewarm";
import { hasThreadDetailResumeCursor } from "~/threadDetailResumeCursors";

import { Button } from "~/components/ui/button";
import { IconButton } from "~/components/ui/icon-button";
import {
  Menu,
  MenuItem,
  MenuSub,
  MenuSubPopup,
  MenuSubTrigger,
  MenuTrigger,
} from "~/components/ui/menu";
import { Switch } from "~/components/ui/switch";
import { ComposerPickerMenuPopup } from "~/components/chat/ComposerPickerMenuPopup";
import { PanelStateMessage } from "~/components/chat/PanelStateMessage";
import { PrStateChip } from "~/components/pullRequest/PrStateChip";
import { EnvironmentCollapsibleSection } from "~/components/chat/environment/EnvironmentRow";
import {
  ActivityFilterIcon,
  CheckIcon,
  Columns2Icon,
  EllipsisIcon,
  PinFilledIcon,
  PinIcon,
  RotateCcwIcon,
  SearchIcon,
  XIcon,
} from "~/lib/icons";
import { formatSchedule } from "~/lib/automationForm";
import { formatRelativeTime } from "~/lib/relativeTime";
import { cn } from "~/lib/utils";
import { readNativeApi } from "~/nativeApi";
import type { useAutomations } from "~/routes/-automations.shared";

import {
  limitGroupThreadEntries,
  type GroupThreadHierarchyEntry,
  type GroupThreadRow as GroupThreadRowData,
} from "./groupOverview.logic";
import { HubThreadStateGlyph } from "./HubThreadStateGlyph";
import { reopenHubThread, resolveHubThread } from "./hubThreadResolve";
import {
  filterHubThreadRows,
  groupHubThreadRows,
  resolveHubThreadStatusBadge,
  type HubThreadGroup,
  type HubThreadGroupBy,
  type HubThreadSortBy,
} from "./hubThreads.logic";
import type { useProjectAgent } from "./useProjectAgent";
import { selectHubViewState, useHubViewStateStore } from "~/hubViewStateStore";
import { useTranslation } from "~/i18n";

type ProjectAgent = ReturnType<typeof useProjectAgent>;
type Automations = ReturnType<typeof useAutomations>;

let cachedResolveMenuIcon: string | undefined;
let cachedSplitViewMenuIcon: string | undefined;
let cachedReopenMenuIcon: string | undefined;
let cachedPinMenuIcon: string | undefined;
const getResolveMenuIcon = () => (cachedResolveMenuIcon ??= renderStaticMarkup(<CheckIcon />));
const getSplitViewMenuIcon = () =>
  (cachedSplitViewMenuIcon ??= renderStaticMarkup(<Columns2Icon />));
const getReopenMenuIcon = () => (cachedReopenMenuIcon ??= renderStaticMarkup(<RotateCcwIcon />));
const getPinMenuIcon = () => (cachedPinMenuIcon ??= renderStaticMarkup(<PinIcon />));

const GROUP_OVERVIEW_ROW_TITLE_CLASS_NAME = "min-w-0 truncate text-ui font-medium text-foreground";

const GROUP_PANEL_EMPTY_STATE_CLASS_NAME =
  "justify-start px-3.5 py-3 text-left text-ui-sm leading-relaxed text-pretty";

const HUB_ROW_ACTION_BUTTON_CLASS =
  "relative !size-7 shrink-0 rounded-lg text-muted-foreground transition-[background-color,color,scale] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none hover:bg-foreground/[0.08] hover:text-foreground motion-safe:active:scale-[0.96] after:absolute after:-inset-y-1.5 after:-inset-x-0.5 after:content-['']";

export function GroupThreadsSection({
  projectId,
  rows: allRows,
  agent,
  activeThreadId,
  strip,
  onOpenThread,
  onOpenFullThread,
  onOpenThreadSplit,
  onOpenPullRequest,
}: {
  readonly projectId: ProjectId;
  readonly rows: readonly GroupThreadRowData[];
  readonly agent: ProjectAgent;
  readonly activeThreadId?: ThreadId | null | undefined;
  readonly strip?: ReactNode;
  readonly onOpenThread: (threadId: ThreadId) => void;
  readonly onOpenFullThread?: ((threadId: ThreadId) => void) | undefined;
  readonly onOpenThreadSplit: (threadId: ThreadId) => void;
  readonly onOpenPullRequest?: ((url: string) => void) | undefined;
}) {
  const { t } = useTranslation();
  const hubView = useHubViewStateStore(selectHubViewState(projectId));
  const setSearchQuery = useHubViewStateStore((state) => state.setThreadsSearchQuery);
  const setGroupBy = useHubViewStateStore((state) => state.setThreadsGroupBy);
  const setSortBy = useHubViewStateStore((state) => state.setThreadsSortBy);
  const togglePinned = useHubViewStateStore((state) => state.toggleWorkerPinned);
  const { threadsSearchQuery: searchQuery, pinnedWorkerThreadIds } = hubView;
  const { threadsGroupBy: groupBy, threadsSortBy: sortBy } = hubView;
  const { prewarmThreadDetail, prewarmThreadDetailForActivation } = useThreadDetailPrewarm();
  const hoverPrewarmTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelHoverPrewarm = () => {
    if (hoverPrewarmTimerRef.current !== null) {
      clearTimeout(hoverPrewarmTimerRef.current);
      hoverPrewarmTimerRef.current = null;
    }
  };
  useEffect(() => cancelHoverPrewarm, []);
  const handleHoverThread = (threadId: ThreadId) => {
    cancelHoverPrewarm();
    if (threadId === activeThreadId) return;
    if (hasThreadDetailResumeCursor(threadId)) {
      prewarmThreadDetail(threadId);
      return;
    }
    hoverPrewarmTimerRef.current = setTimeout(() => {
      hoverPrewarmTimerRef.current = null;
      prewarmThreadDetailForActivation(threadId);
    }, 80);
  };
  const handlePointerDownThread = (threadId: ThreadId) => {
    cancelHoverPrewarm();
    prewarmThreadDetailForActivation(threadId);
  };

  const filteredRows = useMemo(
    () => filterHubThreadRows(allRows, searchQuery),
    [allRows, searchQuery],
  );
  const pinnedIdSet = useMemo(
    () => new Set<ThreadId>(pinnedWorkerThreadIds),
    [pinnedWorkerThreadIds],
  );
  const groups = useMemo(
    () => groupHubThreadRows(filteredRows, { groupBy, sortBy, pinnedIds: pinnedWorkerThreadIds }),
    [filteredRows, groupBy, sortBy, pinnedWorkerThreadIds],
  );

  if (allRows.length === 0) {
    return (
      <div className="flex flex-col gap-4">
        {strip}
        <div data-tone="quiet" className="hub-card rounded-xl">
          <PanelStateMessage
            density="compact"
            fill="flex"
            className={GROUP_PANEL_EMPTY_STATE_CLASS_NAME}
          >
            <p>{t("workspace:noThreadsYetAskTheCoordinatorForWorkAnd")}</p>
          </PanelStateMessage>
        </div>
      </div>
    );
  }

  const searching = searchQuery.trim().length > 0;
  const groupByOptions: ReadonlyArray<{ readonly id: HubThreadGroupBy; readonly label: string }> = [
    { id: "status", label: t("workspace:hubGroupByStatus") },
    { id: "date", label: t("workspace:hubGroupByDate") },
    { id: "none", label: t("workspace:hubGroupByNone") },
  ];
  const sortByOptions: ReadonlyArray<{ readonly id: HubThreadSortBy; readonly label: string }> = [
    { id: "last_activity", label: t("workspace:hubSortByLastActivity") },
    { id: "created", label: t("workspace:hubSortByCreated") },
    { id: "name", label: t("workspace:hubSortByName") },
  ];
  const hasCustomView = groupBy !== "status" || sortBy !== "last_activity";

  return (
    <div className="flex flex-col gap-4">
      <div className="flex h-8.5 w-full items-center rounded-xl bg-[var(--app-inset-surface,var(--input))] ps-3 pe-1 shadow-[inset_0_0_0_1px_var(--app-surface-divider)] transition-[background-color,box-shadow] duration-150 ease-out motion-reduce:transition-none hover:shadow-[inset_0_0_0_1px_var(--color-border-subtle,var(--color-border))] focus-within:bg-card focus-within:shadow-[0_0_0_1px_var(--ring)] focus-within:ring-2 focus-within:ring-ring/15">
        <SearchIcon
          className="size-3.5 shrink-0 text-[var(--color-text-foreground-tertiary)]"
          aria-hidden
        />
        <input
          type="search"
          value={searchQuery}
          onChange={(event) => setSearchQuery(projectId, event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape" && searchQuery.length > 0) {
              event.preventDefault();
              event.stopPropagation();
              setSearchQuery(projectId, "");
            }
          }}
          placeholder={t("workspace:hubSearchThreads")}
          aria-label={t("workspace:hubSearchThreads")}
          data-testid="hub-threads-search"
          className="h-full min-w-0 flex-1 bg-transparent ps-2 pe-1 font-sans! text-ui-sm text-foreground placeholder:text-[var(--color-text-placeholder)] outline-hidden [&::-webkit-search-cancel-button]:hidden"
        />
        {searchQuery.length > 0 ? (
          <button
            type="button"
            aria-label={t("workspace:hubClearSearch")}
            onClick={() => setSearchQuery(projectId, "")}
            className="relative inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-[color,background-color,scale] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none hover:bg-foreground/[0.06] hover:text-foreground motion-safe:active:scale-[0.96] after:absolute after:-inset-y-2 after:-inset-x-1.5 after:content-[''] focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
          >
            <XIcon className="size-3" aria-hidden />
          </button>
        ) : null}
        <span aria-hidden className="mx-1.5 h-3.5 w-px shrink-0 bg-[var(--app-surface-divider)]" />
        <Menu>
          <MenuTrigger
            render={
              <Button
                type="button"
                size="icon-xs"
                variant="chrome"
                aria-label={t("workspace:hubDisplayOptions")}
                title={t("workspace:hubDisplayOptions")}
                data-testid="hub-threads-display-menu"
                className={cn(
                  "relative !size-7 shrink-0 rounded-lg text-muted-foreground transition-[background-color,color,scale] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none hover:bg-foreground/[0.06] hover:text-foreground motion-safe:active:scale-[0.96] after:absolute after:-inset-1.5 after:content-['']",
                  hasCustomView &&
                    "bg-[var(--color-background-elevated-secondary)] text-foreground",
                )}
              />
            }
          >
            <ActivityFilterIcon className="size-3.5" aria-hidden />
            {hasCustomView ? (
              <span
                className="absolute top-0.5 end-0.5 size-1.5 rounded-full bg-[var(--project-blue)] ring-2 ring-[var(--color-background-elevated-secondary)]"
                aria-hidden
              />
            ) : null}
          </MenuTrigger>
          <ComposerPickerMenuPopup align="end" side="bottom" className="w-44">
            <MenuSub>
              <MenuSubTrigger>{t("workspace:groupBy")}</MenuSubTrigger>
              <MenuSubPopup className="w-40">
                {groupByOptions.map((option) => (
                  <MenuItem
                    key={option.id}
                    onClick={() => setGroupBy(projectId, option.id)}
                    className="flex items-center justify-between gap-2"
                  >
                    <span>{option.label}</span>
                    {groupBy === option.id ? (
                      <CheckIcon className="size-3.5 shrink-0" aria-hidden />
                    ) : null}
                  </MenuItem>
                ))}
              </MenuSubPopup>
            </MenuSub>
            <MenuSub>
              <MenuSubTrigger>{t("workspace:sort_sortThreads")}</MenuSubTrigger>
              <MenuSubPopup className="w-44">
                {sortByOptions.map((option) => (
                  <MenuItem
                    key={option.id}
                    onClick={() => setSortBy(projectId, option.id)}
                    className="flex items-center justify-between gap-2"
                  >
                    <span>{option.label}</span>
                    {sortBy === option.id ? (
                      <CheckIcon className="size-3.5 shrink-0" aria-hidden />
                    ) : null}
                  </MenuItem>
                ))}
              </MenuSubPopup>
            </MenuSub>
          </ComposerPickerMenuPopup>
        </Menu>
      </div>

      {searching ? null : strip}

      {groups.length === 0 ? (
        <div
          data-tone="quiet"
          className="hub-card flex flex-col items-start gap-2.5 rounded-xl px-3.5 py-3"
        >
          <p className="text-ui-sm text-pretty text-muted-foreground">
            {t("workspace:hubNoMatchingThreads")}
          </p>
          {searchQuery.length > 0 ? (
            <Button
              type="button"
              size="xs"
              variant="secondary"
              className="rounded-lg transition-[background-color,color,scale] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none motion-safe:active:scale-[0.96]"
              onClick={() => setSearchQuery(projectId, "")}
            >
              {t("workspace:hubClearSearch")}
            </Button>
          ) : null}
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {groups.map((group) => (
            <HubThreadGroupSection
              key={group.id}
              projectId={projectId}
              group={group}
              searching={searching}
              renderRow={({ row, depth }) => (
                <GroupThreadRow
                  key={row.thread.id}
                  row={row}
                  depth={depth}
                  namesState={row.state !== group.stateId}
                  pinned={pinnedIdSet.has(row.thread.id)}
                  onTogglePin={() => togglePinned(projectId, row.thread.id)}
                  agent={agent}
                  active={activeThreadId === row.thread.id}
                  onHoverThread={handleHoverThread}
                  onPointerDownThread={handlePointerDownThread}
                  onOpenThread={onOpenThread}
                  onOpenFullThread={onOpenFullThread}
                  onOpenThreadSplit={onOpenThreadSplit}
                  onOpenPullRequest={onOpenPullRequest}
                />
              )}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function HubThreadGroupSection({
  projectId,
  group,
  searching,
  renderRow,
}: {
  readonly projectId: ProjectId;
  readonly group: HubThreadGroup;
  readonly searching: boolean;
  readonly renderRow: (entry: GroupThreadHierarchyEntry) => ReactNode;
}) {
  const { t } = useTranslation();
  const expandedBuckets = useHubViewStateStore(selectHubViewState(projectId)).expandedBuckets;
  const setBucketExpanded = useHubViewStateStore((state) => state.setBucketExpanded);
  const moreId = `more:${group.id}`;
  const closedId = `closed:${group.id}`;
  const showAll = searching || expandedBuckets.includes(moreId);
  const { visible, hiddenCount } = limitGroupThreadEntries(
    group.entries,
    showAll ? group.entries.length : undefined,
  );
  const collapsible = !searching && limitGroupThreadEntries(group.entries).hiddenCount > 0;
  const list = (
    <div className="flex flex-col gap-1">
      {visible.map(renderRow)}
      {collapsible ? (
        <Button
          type="button"
          size="xs"
          variant="ghost"
          aria-expanded={showAll}
          data-testid="hub-threads-show-more"
          className="self-center gap-1 rounded-lg px-2.5 text-ui-sm font-medium"
          onClick={() => setBucketExpanded(projectId, moreId, !showAll)}
        >
          {showAll ? t("workspace:timeline_showLess") : t("workspace:hubShowMore")}
          {showAll ? null : (
            <span className="font-normal tabular-nums text-muted-foreground">· {hiddenCount}</span>
          )}
        </Button>
      ) : null}
    </div>
  );
  if (group.labelKey === null) {
    return <section className="flex flex-col">{list}</section>;
  }
  const count = group.stateId
    ? group.entries.filter(({ row }) => row.state === group.stateId).length
    : group.entries.length;
  const stored = group.defaultOpen
    ? !expandedBuckets.includes(closedId)
    : expandedBuckets.includes(group.id);
  const needsAttentionBucket = group.id === "waiting" || group.id === "review";
  return (
    <section data-hub-thread-bucket={group.id}>
      <EnvironmentCollapsibleSection
        open={searching || stored}
        onOpenChange={(open) =>
          group.defaultOpen
            ? setBucketExpanded(projectId, closedId, !open)
            : setBucketExpanded(projectId, group.id, open)
        }
        triggerClassName="min-h-8 rounded-lg px-2.5 py-1.5"
        label={
          <span className="flex items-center gap-1.5 text-ui-sm font-normal text-muted-foreground">
            {group.id === "pinned" ? (
              <PinFilledIcon className="size-3 shrink-0" aria-hidden />
            ) : null}
            <span className={cn(needsAttentionBucket && "font-medium text-foreground/85")}>
              {t(group.labelKey)}
            </span>
            <span aria-hidden>·</span>
            <span className="tabular-nums">{count}</span>
          </span>
        }
      >
        {list}
      </EnvironmentCollapsibleSection>
    </section>
  );
}

interface GroupThreadRowProps {
  readonly row: GroupThreadRowData;
  readonly depth: number;
  readonly namesState: boolean;
  readonly pinned: boolean;
  readonly onTogglePin: () => void;
  readonly agent: ProjectAgent;
  readonly active: boolean;
  readonly onHoverThread: (threadId: ThreadId) => void;
  readonly onPointerDownThread: (threadId: ThreadId) => void;
  readonly onOpenThread: (threadId: ThreadId) => void;
  readonly onOpenFullThread?: ((threadId: ThreadId) => void) | undefined;
  readonly onOpenThreadSplit: (threadId: ThreadId) => void;
  readonly onOpenPullRequest?: ((url: string) => void) | undefined;
}

function useGroupThreadRowMenu({
  row,
  pinned,
  onTogglePin,
  agent,
  onOpenThread,
  onOpenFullThread,
  onOpenThreadSplit,
}: GroupThreadRowProps) {
  const { t } = useTranslation();
  const threadId = row.thread.id;
  const reopenErrorTitle = t(
    row.task ? "workspace:couldNotReopenTheTask" : "workspace:couldNotReopenTheThread",
  );
  const actions = {
    pin: onTogglePin,
    resolve: () =>
      void resolveHubThread({
        threadId,
        task: row.task,
        updateTaskStatus: agent.updateTaskStatus,
        resolvedMessage: t("workspace:hubMarkedResolved"),
        resolveErrorTitle: t(
          row.task ? "workspace:couldNotMarkTheTaskResolved" : "workspace:couldNotArchiveTheThread",
        ),
        reopenErrorTitle,
      }),
    reopen: () =>
      void reopenHubThread({
        threadId,
        task: row.task,
        updateTaskStatus: agent.updateTaskStatus,
        errorTitle: reopenErrorTitle,
      }),
    full: () => (onOpenFullThread ?? onOpenThread)(threadId),
    split: () => onOpenThreadSplit(threadId),
  };
  type RowMenuItem = ContextMenuItem<keyof typeof actions>;
  const resolution: RowMenuItem[] =
    row.state !== "resolved"
      ? [{ id: "resolve", label: t("workspace:markResolved"), icon: getResolveMenuIcon() }]
      : row.canReopen
        ? [{ id: "reopen", label: t("git:reopen"), icon: getReopenMenuIcon() }]
        : [];
  return async (source: HTMLElement, position: { x: number; y: number }) => {
    const api = readNativeApi();
    if (!api) return;
    const clicked = await api.contextMenu.show<keyof typeof actions>(
      [
        ...resolution,
        {
          id: "pin",
          label: t(pinned ? "workspace:hubUnpinThread" : "workspace:hubPinThread"),
          icon: getPinMenuIcon(),
        },
        { id: "full", label: t("workspace:hubOpenFull"), separatorBefore: true },
        { id: "split", label: t("workspace:openInSplitView"), icon: getSplitViewMenuIcon() },
      ],
      position,
    );
    if (!clicked || !source.isConnected || api !== readNativeApi()) return;
    actions[clicked]();
  };
}

function GroupThreadRow(props: GroupThreadRowProps) {
  const { row, depth, active, onHoverThread, onPointerDownThread, onOpenThread } = props;
  const { t } = useTranslation();
  const showRowMenu = useGroupThreadRowMenu(props);
  const titleId = useId();
  const detailId = useId();
  const threadId = row.thread.id;
  const threadTitle = row.thread.title.trim() || t("workspace:searchPalette_untitledThread");
  const line = row.line?.kind === "key" ? t(row.line.key) : row.line?.text;

  return (
    <div
      data-thread-depth={depth}
      data-active={active ? "true" : undefined}
      className={cn(
        "group/grouprow relative flex flex-col rounded-xl px-2.5 py-2 transition-[background-color,box-shadow] duration-150 ease-out motion-reduce:transition-none",
        depth === 1 && "ms-4",
        depth > 1 && "ms-8",
        depth > 0 &&
          "before:pointer-events-none before:absolute before:-start-2 before:inset-y-1.5 before:w-px before:rounded-full before:bg-[var(--color-border)]",
        active ? "hub-card" : "hover:bg-[var(--color-background-elevated-secondary)]",
      )}
      onContextMenu={(event) => {
        event.preventDefault();
        void showRowMenu(event.currentTarget, { x: event.clientX, y: event.clientY });
      }}
    >
      <div className="flex items-start gap-2">
        <button
          type="button"
          aria-current={active ? "true" : undefined}
          aria-labelledby={titleId}
          aria-describedby={detailId}
          className="flex min-w-0 flex-1 cursor-pointer items-start gap-2.5 rounded-lg text-start outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
          title={
            row.taskLine
              ? t("workspace:symbol3", { value0: threadTitle, value1: row.taskLine })
              : threadTitle
          }
          onPointerEnter={() => onHoverThread(threadId)}
          onFocus={() => onHoverThread(threadId)}
          onPointerDown={() => onPointerDownThread(threadId)}
          onClick={() => onOpenThread(threadId)}
        >
          <HubThreadStateGlyph state={row.state} className="mt-px" />
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span
              id={titleId}
              className={cn(
                GROUP_OVERVIEW_ROW_TITLE_CLASS_NAME,
                "leading-snug",
                row.state === "resolved" && "font-normal text-muted-foreground",
              )}
            >
              {threadTitle}
            </span>
            <span id={detailId} className="flex min-w-0 flex-col">
              {props.namesState ? (
                <span className="sr-only">
                  {t(resolveHubThreadStatusBadge(row.state).labelKey)}
                </span>
              ) : null}
              {line ? (
                <span
                  data-hub-thread-line=""
                  title={line}
                  className={cn(
                    "line-clamp-2 text-ui-sm leading-snug wrap-anywhere",
                    row.lineTone === "error"
                      ? "text-status-failure"
                      : row.lineTone === "action"
                        ? "font-medium text-status-waiting"
                        : "text-muted-foreground",
                  )}
                >
                  {line}
                </span>
              ) : null}
            </span>
          </span>
        </button>
        <GroupThreadRowTrailing
          row={row}
          menuLabel={t("workspace:threadActionsFor", { value0: threadTitle })}
          onOpenMenu={(source, position) => void showRowMenu(source, position)}
        />
      </div>
      {row.pullRequest ? (
        <GroupThreadRowPullRequest
          pullRequest={row.pullRequest}
          onOpenPullRequest={props.onOpenPullRequest}
        />
      ) : null}
    </div>
  );
}

function GroupThreadRowTrailing({
  row,
  menuLabel,
  onOpenMenu,
}: {
  readonly row: GroupThreadRowData;
  readonly menuLabel: string;
  readonly onOpenMenu: (source: HTMLElement, position: { x: number; y: number }) => void;
}) {
  const { t, formatLocale } = useTranslation();
  return (
    <span className="relative flex h-5 min-w-7 shrink-0 items-center justify-end">
      <span className="flex items-center gap-1.5 transition-opacity duration-150 motion-reduce:transition-none group-focus-within/grouprow:opacity-0 group-hover/grouprow:opacity-0 pointer-coarse:me-8 pointer-coarse:opacity-100!">
        {row.unread ? (
          <>
            <span
              aria-hidden
              data-testid="hub-thread-unread"
              className="block size-1.5 shrink-0 rounded-full bg-[var(--project-blue)]"
            />
            <span className="sr-only">{t("workspace:hubUnread")}</span>
          </>
        ) : null}
        <span
          className={cn(
            "text-ui-xs tabular-nums",
            row.unread ? "font-medium text-foreground/75" : "text-muted-foreground",
          )}
        >
          {formatRelativeTime(
            row.thread.updatedAt ?? row.thread.createdAt,
            undefined,
            formatLocale,
          )}
        </span>
      </span>
      <IconButton
        type="button"
        label={menuLabel}
        tooltip={t("workspace:threadActions")}
        data-testid="hub-thread-menu"
        className={cn(
          HUB_ROW_ACTION_BUTTON_CLASS,
          "absolute! end-0 opacity-0 group-focus-within/grouprow:opacity-100 group-hover/grouprow:opacity-100 pointer-coarse:opacity-100",
        )}
        onClick={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          onOpenMenu(event.currentTarget, { x: rect.right, y: rect.bottom });
        }}
      >
        <EllipsisIcon className="size-3.5" />
      </IconButton>
    </span>
  );
}

function GroupThreadRowPullRequest({
  pullRequest,
  onOpenPullRequest,
}: {
  readonly pullRequest: NonNullable<GroupThreadRowData["pullRequest"]>;
  readonly onOpenPullRequest?: ((url: string) => void) | undefined;
}) {
  return (
    <div className="flex h-6 items-center ps-[26px] pt-1">
      <span
        aria-hidden
        className="pointer-events-none absolute start-[17.5px] top-7 bottom-[18px] w-3.5 rounded-es-md border-s border-b border-[var(--color-border)]"
      />
      <PrStateChip
        pr={pullRequest}
        className="mx-0"
        onOpen={(event) => {
          const external = event.metaKey || event.ctrlKey || event.button === 1;
          if (onOpenPullRequest && !external) {
            onOpenPullRequest(pullRequest.url);
            return;
          }
          void readNativeApi()?.shell.openExternal(pullRequest.url);
        }}
      />
    </div>
  );
}

export function GroupAutomationsSection({
  definitions,
  automations,
  onOpenAutomation,
}: {
  readonly definitions: readonly AutomationDefinition[];
  readonly automations: Automations;
  readonly onOpenAutomation: (automationId: string) => void;
}) {
  const { t } = useTranslation();

  if (automations.isLoading && definitions.length === 0) {
    return (
      <div data-tone="quiet" className="hub-card rounded-xl">
        <PanelStateMessage
          density="compact"
          fill="flex"
          className={GROUP_PANEL_EMPTY_STATE_CLASS_NAME}
        >
          <p>{t("workspace:loadingAutomations")}</p>
        </PanelStateMessage>
      </div>
    );
  }
  if (definitions.length === 0) {
    return (
      <div data-tone="quiet" className="hub-card rounded-xl">
        <PanelStateMessage
          density="compact"
          fill="flex"
          className={GROUP_PANEL_EMPTY_STATE_CLASS_NAME}
        >
          <p>{t("workspace:hubNoScheduledTasks")}</p>
        </PanelStateMessage>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-1">
      {definitions.map((definition) => (
        <GroupAutomationRow
          key={definition.id}
          definition={definition}
          lastRun={automations.runsByAutomationId.get(definition.id)?.[0] ?? null}
          pending={automations.updateMutation.isPending}
          onToggleEnabled={(enabled) =>
            automations.updateMutation.mutate({ id: definition.id, enabled })
          }
          onOpen={() => onOpenAutomation(definition.id)}
        />
      ))}
    </div>
  );
}

function GroupAutomationRow({
  definition,
  lastRun,
  pending,
  onToggleEnabled,
  onOpen,
}: {
  readonly definition: AutomationDefinition;
  readonly lastRun: { readonly scheduledFor: string; readonly status: string } | null;
  readonly pending: boolean;
  readonly onToggleEnabled: (enabled: boolean) => void;
  readonly onOpen: () => void;
}) {
  const { t, formatLocale } = useTranslation();
  const lastRunFailed = lastRun?.status === "failed" || lastRun?.status === "error";

  return (
    <div className="flex min-h-10 items-center gap-2 rounded-xl px-2.5 py-2 transition-colors duration-150 ease-out motion-reduce:transition-none hover:bg-[var(--color-background-elevated-secondary)]">
      <button
        type="button"
        title={definition.name}
        className="flex min-w-0 flex-1 cursor-pointer flex-col gap-0.5 rounded-lg text-left outline-hidden transition-[scale] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none motion-safe:active:scale-[0.98] focus-visible:ring-1 focus-visible:ring-ring"
        onClick={onOpen}
      >
        <span
          className={cn(
            GROUP_OVERVIEW_ROW_TITLE_CLASS_NAME,
            !definition.enabled && "font-normal text-muted-foreground",
          )}
        >
          {definition.name}
        </span>
        <span className="flex min-w-0 items-center gap-1.5 text-ui-xs text-[var(--color-text-foreground-tertiary)]">
          <span className="min-w-0 truncate">
            {formatSchedule(definition.schedule, formatLocale)}
          </span>
          <span aria-hidden>·</span>
          <span
            className={cn(
              "inline-flex shrink-0 items-center gap-1 tabular-nums",
              lastRunFailed && "font-medium text-status-failure",
            )}
          >
            {lastRunFailed ? (
              <span
                aria-hidden
                data-testid="hub-automation-last-run-failed"
                className="size-1.5 shrink-0 rounded-full bg-status-failure"
              />
            ) : null}
            <span>
              {lastRun
                ? lastRunFailed
                  ? `${t("workspace:hubWorkState_failed")} ${formatRelativeTime(lastRun.scheduledFor, undefined, formatLocale)}`
                  : t("workspace:lastRun", {
                      value0: formatRelativeTime(lastRun.scheduledFor, undefined, formatLocale),
                    })
                : t("workspace:neverRun")}
            </span>
          </span>
        </span>
      </button>
      <Switch
        checked={definition.enabled}
        disabled={pending}
        aria-label={t("workspace:enable", { value0: definition.name })}
        onCheckedChange={onToggleEnabled}
      />
    </div>
  );
}
