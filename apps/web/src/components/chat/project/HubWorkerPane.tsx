import type {
  OrchestrationThreadPullRequest,
  ProjectId,
  ThreadId,
  TurnId,
} from "@synara/contracts";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useId, useLayoutEffect, useMemo, useRef } from "react";

import { useComposerDraftStore } from "~/composerDraftStore";
import { requestComposerFocus } from "~/composerFocusRequestStore";
import { useDesktopTopBarWindowControlsGutterClassName } from "~/hooks/useDesktopTopBarGutter";
import {
  resolveThreadPullRequestFallback,
  type ThreadPullRequest,
  useLandingPullRequests,
} from "~/hooks/useThreadPullRequests";
import { useTranslation } from "~/i18n";
import { HUB_WORKER_PANE_SCOPE_ID } from "~/lib/chatPaneScope";
import { hasOpenDismissibleOverlay } from "~/lib/editableEventTarget";
import {
  ArrowUpRightIcon,
  CheckIcon,
  ChevronLeftIcon,
  ChevronsUpDownIcon,
  CircleAlertIcon,
  GitBranchIcon,
  OpenFullSizeIcon,
  PanelCollapseIcon,
  PanelExpandIcon,
  PinFilledIcon,
  PinIcon,
  RotateCcwIcon,
  XIcon,
} from "~/lib/icons";
import { scrollTabIntoView } from "~/lib/tabStrip";
import { isTerminalFocused } from "~/lib/terminalFocus";
import { cn } from "~/lib/utils";
import { readNativeApi } from "~/nativeApi";
import type { SidebarThreadSummary } from "~/types";

const EMPTY_SIDEBAR_THREADS: readonly SidebarThreadSummary[] = [];
import { useStore } from "~/store";
import { createSidebarThreadSummariesSelector } from "~/storeSelectors";
import { retainThreadDetailSubscription } from "~/threadDetailSubscriptionRetention";
import { useThreadDetailPrewarm } from "~/threadDetailPrewarm";

import {
  PR_STATE_LABEL_KEYS,
  PR_STATE_PRESENTATION_ICONS,
  resolvePrStatePresentation,
} from "../../pullRequest/pullRequestStatePresentation";
import { resolveActivityRowPullRequests } from "../../SidebarActivityView.logic";
import {
  COMPOSER_SURFACE_SHADOW_CLASS_NAME,
  RAISED_SURFACE_BORDER_CLASS_NAME,
} from "../composerPickerStyles";
import {
  CHAT_SURFACE_HEADER_DIVIDER_CLASS_NAME,
  CHAT_SURFACE_HEADER_ROW_CLASS_NAME,
  DOCK_HEADER_ICON_BUTTON_CLASS,
  useHorizontalWheelScroll,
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
import { Spinner } from "../../ui/spinner";
import {
  Menu,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
} from "../../ui/menu";
import {
  collectGroupThreadSummaries,
  resolveGroupThreadState,
  type GroupThreadSectionId,
} from "./groupOverview.logic";
import { HubThreadStateGlyph } from "./HubThreadStateGlyph";
import { HUB_HEADER_ICON_BUTTON_CLASS, HubRightPaneTabBar } from "./HubRightPaneTabBar";
import { HubRightPaneShell } from "./HubRightPaneShell";
import { reopenHubThread, resolveHubThread } from "./hubThreadResolve";
import {
  isHubWorkerThreadErrored,
  resolveHubWorkerComposerPlaceholderKey,
  resolveHubWorkerEscapeAction,
  resolveHubWorkerHeaderStatus,
  resolveHubWorkerLinkedThreadAction,
  resolveHubWorkerSwitchGroups,
  type HubWorkerFit,
  type HubWorkerHeaderStatusKind,
  type HubWorkerHeaderStatusSpec,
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

function useHubWorkerEscapeKey(input: {
  readonly isActive: boolean;
  readonly fit: HubWorkerFit;
  readonly zoomed: boolean;
  readonly onToggleZoom: (() => void) | undefined;
  readonly onClosePane: () => void;
}) {
  const { isActive, fit, zoomed, onToggleZoom, onClosePane } = input;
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
      if (action === "none") return;
      event.preventDefault();
      event.stopPropagation();
      if (action === "unzoom" && onToggleZoom) {
        onToggleZoom();
        return;
      }
      onClosePane();
    };
    window.addEventListener("keydown", onKeyDown, { capture: true });
    return () => window.removeEventListener("keydown", onKeyDown, { capture: true });
  }, [fit, isActive, onClosePane, onToggleZoom, zoomed]);
}

function useHubWorkerPullRequests(input: {
  readonly sidebarThreads: readonly SidebarThreadSummary[];
  readonly projectId: ProjectId;
  readonly coordinatorThreadId: ThreadId;
  readonly memberThreadIds: ReadonlySet<ThreadId>;
  readonly pullRequestsByThreadId: ReadonlyMap<ThreadId, ThreadPullRequest> | undefined;
  readonly isActive: boolean;
}) {
  const {
    sidebarThreads,
    projectId,
    coordinatorThreadId,
    memberThreadIds,
    pullRequestsByThreadId,
    isActive,
  } = input;
  const knownPullRequestsByThreadId = useMemo(() => {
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

  const hubPullRequestsByThreadId = useMemo(() => {
    const hubThreads = collectGroupThreadSummaries({
      threads: sidebarThreads,
      groupProjectId: projectId,
      memberThreadIds,
      coordinatorThreadId,
    });
    return new Map(
      hubThreads.map((thread) => [thread.id, knownPullRequestsByThreadId.get(thread.id) ?? null]),
    );
  }, [
    coordinatorThreadId,
    knownPullRequestsByThreadId,
    memberThreadIds,
    projectId,
    sidebarThreads,
  ]);

  return useLandingPullRequests(hubPullRequestsByThreadId, isActive);
}

function resolveHubWorkerTitle(input: {
  readonly summaryTitle: string | null | undefined;
  readonly shellTitle: string | null | undefined;
  readonly hasDraftWorker: boolean;
  readonly isLoadingWorker: boolean;
  readonly newThreadLabel: string;
  readonly loadingLabel: string;
  readonly untitledLabel: string;
}): string {
  const title = input.summaryTitle?.trim() || input.shellTitle?.trim();
  if (title) return title;
  if (input.hasDraftWorker) return input.newThreadLabel;
  return input.isLoadingWorker ? input.loadingLabel : input.untitledLabel;
}

function buildHubWorkerStripItems(input: {
  readonly workerThreadId: ThreadId;
  readonly switchGroups: readonly HubWorkerSwitchGroup[];
  readonly pinnedWorkerThreadIds: readonly ThreadId[];
  readonly recentWorkerThreadIds: readonly ThreadId[];
  readonly untitledLabel: string;
}): HubWorkerStripItem[] {
  const rowByThreadId = new Map<ThreadId, HubWorkerSwitchGroup["rows"][number]>();
  const archivedIds = new Set<ThreadId>();
  for (const group of input.switchGroups) {
    for (const row of group.rows) {
      rowByThreadId.set(row.thread.id, row);
      if (row.state === "resolved") archivedIds.add(row.thread.id);
    }
  }
  const stripIds = buildHubWorkerStripThreadIds({
    activeWorkerThreadId: input.workerThreadId,
    pinnedWorkerThreadIds: input.pinnedWorkerThreadIds,
    recentWorkerThreadIds: input.recentWorkerThreadIds,
    existingThreadIds: new Set<ThreadId>(rowByThreadId.keys()),
    archivedThreadIds: archivedIds,
  });
  return stripIds
    .map((id) => {
      const row = rowByThreadId.get(id);
      if (!row) return null;
      return {
        threadId: id,
        title: row.thread.title.trim() || input.untitledLabel,
        statusKind:
          row.state !== "resolved" && isHubWorkerThreadErrored(row.thread)
            ? ("failed" as const)
            : row.state,
        pinned: input.pinnedWorkerThreadIds.includes(id),
        active: id === input.workerThreadId,
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);
}

function useHubWorkerNavigation(input: {
  readonly projectId: ProjectId;
  readonly coordinatorThreadId: ThreadId;
  readonly workerThreadId: ThreadId;
  readonly memberThreadIds: ReadonlySet<ThreadId>;
  readonly onOpenTurnDiff: ((turnId: TurnId, filePath?: string) => void) | undefined;
  readonly onOpenBrowserUrl: ((url?: string) => void) | undefined;
  readonly onSelectThread: (threadId: ThreadId) => void;
  readonly onOpenFullThread: (threadId: ThreadId) => void;
  readonly onClosePane: () => void;
}) {
  const navigate = useNavigate();

  const openWorkerTurnDiff = (turnId: TurnId, filePath?: string) => {
    if (input.onOpenTurnDiff) {
      input.onOpenTurnDiff(turnId, filePath);
      return;
    }
    void navigate({
      to: "/$threadId",
      params: { threadId: input.workerThreadId },
      search: () => ({
        panel: "diff" as const,
        diff: "1" as const,
        diffTurnId: turnId,
        ...(filePath ? { diffFilePath: filePath } : {}),
      }),
    });
  };

  const openWorkerBrowserUrl = (url?: string) => {
    if (input.onOpenBrowserUrl) {
      input.onOpenBrowserUrl(url);
      return;
    }
    void navigate({
      to: "/$threadId",
      params: { threadId: input.workerThreadId },
      search: () => ({ panel: "browser" as const }),
    });
  };

  const handleWorkerLinkedThread = (targetThreadId: ThreadId) => {
    const targetShell =
      useStore.getState().sidebarThreadSummaryById[targetThreadId] ??
      useStore.getState().threadShellById?.[targetThreadId] ??
      null;
    const action = resolveHubWorkerLinkedThreadAction({
      targetThreadId,
      coordinatorThreadId: input.coordinatorThreadId,
      hubProjectId: input.projectId,
      memberThreadIds: input.memberThreadIds,
      targetThread: targetShell,
    });
    if (action.kind === "close") {
      input.onClosePane();
      return;
    }
    if (action.kind === "switch") {
      input.onSelectThread(action.threadId);
      return;
    }
    input.onOpenFullThread(action.threadId);
  };

  return { openWorkerTurnDiff, openWorkerBrowserUrl, handleWorkerLinkedThread };
}

function useHubWorkerPaneModel(input: {
  readonly projectId: ProjectId;
  readonly projectName: string;
  readonly coordinatorThreadId: ThreadId;
  readonly workerThreadId: ThreadId;
  readonly memberThreadIds: ReadonlySet<ThreadId>;
  readonly needsYouThreadIds: ReadonlySet<ThreadId>;
  readonly queuedThreadIds: ReadonlySet<ThreadId> | undefined;
  readonly pullRequestsByThreadId: ReadonlyMap<ThreadId, ThreadPullRequest> | undefined;
  readonly isActive: boolean;
}) {
  const {
    projectId,
    projectName,
    coordinatorThreadId,
    workerThreadId,
    memberThreadIds,
    needsYouThreadIds,
    queuedThreadIds,
    pullRequestsByThreadId,
    isActive,
  } = input;
  const { t } = useTranslation();
  const hubViewState = useHubViewStateStore(selectHubViewState(projectId));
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
  const resolvedPullRequestsByThreadId = useHubWorkerPullRequests({
    sidebarThreads,
    projectId,
    coordinatorThreadId,
    memberThreadIds,
    pullRequestsByThreadId,
    isActive,
  });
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
        pullRequests: resolvedPullRequestsByThreadId,
        projectNameById,
      }),
    [
      coordinatorThreadId,
      memberThreadIds,
      needsYouThreadIds,
      projectId,
      projectName,
      projectNameById,
      queuedThreadIds,
      resolvedPullRequestsByThreadId,
      sidebarThreads,
    ],
  );
  const activeRow = useMemo(
    () =>
      switchGroups.flatMap((group) => group.rows).find((row) => row.thread.id === workerThreadId) ??
      null,
    [switchGroups, workerThreadId],
  );
  const activeWorkerPullRequest =
    activeRow?.pullRequest ?? resolvedPullRequestsByThreadId.get(workerThreadId) ?? null;
  const activeState: GroupThreadSectionId =
    activeRow?.state ??
    (activeWorkerSummary
      ? resolveGroupThreadState({
          thread: {
            ...activeWorkerSummary,
            needsYou: needsYouThreadIds.has(workerThreadId),
            isQueued: queuedThreadIds?.has(workerThreadId) === true,
          },
          task: null,
          indexArchived: false,
          pullRequest: activeWorkerPullRequest,
        })
      : "idle");
  const activeStatusBadge = resolveHubWorkerHeaderStatus({
    activeState,
    thread: activeWorkerSummary,
    hasShellTitle: activeWorkerShellTitle !== null && activeWorkerShellTitle.trim().length > 0,
    hasDraftWorker,
  });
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
  const stripWorkers = useMemo(
    () =>
      buildHubWorkerStripItems({
        workerThreadId,
        switchGroups,
        pinnedWorkerThreadIds: hubViewState.pinnedWorkerThreadIds,
        recentWorkerThreadIds: hubViewState.recentWorkerThreadIds,
        untitledLabel: t("workspace:searchPalette_untitledThread"),
      }),
    [
      hubViewState.pinnedWorkerThreadIds,
      hubViewState.recentWorkerThreadIds,
      switchGroups,
      t,
      workerThreadId,
    ],
  );
  const isLoadingWorker = activeStatusBadge.kind === "loading";
  const workerTitle = resolveHubWorkerTitle({
    summaryTitle: activeWorkerSummary?.title,
    shellTitle: activeWorkerShellTitle,
    hasDraftWorker,
    isLoadingWorker,
    newThreadLabel: t("chat:sections_newThread"),
    loadingLabel: t("chat:loadingConversation"),
    untitledLabel: t("workspace:searchPalette_untitledThread"),
  });
  const totalSwitchableThreads = switchGroups.reduce((sum, group) => sum + group.rows.length, 0);
  const activeThreadCount = switchGroups.reduce(
    (sum, group) => sum + (group.section.id === "resolved" ? 0 : group.rows.length),
    0,
  );
  const activeWorkerPinned = hubViewState.pinnedWorkerThreadIds.includes(workerThreadId);
  return {
    activeWorkerSummary,
    activeRow,
    activeState,
    activeStatusBadge,
    linkedPullRequests,
    waitingThreadIds,
    stripWorkers,
    activeWorkerPinned,
    canPin: !isLoadingWorker && (activeState !== "resolved" || activeWorkerPinned),
    canResolve: activeWorkerSummary !== null && activeState !== "resolved",
    canReopen: activeState === "resolved",
    isLoadingWorker,
    workerTitle,
    switchGroups,
    totalSwitchableThreads,
    activeThreadCount,
  };
}

export function HubWorkerPane({
  projectId,
  projectName,
  coordinatorThreadId,
  workerThreadId,
  memberThreadIds,
  needsYouThreadIds,
  queuedThreadIds,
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
  const toggleWorkerPinned = useHubViewStateStore((state) => state.toggleWorkerPinned);
  const { prewarmThreadDetailForActivation } = useThreadDetailPrewarm();

  useEffect(() => {
    if (!isActive) return;
    return retainThreadDetailSubscription(workerThreadId);
  }, [isActive, workerThreadId]);

  const handleClosePane = () => {
    onClose();
    requestComposerFocus(coordinatorThreadId);
  };

  const handleBackToThreads = () => {
    (onBackToThreads ?? onClose)();
    requestComposerFocus(coordinatorThreadId);
  };

  useHubWorkerEscapeKey({
    isActive,
    fit,
    zoomed,
    onToggleZoom,
    onClosePane: handleClosePane,
  });

  const model = useHubWorkerPaneModel({
    projectId,
    projectName,
    coordinatorThreadId,
    workerThreadId,
    memberThreadIds,
    needsYouThreadIds,
    queuedThreadIds,
    pullRequestsByThreadId,
    isActive,
  });

  const handleJumpToNextWaiting = () => {
    const nextId = resolveNextWaitingHubWorkerId({
      waitingThreadIds: model.waitingThreadIds,
      activeWorkerThreadId: workerThreadId,
    });
    if (nextId) onSelectThread(nextId);
  };

  const handleResolveWorker = () => {
    void resolveHubThread({
      threadId: workerThreadId,
      resolvedMessage: t("workspace:hubMarkedResolved"),
      resolveErrorTitle: t("workspace:couldNotArchiveTheThread"),
      reopenErrorTitle: t("workspace:couldNotReopenTheThread"),
    });
  };

  const handleReopenWorker = () => {
    void reopenHubThread({
      threadId: workerThreadId,
      errorTitle: t("workspace:couldNotReopenTheThread"),
    });
  };

  const tabIdPrefix = useId();
  const threadsTabId = `${tabIdPrefix}-threads-tab`;
  const contextTabId = `${tabIdPrefix}-context-tab`;
  const threadsPanelId = `${tabIdPrefix}-threads-panel`;

  const { openWorkerTurnDiff, openWorkerBrowserUrl, handleWorkerLinkedThread } =
    useHubWorkerNavigation({
      projectId,
      coordinatorThreadId,
      workerThreadId,
      memberThreadIds,
      onOpenTurnDiff,
      onOpenBrowserUrl,
      onSelectThread,
      onOpenFullThread,
      onClosePane: handleClosePane,
    });

  const waitingThreadCount = model.waitingThreadIds.length;
  const tabPanelA11yProps = hideTopTabs
    ? { "aria-label": model.workerTitle }
    : { id: threadsPanelId, "aria-labelledby": threadsTabId };
  const prFooterSlot =
    model.linkedPullRequests.length > 0 ? (
      <HubWorkerPullRequestFooter
        pullRequests={model.linkedPullRequests}
        onOpenPullRequest={onOpenPullRequest}
      />
    ) : null;

  const body = (
    <>
      <HubWorkerPaneHeader
        projectName={projectName}
        coordinatorThreadId={coordinatorThreadId}
        workerThreadId={workerThreadId}
        workerTitle={model.workerTitle}
        hideTopTabs={hideTopTabs}
        threadsTabId={threadsTabId}
        contextTabId={contextTabId}
        threadsPanelId={threadsPanelId}
        statusBadge={model.activeStatusBadge}
        waitingThreadCount={waitingThreadCount}
        activeBranch={model.activeWorkerSummary?.branch ?? null}
        activeProjectName={model.activeRow?.projectName ?? null}
        switchGroups={model.switchGroups}
        totalSwitchableThreads={model.totalSwitchableThreads}
        activeThreadCount={model.activeThreadCount}
        stripWorkers={model.stripWorkers}
        isLoadingWorker={model.isLoadingWorker}
        canPin={model.canPin}
        pinned={model.activeWorkerPinned}
        zoomed={zoomed}
        canZoom={canZoom}
        onTogglePin={() => toggleWorkerPinned(projectId, workerThreadId)}
        onToggleZoom={onToggleZoom}
        onCreateThread={onCreateThread}
        onJumpToNextWaiting={waitingThreadCount > 0 ? handleJumpToNextWaiting : undefined}
        onPrewarmThread={prewarmThreadDetailForActivation}
        onSelectThread={onSelectThread}
        onOpenFullThread={onOpenFullThread}
        onResolve={model.canResolve ? handleResolveWorker : undefined}
        onReopen={model.canReopen ? handleReopenWorker : undefined}
        onBackToThreads={handleBackToThreads}
        onOpenContext={onOpenContext ?? handleClosePane}
        onClose={handleClosePane}
      />

      <div
        role="tabpanel"
        {...tabPanelA11yProps}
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
          composerPlaceholder={t(
            resolveHubWorkerComposerPlaceholderKey(model.activeStatusBadge.kind),
          )}
          composerHeaderSlot={prFooterSlot}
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
      ariaLabel={model.workerTitle}
      fit={fit}
      isFocused={isFocused}
      onFocus={onFocus}
      onClose={handleClosePane}
    >
      {body}
    </HubRightPaneShell>
  );
}

const WORKER_PR_FOOTER_CLASS_NAME = cn(
  "chat-composer-surface relative pointer-events-auto flex h-7 w-full min-w-0 cursor-pointer items-center gap-2 border px-2.5 text-left text-ui-xs [--composer-radius:0.75rem]",
  RAISED_SURFACE_BORDER_CLASS_NAME,
  COMPOSER_SURFACE_SHADOW_CLASS_NAME,
  "transition-[transform,color] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none motion-safe:active:scale-[0.98]",
  "after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] after:transition-colors hover:after:bg-[var(--color-background-button-secondary-hover)] data-popup-open:after:bg-[var(--color-background-button-secondary-hover)]",
  "focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring",
);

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

  const presentation = resolvePrStatePresentation(primary);
  const PrIcon = PR_STATE_PRESENTATION_ICONS[presentation.iconKind];

  if (pullRequests.length > 1) {
    const countLabel = t("git:pullRequestCount", { count: pullRequests.length });
    return (
      <Menu>
        <MenuTrigger
          render={
            <button
              type="button"
              data-testid="hub-worker-pr-footer"
              title={`${countLabel} · #${primary.number} ${primary.title}`}
              aria-label={`${countLabel}: ${primary.title}`}
              className={WORKER_PR_FOOTER_CLASS_NAME}
            />
          }
        >
          <span
            className={cn(
              "inline-flex shrink-0 items-center gap-1 font-medium tabular-nums",
              presentation.colorClass,
            )}
          >
            <PrIcon className="size-3.5 shrink-0" aria-hidden />
            <span>{pullRequests.length}</span>
          </span>
          <span className="shrink-0 text-[var(--color-text-foreground-tertiary)]" aria-hidden>
            ·
          </span>
          <span className="min-w-0 flex-1 truncate text-foreground">{primary.title}</span>
          <ChevronsUpDownIcon
            className="size-3 shrink-0 text-[var(--color-text-foreground-tertiary)]"
            aria-hidden
          />
        </MenuTrigger>
        <ComposerPickerMenuPopup align="start" side="top" className="max-w-80 min-w-56">
          {pullRequests.map((pr) => {
            const itemPresentation = resolvePrStatePresentation(pr);
            const ItemIcon = PR_STATE_PRESENTATION_ICONS[itemPresentation.iconKind];
            const itemStateLabel = t(PR_STATE_LABEL_KEYS[itemPresentation.label]);
            return (
              <MenuItem
                key={pr.url}
                className="min-h-7 gap-2 py-1 leading-snug"
                title={t("workspace:symbol4", {
                  value0: pr.number,
                  value1: itemStateLabel,
                  value2: pr.title,
                })}
                onClick={(event) => openPullRequest(pr.url, event)}
              >
                <ItemIcon
                  className={cn("size-3.5 shrink-0", itemPresentation.colorClass)}
                  aria-hidden
                />
                <span className="min-w-0 flex-1 truncate text-ui">
                  {t("git:symbol", { value0: pr.number, value1: pr.title })}
                </span>
              </MenuItem>
            );
          })}
        </ComposerPickerMenuPopup>
      </Menu>
    );
  }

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
      className={WORKER_PR_FOOTER_CLASS_NAME}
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
  readonly statusKind: HubWorkerHeaderStatusKind;
  readonly pinned: boolean;
  readonly active: boolean;
}

function HubWorkerStatusGlyph({
  kind,
  className,
}: {
  readonly kind: HubWorkerHeaderStatusKind;
  readonly className?: string | undefined;
}) {
  if (kind === "failed") {
    return (
      <CircleAlertIcon
        aria-hidden
        data-hub-thread-state="failed"
        className={cn("size-3.5 shrink-0 text-status-failure", className)}
      />
    );
  }
  if (kind === "loading") {
    return (
      <Spinner
        aria-hidden
        data-hub-thread-state="loading"
        className={cn("size-3.5 shrink-0 text-muted-foreground", className)}
      />
    );
  }
  return <HubThreadStateGlyph state={kind} className={cn("size-3.5", className)} />;
}

function HubWorkerActionButtons({
  canPin,
  pinned,
  hideTopTabs,
  workerThreadId,
  onResolve,
  onReopen,
  onTogglePin,
  onOpenFullThread,
}: {
  readonly canPin: boolean;
  readonly pinned: boolean;
  readonly hideTopTabs: boolean;
  readonly workerThreadId: ThreadId;
  readonly onResolve?: (() => void) | undefined;
  readonly onReopen?: (() => void) | undefined;
  readonly onTogglePin: () => void;
  readonly onOpenFullThread: (threadId: ThreadId) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex shrink-0 items-center gap-0.5">
      {onResolve ? (
        <IconButton
          type="button"
          size="icon-xs"
          variant="chrome"
          data-testid="hub-worker-resolve"
          label={t("workspace:markResolved")}
          tooltip={t("workspace:markResolved")}
          tooltipSide="bottom"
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
          tooltipSide="bottom"
          className={HUB_HEADER_ICON_BUTTON_CLASS}
          onClick={onReopen}
        >
          <RotateCcwIcon className="size-3.5" aria-hidden />
        </IconButton>
      ) : null}
      {canPin ? (
        <IconButton
          type="button"
          size="icon-xs"
          variant="chrome"
          aria-pressed={pinned}
          data-testid="hub-worker-pin"
          label={t(pinned ? "workspace:hubUnpinThread" : "workspace:hubPinThread")}
          tooltip={t(pinned ? "workspace:hubUnpinThread" : "workspace:hubPinThread")}
          tooltipSide="bottom"
          className={HUB_HEADER_ICON_BUTTON_CLASS}
          onClick={onTogglePin}
        >
          {pinned ? (
            <PinFilledIcon className="size-3.5 text-foreground" aria-hidden />
          ) : (
            <PinIcon className="size-3.5" aria-hidden />
          )}
        </IconButton>
      ) : null}
      {hideTopTabs ? (
        <IconButton
          type="button"
          size="icon-xs"
          variant="chrome"
          label={t("workspace:hubOpenFull")}
          tooltip={t("workspace:hubOpenFull")}
          tooltipSide="bottom"
          className={HUB_HEADER_ICON_BUTTON_CLASS}
          onClick={() => onOpenFullThread(workerThreadId)}
        >
          <OpenFullSizeIcon className="size-3.5" aria-hidden />
        </IconButton>
      ) : null}
    </div>
  );
}

function HubWorkerTopHeaderBar({
  projectName,
  coordinatorThreadId,
  workerThreadId,
  threadsTabId,
  contextTabId,
  threadsPanelId,
  activeThreadCount,
  waitingThreadCount,
  zoomed,
  canZoom,
  onToggleZoom,
  onCreateThread,
  onJumpToNextWaiting,
  onOpenFullThread,
  onBackToThreads,
  onOpenContext,
  onClose,
}: {
  readonly projectName: string;
  readonly coordinatorThreadId: ThreadId;
  readonly workerThreadId: ThreadId;
  readonly threadsTabId: string;
  readonly contextTabId: string;
  readonly threadsPanelId: string;
  readonly activeThreadCount: number;
  readonly waitingThreadCount: number;
  readonly zoomed: boolean;
  readonly canZoom: boolean;
  readonly onToggleZoom?: (() => void) | undefined;
  readonly onCreateThread?: (() => void) | undefined;
  readonly onJumpToNextWaiting?: (() => void) | undefined;
  readonly onOpenFullThread: (threadId: ThreadId) => void;
  readonly onBackToThreads: () => void;
  readonly onOpenContext: () => void;
  readonly onClose: () => void;
}) {
  const { t } = useTranslation();
  const windowControlsGutterClassName = useDesktopTopBarWindowControlsGutterClassName();
  return (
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
        showWaitingOnThreadsTab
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

      <div className="flex shrink-0 items-center gap-0.5 @[380px]/hubheader:gap-1.5">
        {canZoom && onToggleZoom ? (
          <IconButton
            type="button"
            size="icon-xs"
            variant="chrome"
            aria-pressed={zoomed}
            data-testid="hub-worker-zoom"
            label={zoomed ? t("chat:restorePanel") : t("chat:maximizePanel")}
            tooltip={zoomed ? t("chat:restorePanel") : t("chat:maximizePanel")}
            tooltipSide="bottom"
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
          tooltipSide="bottom"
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
          tooltipSide="bottom"
          className={HUB_HEADER_ICON_BUTTON_CLASS}
          onClick={onClose}
        >
          <XIcon className="size-3.5" aria-hidden />
        </IconButton>
      </div>
    </header>
  );
}

function HubWorkerTitleSwitcher({
  workerThreadId,
  workerTitle,
  isLoadingWorker,
  totalSwitchableThreads,
  switchGroups,
  onPrewarmThread,
  onSelectThread,
}: {
  readonly workerThreadId: ThreadId;
  readonly workerTitle: string;
  readonly isLoadingWorker: boolean;
  readonly totalSwitchableThreads: number;
  readonly switchGroups: readonly HubWorkerSwitchGroup[];
  readonly onPrewarmThread?: ((threadId: ThreadId) => void) | undefined;
  readonly onSelectThread: (threadId: ThreadId) => void;
}) {
  const { t } = useTranslation();
  const titleNode = isLoadingWorker ? (
    <span
      aria-hidden={totalSwitchableThreads > 1 ? true : undefined}
      aria-label={totalSwitchableThreads > 1 ? undefined : workerTitle}
      className="h-3 w-28 max-w-full rounded-sm bg-foreground/[0.09] motion-safe:animate-pulse"
    />
  ) : (
    <span className="min-w-0 truncate text-ui font-medium text-foreground">{workerTitle}</span>
  );

  if (totalSwitchableThreads <= 1) {
    return (
      <div className="flex min-w-0 items-center gap-1.5 ps-2 pe-1.5 py-0.5" title={workerTitle}>
        {titleNode}
      </div>
    );
  }

  return (
    <Menu>
      <MenuTrigger
        aria-label={`${workerTitle}, ${t("workspace:hubSwitchThread")}`}
        title={workerTitle}
        className="inline-flex min-h-7 min-w-0 max-w-full cursor-pointer items-center gap-1.5 rounded-lg squircle ps-2 pe-1.5 py-0.5 text-left transition-[background-color,color,scale] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none hover:bg-[var(--color-background-button-secondary-hover)] motion-safe:active:scale-[0.96] focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
      >
        {titleNode}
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
              <MenuGroupLabel>{t(group.section.labelKey)}</MenuGroupLabel>
              {group.rows.map((row) => {
                const selected = row.thread.id === workerThreadId;
                const rowTitle =
                  row.thread.title.trim() || t("workspace:searchPalette_untitledThread");
                const rowStatusKind: HubWorkerHeaderStatusKind =
                  group.section.id !== "resolved" && isHubWorkerThreadErrored(row.thread)
                    ? "failed"
                    : group.section.id;
                const prewarm =
                  !selected && onPrewarmThread ? () => onPrewarmThread(row.thread.id) : undefined;
                return (
                  <MenuItem
                    key={row.thread.id}
                    onPointerEnter={prewarm}
                    onPointerDown={prewarm}
                    onClick={() => onSelectThread(row.thread.id)}
                    className="flex items-center gap-2"
                  >
                    <HubWorkerStatusGlyph kind={rowStatusKind} />
                    <span className="min-w-0 flex-1 truncate text-ui" title={rowTitle}>
                      {rowTitle}
                    </span>
                    {row.projectName ? (
                      <span className="max-w-20 shrink-0 truncate text-ui-xs text-muted-foreground">
                        {row.projectName}
                      </span>
                    ) : null}
                    {selected ? (
                      <CheckIcon className="size-3.5 shrink-0 text-foreground" aria-hidden />
                    ) : null}
                  </MenuItem>
                );
              })}
            </MenuGroup>
          </div>
        ))}
      </ComposerPickerMenuPopup>
    </Menu>
  );
}

function HubWorkerMruStrip({
  workerThreadId,
  stripWorkers,
  onPrewarmThread,
  onSelectThread,
}: {
  readonly workerThreadId: ThreadId;
  readonly stripWorkers: readonly HubWorkerStripItem[];
  readonly onPrewarmThread?: ((threadId: ThreadId) => void) | undefined;
  readonly onSelectThread: (threadId: ThreadId) => void;
}) {
  const { t } = useTranslation();
  const stripRef = useRef<HTMLDivElement>(null);
  useHorizontalWheelScroll(stripRef);
  useLayoutEffect(() => {
    const strip = stripRef.current;
    if (!strip) return;
    const activePill = strip.querySelector<HTMLElement>('[aria-current="true"]');
    if (activePill) {
      scrollTabIntoView(strip, activePill);
    }
  }, [workerThreadId, stripWorkers.length]);

  if (stripWorkers.length <= 1 && !stripWorkers.some((item) => item.pinned)) {
    return null;
  }

  return (
    <nav
      ref={stripRef}
      aria-label={t("workspace:hubSwitchThread")}
      data-testid="hub-worker-mru-strip"
      className={cn(
        CHAT_SURFACE_HEADER_DIVIDER_CLASS_NAME,
        "flex h-8 shrink-0 items-center gap-1 overflow-x-auto overscroll-x-contain px-2 [scrollbar-width:none] scroll-fade-x [--scroll-fade-size:1.25rem] [&::-webkit-scrollbar]:hidden",
      )}
    >
      {stripWorkers.map((item) => {
        const prewarm =
          !item.active && onPrewarmThread ? () => onPrewarmThread(item.threadId) : undefined;
        return (
          <button
            key={item.threadId}
            type="button"
            aria-current={item.active ? "true" : undefined}
            title={item.title}
            data-testid="hub-worker-mru-pill"
            onPointerEnter={prewarm}
            onPointerDown={prewarm}
            onClick={() => onSelectThread(item.threadId)}
            className={cn(
              "inline-flex h-6 max-w-40 shrink-0 cursor-pointer items-center gap-1.5 rounded-md ps-2 pe-2.5 text-ui-xs transition-[background-color,color,scale] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none motion-safe:active:scale-[0.96] focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring",
              item.active
                ? "bg-foreground/[0.06] font-medium text-foreground dark:bg-foreground/[0.09]"
                : "text-muted-foreground hover:bg-[var(--color-background-elevated-secondary)] hover:text-foreground",
            )}
          >
            <HubWorkerStatusGlyph kind={item.statusKind} />
            {item.pinned ? (
              <PinFilledIcon className="size-2.5 shrink-0 opacity-70" aria-hidden />
            ) : null}
            <span className="min-w-0 truncate">{item.title}</span>
          </button>
        );
      })}
    </nav>
  );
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
  isLoadingWorker,
  canPin,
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
  readonly statusBadge: HubWorkerHeaderStatusSpec;
  readonly waitingThreadCount: number;
  readonly activeBranch: string | null;
  readonly activeProjectName: string | null;
  readonly switchGroups: readonly HubWorkerSwitchGroup[];
  readonly totalSwitchableThreads: number;
  readonly activeThreadCount: number;
  readonly stripWorkers: readonly HubWorkerStripItem[];
  readonly isLoadingWorker: boolean;
  readonly canPin: boolean;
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
  const backToThreadsLabel = t("chat:backTo", { value0: t("workspace:threads") });
  const headerButtonClassName = cn(
    DOCK_HEADER_ICON_BUTTON_CLASS,
    "transition-[background-color,color,scale] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none motion-safe:active:scale-[0.96]",
  );
  const statusLabel = t(statusBadge.labelKey);
  const statusTooltip =
    statusBadge.detail ??
    (statusBadge.kind === "failed" ? t("workspace:hubThreadFailed") : statusLabel);
  const hasWorkerActionButtons = Boolean(onResolve || onReopen || canPin || hideTopTabs);

  return (
    <div className="flex shrink-0 flex-col">
      {hideTopTabs ? null : (
        <HubWorkerTopHeaderBar
          projectName={projectName}
          coordinatorThreadId={coordinatorThreadId}
          workerThreadId={workerThreadId}
          threadsTabId={threadsTabId}
          contextTabId={contextTabId}
          threadsPanelId={threadsPanelId}
          activeThreadCount={activeThreadCount}
          waitingThreadCount={waitingThreadCount}
          zoomed={zoomed}
          canZoom={canZoom}
          onToggleZoom={onToggleZoom}
          onCreateThread={onCreateThread}
          onJumpToNextWaiting={onJumpToNextWaiting}
          onOpenFullThread={onOpenFullThread}
          onBackToThreads={onBackToThreads}
          onOpenContext={onOpenContext}
          onClose={onClose}
        />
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
          tooltipSide="bottom"
          className={headerButtonClassName}
          onClick={onBackToThreads}
        >
          <ChevronLeftIcon className="size-3.5 rtl:-scale-x-100" aria-hidden />
        </IconButton>
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          <HubWorkerTitleSwitcher
            workerThreadId={workerThreadId}
            workerTitle={workerTitle}
            isLoadingWorker={isLoadingWorker}
            totalSwitchableThreads={totalSwitchableThreads}
            switchGroups={switchGroups}
            onPrewarmThread={onPrewarmThread}
            onSelectThread={onSelectThread}
          />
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
        <div className="flex shrink-0 items-center gap-2 pe-0.5">
          <span
            data-testid="hub-worker-status-pill"
            data-hub-worker-status={statusBadge.kind}
            title={statusTooltip}
            className={cn(
              "inline-flex shrink-0 items-center gap-1.5 text-ui-xs font-medium whitespace-nowrap",
              statusBadge.toneClassName,
            )}
          >
            <HubWorkerStatusGlyph kind={statusBadge.kind} />
            <span className="sr-only @[26rem]/workerheader:not-sr-only">{statusLabel}</span>
          </span>
          {hasWorkerActionButtons ? (
            <>
              <span aria-hidden className="h-3.5 w-px shrink-0 bg-[var(--app-surface-divider)]" />
              <HubWorkerActionButtons
                canPin={canPin}
                pinned={pinned}
                hideTopTabs={hideTopTabs}
                workerThreadId={workerThreadId}
                onResolve={onResolve}
                onReopen={onReopen}
                onTogglePin={onTogglePin}
                onOpenFullThread={onOpenFullThread}
              />
            </>
          ) : null}
        </div>
      </div>

      <HubWorkerMruStrip
        workerThreadId={workerThreadId}
        stripWorkers={stripWorkers}
        onPrewarmThread={onPrewarmThread}
        onSelectThread={onSelectThread}
      />
    </div>
  );
}
