import type { AutomationDefinition, ProjectId, ThreadId } from "@synara/contracts";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";

import { HubStatusIcon } from "~/components/hub/HubStatusIcon";
import { Switch } from "~/components/ui/switch";
import { selectHubViewState, useHubViewStateStore } from "~/hubViewStateStore";
import { useTranslation } from "~/i18n";
import { formatSchedule } from "~/lib/automationForm";
import { ClockIcon } from "~/lib/icons";
import { formatRelativeTime } from "~/lib/relativeTime";
import { cn } from "~/lib/utils";
import type { useAutomations } from "~/routes/-automations.shared";
import { useThreadDetailPrewarm } from "~/threadDetailPrewarm";
import { hasThreadDetailResumeCursor } from "~/threadDetailResumeCursors";

import {
  GROUP_THREAD_COLLAPSED_ROWS,
  limitGroupThreadEntries,
  type GroupThreadHierarchyEntry,
  type GroupThreadRow as GroupThreadRowData,
} from "./groupOverview.logic";
import { groupHubArtifactsByThreadId, type HubArtifact } from "./hubArtifacts.logic";
import { HubArtifactsStrip } from "./HubArtifactsStrip";
import { type HubMenuAnchor, HubThreadRow, type HubThreadRowActions } from "./HubThreadRow";
import { HubThreadRowMenu, useHubThreadResolution } from "./HubThreadRowMenu";
import { filterHubThreadRows, groupHubThreadRows, type HubThreadGroup } from "./hubThreads.logic";
import { HubThreadsSection } from "./HubThreadsSection";
import {
  HubThreadsSelectionBar,
  HubThreadsToolbar,
  type HubThreadsView,
} from "./HubThreadsToolbar";
import type { useProjectAgent } from "./useProjectAgent";

type ProjectAgent = ReturnType<typeof useProjectAgent>;
type Automations = ReturnType<typeof useAutomations>;

const THUMBNAILS_HIDDEN_FLAG = "hidden:thumbnails";
const ARTIFACTS_CLOSED_FLAG = "closed:artifacts";
const attachmentsHiddenFlag = (threadId: ThreadId) => `hidden:attachments:${threadId}`;

const SHOW_MORE_ROWS = 20;
const NO_ARTIFACTS: readonly HubArtifact[] = [];
const NO_SELECTION: ReadonlySet<ThreadId> = new Set();

export interface HubArtifactsSource {
  readonly root: string | null;
  readonly artifacts: readonly HubArtifact[];
  readonly isNew: (artifact: HubArtifact) => boolean;
  readonly onOpen: (artifact: HubArtifact) => void;
}

function useHoverPrewarm(activeThreadId: ThreadId | null | undefined) {
  const { prewarmThreadDetail, prewarmThreadDetailForActivation } = useThreadDetailPrewarm();
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancel = () => {
    if (timerRef.current === null) return;
    clearTimeout(timerRef.current);
    timerRef.current = null;
  };
  useEffect(() => cancel, []);
  return {
    onHover: ({ thread: { id } }: GroupThreadRowData) => {
      cancel();
      if (id === activeThreadId) return;
      if (hasThreadDetailResumeCursor(id)) {
        prewarmThreadDetail(id);
        return;
      }
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        prewarmThreadDetailForActivation(id);
      }, 80);
    },
    onPointerDown: ({ thread: { id } }: GroupThreadRowData) => {
      cancel();
      prewarmThreadDetailForActivation(id);
    },
  };
}

function useHubThreadsView(projectId: ProjectId) {
  const { threadsGroupBy, threadsSortBy, expandedBuckets } = useHubViewStateStore(
    selectHubViewState(projectId),
  );
  const setGroupBy = useHubViewStateStore((state) => state.setThreadsGroupBy);
  const setSortBy = useHubViewStateStore((state) => state.setThreadsSortBy);
  const setFlag = useHubViewStateStore((state) => state.setBucketExpanded);
  const view: HubThreadsView = {
    groupBy: threadsGroupBy,
    sortBy: threadsSortBy,
    showThumbnails: !expandedBuckets.includes(THUMBNAILS_HIDDEN_FLAG),
  };
  return {
    view,
    setView: (next: HubThreadsView) => {
      setGroupBy(projectId, next.groupBy);
      setSortBy(projectId, next.sortBy);
      setFlag(projectId, THUMBNAILS_HIDDEN_FLAG, !next.showThumbnails);
    },
  };
}

export function GroupThreadsSection({
  projectId,
  rows: allRows,
  agent,
  activeThreadId,
  queuedSection,
  leading,
  trailing,
  hideEmptyState,
  artifacts: artifactSource,
  onOpenThread,
  onOpenFullThread,
  onOpenThreadSplit,
  onOpenPullRequest,
  onThreadDeleted,
}: {
  readonly projectId: ProjectId;
  readonly rows: readonly GroupThreadRowData[];
  readonly agent: ProjectAgent;
  readonly activeThreadId?: ThreadId | null | undefined;
  readonly queuedSection?: ReactNode;
  readonly leading?: ReactNode;
  readonly trailing?: ReactNode;
  readonly hideEmptyState?: boolean | undefined;
  readonly artifacts: HubArtifactsSource;
  readonly onOpenThread: (threadId: ThreadId) => void;
  readonly onOpenFullThread?: ((threadId: ThreadId) => void) | undefined;
  readonly onOpenThreadSplit: (threadId: ThreadId) => void;
  readonly onOpenPullRequest?: ((url: string) => void) | undefined;
  readonly onThreadDeleted?: ((threadId: ThreadId) => void) | undefined;
}) {
  const { t } = useTranslation();
  const hubView = useHubViewStateStore(selectHubViewState(projectId));
  const setSearchQuery = useHubViewStateStore((state) => state.setThreadsSearchQuery);
  const setFlag = useHubViewStateStore((state) => state.setBucketExpanded);
  const togglePinned = useHubViewStateStore((state) => state.toggleWorkerPinned);
  const { threadsSearchQuery: searchQuery, pinnedWorkerThreadIds, expandedBuckets } = hubView;
  const { view, setView } = useHubThreadsView(projectId);
  const { groupBy, sortBy, showThumbnails } = view;
  const prewarm = useHoverPrewarm(activeThreadId);
  const resolution = useHubThreadResolution(agent.updateTaskStatus);
  const [menu, setMenu] = useState<{ threadId: ThreadId; anchor: HubMenuAnchor } | null>(null);
  const [selection, setSelection] = useState<ReadonlySet<ThreadId>>(NO_SELECTION);

  const groups = useMemo(
    () =>
      groupHubThreadRows(filterHubThreadRows(allRows, searchQuery), {
        groupBy,
        sortBy,
        pinnedIds: pinnedWorkerThreadIds,
      }),
    [allRows, searchQuery, groupBy, sortBy, pinnedWorkerThreadIds],
  );
  const artifactsByThreadId = useMemo(
    () => groupHubArtifactsByThreadId(artifactSource.artifacts),
    [artifactSource.artifacts],
  );

  const searching = searchQuery.trim().length > 0;
  const selectedRows = allRows.filter(
    (row) => row.state !== "resolved" && selection.has(row.thread.id),
  );
  const selecting = selectedRows.length > 0;
  const menuRow = menu ? allRows.find((row) => row.thread.id === menu.threadId) : undefined;
  const thumbnailsFor = (threadId: ThreadId) =>
    showThumbnails ? (artifactsByThreadId.get(threadId) ?? NO_ARTIFACTS) : NO_ARTIFACTS;
  const areAttachmentsHidden = (threadId: ThreadId) =>
    expandedBuckets.includes(attachmentsHiddenFlag(threadId));

  const actions: HubThreadRowActions = {
    ...prewarm,
    onOpen: (row) => onOpenThread(row.thread.id),
    onOpenMenu: (row, anchor) => setMenu({ threadId: row.thread.id, anchor }),
    onReopen: (row) => void resolution.reopen(row),
    onSelect: (row, selected) => {
      const next = new Set(selectedRows.map((entry) => entry.thread.id));
      if (selected) next.add(row.thread.id);
      else next.delete(row.thread.id);
      setSelection(next);
    },
    onOpenArtifact: artifactSource.onOpen,
    onOpenPullRequest,
  };

  const resolveSelection = async () => {
    setSelection(NO_SELECTION);
    for (const row of selectedRows) await resolution.resolve(row);
  };

  const renderGroup = (group: HubThreadGroup) => (
    <HubThreadGroupSection
      key={group.id}
      projectId={projectId}
      group={group}
      searching={searching}
      renderRow={({ row, depth }) => (
        <HubThreadRow
          key={row.thread.id}
          row={row}
          depth={depth}
          namesState={row.state !== group.stateId}
          active={activeThreadId === row.thread.id}
          selecting={selecting}
          selected={selection.has(row.thread.id)}
          menuOpen={menu?.threadId === row.thread.id}
          attachmentsHidden={areAttachmentsHidden(row.thread.id)}
          artifacts={thumbnailsFor(row.thread.id)}
          artifactRoot={artifactSource.root}
          actions={actions}
        />
      )}
    />
  );

  const queuedIndex = groups.findLastIndex(({ id }) =>
    ["pinned", "waiting", "working"].includes(id),
  );
  const isEmpty = allRows.length === 0 && !queuedSection;

  return (
    <>
      {selecting ? (
        <HubThreadsSelectionBar
          count={selectedRows.length}
          onResolve={() => void resolveSelection()}
          onCancel={() => setSelection(NO_SELECTION)}
        />
      ) : (
        <HubThreadsToolbar
          query={searchQuery}
          onQueryChange={(query) => setSearchQuery(projectId, query)}
          view={view}
          onViewChange={setView}
        />
      )}
      <div
        data-testid="hub-threads-scroller"
        className="hub-threads-scroller flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain"
      >
        <div className="mx-auto flex min-h-full w-full max-w-[44rem] flex-col pb-3.5">
          {searching && groups.length === 0 ? (
            <p
              role="status"
              className="m-auto max-w-80 px-4 text-center text-hub text-pretty wrap-anywhere text-hub-ink"
            >
              {t("workspace:hubNothingMatches", { query: searchQuery.trim() })}
            </p>
          ) : (
            <>
              {searching ? null : (
                <>
                  {leading}
                  <HubArtifactsStrip
                    projectId={projectId}
                    root={artifactSource.root}
                    artifacts={artifactSource.artifacts}
                    isNew={artifactSource.isNew}
                    open={!expandedBuckets.includes(ARTIFACTS_CLOSED_FLAG)}
                    onToggle={() =>
                      setFlag(
                        projectId,
                        ARTIFACTS_CLOSED_FLAG,
                        !expandedBuckets.includes(ARTIFACTS_CLOSED_FLAG),
                      )
                    }
                    onOpen={artifactSource.onOpen}
                  />
                </>
              )}
              {groups.slice(0, queuedIndex + 1).map(renderGroup)}
              {searching ? null : queuedSection}
              {groups.slice(queuedIndex + 1).map(renderGroup)}
              {isEmpty && !hideEmptyState ? <HubThreadsEmptyState /> : null}
              {searching ? null : trailing}
            </>
          )}
        </div>
      </div>
      <HubThreadRowMenu
        projectId={projectId}
        target={menu && menuRow ? { row: menuRow, anchor: menu.anchor } : null}
        pinned={menuRow !== undefined && pinnedWorkerThreadIds.includes(menuRow.thread.id)}
        attachmentsHidden={menuRow !== undefined && areAttachmentsHidden(menuRow.thread.id)}
        hasAttachments={
          menuRow !== undefined &&
          (menuRow.pullRequests.length > 0 || thumbnailsFor(menuRow.thread.id).length > 0)
        }
        onClose={() => setMenu(null)}
        onTogglePin={(threadId) => togglePinned(projectId, threadId)}
        onToggleAttachments={(threadId) =>
          setFlag(projectId, attachmentsHiddenFlag(threadId), !areAttachmentsHidden(threadId))
        }
        onResolve={(row) => void resolution.resolve(row)}
        onReopen={(row) => void resolution.reopen(row)}
        onOpenFullThread={onOpenFullThread ?? onOpenThread}
        onOpenThreadSplit={onOpenThreadSplit}
        onDeleted={(threadId) => onThreadDeleted?.(threadId)}
      />
    </>
  );
}

function HubThreadsEmptyState() {
  const { t } = useTranslation();
  return (
    <div className="m-auto flex max-w-80 flex-col items-center gap-4 px-4 py-8 text-center text-pretty">
      <HubStatusIcon state="idle" className="size-7" />
      <div>
        <p className="text-hub font-hub-label text-hub-ink">{t("workspace:noThreadsYet")}</p>
        <p className="text-hub text-hub-ink-2">{t("workspace:hubEmptyThreadsHint")}</p>
      </div>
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
  const setFlag = useHubViewStateStore((state) => state.setBucketExpanded);
  const moreFlag = `more:${group.id}`;
  const closedFlag = `closed:${group.id}`;
  const expanded = expandedBuckets.includes(moreFlag);
  const [morePresses, setMorePresses] = useState(1);
  const limit = searching
    ? group.entries.length
    : GROUP_THREAD_COLLAPSED_ROWS + (expanded ? morePresses * SHOW_MORE_ROWS : 0);
  const { visible, hiddenCount } = limitGroupThreadEntries(group.entries, limit);
  const showMore = () => {
    setMorePresses(expanded ? morePresses + 1 : 1);
    setFlag(projectId, moreFlag, true);
  };
  const list = (
    <div className="flex flex-col gap-0.5 pt-1.5">
      {visible.map(renderRow)}
      {!searching && (hiddenCount > 0 || expanded) ? (
        <button
          type="button"
          aria-expanded={hiddenCount === 0}
          data-testid="hub-threads-show-more"
          className="hub-focus ms-6 mt-1.5 inline-flex h-6 cursor-pointer items-center gap-1 self-center rounded-[6px] px-2 text-hub-sm font-hub-label text-hub-ink"
          onClick={hiddenCount > 0 ? showMore : () => setFlag(projectId, moreFlag, false)}
        >
          <span>
            {t(hiddenCount > 0 ? "workspace:hubShowMore" : "workspace:timeline_showLess")}
          </span>
          {hiddenCount > 0 ? (
            <span className="tabular-nums text-hub-ink-2">
              <span aria-hidden>· </span>
              {hiddenCount}
            </span>
          ) : null}
        </button>
      ) : null}
    </div>
  );
  if (group.labelKey === null) return <section>{list}</section>;

  const isOpen =
    searching ||
    (group.defaultOpen
      ? !expandedBuckets.includes(closedFlag)
      : expandedBuckets.includes(group.id));
  const toggle = () =>
    group.defaultOpen
      ? setFlag(projectId, closedFlag, isOpen)
      : setFlag(projectId, group.id, !isOpen);
  return (
    <HubThreadsSection
      id={group.id}
      label={t(group.labelKey)}
      count={
        group.stateId
          ? group.entries.filter(({ row }) => row.state === group.stateId).length
          : group.entries.length
      }
      open={isOpen}
      waiting={group.entries.some(({ row }) => row.state === "waiting")}
      onToggle={searching ? undefined : toggle}
    >
      {list}
    </HubThreadsSection>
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
  if (definitions.length === 0) {
    return (
      <div className="m-auto flex max-w-80 flex-col items-center gap-4 px-4 text-center">
        {automations.isLoading ? (
          <p role="status" className="text-hub text-hub-ink-2">
            {t("workspace:loadingAutomations")}
          </p>
        ) : (
          <>
            <ClockIcon className="size-7 text-hub-ink-2" aria-hidden />
            <p className="max-w-60 text-hub font-hub-label text-hub-ink">
              {t("workspace:hubNoScheduledTasks")}
            </p>
          </>
        )}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-0.5 py-2.5">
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
  const failed = lastRun?.status === "failed" || lastRun?.status === "error";
  const lastRunTime = lastRun
    ? formatRelativeTime(lastRun.scheduledFor, undefined, formatLocale)
    : null;
  return (
    <div className="relative mx-2 flex items-center gap-3 rounded-[8px] px-3 py-2.5 hover:bg-hub-fill">
      <button
        type="button"
        title={definition.name}
        className="flex min-w-0 flex-1 cursor-pointer flex-col text-start outline-none after:absolute after:inset-0 after:rounded-[8px] focus-visible:after:shadow-[inset_0_0_0_1px_var(--hub-accent)]"
        onClick={onOpen}
      >
        <span
          className={cn(
            "truncate text-hub font-hub-label",
            definition.enabled ? "text-hub-ink" : "text-hub-ink-2",
          )}
        >
          {definition.name}
        </span>
        <span className="flex min-w-0 gap-1 text-hub-sm text-hub-ink-2">
          <span className="truncate">{formatSchedule(definition.schedule, formatLocale)}</span>
          <span aria-hidden>·</span>
          {failed ? (
            <span
              data-testid="hub-automation-last-run-failed"
              className="shrink-0 font-hub-label text-hub-danger"
            >
              {`${t("workspace:hubWorkState_failed")} ${lastRunTime}`}
            </span>
          ) : (
            <span className="shrink-0">
              {lastRunTime
                ? t("workspace:lastRun", { value0: lastRunTime })
                : t("workspace:neverRun")}
            </span>
          )}
        </span>
      </button>
      <Switch
        checked={definition.enabled}
        disabled={pending}
        aria-label={t("workspace:enable", { value0: definition.name })}
        onCheckedChange={onToggleEnabled}
        className="hub-switch relative z-10"
      />
    </div>
  );
}
