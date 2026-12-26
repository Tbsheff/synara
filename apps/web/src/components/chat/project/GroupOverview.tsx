import type { AutomationDefinition, ContextMenuItem, ProjectId, ThreadId } from "@synara/contracts";
import { useEffect, useId, useMemo, useRef, type ReactNode } from "react";
import { renderStaticMarkup } from "~/lib/renderStaticMarkup";
import { useThreadDetailPrewarm } from "~/threadDetailPrewarm";
import { hasThreadDetailResumeCursor } from "~/threadDetailResumeCursors";

import { Button } from "~/components/ui/button";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "~/components/ui/collapsible";
import { DisclosureChevron } from "~/components/ui/DisclosureChevron";
import { IconButton } from "~/components/ui/icon-button";
import {
  Menu,
  MenuItem,
  MenuSub,
  MenuSubPopup,
  MenuSubTrigger,
  MenuTrigger,
} from "~/components/ui/menu";
import { LiveStatusSpinner } from "~/components/ui/spinner";
import { Switch } from "~/components/ui/switch";
import { ComposerPickerMenuPopup } from "~/components/chat/ComposerPickerMenuPopup";
import { PanelStateMessage } from "~/components/chat/PanelStateMessage";
import {
  ActivityFilterIcon,
  CheckIcon,
  Columns2Icon,
  EllipsisIcon,
  GitPullRequestIcon,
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
  "justify-start px-2.5 py-2 text-left text-ui-sm leading-relaxed text-pretty";

const HUB_ROW_ACTION_BUTTON_CLASS =
  "relative !size-7 shrink-0 rounded-lg text-muted-foreground transition-[background-color,color,scale] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none hover:bg-foreground/[0.08] hover:text-foreground motion-safe:active:scale-[0.96] after:absolute after:-inset-y-1.5 after:-inset-x-0.5 after:content-['']";

export function GroupThreadsSection({
  projectId,
  rows: allRows,
  agent,
  activeThreadId,
  queuedSection,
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
  readonly queuedSection?: ReactNode;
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
      <div className="flex flex-col gap-6">
        {queuedSection}
        {queuedSection ? null : (
          <div className="flex flex-col gap-1 px-2 py-8">
            <p className="text-ui font-medium text-foreground">{t("workspace:noThreadsYet")}</p>
            <p className="text-ui-sm leading-relaxed text-pretty text-muted-foreground">
              {t("workspace:hubEmptyThreadsHint")}
            </p>
          </div>
        )}
        {strip}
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

  const activeGroups = groups.filter((group) => group.id !== "resolved");
  const resolvedGroups = groups.filter((group) => group.id === "resolved");
  const workingIndex = activeGroups.findIndex((group) => group.id === "working");
  const groupsBeforeQueued =
    workingIndex >= 0
      ? activeGroups.slice(0, workingIndex + 1)
      : activeGroups.filter(
          (group) => group.id === "pinned" || group.id === "waiting" || group.id === "review",
        );
  const groupsAfterQueued = activeGroups.slice(groupsBeforeQueued.length);

  const renderGroup = (group: HubThreadGroup) => (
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
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex h-8 w-full items-center border-b border-[var(--app-surface-divider)] px-2 transition-[border-color] duration-150 ease-out motion-reduce:transition-none focus-within:border-foreground/35">
        <SearchIcon
          className="size-3.5 shrink-0 text-[var(--color-text-foreground-tertiary)]"
          aria-hidden
        />
        <input
          type="search"
          value={searchQuery}
          onChange={(event) => setSearchQuery(projectId, event.target.value)}
          onKeyDown={(event) => {
            if (
              event.key === "Escape" &&
              !event.nativeEvent.isComposing &&
              searchQuery.length > 0
            ) {
              event.preventDefault();
              event.stopPropagation();
              event.nativeEvent.stopPropagation();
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
                  hasCustomView && "text-foreground",
                )}
              />
            }
          >
            <ActivityFilterIcon className="size-3.5" aria-hidden />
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

      {groups.length === 0 ? (
        <div className="flex flex-col items-start gap-2.5 px-2 py-2">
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
          {groupsBeforeQueued.map(renderGroup)}
          {searching ? null : queuedSection}
          {groupsAfterQueued.map(renderGroup)}
          {searching ? null : strip}
          {resolvedGroups.map(renderGroup)}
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
    <div className="flex flex-col gap-0.5">
      {visible.map(renderRow)}
      {collapsible ? (
        <Button
          type="button"
          size="xs"
          variant="ghost"
          aria-expanded={showAll}
          data-testid="hub-threads-show-more"
          className="mt-1 self-start gap-1.5 rounded-lg px-2 text-ui-xs font-medium text-muted-foreground hover:text-foreground"
          onClick={() => setBucketExpanded(projectId, moreId, !showAll)}
        >
          <span>{showAll ? t("workspace:timeline_showLess") : t("workspace:hubShowMore")}</span>
          {showAll ? null : <span className="font-normal tabular-nums">{hiddenCount}</span>}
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
  const isOpen = searching || stored;
  const isPrimaryBucket = group.id === "waiting";
  return (
    <section data-hub-thread-bucket={group.id}>
      <Collapsible
        open={isOpen}
        onOpenChange={(open) =>
          group.defaultOpen
            ? setBucketExpanded(projectId, closedId, !open)
            : setBucketExpanded(projectId, group.id, open)
        }
        className="flex flex-col"
      >
        <CollapsibleTrigger
          className={cn(
            "group/section flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2 text-left outline-hidden transition-colors duration-150 hover:bg-foreground/[0.04] focus-visible:ring-1 focus-visible:ring-ring",
            isPrimaryBucket ? "min-h-9 py-1" : "min-h-7 py-1",
          )}
        >
          <span className="flex min-w-0 items-center gap-1.5">
            {group.id === "pinned" ? (
              <PinFilledIcon className="size-3 shrink-0 text-muted-foreground" aria-hidden />
            ) : null}
            <span
              className={cn(
                "truncate",
                isPrimaryBucket
                  ? "text-ui-xl font-medium tracking-[-0.02em] leading-tight text-foreground"
                  : "text-ui-xs font-medium text-muted-foreground",
              )}
            >
              {t(group.labelKey)}
            </span>
            <DisclosureChevron
              open={isOpen}
              className="size-3 shrink-0 text-muted-foreground/55 transition-colors duration-150 group-hover/section:text-muted-foreground"
            />
          </span>
          <span className="shrink-0 text-ui-xs font-normal tabular-nums text-muted-foreground/75">
            {count}
          </span>
        </CollapsibleTrigger>
        <CollapsiblePanel>
          <div className="flex flex-col pt-1">{list}</div>
        </CollapsiblePanel>
      </Collapsible>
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
        "group/grouprow relative flex flex-col rounded-lg px-2 py-1.5 transition-[background-color] duration-150 ease-out motion-reduce:transition-none",
        depth === 1 && "ms-4",
        depth > 1 && "ms-8",
        depth > 0 &&
          "before:pointer-events-none before:absolute before:-start-2 before:inset-y-1.5 before:w-px before:rounded-full before:bg-[var(--color-border)]",
        active ? "bg-foreground/[0.06]" : "hover:bg-foreground/[0.04]",
      )}
      onContextMenu={(event) => {
        event.preventDefault();
        void showRowMenu(event.currentTarget, { x: event.clientX, y: event.clientY });
      }}
    >
      <div className="flex items-start gap-2">
        <button
          type="button"
          data-hub-thread-row=""
          aria-current={active ? "true" : undefined}
          aria-labelledby={titleId}
          aria-describedby={detailId}
          className="flex min-w-0 flex-1 cursor-pointer items-start rounded-md text-start outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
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
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span
              id={titleId}
              className={cn(
                "min-w-0 truncate leading-snug",
                row.state === "waiting"
                  ? "text-ui font-medium text-foreground"
                  : row.state === "resolved"
                    ? "text-ui-sm font-normal text-muted-foreground"
                    : row.state === "review"
                      ? "text-ui font-medium text-foreground"
                      : "text-ui font-normal text-foreground",
              )}
            >
              {threadTitle}
            </span>
            <span id={detailId} className="flex min-w-0 flex-col">
              {props.namesState ? (
                <span
                  className={cn(
                    "text-ui-xs leading-snug",
                    row.lineTone === "error"
                      ? "font-medium text-status-failure"
                      : row.state === "waiting"
                        ? "font-medium text-status-waiting"
                        : "text-muted-foreground",
                  )}
                >
                  {row.lineTone === "error"
                    ? t("workspace:hubWorkState_failed")
                    : t(resolveHubThreadStatusBadge(row.state).labelKey)}
                </span>
              ) : null}
              {line ? (
                <span
                  data-hub-thread-line=""
                  title={line}
                  className={cn(
                    "line-clamp-2 leading-snug wrap-anywhere",
                    row.lineTone === "error"
                      ? "text-ui-xs text-status-failure"
                      : row.lineTone === "action"
                        ? "text-ui-sm font-medium text-status-waiting"
                        : "text-ui-sm text-muted-foreground",
                  )}
                >
                  {row.lineTone === "error" && !props.namesState ? (
                    <>
                      <span className="me-1.5 font-medium">
                        {t("workspace:hubWorkState_failed")}
                      </span>
                      <span className="font-mono">{line}</span>
                    </>
                  ) : (
                    line
                  )}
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
        {row.state === "working" ? (
          <LiveStatusSpinner className="size-3 shrink-0 text-muted-foreground" />
        ) : null}
        <span className="text-ui-xs tabular-nums text-muted-foreground/75">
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
  const { t } = useTranslation();
  return (
    <div className="mt-0.5 flex items-center">
      <button
        type="button"
        title={pullRequest.title}
        className="group/pr -ms-1.5 inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 text-ui-xs font-medium tabular-nums text-muted-foreground transition-[background-color,color] duration-150 ease-out motion-reduce:transition-none hover:bg-foreground/[0.06] hover:text-foreground focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
        onClick={(event) => {
          const external = event.metaKey || event.ctrlKey || event.button === 1;
          if (onOpenPullRequest && !external) {
            onOpenPullRequest(pullRequest.url);
            return;
          }
          void readNativeApi()?.shell.openExternal(pullRequest.url);
        }}
      >
        <GitPullRequestIcon
          className="size-3 shrink-0 text-muted-foreground/80 transition-colors duration-150 group-hover/pr:text-foreground"
          aria-hidden
        />
        <span>{t("workspace:hubPullRequestNumber", { number: pullRequest.number })}</span>
      </button>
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
      <PanelStateMessage
        density="compact"
        fill="flex"
        className={GROUP_PANEL_EMPTY_STATE_CLASS_NAME}
      >
        <p>{t("workspace:loadingAutomations")}</p>
      </PanelStateMessage>
    );
  }
  if (definitions.length === 0) {
    return (
      <PanelStateMessage
        density="compact"
        fill="flex"
        className={GROUP_PANEL_EMPTY_STATE_CLASS_NAME}
      >
        <p>{t("workspace:hubNoScheduledTasks")}</p>
      </PanelStateMessage>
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
        <span className="flex min-w-0 items-center gap-2.5 text-ui-xs text-[var(--color-text-foreground-tertiary)]">
          <span className="min-w-0 truncate">
            {formatSchedule(definition.schedule, formatLocale)}
          </span>
          <span
            className={cn(
              "inline-flex shrink-0 items-center tabular-nums",
              lastRunFailed && "font-medium text-status-failure",
            )}
          >
            {lastRunFailed ? (
              <span className="sr-only" data-testid="hub-automation-last-run-failed">
                {t("workspace:hubWorkState_failed")}
              </span>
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
