import { canSessionAnswerPendingRequests } from "@synara/shared/groupThreadState";
import type { AutomationDefinition, ProjectId, ThreadId } from "@synara/contracts";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type MouseEvent as ReactMouseEvent,
} from "react";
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
import {
  PR_STATE_LABEL_KEYS,
  resolvePrStatePresentation,
} from "~/components/pullRequest/pullRequestStatePresentation";
import { EnvironmentCollapsibleSection } from "~/components/chat/environment/EnvironmentRow";
import {
  ActivityFilterIcon,
  ChatBubbleIcon,
  CheckIcon,
  Columns2Icon,
  EllipsisIcon,
  GitHubIcon,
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
  GROUP_THREAD_SECTIONS,
  orderGroupThreadRowsWithHierarchy,
  type GroupPullRequestRow,
  type GroupThreadRow as GroupThreadRowData,
  type GroupThreadSectionId,
} from "./groupOverview.logic";
import { reopenHubThread, resolveHubThread, resolveHubThreadMenuAction } from "./hubThreadResolve";
import {
  filterHubThreadRows,
  groupHubThreadRows,
  msUntilNextLocalMidnight,
  startOfLocalDayMs,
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

const GROUP_PANEL_EMPTY_STATE_CLASS_NAME = "justify-start px-2.5 py-2 text-left text-pretty";

const HUB_ROW_ACTION_BUTTON_CLASS =
  "relative !size-7 shrink-0 rounded-lg text-muted-foreground transition-[background-color,color,transform] duration-150 ease-out motion-reduce:transition-none hover:bg-foreground/[0.08] hover:text-foreground motion-safe:active:scale-[0.96] after:absolute after:-inset-y-1.5 after:-inset-x-0.5 after:content-['']";

const NOOP_LOCAL_DAY_SUBSCRIBE = () => () => {};
const NOOP_LOCAL_DAY_SNAPSHOT = () => undefined;

function subscribeToLocalDayChange(onStoreChange: () => void): () => void {
  let timerId: number | null = null;
  const scheduleNext = () => {
    timerId = window.setTimeout(() => {
      onStoreChange();
      scheduleNext();
    }, msUntilNextLocalMidnight());
  };
  scheduleNext();
  return () => {
    if (timerId !== null) {
      window.clearTimeout(timerId);
    }
  };
}

function getLocalDaySnapshot(): number {
  return startOfLocalDayMs();
}

export function GroupThreadsSection({
  projectId: projectIdProp,
  sections,
  rows: rowsProp,
  sectionIds,
  emptyMessage,
  agent,
  activeThreadId,
  onOpenThread,
  onOpenFullThread,
  onOpenThreadSplit,
}: {
  readonly projectId?: ProjectId | null | undefined;
  readonly sections?: ReadonlyMap<GroupThreadSectionId, readonly GroupThreadRowData[]> | undefined;
  readonly rows?: readonly GroupThreadRowData[] | undefined;
  readonly sectionIds?: readonly GroupThreadSectionId[] | undefined;
  readonly emptyMessage?: string | undefined;
  readonly agent: ProjectAgent;
  readonly activeThreadId?: ThreadId | null | undefined;
  readonly onOpenThread: (threadId: ThreadId) => void;
  readonly onOpenFullThread?: ((threadId: ThreadId) => void) | undefined;
  readonly onOpenThreadSplit: (threadId: ThreadId) => void;
}) {
  const projectId = projectIdProp ?? null;
  const { t } = useTranslation();
  const persistedHubView = useHubViewStateStore(selectHubViewState(projectId));
  const setPersistedSearchQuery = useHubViewStateStore((state) => state.setThreadsSearchQuery);
  const setPersistedGroupBy = useHubViewStateStore((state) => state.setThreadsGroupBy);
  const setPersistedSortBy = useHubViewStateStore((state) => state.setThreadsSortBy);
  const setPersistedBucketExpanded = useHubViewStateStore((state) => state.setBucketExpanded);
  const togglePersistedWorkerPinned = useHubViewStateStore((state) => state.toggleWorkerPinned);
  const [localSearchQuery, setLocalSearchQuery] = useState("");
  const [localGroupBy, setLocalGroupBy] = useState<HubThreadGroupBy>("status");
  const [localSortBy, setLocalSortBy] = useState<HubThreadSortBy>("last_activity");
  const searchQuery = projectId !== null ? persistedHubView.threadsSearchQuery : localSearchQuery;
  const groupBy = projectId !== null ? persistedHubView.threadsGroupBy : localGroupBy;
  const sortBy = projectId !== null ? persistedHubView.threadsSortBy : localSortBy;
  const setSearchQuery = (next: string) => {
    if (projectId !== null) {
      setPersistedSearchQuery(projectId, next);
      return;
    }
    setLocalSearchQuery(next);
  };
  const setGroupBy = (next: HubThreadGroupBy) => {
    if (projectId !== null) {
      setPersistedGroupBy(projectId, next);
      return;
    }
    setLocalGroupBy(next);
  };
  const setSortBy = (next: HubThreadSortBy) => {
    if (projectId !== null) {
      setPersistedSortBy(projectId, next);
      return;
    }
    setLocalSortBy(next);
  };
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

  const allRows = useMemo(() => {
    if (rowsProp) return rowsProp;
    if (!sections) return [];
    const combined: GroupThreadRowData[] = [];
    for (const section of GROUP_THREAD_SECTIONS) {
      const sectionRows = sections.get(section.id);
      if (sectionRows) combined.push(...sectionRows);
    }
    return combined;
  }, [rowsProp, sections]);

  const filteredRows = useMemo(
    () => filterHubThreadRows(allRows, searchQuery),
    [allRows, searchQuery],
  );
  const pinnedIdSet = useMemo(
    () => new Set<ThreadId>(projectId !== null ? persistedHubView.pinnedWorkerThreadIds : []),
    [persistedHubView.pinnedWorkerThreadIds, projectId],
  );
  const pinnedRows = useMemo(() => {
    if (pinnedIdSet.size === 0) {
      return [];
    }
    const byId = new Map(filteredRows.map((row) => [row.thread.id, row] as const));
    const ordered: GroupThreadRowData[] = [];
    for (const pinnedId of persistedHubView.pinnedWorkerThreadIds) {
      const match = byId.get(pinnedId);
      if (match) ordered.push(match);
    }
    return ordered;
  }, [filteredRows, persistedHubView.pinnedWorkerThreadIds, pinnedIdSet]);
  const unpinnedFilteredRows = useMemo(
    () =>
      pinnedRows.length === 0
        ? filteredRows
        : filteredRows.filter((row) => !pinnedIdSet.has(row.thread.id)),
    [filteredRows, pinnedIdSet, pinnedRows.length],
  );
  const dateBucketDayStartMs = useSyncExternalStore(
    groupBy === "date" ? subscribeToLocalDayChange : NOOP_LOCAL_DAY_SUBSCRIBE,
    groupBy === "date" ? getLocalDaySnapshot : NOOP_LOCAL_DAY_SNAPSHOT,
    NOOP_LOCAL_DAY_SNAPSHOT,
  );

  const groups = useMemo(
    () =>
      groupHubThreadRows(unpinnedFilteredRows, {
        groupBy,
        sortBy,
        sectionIds,
        ...(dateBucketDayStartMs !== undefined ? { nowMs: dateBucketDayStartMs } : {}),
      }),
    [unpinnedFilteredRows, groupBy, sortBy, sectionIds, dateBucketDayStartMs],
  );

  if (allRows.length === 0) {
    return (
      <PanelStateMessage density="compact" className={GROUP_PANEL_EMPTY_STATE_CLASS_NAME}>
        <p>{emptyMessage ?? t("workspace:noThreadsYetAskTheCoordinatorForWorkAnd")}</p>
      </PanelStateMessage>
    );
  }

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
    <div className="flex flex-col gap-5">
      <div className="flex h-9 w-full items-center rounded-xl border border-[var(--app-surface-divider)] bg-[var(--app-inset-surface,var(--input))] ps-3 pe-1 transition-[background-color,border-color,box-shadow] duration-150 ease-out motion-reduce:transition-none hover:border-[var(--color-border-subtle,var(--color-border))] focus-within:border-[var(--ring)] focus-within:bg-[var(--app-content-surface,var(--color-background-surface))] focus-within:ring-2 focus-within:ring-ring/20">
        <SearchIcon
          className="size-3.5 shrink-0 text-[var(--color-text-foreground-tertiary)]"
          aria-hidden
        />
        <input
          type="search"
          value={searchQuery}
          onChange={(event) => setSearchQuery(event.target.value)}
          placeholder={t("workspace:hubSearchThreads")}
          aria-label={t("workspace:hubSearchThreads")}
          data-testid="hub-threads-search"
          className="h-full min-w-0 flex-1 bg-transparent ps-2 pe-1 text-ui-sm text-foreground placeholder:text-[var(--color-text-placeholder)] outline-hidden [&::-webkit-search-cancel-button]:hidden"
        />
        {searchQuery.length > 0 ? (
          <button
            type="button"
            aria-label={t("workspace:hubClearSearch")}
            onClick={() => setSearchQuery("")}
            className="relative inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-[color,background-color,transform] duration-150 ease-out motion-reduce:transition-none hover:bg-foreground/[0.06] hover:text-foreground motion-safe:active:scale-[0.96] after:absolute after:-inset-y-2 after:-inset-x-1.5 after:content-[''] focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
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
                  "relative !size-7 shrink-0 rounded-lg text-muted-foreground transition-[background-color,color,transform] duration-150 ease-out motion-reduce:transition-none hover:bg-foreground/[0.06] hover:text-foreground motion-safe:active:scale-[0.96] after:absolute after:-inset-1.5 after:content-['']",
                  hasCustomView &&
                    "bg-[var(--color-background-elevated-secondary)] text-foreground",
                )}
              />
            }
          >
            <ActivityFilterIcon className="size-3.5" aria-hidden />
            {hasCustomView ? (
              <span
                className="absolute top-1 right-1 size-1.5 rounded-full bg-foreground"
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
                    onClick={() => setGroupBy(option.id)}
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
                    onClick={() => setSortBy(option.id)}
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

      {pinnedRows.length === 0 && groups.length === 0 ? (
        <div className="flex flex-col items-start gap-2 px-2.5 py-3">
          <p className="text-ui-sm text-pretty text-muted-foreground">
            {t("workspace:hubNoMatchingThreads")}
          </p>
          {searchQuery.length > 0 ? (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              className="transition-[background-color,color,transform] duration-150 ease-out motion-safe:active:scale-[0.96]"
              onClick={() => setSearchQuery("")}
            >
              {t("workspace:hubClearSearch")}
            </Button>
          ) : null}
        </div>
      ) : (
        <div className="flex flex-col gap-5">
          {pinnedRows.length > 0 ? (
            <section key="pinned" data-hub-thread-bucket="pinned" className="flex flex-col gap-1.5">
              <div className="flex items-center gap-2 px-2.5">
                <PinFilledIcon className="size-3 shrink-0 text-muted-foreground" aria-hidden />
                <span className="text-ui-xs font-medium tracking-[0.01em] text-muted-foreground">
                  Pinned
                </span>
                <span className="text-ui-xs font-normal tabular-nums text-[var(--color-text-foreground-tertiary)]">
                  {pinnedRows.length}
                </span>
              </div>
              <div className="flex flex-col gap-1">
                {pinnedRows.map((row) => (
                  <GroupThreadRow
                    key={row.thread.id}
                    row={row}
                    depth={0}
                    showStatusDot
                    pinned
                    onTogglePin={
                      projectId !== null
                        ? () => togglePersistedWorkerPinned(projectId, row.thread.id)
                        : undefined
                    }
                    agent={agent}
                    active={activeThreadId === row.thread.id}
                    onHoverThread={handleHoverThread}
                    onPointerDownThread={handlePointerDownThread}
                    onOpenThread={onOpenThread}
                    onOpenFullThread={onOpenFullThread}
                    onOpenThreadSplit={onOpenThreadSplit}
                  />
                ))}
              </div>
            </section>
          ) : null}
          {groups.map((group) => {
            const orderedEntries = orderGroupThreadRowsWithHierarchy(group.rows);
            const showRowStatusDot = groupBy !== "status";
            const sectionSpec = group.stateId
              ? GROUP_THREAD_SECTIONS.find((candidate) => candidate.id === group.stateId)
              : undefined;
            const isResolvedBucket = sectionSpec?.id === "resolved";
            const list = (
              <div className="flex flex-col gap-1">
                {orderedEntries.map(({ row, depth }) => (
                  <GroupThreadRow
                    key={row.thread.id}
                    row={row}
                    depth={depth}
                    showStatusDot={showRowStatusDot}
                    pinned={pinnedIdSet.has(row.thread.id)}
                    onTogglePin={
                      projectId !== null
                        ? () => togglePersistedWorkerPinned(projectId, row.thread.id)
                        : undefined
                    }
                    agent={agent}
                    active={activeThreadId === row.thread.id}
                    onHoverThread={handleHoverThread}
                    onPointerDownThread={handlePointerDownThread}
                    onOpenThread={onOpenThread}
                    onOpenFullThread={onOpenFullThread}
                    onOpenThreadSplit={onOpenThreadSplit}
                  />
                ))}
              </div>
            );
            if (group.label === null) {
              return (
                <section key={group.id} className="flex flex-col">
                  {list}
                </section>
              );
            }
            const label = (
              <span className="flex items-center gap-2">
                {sectionSpec ? (
                  isResolvedBucket ? (
                    <CheckIcon
                      className="size-3 shrink-0 text-[var(--color-text-foreground-tertiary)]"
                      aria-hidden
                    />
                  ) : (
                    <span
                      className={cn(
                        "block size-2 shrink-0 rounded-full",
                        sectionSpec.dotClass,
                        sectionSpec.pulse && "motion-safe:animate-pulse",
                      )}
                      aria-hidden
                    />
                  )
                ) : null}
                <span
                  className={cn(
                    "text-ui-xs tracking-[0.01em]",
                    isResolvedBucket
                      ? "font-normal text-[var(--color-text-foreground-tertiary)] group-hover/section:text-muted-foreground"
                      : "font-medium text-muted-foreground",
                  )}
                >
                  {group.label}
                </span>
                <span className="text-ui-xs font-normal tabular-nums text-[var(--color-text-foreground-tertiary)]">
                  {group.rows.length}
                </span>
              </span>
            );
            return group.defaultOpen ? (
              <section
                key={group.id}
                data-hub-thread-bucket={group.id}
                className="flex flex-col gap-1.5"
              >
                <div className="flex items-center px-2.5">{label}</div>
                {list}
              </section>
            ) : (
              <EnvironmentCollapsibleSection
                key={group.id}
                defaultOpen={false}
                className={
                  isResolvedBucket
                    ? "mt-1 border-t border-[var(--app-surface-divider)] pt-3"
                    : undefined
                }
                triggerClassName="min-h-9 rounded-xl px-2.5 py-2 transition-[background-color,color,transform] duration-150 ease-out motion-reduce:transition-none motion-safe:active:scale-[0.985]"
                {...(projectId !== null
                  ? {
                      open: persistedHubView.expandedBuckets.includes(group.id),
                      onOpenChange: (nextOpen: boolean) =>
                        setPersistedBucketExpanded(projectId, group.id, nextOpen),
                    }
                  : {})}
                label={label}
              >
                {list}
              </EnvironmentCollapsibleSection>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function GroupThreadRow({
  row,
  depth: depthProp,
  showStatusDot: showStatusDotProp,
  pinned: pinnedProp,
  onTogglePin,
  agent,
  active,
  onHoverThread,
  onPointerDownThread,
  onOpenThread,
  onOpenFullThread,
  onOpenThreadSplit,
}: {
  readonly row: GroupThreadRowData;
  readonly depth?: number | undefined;
  readonly showStatusDot?: boolean | undefined;
  readonly pinned?: boolean | undefined;
  readonly onTogglePin?: (() => void) | undefined;
  readonly agent: ProjectAgent;
  readonly active?: boolean | undefined;
  readonly onHoverThread?: ((threadId: ThreadId) => void) | undefined;
  readonly onPointerDownThread?: ((threadId: ThreadId) => void) | undefined;
  readonly onOpenThread: (threadId: ThreadId) => void;
  readonly onOpenFullThread?: ((threadId: ThreadId) => void) | undefined;
  readonly onOpenThreadSplit: (threadId: ThreadId) => void;
}) {
  const depth = depthProp ?? 0;
  const showStatusDot = showStatusDotProp ?? true;
  const pinned = pinnedProp ?? false;
  const { t, formatLocale } = useTranslation();

  const section = GROUP_THREAD_SECTIONS.find((candidate) => candidate.id === row.state);
  const dotClassName = section?.dotClass ?? "bg-muted-foreground/40";
  const pulse = section?.pulse === true;

  const threadArchived = row.thread.archivedAt != null || row.indexArchived === true;
  const resolutionAction = resolveHubThreadMenuAction({
    state: row.state,
    threadArchived,
    task: row.task,
  });

  const markResolved = () => {
    void resolveHubThread({
      threadId: row.thread.id,
      task: row.task,
      updateTaskStatus: agent.updateTaskStatus,
      resolveErrorTitle: row.task
        ? t("workspace:couldNotMarkTheTaskResolved")
        : t("workspace:couldNotArchiveTheThread"),
      reopenErrorTitle: row.task
        ? t("workspace:couldNotReopenTheTask")
        : t("workspace:couldNotReopenTheThread"),
    });
  };

  const reopen = () => {
    void reopenHubThread({
      threadId: row.thread.id,
      task: row.task,
      threadArchived,
      updateTaskStatus: agent.updateTaskStatus,
      errorTitle: row.task
        ? t("workspace:couldNotReopenTheTask")
        : t("workspace:couldNotReopenTheThread"),
    });
  };

  const showRowMenu = async (source: HTMLElement, position: { x: number; y: number }) => {
    const api = readNativeApi();
    if (!api) return;
    const clicked = await api.contextMenu.show(
      [
        ...(onTogglePin
          ? [
              {
                id: "pin" as const,
                label: pinned ? "Unpin worker" : "Pin worker",
                icon: getPinMenuIcon(),
              },
            ]
          : []),
        ...(resolutionAction === "reopen"
          ? [{ id: "reopen" as const, label: t("git:reopen"), icon: getReopenMenuIcon() }]
          : resolutionAction === "resolve"
            ? [
                {
                  id: "resolve" as const,
                  label: row.task ? t("workspace:completeHubTask") : t("workspace:archiveHubChat"),
                  icon: getResolveMenuIcon(),
                },
              ]
            : []),
        {
          id: "full" as const,
          label: t("workspace:hubOpenFull"),
          separatorBefore: true,
        },
        {
          id: "split" as const,
          label: t("workspace:openInSplitView"),
          icon: getSplitViewMenuIcon(),
        },
      ],
      position,
    );
    if (!source.isConnected || api !== readNativeApi()) return;
    if (clicked === "pin") onTogglePin?.();
    if (clicked === "resolve") markResolved();
    if (clicked === "reopen") reopen();
    if (clicked === "full") (onOpenFullThread ?? onOpenThread)(row.thread.id);
    if (clicked === "split") onOpenThreadSplit(row.thread.id);
  };

  const onContextMenu = (event: ReactMouseEvent<HTMLElement>) => {
    event.preventDefault();
    void showRowMenu(event.currentTarget, { x: event.clientX, y: event.clientY });
  };

  const threadTitle = row.thread.title.trim() || t("workspace:searchPalette_untitledThread");
  const updatedLabel = formatRelativeTime(
    row.thread.updatedAt ?? row.thread.createdAt,
    undefined,
    formatLocale,
  );
  const answerable = canSessionAnswerPendingRequests(row.thread.session);
  const action =
    row.state !== "waiting"
      ? null
      : answerable && row.thread.hasPendingApprovals
        ? t("workspace:hubReviewPermission")
        : answerable && row.thread.hasPendingUserInput
          ? t("workspace:hubAnswerQuestion")
          : t("workspace:hubReviewThread");
  const secondaryMeta = action ?? row.thread.branch ?? row.projectName ?? row.taskLine ?? null;
  const secondaryIsBranch = action === null && row.thread.branch !== null;
  const hasSecondaryLine = secondaryMeta !== null || row.pullRequest !== null;
  const nestedClassName =
    depth >= 2
      ? "ml-6 border-l border-[var(--app-surface-divider)] pl-2.5"
      : depth === 1
        ? "ml-3 border-l border-[var(--app-surface-divider)] pl-2.5"
        : undefined;
  return (
    <div
      data-thread-depth={depth}
      className={cn(
        "group/grouprow relative flex min-h-10 items-start gap-3 rounded-xl px-2.5 py-2 transition-[background-color,box-shadow] duration-150 ease-out motion-reduce:transition-none hover:bg-[var(--color-background-elevated-secondary)]",
        nestedClassName,
        active &&
          "bg-[var(--color-background-elevated-secondary)] shadow-[inset_0_0_0_1px_var(--color-border-subtle,var(--color-border))]",
      )}
      onContextMenu={onContextMenu}
    >
      <button
        type="button"
        aria-current={active ? "true" : undefined}
        className="flex min-w-0 flex-1 cursor-pointer items-start gap-2.5 rounded-lg text-left outline-hidden transition-[transform] duration-150 ease-out motion-reduce:transition-none motion-safe:active:scale-[0.98] focus-visible:ring-1 focus-visible:ring-ring"
        title={
          row.taskLine
            ? t("workspace:symbol3", { value0: threadTitle, value1: row.taskLine })
            : threadTitle
        }
        onPointerEnter={onHoverThread ? () => onHoverThread(row.thread.id) : undefined}
        onFocus={onHoverThread ? () => onHoverThread(row.thread.id) : undefined}
        onPointerDown={onPointerDownThread ? () => onPointerDownThread(row.thread.id) : undefined}
        onClick={() => onOpenThread(row.thread.id)}
      >
        {showStatusDot ? (
          row.state === "resolved" ? (
            <CheckIcon
              className="mt-1 size-3 shrink-0 text-[var(--color-text-foreground-tertiary)]"
              aria-hidden
            />
          ) : (
            <span
              className={cn(
                "mt-[7px] block size-2 shrink-0 rounded-full",
                dotClassName,
                pulse && "motion-safe:animate-pulse",
              )}
              aria-hidden
            />
          )
        ) : null}
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span
            className={cn(
              GROUP_OVERVIEW_ROW_TITLE_CLASS_NAME,
              "leading-snug text-pretty",
              row.state === "resolved" && "font-normal text-muted-foreground",
            )}
          >
            {threadTitle}
          </span>
          {hasSecondaryLine ? (
            <span className="flex min-w-0 items-center gap-1.5 text-ui-xs leading-normal">
              {row.pullRequest ? <PrStateChip pr={row.pullRequest} /> : null}
              {row.pullRequest && secondaryMeta ? (
                <span className="shrink-0 text-[var(--color-text-foreground-tertiary)]" aria-hidden>
                  ·
                </span>
              ) : null}
              {secondaryMeta ? (
                <span
                  className={cn(
                    "min-w-0 truncate",
                    action
                      ? "font-medium text-status-waiting"
                      : secondaryIsBranch
                        ? "font-mono text-[var(--color-text-foreground-tertiary)]"
                        : "text-[var(--color-text-foreground-tertiary)]",
                  )}
                >
                  {secondaryMeta}
                </span>
              ) : null}
            </span>
          ) : null}
        </span>
      </button>
      <span className="mt-0.5 max-w-14 shrink-0 truncate text-ui-xs font-normal leading-snug tabular-nums text-[var(--color-text-foreground-tertiary)] transition-opacity duration-150 motion-reduce:transition-none group-focus-within/grouprow:opacity-0 group-hover/grouprow:opacity-0">
        {updatedLabel}
      </span>
      <span className="pointer-events-none absolute inset-y-0 end-0 inline-flex items-center gap-1 rounded-r-xl bg-gradient-to-l from-[color-mix(in_srgb,var(--foreground)_5%,var(--app-pane-surface-opaque,var(--background)))] via-[color-mix(in_srgb,var(--foreground)_5%,var(--app-pane-surface-opaque,var(--background)))] via-80% to-transparent pe-1.5 ps-8 opacity-0 transition-opacity duration-150 motion-reduce:transition-none group-focus-within/grouprow:pointer-events-auto group-focus-within/grouprow:opacity-100 group-hover/grouprow:pointer-events-auto group-hover/grouprow:opacity-100">
        {resolutionAction === "reopen" ? (
          <IconButton
            type="button"
            label={t("git:reopen")}
            tooltip={t("git:reopen")}
            data-testid="hub-thread-reopen"
            className={HUB_ROW_ACTION_BUTTON_CLASS}
            onClick={reopen}
          >
            <RotateCcwIcon className="size-3.5" aria-hidden />
          </IconButton>
        ) : resolutionAction === "resolve" ? (
          <IconButton
            type="button"
            label="Mark as resolved"
            tooltip="Mark as resolved"
            data-testid="hub-thread-resolve"
            className={HUB_ROW_ACTION_BUTTON_CLASS}
            onClick={markResolved}
          >
            <CheckIcon className="size-3.5" aria-hidden />
          </IconButton>
        ) : null}
        {onTogglePin && (row.state !== "resolved" || pinned) ? (
          <IconButton
            type="button"
            aria-pressed={pinned}
            label={pinned ? "Unpin worker" : "Pin worker"}
            tooltip={pinned ? "Unpin worker" : "Pin worker"}
            data-testid="hub-thread-pin"
            className={HUB_ROW_ACTION_BUTTON_CLASS}
            onClick={onTogglePin}
          >
            {pinned ? (
              <PinFilledIcon className="size-3.5 text-foreground" aria-hidden />
            ) : (
              <PinIcon className="size-3.5" aria-hidden />
            )}
          </IconButton>
        ) : null}
        <IconButton
          type="button"
          label={t("workspace:threadActionsFor", { value0: threadTitle })}
          tooltip={t("workspace:threadActions")}
          className={HUB_ROW_ACTION_BUTTON_CLASS}
          onClick={(event) => {
            const rect = event.currentTarget.getBoundingClientRect();
            void showRowMenu(event.currentTarget, { x: rect.right, y: rect.bottom });
          }}
        >
          <EllipsisIcon className="size-3.5" />
        </IconButton>
      </span>
    </div>
  );
}

export function GroupPullRequestsSection({
  rows,
  onOpenThread,
  onOpenPullRequest,
}: {
  readonly rows: readonly GroupPullRequestRow[];
  readonly onOpenThread: (threadId: ThreadId) => void;
  readonly onOpenPullRequest?: ((url: string) => void) | undefined;
}) {
  const { t } = useTranslation();

  if (rows.length === 0) {
    return (
      <PanelStateMessage density="compact" className={GROUP_PANEL_EMPTY_STATE_CLASS_NAME}>
        <p>{t("workspace:noPullRequestsYetPRsOpenedByHubThreads")}</p>
      </PanelStateMessage>
    );
  }
  return (
    <div className="flex flex-col gap-1">
      {rows.map((row) => {
        const presentation = resolvePrStatePresentation(row.pullRequest);
        return (
          <div
            key={row.thread.id}
            className="flex min-h-10 items-center gap-2 rounded-xl px-2.5 py-2 transition-colors duration-150 ease-out motion-reduce:transition-none hover:bg-[var(--color-background-elevated-secondary)]"
          >
            <button
              type="button"
              className="flex min-w-0 flex-1 cursor-pointer flex-col gap-0.5 text-left outline-hidden transition-[transform] duration-150 ease-out motion-reduce:transition-none motion-safe:active:scale-[0.98] focus-visible:ring-1 focus-visible:ring-ring rounded-lg"
              onClick={(event) => {
                if (onOpenPullRequest) {
                  if (event.metaKey || event.ctrlKey) {
                    void readNativeApi()?.shell.openExternal(row.pullRequest.url);
                    return;
                  }
                  onOpenPullRequest(row.pullRequest.url);
                  return;
                }
                onOpenThread(row.thread.id);
              }}
              onAuxClick={(event) => {
                if (event.button === 1) {
                  void readNativeApi()?.shell.openExternal(row.pullRequest.url);
                }
              }}
            >
              <span className="flex items-center gap-1.5">
                <PrStateChip pr={row.pullRequest} />
                <span className={GROUP_OVERVIEW_ROW_TITLE_CLASS_NAME}>{row.pullRequest.title}</span>
              </span>
              <span className="flex items-center gap-1.5 text-ui-xs text-[var(--color-text-foreground-tertiary)]">
                <span>{t(PR_STATE_LABEL_KEYS[presentation.label])}</span>
                {row.projectName ? <span className="truncate">{row.projectName}</span> : null}
                <span className="truncate">
                  {t("workspace:in")} {row.thread.title}
                </span>
              </span>
            </button>
            {onOpenPullRequest ? (
              <IconButton
                type="button"
                label={row.thread.title}
                tooltip={row.thread.title}
                className={HUB_ROW_ACTION_BUTTON_CLASS}
                onClick={() => onOpenThread(row.thread.id)}
              >
                <ChatBubbleIcon className="size-3.5" />
              </IconButton>
            ) : (
              <IconButton
                type="button"
                label={t("workspace:openOnGitHub2", { value0: row.pullRequest.number })}
                tooltip={t("workspace:openOnGitHub")}
                className={HUB_ROW_ACTION_BUTTON_CLASS}
                onClick={() => {
                  void readNativeApi()?.shell.openExternal(row.pullRequest.url);
                }}
              >
                <GitHubIcon className="size-3.5" />
              </IconButton>
            )}
          </div>
        );
      })}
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
      <PanelStateMessage density="compact" className={GROUP_PANEL_EMPTY_STATE_CLASS_NAME}>
        <p>{t("workspace:loadingAutomations")}</p>
      </PanelStateMessage>
    );
  }
  if (definitions.length === 0) {
    return (
      <PanelStateMessage density="compact" className={GROUP_PANEL_EMPTY_STATE_CLASS_NAME}>
        <p>{t("workspace:noAutomationsYetAskTheCoordinatorToCheckSomething")}</p>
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

  return (
    <div className="flex min-h-10 items-center gap-2 rounded-xl px-2.5 py-2 transition-colors duration-150 ease-out motion-reduce:transition-none hover:bg-[var(--color-background-elevated-secondary)]">
      <button
        type="button"
        className="flex min-w-0 flex-1 cursor-pointer flex-col gap-0.5 rounded-lg text-left outline-hidden transition-[transform] duration-150 ease-out motion-reduce:transition-none motion-safe:active:scale-[0.98] focus-visible:ring-1 focus-visible:ring-ring"
        onClick={onOpen}
      >
        <span className={GROUP_OVERVIEW_ROW_TITLE_CLASS_NAME}>{definition.name}</span>
        <span className="flex items-center gap-1.5 text-ui-xs text-[var(--color-text-foreground-tertiary)]">
          <span className="truncate">{formatSchedule(definition.schedule, formatLocale)}</span>
          <span aria-hidden>·</span>
          <span className="tabular-nums">
            {lastRun
              ? t("workspace:lastRun", {
                  value0: formatRelativeTime(lastRun.scheduledFor, undefined, formatLocale),
                })
              : t("workspace:neverRun")}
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
