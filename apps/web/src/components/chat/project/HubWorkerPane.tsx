import type {
  OrchestrationThreadPullRequest,
  ProjectId,
  ProjectTask,
  ThreadId,
  TurnId,
} from "@synara/contracts";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useId, useMemo } from "react";

import { useComposerDraftStore } from "~/composerDraftStore";
import { requestComposerFocus } from "~/composerFocusRequestStore";
import { useDesktopTopBarWindowControlsGutterClassName } from "~/hooks/useDesktopTopBarGutter";
import {
  resolveThreadPullRequestFallback,
  type ThreadPullRequest,
} from "~/hooks/useThreadPullRequests";
import { useTranslation } from "~/i18n";
import { HUB_WORKER_PANE_SCOPE_ID } from "~/lib/chatPaneScope";
import { hasOpenDismissibleOverlay } from "~/lib/editableEventTarget";
import {
  ArrowUpRightIcon,
  CheckIcon,
  ChevronLeftIcon,
  ChevronsUpDownIcon,
  GitBranchIcon,
  OpenFullSizeIcon,
  PanelCollapseIcon,
  PanelExpandIcon,
  PinFilledIcon,
  PinIcon,
  RotateCcwIcon,
  XIcon,
} from "~/lib/icons";
import { isTerminalFocused } from "~/lib/terminalFocus";
import { cn } from "~/lib/utils";
import { readNativeApi } from "~/nativeApi";
import type { SidebarThreadSummary } from "~/types";

const EMPTY_SIDEBAR_THREADS: readonly SidebarThreadSummary[] = [];
import { useStore } from "~/store";
import { createSidebarThreadSummariesSelector } from "~/storeSelectors";
import { retainThreadDetailSubscription } from "~/threadDetailSubscriptionRetention";
import { useThreadDetailPrewarm } from "~/threadDetailPrewarm";

import { PrStateCountChip } from "../../pullRequest/PrStateChip";
import {
  PR_STATE_LABEL_KEYS,
  PR_STATE_PRESENTATION_ICONS,
  resolvePrStatePresentation,
} from "../../pullRequest/pullRequestStatePresentation";
import { resolveActivityRowPullRequests } from "../../SidebarActivityView.logic";
import {
  CHAT_SURFACE_CONTROL_ACTIVE_CLASS_NAME,
  CHAT_SURFACE_HEADER_DIVIDER_CLASS_NAME,
  CHAT_SURFACE_HEADER_ROW_CLASS_NAME,
  DOCK_HEADER_ICON_BUTTON_CLASS,
} from "../chatHeaderControls";
import { selectHubViewState, useHubViewStateStore } from "~/hubViewStateStore";
import {
  buildHubWorkerStripThreadIds,
  resolveNextWaitingHubWorkerId,
} from "~/hubViewStateStore.logic";
import {
  DeferredChatView,
  EMBEDDED_CHAT_PANEL_STATE,
  noopChatSurfaceAction,
} from "../ChatThreadSurfacePrimitives";
import { ComposerPickerMenuPopup } from "../ComposerPickerMenuPopup";
import { IconButton } from "../../ui/icon-button";
import {
  Menu,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
} from "../../ui/menu";
import {
  buildTaskByThreadIdMap,
  resolveGroupThreadState,
  type GroupThreadSectionId,
} from "./groupOverview.logic";
import { HUB_HEADER_ICON_BUTTON_CLASS, HubRightPaneTabBar } from "./HubRightPaneTabBar";
import { HubRightPaneShell } from "./HubRightPaneShell";
import {
  reopenHubThread,
  resolveHubThread,
  resolveHubThreadMenuAction,
  type HubThreadResolveTaskUpdater,
} from "./hubThreadResolve";
import { resolveHubThreadStatusBadge, type HubThreadStatusBadgeSpec } from "./hubThreads.logic";
import { useProjectAgent } from "./useProjectAgent";
import {
  resolveHubWorkerEscapeAction,
  resolveHubWorkerLinkedThreadAction,
  resolveHubWorkerSwitchGroups,
  type HubWorkerFit,
  type HubWorkerSwitchGroup,
} from "./hubWorkerPane.logic";

export interface HubWorkerPaneProps {
  readonly projectId: ProjectId;
  readonly projectName: string;
  readonly coordinatorThreadId: ThreadId;
  readonly workerThreadId: ThreadId;
  readonly memberThreadIds: ReadonlySet<ThreadId>;
  readonly needsYouThreadIds: ReadonlySet<ThreadId>;
  readonly queuedThreadIds?: ReadonlySet<ThreadId> | undefined;
  readonly taskByThreadId?: ReadonlyMap<ThreadId, ProjectTask> | undefined;
  readonly indexArchivedThreadIds?: ReadonlySet<ThreadId> | undefined;
  readonly updateTaskStatus?: HubThreadResolveTaskUpdater | undefined;
  readonly pullRequestsByThreadId?: ReadonlyMap<ThreadId, ThreadPullRequest> | undefined;
  readonly fit: HubWorkerFit;
  readonly zoomed?: boolean | undefined;
  readonly canZoom?: boolean | undefined;
  readonly isFocused: boolean;
  readonly isActive?: boolean | undefined;
  readonly embedded?: boolean | undefined;
  readonly hideTopTabs?: boolean | undefined;
  readonly onFocus: () => void;
  readonly onSelectThread: (threadId: ThreadId) => void;
  readonly onOpenFullThread: (threadId: ThreadId) => void;
  readonly onOpenTurnDiff?: ((turnId: TurnId, filePath?: string) => void) | undefined;
  readonly onOpenBrowserUrl?: ((url?: string) => void) | undefined;
  readonly onOpenPullRequest?: ((url: string) => void) | undefined;
  readonly onToggleZoom?: (() => void) | undefined;
  readonly onCreateThread?: (() => void) | undefined;
  readonly onBackToThreads?: (() => void) | undefined;
  readonly onOpenContext?: (() => void) | undefined;
  readonly onClose: () => void;
}

export function HubWorkerPane({
  projectId,
  projectName,
  coordinatorThreadId,
  workerThreadId,
  memberThreadIds,
  needsYouThreadIds,
  queuedThreadIds,
  taskByThreadId: taskByThreadIdProp,
  indexArchivedThreadIds: indexArchivedThreadIdsProp,
  updateTaskStatus: updateTaskStatusProp,
  pullRequestsByThreadId,
  fit,
  zoomed: zoomedProp,
  canZoom: canZoomProp,
  isFocused,
  isActive: isActiveProp,
  embedded: embeddedProp,
  hideTopTabs: hideTopTabsProp,
  onFocus,
  onSelectThread,
  onOpenFullThread,
  onOpenTurnDiff,
  onOpenBrowserUrl,
  onOpenPullRequest,
  onToggleZoom,
  onCreateThread,
  onBackToThreads,
  onOpenContext,
  onClose,
}: HubWorkerPaneProps) {
  const zoomed = zoomedProp ?? false;
  const canZoom = canZoomProp ?? false;
  const isActive = isActiveProp ?? true;
  const embedded = embeddedProp ?? false;
  const hideTopTabs = hideTopTabsProp ?? false;
  const { t } = useTranslation();
  const navigate = useNavigate();
  const hubViewState = useHubViewStateStore(selectHubViewState(projectId));
  const toggleWorkerPinned = useHubViewStateStore((state) => state.toggleWorkerPinned);
  const { prewarmThreadDetailForActivation } = useThreadDetailPrewarm();

  useEffect(() => {
    if (!isActive) return;
    return retainThreadDetailSubscription(workerThreadId);
  }, [isActive, workerThreadId]);

  useEffect(() => {
    if (!isActive) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const action = resolveHubWorkerEscapeAction({
        key: event.key,
        defaultPrevented: event.defaultPrevented,
        isComposing: event.isComposing,
        repeat: event.repeat,
        metaKey: event.metaKey,
        ctrlKey: event.ctrlKey,
        altKey: event.altKey,
        shiftKey: event.shiftKey,
        hasDismissibleOverlay: hasOpenDismissibleOverlay(),
        terminalFocused: isTerminalFocused(),
        fit,
        zoomed,
      });
      if (action === "none") {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (action === "unzoom" && onToggleZoom) {
        onToggleZoom();
        return;
      }
      onClose();
    };
    window.addEventListener("keydown", onKeyDown, { capture: true });
    return () => window.removeEventListener("keydown", onKeyDown, { capture: true });
  }, [fit, isActive, onClose, onToggleZoom, zoomed]);

  const selectSidebarThreads = useMemo(() => createSidebarThreadSummariesSelector(), []);
  const sidebarThreads = useStore((state) =>
    isActive ? selectSidebarThreads(state) : EMPTY_SIDEBAR_THREADS,
  );
  const allProjects = useStore((state) => state.projects);
  const projectNameById = useMemo(
    () => new Map(allProjects.map((project) => [project.id, project.name] as const)),
    [allProjects],
  );
  const activeWorkerSummary = useStore(
    (state) => state.sidebarThreadSummaryById[workerThreadId] ?? null,
  );
  const activeWorkerShellTitle = useStore(
    (state) => state.threadShellById?.[workerThreadId]?.title ?? null,
  );
  const hasDraftWorker = useComposerDraftStore(
    (state) => state.draftThreadsByThreadId[workerThreadId] !== undefined,
  );

  const resolvedPullRequestsByThreadId = useMemo(() => {
    const map = new Map<ThreadId, ThreadPullRequest>();
    for (const thread of sidebarThreads) {
      const live = pullRequestsByThreadId?.get(thread.id);
      if (live !== undefined) {
        map.set(thread.id, live);
        continue;
      }
      const fallback = resolveThreadPullRequestFallback({
        branch: thread.branch,
        hasDedicatedWorktree: thread.worktreePath !== null,
        lastKnownPr: thread.lastKnownPr,
        pullRequests: thread.pullRequests,
      });
      if (fallback) {
        map.set(thread.id, fallback);
      }
    }
    return map;
  }, [pullRequestsByThreadId, sidebarThreads]);

  const hasExternalTaskContext =
    taskByThreadIdProp !== undefined && indexArchivedThreadIdsProp !== undefined;
  const projectAgent = useProjectAgent({
    projectId,
    enabled: isActive && !hasExternalTaskContext,
  });
  const taskByThreadId = useMemo(
    () => taskByThreadIdProp ?? buildTaskByThreadIdMap(projectAgent.tasks),
    [projectAgent.tasks, taskByThreadIdProp],
  );
  const indexArchivedThreadIds = useMemo(
    () =>
      indexArchivedThreadIdsProp ??
      new Set(
        projectAgent.threads.filter((entry) => entry.archived).map((entry) => entry.threadId),
      ),
    [indexArchivedThreadIdsProp, projectAgent.threads],
  );
  const effectiveUpdateTaskStatus =
    updateTaskStatusProp ??
    (readNativeApi()?.projectAgent ? projectAgent.updateTaskStatus : undefined);

  const switchGroups = useMemo(
    () =>
      resolveHubWorkerSwitchGroups({
        threads: sidebarThreads,
        groupProjectId: projectId,
        groupProjectName: projectName,
        coordinatorThreadId,
        memberThreadIds,
        needsYouThreadIds,
        ...(queuedThreadIds ? { queuedThreadIds } : {}),
        taskByThreadId,
        indexArchivedThreadIds,
        pullRequests: resolvedPullRequestsByThreadId,
        projectNameById,
      }),
    [
      coordinatorThreadId,
      indexArchivedThreadIds,
      memberThreadIds,
      needsYouThreadIds,
      projectId,
      projectName,
      projectNameById,
      queuedThreadIds,
      resolvedPullRequestsByThreadId,
      sidebarThreads,
      taskByThreadId,
    ],
  );

  const activeRow = useMemo(() => {
    for (const group of switchGroups) {
      const found = group.rows.find((row) => row.thread.id === workerThreadId);
      if (found) return found;
    }
    return null;
  }, [switchGroups, workerThreadId]);

  const activeTask = activeRow?.task ?? taskByThreadId.get(workerThreadId) ?? null;
  const activeWorkerPullRequest =
    activeRow?.pullRequest ?? resolvedPullRequestsByThreadId.get(workerThreadId) ?? null;
  const activeWorkerThreadArchived =
    activeWorkerSummary?.archivedAt != null ||
    activeRow?.indexArchived === true ||
    indexArchivedThreadIds.has(workerThreadId);
  const activeState: GroupThreadSectionId =
    activeRow?.state ??
    (activeWorkerSummary
      ? resolveGroupThreadState({
          thread: {
            ...activeWorkerSummary,
            needsYou: needsYouThreadIds.has(workerThreadId),
            isQueued: queuedThreadIds?.has(workerThreadId) === true,
          },
          task: activeTask,
          indexArchived: indexArchivedThreadIds.has(workerThreadId),
          pullRequest: activeWorkerPullRequest,
        })
      : "idle");
  const activeResolutionAction =
    activeWorkerSummary !== null
      ? resolveHubThreadMenuAction({
          state: activeState,
          threadArchived: activeWorkerThreadArchived,
          task: activeTask,
        })
      : null;
  const activeStatusBadge = resolveHubThreadStatusBadge(activeState);
  const linkedPullRequests = useMemo<readonly OrchestrationThreadPullRequest[]>(
    () =>
      resolveActivityRowPullRequests(activeWorkerPullRequest, activeWorkerSummary?.pullRequests),
    [activeWorkerPullRequest, activeWorkerSummary?.pullRequests],
  );
  const waitingThreadIds = useMemo(
    () =>
      switchGroups
        .find((group) => group.section.id === "waiting")
        ?.rows.map((row) => row.thread.id) ?? [],
    [switchGroups],
  );
  const waitingThreadCount = waitingThreadIds.length;
  const rowByThreadId = useMemo(() => {
    const map = new Map<ThreadId, HubWorkerSwitchGroup["rows"][number]>();
    for (const group of switchGroups) {
      for (const row of group.rows) {
        map.set(row.thread.id, row);
      }
    }
    return map;
  }, [switchGroups]);
  const stripWorkers = useMemo(() => {
    const existingIds = new Set<ThreadId>(rowByThreadId.keys());
    const archivedIds = new Set<ThreadId>();
    for (const [id, row] of rowByThreadId) {
      if (row.state === "resolved") {
        archivedIds.add(id);
      }
    }
    const stripIds = buildHubWorkerStripThreadIds({
      activeWorkerThreadId: workerThreadId,
      pinnedWorkerThreadIds: hubViewState.pinnedWorkerThreadIds,
      recentWorkerThreadIds: hubViewState.recentWorkerThreadIds,
      existingThreadIds: existingIds,
      archivedThreadIds: archivedIds,
    });
    return stripIds
      .map((id) => {
        const row = rowByThreadId.get(id);
        if (!row) return null;
        return {
          threadId: id,
          title: row.thread.title.trim() || t("workspace:searchPalette_untitledThread"),
          statusBadge: resolveHubThreadStatusBadge(row.state),
          pinned: hubViewState.pinnedWorkerThreadIds.includes(id),
          active: id === workerThreadId,
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);
  }, [
    hubViewState.pinnedWorkerThreadIds,
    hubViewState.recentWorkerThreadIds,
    rowByThreadId,
    t,
    workerThreadId,
  ]);
  const activeWorkerPinned = hubViewState.pinnedWorkerThreadIds.includes(workerThreadId);
  const handleJumpToNextWaiting = () => {
    const nextId = resolveNextWaitingHubWorkerId({
      waitingThreadIds,
      activeWorkerThreadId: workerThreadId,
    });
    if (nextId) {
      onSelectThread(nextId);
    }
  };
  const workerTitle =
    activeWorkerSummary?.title.trim() ||
    activeWorkerShellTitle?.trim() ||
    (hasDraftWorker ? t("chat:sections_newThread") : t("workspace:searchPalette_untitledThread"));
  const totalSwitchableThreads = switchGroups.reduce((sum, group) => sum + group.rows.length, 0);
  const activeThreadCount = switchGroups.reduce(
    (sum, group) => sum + (group.section.id === "resolved" ? 0 : group.rows.length),
    0,
  );

  const handleResolveWorker = () => {
    void resolveHubThread({
      threadId: workerThreadId,
      task: activeTask,
      updateTaskStatus: activeTask ? effectiveUpdateTaskStatus : undefined,
      resolveErrorTitle: activeTask
        ? t("workspace:couldNotMarkTheTaskResolved")
        : t("workspace:couldNotArchiveTheThread"),
      reopenErrorTitle: activeTask
        ? t("workspace:couldNotReopenTheTask")
        : t("workspace:couldNotReopenTheThread"),
    });
  };

  const handleReopenWorker = () => {
    void reopenHubThread({
      threadId: workerThreadId,
      task: activeTask,
      threadArchived: activeWorkerThreadArchived,
      updateTaskStatus: activeTask ? effectiveUpdateTaskStatus : undefined,
      errorTitle: activeTask
        ? t("workspace:couldNotReopenTheTask")
        : t("workspace:couldNotReopenTheThread"),
    });
  };

  const tabIdPrefix = useId();
  const threadsTabId = `${tabIdPrefix}-threads-tab`;
  const contextTabId = `${tabIdPrefix}-context-tab`;
  const threadsPanelId = `${tabIdPrefix}-threads-panel`;

  const openWorkerTurnDiff = (turnId: TurnId, filePath?: string) => {
    if (onOpenTurnDiff) {
      onOpenTurnDiff(turnId, filePath);
      return;
    }
    void navigate({
      to: "/$threadId",
      params: { threadId: workerThreadId },
      search: () => ({
        panel: "diff" as const,
        diff: "1" as const,
        diffTurnId: turnId,
        ...(filePath ? { diffFilePath: filePath } : {}),
      }),
    });
  };

  const openWorkerBrowserUrl = (url?: string) => {
    if (onOpenBrowserUrl) {
      onOpenBrowserUrl(url);
      return;
    }
    void navigate({
      to: "/$threadId",
      params: { threadId: workerThreadId },
      search: () => ({ panel: "browser" as const }),
    });
  };

  const handleWorkerLinkedThread = (targetThreadId: ThreadId) => {
    const storeState = useStore.getState();
    const targetShell =
      storeState.sidebarThreadSummaryById[targetThreadId] ??
      storeState.threadShellById?.[targetThreadId] ??
      null;
    const action = resolveHubWorkerLinkedThreadAction({
      targetThreadId,
      coordinatorThreadId,
      hubProjectId: projectId,
      memberThreadIds,
      targetThread: targetShell,
      threadsById: storeState.sidebarThreadSummaryById,
    });
    if (action.kind === "close") {
      onClose();
      return;
    }
    if (action.kind === "switch") {
      onSelectThread(action.threadId);
      return;
    }
    onOpenFullThread(action.threadId);
  };

  const body = (
    <>
      <HubWorkerPaneHeader
        projectName={projectName}
        coordinatorThreadId={coordinatorThreadId}
        workerThreadId={workerThreadId}
        workerTitle={workerTitle}
        hideTopTabs={hideTopTabs}
        threadsTabId={threadsTabId}
        contextTabId={contextTabId}
        threadsPanelId={threadsPanelId}
        statusBadge={activeStatusBadge}
        waitingThreadCount={waitingThreadCount}
        activeBranch={activeWorkerSummary?.branch ?? null}
        activeProjectName={activeRow?.projectName ?? null}
        switchGroups={switchGroups}
        totalSwitchableThreads={totalSwitchableThreads}
        activeThreadCount={activeThreadCount}
        stripWorkers={stripWorkers}
        pinned={activeWorkerPinned}
        zoomed={zoomed}
        canZoom={canZoom}
        onTogglePin={() => toggleWorkerPinned(projectId, workerThreadId)}
        onToggleZoom={onToggleZoom}
        onCreateThread={onCreateThread}
        onJumpToNextWaiting={waitingThreadCount > 0 ? handleJumpToNextWaiting : undefined}
        onPrewarmThread={prewarmThreadDetailForActivation}
        onSelectThread={onSelectThread}
        onOpenFullThread={onOpenFullThread}
        onResolve={activeResolutionAction === "resolve" ? handleResolveWorker : undefined}
        onReopen={activeResolutionAction === "reopen" ? handleReopenWorker : undefined}
        onBackToThreads={onBackToThreads ?? onClose}
        onOpenContext={onOpenContext ?? onClose}
        onClose={onClose}
      />

      <div
        id={hideTopTabs ? undefined : threadsPanelId}
        role="tabpanel"
        aria-labelledby={hideTopTabs ? undefined : threadsTabId}
        aria-label={hideTopTabs ? workerTitle : undefined}
        className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
      >
        <DeferredChatView
          threadId={workerThreadId}
          hideHeader
          paneScopeId={HUB_WORKER_PANE_SCOPE_ID}
          deferMount={false}
          surfaceMode="split"
          isFocusedPane={isActive && isFocused}
          isPaneVisible={isActive}
          composerPlaceholder={
            activeState === "resolved"
              ? t("workspace:hubReplyToReopenThread")
              : t("workspace:hubReplyInThread")
          }
          composerHeaderSlot={
            linkedPullRequests.length > 0 ? (
              <HubWorkerPullRequestFooter
                pullRequests={linkedPullRequests}
                onOpenPullRequest={onOpenPullRequest}
              />
            ) : null
          }
          panelState={EMBEDDED_CHAT_PANEL_STATE}
          onToggleDiff={noopChatSurfaceAction}
          onToggleBrowser={noopChatSurfaceAction}
          onOpenBrowserUrl={openWorkerBrowserUrl}
          {...(onOpenPullRequest ? { onOpenPullRequest } : {})}
          onOpenTurnDiff={openWorkerTurnDiff}
          onOpenLinkedThread={handleWorkerLinkedThread}
        />
      </div>
    </>
  );

  if (embedded) {
    return body;
  }

  return (
    <HubRightPaneShell
      projectId={projectId}
      ariaLabel={workerTitle}
      fit={fit}
      isFocused={isFocused}
      onFocus={onFocus}
      onClose={onClose}
    >
      {body}
    </HubRightPaneShell>
  );
}

function HubWorkerPullRequestFooter({
  pullRequests,
  onOpenPullRequest,
}: {
  readonly pullRequests: readonly OrchestrationThreadPullRequest[];
  readonly onOpenPullRequest?: ((url: string) => void) | undefined;
}) {
  const { t } = useTranslation();
  const primary = pullRequests[0];
  if (!primary) return null;

  const openPullRequest = (
    url: string,
    event?: { metaKey?: boolean; ctrlKey?: boolean; button?: number },
  ) => {
    if (!onOpenPullRequest || event?.metaKey || event?.ctrlKey || event?.button === 1) {
      void readNativeApi()?.shell.openExternal(url);
      return;
    }
    onOpenPullRequest(url);
  };

  if (pullRequests.length > 1) {
    const nonEmptyPullRequests: readonly [
      OrchestrationThreadPullRequest,
      ...OrchestrationThreadPullRequest[],
    ] = [primary, ...pullRequests.slice(1)];
    return (
      <div
        data-testid="hub-worker-pr-footer"
        className="pointer-events-auto flex h-8 w-full min-w-0 items-center gap-2 rounded-xl bg-card px-2.5 text-ui-xs ring-1 ring-[var(--color-border)] shadow-[var(--app-elevated-shadow)]"
      >
        <PrStateCountChip
          pullRequests={nonEmptyPullRequests}
          onOpen={(event, pr) => openPullRequest(pr.url, event)}
        />
        <span className="shrink-0 text-[var(--color-text-foreground-tertiary)]" aria-hidden>
          ·
        </span>
        <span className="min-w-0 flex-1 truncate text-muted-foreground">{primary.title}</span>
      </div>
    );
  }

  const presentation = resolvePrStatePresentation(primary);
  const PrIcon = PR_STATE_PRESENTATION_ICONS[presentation.iconKind];
  const fullStateLabel = t(PR_STATE_LABEL_KEYS[presentation.label]);
  const compactStateLabel = fullStateLabel.replace(/^PR\s+/i, "");
  const formattedStateLabel =
    compactStateLabel.length > 0
      ? compactStateLabel[0]!.toUpperCase() + compactStateLabel.slice(1)
      : fullStateLabel;

  return (
    <button
      type="button"
      data-testid="hub-worker-pr-footer"
      title={`#${primary.number} ${fullStateLabel} · ${primary.title}`}
      aria-label={`#${primary.number} ${primary.title}`}
      onClick={(event) => openPullRequest(primary.url, event)}
      onAuxClick={(event) => {
        if (event.button === 1) {
          openPullRequest(primary.url, event);
        }
      }}
      className="pointer-events-auto flex h-8 w-full min-w-0 cursor-pointer items-center gap-2 rounded-xl bg-card px-2.5 text-left text-ui-xs ring-1 ring-[var(--color-border)] shadow-[var(--app-elevated-shadow)] transition-[background-color,box-shadow,transform] duration-150 ease-out hover:bg-[var(--color-background-elevated-secondary)] hover:ring-[var(--color-border-heavy)] motion-safe:active:scale-[0.985] focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
    >
      <span
        className={cn(
          "inline-flex shrink-0 items-center gap-1 font-medium tabular-nums",
          presentation.colorClass,
        )}
      >
        <PrIcon className="size-3.5 shrink-0" aria-hidden />
        <span>#{primary.number}</span>
      </span>
      <span className="min-w-0 flex-1 truncate text-foreground">{primary.title}</span>
      <span className="inline-flex shrink-0 items-center gap-1 text-[var(--color-text-foreground-tertiary)]">
        <span>{formattedStateLabel}</span>
        {onOpenPullRequest ? null : <ArrowUpRightIcon className="size-3 shrink-0" aria-hidden />}
      </span>
    </button>
  );
}

interface HubWorkerStripItem {
  readonly threadId: ThreadId;
  readonly title: string;
  readonly statusBadge: HubThreadStatusBadgeSpec;
  readonly pinned: boolean;
  readonly active: boolean;
}

function HubWorkerPaneHeader({
  projectName,
  coordinatorThreadId,
  workerThreadId,
  workerTitle,
  hideTopTabs,
  threadsTabId,
  contextTabId,
  threadsPanelId,
  statusBadge,
  waitingThreadCount,
  activeBranch,
  activeProjectName,
  switchGroups,
  totalSwitchableThreads,
  activeThreadCount,
  stripWorkers,
  pinned,
  zoomed,
  canZoom,
  onTogglePin,
  onToggleZoom,
  onCreateThread,
  onJumpToNextWaiting,
  onPrewarmThread,
  onSelectThread,
  onOpenFullThread,
  onResolve,
  onReopen,
  onBackToThreads,
  onOpenContext,
  onClose,
}: {
  readonly projectName: string;
  readonly coordinatorThreadId: ThreadId;
  readonly workerThreadId: ThreadId;
  readonly workerTitle: string;
  readonly hideTopTabs: boolean;
  readonly threadsTabId: string;
  readonly contextTabId: string;
  readonly threadsPanelId: string;
  readonly statusBadge: HubThreadStatusBadgeSpec;
  readonly waitingThreadCount: number;
  readonly activeBranch: string | null;
  readonly activeProjectName: string | null;
  readonly switchGroups: readonly HubWorkerSwitchGroup[];
  readonly totalSwitchableThreads: number;
  readonly activeThreadCount: number;
  readonly stripWorkers: readonly HubWorkerStripItem[];
  readonly pinned: boolean;
  readonly zoomed: boolean;
  readonly canZoom: boolean;
  readonly onTogglePin: () => void;
  readonly onToggleZoom?: (() => void) | undefined;
  readonly onCreateThread?: (() => void) | undefined;
  readonly onJumpToNextWaiting?: (() => void) | undefined;
  readonly onPrewarmThread?: ((threadId: ThreadId) => void) | undefined;
  readonly onSelectThread: (threadId: ThreadId) => void;
  readonly onOpenFullThread: (threadId: ThreadId) => void;
  readonly onResolve?: (() => void) | undefined;
  readonly onReopen?: (() => void) | undefined;
  readonly onBackToThreads: () => void;
  readonly onOpenContext: () => void;
  readonly onClose: () => void;
}) {
  const { t } = useTranslation();
  const windowControlsGutterClassName = useDesktopTopBarWindowControlsGutterClassName();
  const backToThreadsLabel = t("chat:backTo", { value0: t("workspace:threads") });
  const headerButtonClassName = cn(
    DOCK_HEADER_ICON_BUTTON_CLASS,
    "transition-[background-color,color,transform] duration-150 ease-out motion-safe:active:scale-[0.96]",
  );

  const statusDot =
    statusBadge.id === "resolved" ? (
      <CheckIcon
        className="size-3 shrink-0 text-[var(--color-text-foreground-tertiary)]"
        aria-hidden
      />
    ) : (
      <span
        className={cn(
          "block size-2 shrink-0 rounded-full",
          statusBadge.dotClass,
          statusBadge.pulse && "motion-safe:animate-pulse",
        )}
        aria-hidden
      />
    );

  const workerActionButtons = (
    <>
      {onResolve ? (
        <IconButton
          type="button"
          size="icon-xs"
          variant="chrome"
          data-testid="hub-worker-resolve"
          label="Mark as resolved"
          tooltip="Mark as resolved"
          className={HUB_HEADER_ICON_BUTTON_CLASS}
          onClick={onResolve}
        >
          <CheckIcon className="size-3.5" aria-hidden />
        </IconButton>
      ) : onReopen ? (
        <IconButton
          type="button"
          size="icon-xs"
          variant="chrome"
          data-testid="hub-worker-reopen"
          label={t("git:reopen")}
          tooltip={t("git:reopen")}
          className={HUB_HEADER_ICON_BUTTON_CLASS}
          onClick={onReopen}
        >
          <RotateCcwIcon className="size-3.5" aria-hidden />
        </IconButton>
      ) : null}
      <IconButton
        type="button"
        size="icon-xs"
        variant="chrome"
        aria-pressed={pinned}
        data-testid="hub-worker-pin"
        label={pinned ? "Unpin worker" : "Pin worker"}
        tooltip={pinned ? "Unpin worker" : "Pin worker"}
        className={HUB_HEADER_ICON_BUTTON_CLASS}
        onClick={onTogglePin}
      >
        {pinned ? (
          <PinFilledIcon className="size-3.5 text-foreground" aria-hidden />
        ) : (
          <PinIcon className="size-3.5" aria-hidden />
        )}
      </IconButton>
    </>
  );

  return (
    <div className="flex shrink-0 flex-col">
      {hideTopTabs ? null : (
        <header
          className={cn(
            CHAT_SURFACE_HEADER_ROW_CLASS_NAME,
            "@container/hubheader gap-1.5 px-3 @[380px]/hubheader:gap-2 @[380px]/hubheader:px-3.5",
            windowControlsGutterClassName,
          )}
        >
          <HubRightPaneTabBar
            ariaLabel={projectName}
            activeTab="activity"
            threadCount={activeThreadCount}
            waitingCount={waitingThreadCount}
            threadsTabId={threadsTabId}
            contextTabId={contextTabId}
            threadsPanelId={threadsPanelId}
            threadsTestId="hub-worker-tab-threads"
            contextTestId="hub-worker-tab-context"
            newThreadTestId="hub-worker-new-thread"
            onSelectThreads={onBackToThreads}
            onSelectContext={onOpenContext}
            onJumpToNextWaiting={onJumpToNextWaiting}
            onNewThread={
              onCreateThread ??
              (() => {
                onClose();
                requestComposerFocus(coordinatorThreadId);
              })
            }
          />

          <div className="flex shrink-0 items-center gap-1 @[380px]/hubheader:gap-2">
            {workerActionButtons}
            {canZoom && onToggleZoom ? (
              <IconButton
                type="button"
                size="icon-xs"
                variant="chrome"
                aria-pressed={zoomed}
                data-testid="hub-worker-zoom"
                label={zoomed ? t("chat:restorePanel") : t("chat:maximizePanel")}
                tooltip={zoomed ? t("chat:restorePanel") : t("chat:maximizePanel")}
                className={HUB_HEADER_ICON_BUTTON_CLASS}
                onClick={onToggleZoom}
              >
                {zoomed ? (
                  <PanelCollapseIcon className="size-3.5" aria-hidden />
                ) : (
                  <PanelExpandIcon className="size-3.5" aria-hidden />
                )}
              </IconButton>
            ) : null}
            <IconButton
              type="button"
              size="icon-xs"
              variant="chrome"
              label={t("workspace:hubOpenFull")}
              tooltip={t("workspace:hubOpenFull")}
              className={HUB_HEADER_ICON_BUTTON_CLASS}
              onClick={() => onOpenFullThread(workerThreadId)}
            >
              <OpenFullSizeIcon className="size-3.5" aria-hidden />
            </IconButton>
            <IconButton
              type="button"
              size="icon-xs"
              variant="chrome"
              label={t("workspace:hubCloseThreadPane")}
              tooltip={t("common:app_close")}
              className={HUB_HEADER_ICON_BUTTON_CLASS}
              onClick={onClose}
            >
              <XIcon className="size-3.5" aria-hidden />
            </IconButton>
          </div>
        </header>
      )}

      <div
        className={cn(
          CHAT_SURFACE_HEADER_DIVIDER_CLASS_NAME,
          "@container/workerheader flex h-9 shrink-0 items-center gap-1.5 bg-foreground/[0.015] px-2 dark:bg-foreground/[0.02]",
        )}
      >
        <IconButton
          type="button"
          size="icon-xs"
          variant="chrome"
          label={backToThreadsLabel}
          tooltip={backToThreadsLabel}
          className={headerButtonClassName}
          onClick={onBackToThreads}
        >
          <ChevronLeftIcon className="size-3.5 rtl:-scale-x-100" aria-hidden />
        </IconButton>
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          {totalSwitchableThreads > 1 ? (
            <Menu>
              <MenuTrigger
                aria-label={`${workerTitle}, ${t("workspace:hubSwitchThread")}`}
                title={workerTitle}
                className="inline-flex min-h-7 min-w-0 max-w-full cursor-pointer items-center gap-1.5 rounded-lg squircle ps-2 pe-1.5 py-0.5 text-left transition-[background-color,color,transform] duration-150 ease-out motion-reduce:transition-none hover:bg-[var(--color-background-button-secondary-hover)] motion-safe:active:scale-[0.96] focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
              >
                <span className="min-w-0 truncate text-ui font-medium text-foreground">
                  {workerTitle}
                </span>
                <ChevronsUpDownIcon
                  className="size-3 shrink-0 text-[var(--color-text-foreground-tertiary)]"
                  aria-hidden
                />
              </MenuTrigger>
              <ComposerPickerMenuPopup align="start" side="bottom" className="w-72">
                {switchGroups.map((group, groupIndex) => (
                  <div key={group.section.id}>
                    {groupIndex > 0 ? <MenuSeparator /> : null}
                    <MenuGroup>
                      <MenuGroupLabel>{group.section.label}</MenuGroupLabel>
                      {group.rows.map((row) => {
                        const selected = row.thread.id === workerThreadId;
                        const rowTitle =
                          row.thread.title.trim() || t("workspace:searchPalette_untitledThread");
                        return (
                          <MenuItem
                            key={row.thread.id}
                            onPointerEnter={
                              !selected && onPrewarmThread
                                ? () => onPrewarmThread(row.thread.id)
                                : undefined
                            }
                            onPointerDown={
                              !selected && onPrewarmThread
                                ? () => onPrewarmThread(row.thread.id)
                                : undefined
                            }
                            onClick={() => onSelectThread(row.thread.id)}
                            className="flex items-center gap-2"
                          >
                            <span
                              className={cn(
                                "block size-2 shrink-0 rounded-full",
                                group.section.dotClass,
                                group.section.pulse && "motion-safe:animate-pulse",
                              )}
                              aria-hidden
                            />
                            <span className="min-w-0 flex-1 truncate text-ui" title={rowTitle}>
                              {rowTitle}
                            </span>
                            {row.projectName ? (
                              <span className="max-w-20 shrink-0 truncate text-ui-xs text-muted-foreground">
                                {row.projectName}
                              </span>
                            ) : null}
                            {selected ? (
                              <CheckIcon
                                className="size-3.5 shrink-0 text-foreground"
                                aria-hidden
                              />
                            ) : null}
                          </MenuItem>
                        );
                      })}
                    </MenuGroup>
                  </div>
                ))}
              </ComposerPickerMenuPopup>
            </Menu>
          ) : (
            <div className="flex min-w-0 items-center gap-1.5 px-1" title={workerTitle}>
              <span className="min-w-0 truncate text-ui font-medium text-foreground">
                {workerTitle}
              </span>
            </div>
          )}
          {activeBranch ? (
            <span
              title={activeBranch}
              className="hidden max-w-28 shrink-0 items-center gap-1 truncate rounded-md bg-foreground/[0.04] px-1.5 py-0.5 text-ui-xs text-muted-foreground @[34rem]/workerheader:inline-flex"
            >
              <GitBranchIcon className="size-3 shrink-0 opacity-75" aria-hidden />
              <span className="truncate">{activeBranch}</span>
            </span>
          ) : activeProjectName ? (
            <span className="hidden max-w-24 shrink-0 truncate rounded-md bg-foreground/[0.04] px-1.5 py-0.5 text-ui-xs text-muted-foreground @[34rem]/workerheader:inline-block">
              {activeProjectName}
            </span>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-1 pe-1">
          <span
            data-testid="hub-worker-status-pill"
            data-hub-worker-status={statusBadge.id}
            className={cn(
              "inline-flex shrink-0 items-center gap-1.5 text-ui-xs font-medium whitespace-nowrap",
              statusBadge.pillClassName,
            )}
          >
            {statusDot}
            <span>{statusBadge.label}</span>
          </span>
          {hideTopTabs ? (
            <div className="ms-1 flex shrink-0 items-center gap-0.5">
              {workerActionButtons}
              <IconButton
                type="button"
                size="icon-xs"
                variant="chrome"
                label={t("workspace:hubOpenFull")}
                tooltip={t("workspace:hubOpenFull")}
                className={HUB_HEADER_ICON_BUTTON_CLASS}
                onClick={() => onOpenFullThread(workerThreadId)}
              >
                <OpenFullSizeIcon className="size-3.5" aria-hidden />
              </IconButton>
            </div>
          ) : null}
        </div>
      </div>
      {stripWorkers.length > 1 || stripWorkers.some((item) => item.pinned) ? (
        <div
          data-testid="hub-worker-mru-strip"
          className={cn(
            CHAT_SURFACE_HEADER_DIVIDER_CLASS_NAME,
            "flex h-8 shrink-0 items-center gap-1 overflow-x-auto overscroll-x-contain px-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
          )}
        >
          {stripWorkers.map((item) => (
            <button
              key={item.threadId}
              type="button"
              aria-current={item.active ? "true" : undefined}
              title={item.title}
              data-testid="hub-worker-mru-pill"
              onPointerEnter={
                !item.active && onPrewarmThread ? () => onPrewarmThread(item.threadId) : undefined
              }
              onPointerDown={
                !item.active && onPrewarmThread ? () => onPrewarmThread(item.threadId) : undefined
              }
              onClick={() => onSelectThread(item.threadId)}
              className={cn(
                "inline-flex h-6 max-w-40 shrink-0 cursor-pointer items-center gap-1.5 rounded-md ps-2 pe-2.5 text-ui-xs transition-[background-color,color,box-shadow,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] motion-safe:active:scale-[0.97] focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring",
                item.active
                  ? cn(
                      CHAT_SURFACE_CONTROL_ACTIVE_CLASS_NAME,
                      "font-medium text-foreground ring-1 ring-[var(--color-border)]",
                    )
                  : "text-muted-foreground hover:bg-[var(--color-background-elevated-secondary)] hover:text-foreground",
              )}
            >
              {item.statusBadge.id === "resolved" ? (
                <CheckIcon
                  className="size-3 shrink-0 text-[var(--color-text-foreground-tertiary)]"
                  aria-hidden
                />
              ) : (
                <span
                  className={cn(
                    "block size-2 shrink-0 rounded-full",
                    item.statusBadge.dotClass,
                    item.statusBadge.pulse && "motion-safe:animate-pulse",
                  )}
                  aria-hidden
                />
              )}
              {item.pinned ? (
                <PinFilledIcon className="size-2.5 shrink-0 opacity-70" aria-hidden />
              ) : null}
              <span className="min-w-0 truncate">{item.title}</span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
