import type {
  OrchestrationThreadPullRequest,
  ProjectId,
  ThreadId,
  TurnId,
} from "@synara/contracts";
import { visiblePullRequestLinks } from "@synara/shared/threadPullRequestLinks";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useId, useMemo } from "react";

import { useComposerDraftStore } from "~/composerDraftStore";
import { requestComposerFocus } from "~/composerFocusRequestStore";
import { useDesktopTopBarWindowControlsGutterClassName } from "~/hooks/useDesktopTopBarGutter";
import { useStableCallback } from "~/hooks/useStableCallback";
import {
  resolveThreadPullRequestFallback,
  type ThreadPullRequest,
  useLandingPullRequests,
} from "~/hooks/useThreadPullRequests";
import { selectHubViewState, useHubViewStateStore } from "~/hubViewStateStore";
import { resolveNextWaitingHubWorkerId } from "~/hubViewStateStore.logic";
import { useTranslation } from "~/i18n";
import { HUB_WORKER_PANE_SCOPE_ID } from "~/lib/chatPaneScope";
import { hasOpenDismissibleOverlay } from "~/lib/editableEventTarget";
import { OpenFullSizeIcon, PanelCollapseIcon, PanelExpandIcon, XIcon } from "~/lib/icons";
import { isTerminalFocused } from "~/lib/terminalFocus";
import { cn } from "~/lib/utils";
import { popOutThreadInMiniChat } from "~/miniChat/miniChatRequests";
import { isMiniChatAvailable } from "~/miniChat/miniChatWindow";
import { useStore } from "~/store";
import { createSidebarThreadSummariesSelector } from "~/storeSelectors";
import { useThreadDetailPrewarm } from "~/threadDetailPrewarm";
import { retainThreadDetailSubscription } from "~/threadDetailSubscriptionRetention";
import type { SidebarThreadSummary } from "~/types";

import { HubTranscriptContext } from "../../hub/HubConversationSurface";
import { useHubThreadActions } from "../../hub/HubThreadActions";
import { HubThreadHeader } from "../../hub/HubThreadHeader";
import {
  buildCoordinatorGroups,
  groupCoordinatorMessages,
  type HubThreadMessageGroup,
  isDelegatedByCoordinator,
} from "../../hub/HubThreadTranscript.logic";
import {
  type HubThreadPullRequests,
  HubThreadPullRequestsContext,
  type HubThreadTranscript,
  HubThreadTranscriptContext,
} from "../../hub/HubThreadTranscriptContext";
import { resolveActivityRowPullRequests } from "../../SidebarActivityView.logic";
import { IconButton } from "../../ui/icon-button";
import { CHAT_SURFACE_HEADER_ROW_CLASS_NAME } from "../chatHeaderControls";
import {
  DeferredChatView,
  EMBEDDED_CHAT_PANEL_STATE,
  noopChatSurfaceAction,
} from "../ChatThreadSurfacePrimitives";
import { DEFAULT_COORDINATOR_COLOR_KEY } from "../group/coordinatorAppearance";
import {
  collectGroupThreadSummaries,
  resolveGroupThreadState,
  type GroupThreadSectionId,
} from "./groupOverview.logic";
import { HubRightPaneShell } from "./HubRightPaneShell";
import { HUB_HEADER_ICON_BUTTON_CLASS, HubRightPaneTabBar } from "./HubRightPaneTabBar";
import { reopenHubThread, resolveHubThread } from "./hubThreadResolve";
import { groupHubThreadRows } from "./hubThreads.logic";
import {
  type HubWorkerFit,
  resolveAdjacentHubThreadIds,
  resolveHubWorkerComposerPlaceholderKey,
  resolveHubWorkerEscapeAction,
  resolveHubWorkerHeaderStatus,
  resolveHubWorkerLinkedThreadAction,
  resolveHubWorkerSwitchGroups,
} from "./hubWorkerPane.logic";
import { useHubWorkItems } from "./useHubWorkItems";
import { useProjectAgentSummariesStore } from "./useProjectAgentSummaries";

const EMPTY_SIDEBAR_THREADS: readonly SidebarThreadSummary[] = [];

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
  readonly onOpenThreadSplit?: ((threadId: ThreadId) => void) | undefined;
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
  readonly isFocused: boolean;
  readonly fit: HubWorkerFit;
  readonly zoomed: boolean;
  readonly onToggleZoom: (() => void) | undefined;
  readonly onBack: () => void;
  readonly onClosePane: () => void;
}) {
  const { isActive, isFocused, fit, zoomed, onToggleZoom, onBack, onClosePane } = input;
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
        hasDismissibleOverlay: hasOpenDismissibleOverlay(null, document, { ignoreToasts: true }),
        terminalFocused: isTerminalFocused(),
        fit,
        zoomed,
        focused: isFocused,
      });
      if (action === "none") return;
      event.preventDefault();
      event.stopPropagation();
      if (action === "unzoom" && onToggleZoom) {
        onToggleZoom();
        return;
      }
      if (action === "back") {
        onBack();
        return;
      }
      onClosePane();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [fit, isActive, isFocused, onBack, onClosePane, onToggleZoom, zoomed]);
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
  const adjacentThreadIds = useMemo(
    () =>
      resolveAdjacentHubThreadIds({
        threadId: workerThreadId,
        orderedThreadIds: groupHubThreadRows(
          switchGroups.flatMap((group) => group.rows),
          {
            groupBy: hubViewState.threadsGroupBy,
            sortBy: hubViewState.threadsSortBy,
            pinnedIds: hubViewState.pinnedWorkerThreadIds,
          },
        ).flatMap((group) => group.entries.map((entry) => entry.row.thread.id)),
      }),
    [
      hubViewState.pinnedWorkerThreadIds,
      hubViewState.threadsGroupBy,
      hubViewState.threadsSortBy,
      switchGroups,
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
    adjacentThreadIds,
    activeWorkerPinned,
    canPin: !isLoadingWorker && (activeState !== "resolved" || activeWorkerPinned),
    canResolve: activeWorkerSummary !== null && activeState !== "resolved",
    canReopen: activeState === "resolved",
    isLoadingWorker,
    workerTitle,
    switchGroups,
    activeThreadCount,
  };
}

const PANE_BODY_CLASS_NAME = "flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden";

function useCoordinatorMessageGroups(threadId: ThreadId): readonly HubThreadMessageGroup[] {
  const messageIds = useStore((state) => state.messageIdsByThreadId?.[threadId]);
  return useMemo(() => {
    const messageById = useStore.getState().messageByThreadId?.[threadId];
    return groupCoordinatorMessages((messageIds ?? []).flatMap((id) => messageById?.[id] ?? []));
  }, [messageIds, threadId]);
}

function useHubWorkerTranscript(input: {
  readonly projectId: ProjectId;
  readonly coordinatorThreadId: ThreadId;
  readonly workerThreadId: ThreadId;
  readonly summary: SidebarThreadSummary | null;
  readonly onViewCoordinator: () => void;
}): HubThreadTranscript {
  const { projectId, coordinatorThreadId, workerThreadId, summary } = input;
  const workItems = useHubWorkItems(projectId);
  const groups = useCoordinatorMessageGroups(workerThreadId);
  const delegated = isDelegatedByCoordinator({
    threadId: workerThreadId,
    coordinatorThreadId,
    parentThreadId: summary?.parentThreadId,
    sourceThreadId: summary?.sourceThreadId,
    workItems,
  });
  const coordinatorGroups = useMemo(
    () =>
      buildCoordinatorGroups({
        groups: delegated ? groups : [],
        workItems,
        threadId: workerThreadId,
      }),
    [delegated, groups, workItems, workerThreadId],
  );
  const onViewCoordinator = useStableCallback(input.onViewCoordinator);
  return useMemo(
    () => ({ threadId: workerThreadId, coordinatorGroups, onViewCoordinator }),
    [coordinatorGroups, onViewCoordinator, workerThreadId],
  );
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
  onOpenThreadSplit,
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
    isFocused,
    fit,
    zoomed,
    onToggleZoom,
    onBack: handleBackToThreads,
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

  const colorKey = useProjectAgentSummariesStore(
    (state) =>
      state.summariesByProjectId.get(projectId)?.coordinatorColor ?? DEFAULT_COORDINATOR_COLOR_KEY,
  );
  const hubTranscript = useMemo(() => ({ variant: "thread" as const, colorKey }), [colorKey]);
  const waitingThreadCount = model.waitingThreadIds.length;
  const tabPanelA11yProps = hideTopTabs
    ? { "aria-label": model.workerTitle }
    : { id: threadsPanelId, "aria-labelledby": threadsTabId };
  const canManage = model.activeWorkerSummary !== null;
  const threadActions = useHubThreadActions({
    threadId: workerThreadId,
    title: model.workerTitle,
    onDeleted: () => {
      useHubViewStateStore.getState().setWorkerPinned(projectId, workerThreadId, false);
      handleBackToThreads();
    },
  });
  const transcript = useHubWorkerTranscript({
    projectId,
    coordinatorThreadId,
    workerThreadId,
    summary: model.activeWorkerSummary,
    onViewCoordinator: () => requestComposerFocus(coordinatorThreadId),
  });
  const dismissibleUrls = useMemo(
    () =>
      new Set(
        visiblePullRequestLinks(model.activeWorkerSummary?.pullRequests).map(
          (link) => link.pullRequest.url,
        ),
      ),
    [model.activeWorkerSummary?.pullRequests],
  );
  const dismissPullRequest = useStableCallback(threadActions.dismissPullRequest);
  const pullRequests = useMemo<HubThreadPullRequests>(
    () => ({
      pullRequests: model.linkedPullRequests,
      dismissibleUrls,
      onOpen: onOpenPullRequest,
      onDismiss: dismissPullRequest,
    }),
    [dismissPullRequest, dismissibleUrls, model.linkedPullRequests, onOpenPullRequest],
  );

  const body = (
    <div data-hub-conversation="" data-hub-thread-pane="" className={PANE_BODY_CLASS_NAME}>
      {hideTopTabs ? null : (
        <HubWorkerTopHeaderBar
          projectName={projectName}
          coordinatorThreadId={coordinatorThreadId}
          workerThreadId={workerThreadId}
          threadsTabId={threadsTabId}
          contextTabId={contextTabId}
          threadsPanelId={threadsPanelId}
          activeThreadCount={model.activeThreadCount}
          waitingThreadCount={waitingThreadCount}
          zoomed={zoomed}
          canZoom={canZoom}
          onToggleZoom={onToggleZoom}
          onCreateThread={onCreateThread}
          onJumpToNextWaiting={waitingThreadCount > 0 ? handleJumpToNextWaiting : undefined}
          onOpenFullThread={onOpenFullThread}
          onBackToThreads={handleBackToThreads}
          onOpenContext={onOpenContext ?? handleClosePane}
          onClose={handleClosePane}
        />
      )}
      <HubThreadHeader
        threadId={workerThreadId}
        title={model.workerTitle}
        loading={model.isLoadingWorker}
        onBack={zoomed ? undefined : handleBackToThreads}
        onRename={canManage ? (title) => void threadActions.rename(title) : undefined}
        menu={{
          threadId: workerThreadId,
          ...model.adjacentThreadIds,
          switchGroups: model.switchGroups,
          status: model.activeStatusBadge,
          projectName: model.activeRow?.projectName ?? null,
          branch: model.activeWorkerSummary?.branch ?? null,
          pinned: model.activeWorkerPinned,
          onPrewarmThread: prewarmThreadDetailForActivation,
          onSelectThread,
          onOpenFull: () => onOpenFullThread(workerThreadId),
          onOpenSplit: onOpenThreadSplit ? () => onOpenThreadSplit(workerThreadId) : undefined,
          onOpenInNewWindow:
            canManage && isMiniChatAvailable()
              ? () => popOutThreadInMiniChat(workerThreadId)
              : undefined,
          onCopyLink: threadActions.copyLink,
          onCopyThreadId: threadActions.copyThreadId,
          onTogglePin: model.canPin
            ? () => toggleWorkerPinned(projectId, workerThreadId)
            : undefined,
          onResolve: model.canResolve ? handleResolveWorker : undefined,
          onReopen: model.canReopen ? handleReopenWorker : undefined,
          onDelete: canManage ? threadActions.deleteThread : undefined,
        }}
      />

      <div
        role="tabpanel"
        {...tabPanelA11yProps}
        className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
      >
        <HubTranscriptContext.Provider value={hubTranscript}>
          <HubThreadTranscriptContext.Provider value={transcript}>
            <HubThreadPullRequestsContext.Provider value={pullRequests}>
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
                panelState={EMBEDDED_CHAT_PANEL_STATE}
                onToggleDiff={noopChatSurfaceAction}
                onToggleBrowser={noopChatSurfaceAction}
                onOpenBrowserUrl={openWorkerBrowserUrl}
                {...(onOpenPullRequest ? { onOpenPullRequest } : {})}
                onOpenTurnDiff={openWorkerTurnDiff}
                onOpenLinkedThread={handleWorkerLinkedThread}
              />
            </HubThreadPullRequestsContext.Provider>
          </HubThreadTranscriptContext.Provider>
        </HubTranscriptContext.Provider>
      </div>
    </div>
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
