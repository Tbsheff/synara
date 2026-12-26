import {
  type AutomationDefinition,
  type HubWorkItem,
  type ModelSelection,
  type ProjectId,
  type ProjectTask,
  type ThreadId,
} from "@synara/contracts";
import { Button } from "~/components/ui/button";
import { SidePanelOverlay } from "~/components/chat/SidePanelOverlay";
import { PROJECT_CONTEXT_PREVIEW_DOCUMENTS } from "@synara/shared/projectAgent";
import { resolveGroupCoordinatorStatus } from "@synara/shared/groupThreadState";
import { lazy, Suspense, useEffect, useId, useMemo, useRef, useState } from "react";

import ChatMarkdown from "~/components/ChatMarkdown";
import { ProviderIcon } from "~/components/ProviderIcon";
import { IconButton } from "~/components/ui/icon-button";
import { Textarea } from "~/components/ui/textarea";
import { CHAT_SURFACE_HEADER_ROW_CLASS_NAME } from "../chatHeaderControls";
import { ENVIRONMENT_PANEL_RECAP_MARKDOWN_CLASS_NAME } from "~/components/chat/environment/environmentPanelStyles";
import { useDesktopTopBarWindowControlsGutterClassName } from "~/hooks/useDesktopTopBarGutter";
import { useLandingPullRequests, useThreadPullRequests } from "~/hooks/useThreadPullRequests";
import { resolveGroupCoordinatorDisplayName } from "~/lib/groupCoordinatorName";
import { useThreadFastModeNotice } from "~/hooks/useThreadFastModeNotice";
import {
  ArrowLeftIcon,
  BotIcon,
  ChevronRightIcon,
  FolderOpenIcon,
  PageTextIcon,
  PanelCollapseIcon,
  PanelExpandIcon,
  PauseOutlineIcon,
  PlayOutlineIcon,
  SettingsIcon,
  XIcon,
} from "~/lib/icons";
import { FastModeBadgeIcon } from "../FastModeBadgeIcon";
import { formatThreadModelSummaryLabel, resolveThreadModelSummary } from "~/lib/threadModelSummary";
import { paneSwitchLayerClassName } from "~/lib/disclosureMotion";
import { hasOpenDismissibleOverlay, isEditableEventTarget } from "~/lib/editableEventTarget";
import { cn } from "~/lib/utils";
import { settleAttempt } from "~/lib/settle";
import { requestComposerFocus } from "~/composerFocusRequestStore";
import { useAutomations } from "~/routes/-automations.shared";
import { useStore } from "~/store";
import { createSidebarThreadSummariesSelector } from "~/storeSelectors";
import type { SidebarThreadSummary } from "~/types";

import {
  ENVIRONMENT_ROW_ICON_CLASS_NAME,
  EnvironmentPanelTitle,
  EnvironmentRow,
} from "../environment/EnvironmentRow";
import { HubWorkItemCards } from "../group/HubWorkItemCard";
import { MountOnFirstOpen } from "~/components/MountOnFirstOpen";
import type { GroupSettingsSection } from "../group/groupSettingsDialog.logic";
import { GroupAutomationsSection, GroupThreadsSection } from "./GroupOverview";
import { HubArtifactsStrip } from "./HubArtifactsStrip";
import type { HubArtifact } from "./hubArtifacts.logic";
import { HUB_HEADER_ICON_BUTTON_CLASS, HubRightPaneTabBar } from "./HubRightPaneTabBar";
import type { HubRightPaneTab, HubRightPaneTabRequest } from "./hubWorkerPane.logic";
import { projectAgentOverviewConfigured } from "./projectAgentOverview.logic";
import {
  buildGroupThreadRows,
  collectGroupAutomations,
  collectGroupThreadSummaries,
  groupThreadNeedsAttention,
  type GroupThreadRow as GroupThreadRowData,
} from "./groupOverview.logic";
import { countActiveHubThreadRows, countWaitingHubThreadRows } from "./hubThreads.logic";
import {
  projectDigestFocusRows,
  resolveNextWaitingHubThreadId,
  sanitizeProjectDigestSummary,
  type ProjectFocusRow,
} from "./projectPanel.logic";
import { useHubArtifacts } from "./useHubArtifacts";
import { readCachedProjectAgentDocument, useProjectAgent } from "./useProjectAgent";
import { useProjectAgentSummaries } from "./useProjectAgentSummaries";
import { selectHubViewState, useHubViewStateStore } from "~/hubViewStateStore";
import { useTranslation } from "~/i18n";

const LazyGroupSettingsDialog = lazy(() =>
  import("../group/GroupSettingsDialog").then((module) => ({
    default: module.GroupSettingsDialog,
  })),
);
function GroupSettingsDialog(props: React.ComponentProps<typeof LazyGroupSettingsDialog>) {
  return (
    <MountOnFirstOpen open={props.open}>
      <LazyGroupSettingsDialog {...props} />
    </MountOnFirstOpen>
  );
}
const LazyLibraryPanel = lazy(() =>
  import("../group/LibraryPanel").then((module) => ({ default: module.LibraryPanel })),
);
const LazyWorkspaceFilePreview = lazy(() =>
  import("~/components/WorkspaceFilePreview").then((module) => ({
    default: module.WorkspaceFilePreview,
  })),
);

const EMPTY_SIDEBAR_THREADS: readonly SidebarThreadSummary[] = [];
const EMPTY_GROUP_THREAD_ROWS: readonly GroupThreadRowData[] = [];
const EMPTY_AUTOMATION_DEFINITIONS: readonly AutomationDefinition[] = [];
const SETTLED_SAVE_QUEUE: Promise<void> = Promise.resolve();

const GROUP_PANEL_STATUS_DOT: Record<
  "waiting" | "working" | "paused" | "stopped" | "idle",
  { readonly dotClassName: string; readonly labelKey: string; readonly pulse: boolean }
> = {
  waiting: {
    dotClassName: "bg-status-waiting",
    labelKey: "workspace:needsYou",
    pulse: false,
  },
  working: {
    dotClassName: "bg-status-working",
    labelKey: "workspace:status_working",
    pulse: true,
  },
  paused: {
    dotClassName: "bg-[var(--color-text-foreground-tertiary)]",
    labelKey: "automation:detail_paused",
    pulse: false,
  },
  stopped: {
    dotClassName: "bg-[var(--color-text-foreground-tertiary)]",
    labelKey: "chat:stopped",
    pulse: false,
  },
  idle: {
    dotClassName: "border-[1.5px] border-[var(--color-text-foreground-tertiary)] bg-transparent",
    labelKey: "chat:idle",
    pulse: false,
  },
};

export interface ProjectPanelProps {
  open: boolean;
  variant: "docked" | "floating" | "pane";
  projectId: ProjectId | null;
  projectName: string;
  workspacePath: string;
  defaultModelSelection: ModelSelection | null;
  importedInstructions?: string;
  activeThreadId?: ThreadId | null | undefined;
  isCoordinatorThreadActive?: boolean | undefined;
  onOpenCoordinator: (threadId: ThreadId) => void;
  onCreateThread?: (() => void) | undefined;
  onOpenThread: (threadId: ThreadId) => void;
  onOpenFullThread?: ((threadId: ThreadId) => void) | undefined;
  onOpenThreadSplit: (threadId: ThreadId) => void;
  onOpenPullRequest?: ((url: string) => void) | undefined;
  onOpenAutomation: (automationId: string) => void;
  onJumpToNextWaiting?: (() => void) | undefined;
  zoomed?: boolean | undefined;
  canZoom?: boolean | undefined;
  onToggleZoom?: (() => void) | undefined;
  hideHeader?: boolean | undefined;
  onClose: () => void;
  requestedTab?: HubRightPaneTabRequest | undefined;
  settingsDialogOpen?: boolean;
  settingsInitialSection?: GroupSettingsSection | undefined;
  onSettingsDialogOpenChange?: (open: boolean) => void;
}

export function ProjectPanel({
  open,
  variant,
  projectId,
  projectName,
  workspacePath,
  defaultModelSelection,
  importedInstructions,
  activeThreadId,
  isCoordinatorThreadActive: isCoordinatorThreadActiveProp,
  onOpenCoordinator,
  onCreateThread,
  onOpenThread,
  onOpenFullThread,
  onOpenThreadSplit,
  onOpenPullRequest,
  onOpenAutomation,
  onJumpToNextWaiting,
  zoomed: zoomedProp,
  canZoom: canZoomProp,
  onToggleZoom,
  hideHeader: hideHeaderProp,
  onClose,
  requestedTab,
  settingsDialogOpen,
  settingsInitialSection,
  onSettingsDialogOpenChange,
}: ProjectPanelProps) {
  const isCoordinatorThreadActive = isCoordinatorThreadActiveProp ?? false;
  const zoomed = zoomedProp ?? false;
  const canZoom = canZoomProp ?? false;
  const hideHeader = hideHeaderProp ?? false;
  const { t } = useTranslation();
  const windowControlsGutterClassName = useDesktopTopBarWindowControlsGutterClassName();
  const tabIdPrefix = useId();
  const threadsTabId = `${tabIdPrefix}-threads-tab`;
  const contextTabId = `${tabIdPrefix}-context-tab`;
  const threadsPanelId = `${tabIdPrefix}-threads-panel`;
  const contextPanelId = `${tabIdPrefix}-context-panel`;
  const scheduledTabId = `${tabIdPrefix}-scheduled-tab`;
  const scheduledPanelId = `${tabIdPrefix}-scheduled-panel`;

  const persistedHubView = useHubViewStateStore(selectHubViewState(projectId));
  const setPersistedActiveTab = useHubViewStateStore((state) => state.setActiveTab);
  const setThreadsSearchQuery = useHubViewStateStore((state) => state.setThreadsSearchQuery);
  const [localTab, setLocalTab] = useState<HubRightPaneTab>(requestedTab?.tab ?? "activity");
  const tab = projectId !== null ? persistedHubView.activeTab : localTab;
  const [hasVisitedContextTab, setHasVisitedContextTab] = useState(() => tab === "context");
  if (tab === "context" && !hasVisitedContextTab) {
    setHasVisitedContextTab(true);
  }
  const [openArtifact, setOpenArtifact] = useState<HubArtifact | null>(null);
  const setTab = (nextTab: HubRightPaneTab) => {
    setOpenArtifact(null);
    if (nextTab === "context") {
      setHasVisitedContextTab(true);
    }
    if (projectId !== null) {
      setPersistedActiveTab(projectId, nextTab);
      return;
    }
    setLocalTab(nextTab);
  };
  const lastRequestedTabSeqRef = useRef<number | null>(requestedTab?.seq ?? null);
  useEffect(() => {
    if (!requestedTab || lastRequestedTabSeqRef.current === requestedTab.seq) return;
    lastRequestedTabSeqRef.current = requestedTab.seq;
    setOpenArtifact(null);
    if (requestedTab.tab === "context") {
      setHasVisitedContextTab(true);
    }
    if (projectId !== null) {
      setPersistedActiveTab(projectId, requestedTab.tab);
      return;
    }
    setLocalTab(requestedTab.tab);
  }, [projectId, requestedTab, setPersistedActiveTab]);
  const [contextSettings, setContextSettings] = useState<GroupSettingsSection>();
  const [internalDialogOpen, setInternalDialogOpen] = useState(false);
  const agentDialogOpen = settingsDialogOpen ?? internalDialogOpen;
  const setAgentDialogOpen = (open: boolean) => {
    if (!open) setContextSettings(undefined);
    setInternalDialogOpen(open);
    onSettingsDialogOpenChange?.(open);
  };
  const agent = useProjectAgent({
    projectId,
    enabled: open && projectId !== null,
  });
  const { summariesByProjectId } = useProjectAgentSummaries();
  const selectSidebarThreads = useMemo(() => createSidebarThreadSummariesSelector(), []);
  const sidebarThreads = useStore((state) =>
    open ? selectSidebarThreads(state) : EMPTY_SIDEBAR_THREADS,
  );
  const allProjects = useStore((state) => state.projects);
  const projectNameById = useMemo(
    () => new Map(allProjects.map((project) => [project.id, project.name] as const)),
    [allProjects],
  );
  const projectCwdById = useMemo(
    () => new Map(allProjects.map((project) => [project.id, project.cwd] as const)),
    [allProjects],
  );
  const summary = projectId ? summariesByProjectId.get(projectId) : undefined;
  const coordinatorThreadId =
    agent.overview?.config?.coordinatorThreadId ?? summary?.coordinatorThreadId ?? null;
  const queuedWorkItems = (agent.overview?.hubWorkItems ?? []).filter(
    (item) =>
      item.state === "queued" || (item.state === "starting" && item.workerThreadId === null),
  );
  const digestFocus = useMemo(
    () => projectDigestFocusRows(agent.overview?.digest?.focusItems ?? []),
    [agent.overview?.digest?.focusItems],
  );
  const memberThreadIds = useMemo(() => {
    const ids = new Set<ThreadId>(summary?.memberThreadIds);
    for (const item of agent.overview?.hubWorkItems ?? [])
      if (item.workerThreadId) ids.add(item.workerThreadId);
    for (const task of agent.tasks) {
      if (task.assignedThreadId) ids.add(task.assignedThreadId);
    }
    for (const entry of agent.threads) {
      if (!entry.excluded && !entry.archived) ids.add(entry.threadId);
      else ids.delete(entry.threadId);
    }
    if (coordinatorThreadId) ids.add(coordinatorThreadId);
    return ids;
  }, [agent.tasks, agent.threads, coordinatorThreadId, summary, agent.overview?.hubWorkItems]);
  const groupThreads = useMemo(
    () =>
      projectId === null
        ? []
        : collectGroupThreadSummaries({
            threads: sidebarThreads,
            groupProjectId: projectId,
            memberThreadIds,
            coordinatorThreadId,
          }),
    [sidebarThreads, projectId, memberThreadIds, coordinatorThreadId],
  );
  const configured =
    projectAgentOverviewConfigured(agent.overview) ||
    (projectId !== null && summariesByProjectId.get(projectId)?.configured === true);
  const coordinatorThread = coordinatorThreadId
    ? (sidebarThreads.find((entry) => entry.id === coordinatorThreadId) ?? null)
    : null;
  const hubPaused = (agent.overview?.config ?? summary)?.pausedAt != null;
  const coordinatorStatus = (() => {
    if (!configured) {
      return "unconfigured";
    }
    return resolveGroupCoordinatorStatus({
      configured: true,
      hubPaused,
      goalStatus: agent.overview?.goal?.status ?? null,
      thread: coordinatorThread,
    });
  })();
  const coordinatorNeedsYou =
    coordinatorStatus !== "paused" && coordinatorThread
      ? groupThreadNeedsAttention(coordinatorThread)
      : false;
  const coordinatorStatusDot = !configured
    ? null
    : coordinatorNeedsYou
      ? GROUP_PANEL_STATUS_DOT.waiting
      : coordinatorStatus === "running"
        ? GROUP_PANEL_STATUS_DOT.working
        : coordinatorStatus === "paused"
          ? GROUP_PANEL_STATUS_DOT.paused
          : coordinatorStatus === "stopped"
            ? GROUP_PANEL_STATUS_DOT.stopped
            : GROUP_PANEL_STATUS_DOT.idle;
  const coordinatorModel =
    agent.overview?.config?.coordinatorModelSelection ?? defaultModelSelection;
  const coordinatorModelSummary = resolveThreadModelSummary(coordinatorModel, undefined, t);
  const coordinatorFastModeNotice = useThreadFastModeNotice(
    coordinatorModel?.provider === "claudeAgent" ? coordinatorThreadId : null,
  );
  const coordinatorDisplayName = resolveGroupCoordinatorDisplayName({
    coordinatorName: agent.overview?.config?.coordinatorName ?? null,
    threadTitle: coordinatorThread?.title ?? null,
    groupName: projectName,
    remoteName: projectId
      ? (allProjects.find((project) => project.id === projectId)?.remoteName ?? null)
      : null,
  });

  const knownPullRequestsByThreadId = useThreadPullRequests({
    threads: open && configured ? groupThreads : EMPTY_SIDEBAR_THREADS,
    projectCwdById,
  });
  const pullRequestsByThreadId = useLandingPullRequests(knownPullRequestsByThreadId, open);
  const automations = useAutomations();

  const taskByThreadId = useMemo(() => {
    const map = new Map<ThreadId, ProjectTask>();
    for (const task of agent.tasks) {
      if (task.assignedThreadId) map.set(task.assignedThreadId, task);
    }
    return map;
  }, [agent.tasks]);
  const indexArchivedThreadIds = useMemo(
    () => new Set(agent.threads.filter((entry) => entry.archived).map((entry) => entry.threadId)),
    [agent.threads],
  );
  const summaryNeedsYouThreadIds = projectId
    ? summariesByProjectId.get(projectId)?.needsYouThreadIds
    : undefined;
  const needsYouThreadIds = useMemo(
    () =>
      new Set(
        summaryNeedsYouThreadIds ??
          (agent.overview?.workers ?? [])
            .filter((worker) => worker.needsYou)
            .map((worker) => worker.threadId),
      ),
    [agent.overview?.workers, summaryNeedsYouThreadIds],
  );

  const queuedThreadIds = useMemo(
    () =>
      new Set(
        (agent.overview?.hubWorkItems ?? [])
          .filter(
            (item) =>
              item.workerThreadId !== null &&
              (item.state === "queued" || item.state === "starting"),
          )
          .map((item) => item.workerThreadId!),
      ),
    [agent.overview?.hubWorkItems],
  );

  const latestWorkByThread = useMemo(() => {
    const latest = new Map<ThreadId, HubWorkItem>();
    for (const item of agent.overview?.hubWorkItems ?? []) {
      if (!item.workerThreadId) continue;
      const previous = latest.get(item.workerThreadId);
      if (!previous || item.createdAt > previous.createdAt) latest.set(item.workerThreadId, item);
    }
    return latest;
  }, [agent.overview?.hubWorkItems]);

  const threadRows = useMemo(
    () =>
      projectId === null
        ? EMPTY_GROUP_THREAD_ROWS
        : buildGroupThreadRows({
            threads: groupThreads,
            taskByThreadId,
            indexArchivedThreadIds,
            pullRequests: pullRequestsByThreadId,
            projectNameById,
            groupProjectId: projectId,
            groupProjectName: projectName,
            needsYouThreadIds,
            queuedThreadIds,
            latestWorkByThread,
          }),
    [
      projectId,
      groupThreads,
      taskByThreadId,
      indexArchivedThreadIds,
      pullRequestsByThreadId,
      projectNameById,
      projectName,
      needsYouThreadIds,
      queuedThreadIds,
      latestWorkByThread,
    ],
  );
  const activeThreadCount = useMemo(() => countActiveHubThreadRows(threadRows), [threadRows]);
  const waitingThreadCount = useMemo(() => countWaitingHubThreadRows(threadRows), [threadRows]);
  const scopedAutomations = useMemo(
    () =>
      projectId === null
        ? EMPTY_AUTOMATION_DEFINITIONS
        : collectGroupAutomations({
            definitions: automations.data.definitions,
            groupProjectId: projectId,
            memberThreadIds,
          }),
    [automations.data.definitions, projectId, memberThreadIds],
  );
  const turnSignature = groupThreads
    .map((thread) => thread.latestTurn?.completedAt ?? "")
    .join("|");
  const hubArtifacts = useHubArtifacts({
    projectId,
    enabled: open && configured,
    turnSignature,
  });
  const handleOpenArtifact = (artifact: HubArtifact) => {
    hubArtifacts.markOpened(artifact);
    setOpenArtifact(artifact);
  };
  const openContextSettings = (section: GroupSettingsSection | undefined) => {
    setContextSettings(section);
    setAgentDialogOpen(true);
  };
  const activeLayer = resolveHubPanelLayer({
    configured,
    tab,
    artifactOpen: openArtifact !== null,
  });
  const focusSummary = sanitizeProjectDigestSummary(agent.overview?.digest?.summary ?? null);
  const focusUpdating =
    agent.overview?.digest?.generationState === "pending" ||
    agent.overview?.digest?.generationState === "running";

  const openCoordinatorThread = () => {
    if (coordinatorThreadId) {
      onOpenCoordinator(coordinatorThreadId);
    }
  };

  const handleNewHubThread = onCreateThread
    ? onCreateThread
    : coordinatorThreadId
      ? () => {
          onOpenCoordinator(coordinatorThreadId);
          requestComposerFocus(coordinatorThreadId);
        }
      : undefined;

  const content = (
    <div className="flex min-h-0 flex-1 flex-col">
      {hideHeader ? null : (
        <header
          className={cn(
            CHAT_SURFACE_HEADER_ROW_CLASS_NAME,
            "@container/hubheader gap-1.5 px-3 @[380px]/hubheader:gap-2 @[380px]/hubheader:px-3.5",
            variant === "pane" && windowControlsGutterClassName,
          )}
        >
          {configured ? (
            <HubRightPaneTabBar
              ariaLabel={projectName}
              activeTab={tab}
              threadCount={activeThreadCount}
              waitingCount={waitingThreadCount}
              threadsTabId={threadsTabId}
              contextTabId={contextTabId}
              threadsPanelId={threadsPanelId}
              contextPanelId={contextPanelId}
              threadsTestId="hub-panel-tab-threads"
              contextTestId="hub-panel-tab-context"
              scheduledTabId={scheduledTabId}
              scheduledPanelId={scheduledPanelId}
              newThreadTestId="hub-panel-new-thread"
              onSelectThreads={() => setTab("activity")}
              onSelectContext={() => setTab("context")}
              onSelectScheduled={() => setTab("scheduled")}
              onJumpToNextWaiting={
                waitingThreadCount > 0
                  ? (onJumpToNextWaiting ??
                    (() => {
                      const nextWaiting = resolveNextWaitingHubThreadId(threadRows, activeThreadId);
                      if (nextWaiting) onOpenThread(nextWaiting);
                    }))
                  : undefined
              }
              onNewThread={handleNewHubThread}
            />
          ) : (
            <div className="min-w-0 flex-1" title={projectName}>
              <EnvironmentPanelTitle className="truncate">{projectName}</EnvironmentPanelTitle>
            </div>
          )}
          <div className="flex shrink-0 items-center gap-1 @[380px]/hubheader:gap-2">
            {configured ? (
              <>
                {!hubPaused && agent.overview?.goal?.status === "active" ? (
                  <IconButton
                    type="button"
                    size="icon-xs"
                    variant="chrome"
                    className={HUB_HEADER_ICON_BUTTON_CLASS}
                    label={t("chat:pauseGoal")}
                    tooltip={t("chat:pauseGoal")}
                    onClick={() => void agent.pauseGoal()}
                  >
                    <PauseOutlineIcon className="size-3.5" aria-hidden />
                  </IconButton>
                ) : null}
                {!hubPaused && agent.overview?.goal?.status === "paused" ? (
                  <IconButton
                    type="button"
                    size="icon-xs"
                    variant="chrome"
                    className={HUB_HEADER_ICON_BUTTON_CLASS}
                    label={t("chat:resumeGoal")}
                    tooltip={t("chat:resumeGoal")}
                    onClick={() => void agent.resumeGoal()}
                  >
                    <PlayOutlineIcon className="size-3.5" aria-hidden />
                  </IconButton>
                ) : null}
                {canZoom && onToggleZoom ? (
                  <IconButton
                    type="button"
                    size="icon-xs"
                    variant="chrome"
                    aria-pressed={zoomed}
                    data-testid="hub-panel-zoom"
                    className={HUB_HEADER_ICON_BUTTON_CLASS}
                    label={zoomed ? t("chat:restorePanel") : t("chat:maximizePanel")}
                    tooltip={zoomed ? t("chat:restorePanel") : t("chat:maximizePanel")}
                    onClick={onToggleZoom}
                  >
                    {zoomed ? (
                      <PanelCollapseIcon className="size-3.5" aria-hidden />
                    ) : (
                      <PanelExpandIcon className="size-3.5" aria-hidden />
                    )}
                  </IconButton>
                ) : null}
              </>
            ) : null}
            <IconButton
              type="button"
              size="icon-xs"
              variant="chrome"
              className={HUB_HEADER_ICON_BUTTON_CLASS}
              label={t("common:app_close")}
              tooltip={t("common:app_close")}
              onClick={onClose}
            >
              <XIcon className="size-3.5" aria-hidden />
            </IconButton>
          </div>
        </header>
      )}
      {hideHeader && configured && !hubPaused ? (
        <HubGoalBar
          goal={agent.overview?.goal ?? null}
          onPause={() => void agent.pauseGoal()}
          onResume={() => void agent.resumeGoal()}
        />
      ) : null}
      {hubPaused ? (
        <div
          role="status"
          className="mx-3.5 mt-2 flex items-center justify-between gap-2 border-b border-[var(--app-surface-divider)] pb-2 text-ui-xs leading-snug text-foreground"
        >
          <span className="min-w-0 text-pretty text-status-waiting">
            {t("workspace:hubPausedHint")}
          </span>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            className="h-6 shrink-0 rounded-lg px-2 text-ui-xs font-medium text-foreground transition-[background-color,scale] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none motion-safe:active:scale-[0.96]"
            onClick={() => setAgentDialogOpen(true)}
          >
            {t("workspace:hubSettings")}
          </Button>
        </div>
      ) : null}
      {agent.error ? (
        <div
          className="mx-3.5 mt-2 flex items-start justify-between gap-2 rounded-xl bg-destructive/8 px-3 py-2 text-ui-xs leading-snug text-destructive shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--destructive)_25%,transparent)]"
          role="alert"
        >
          <span className="min-w-0 flex-1 py-0.5 text-pretty [overflow-wrap:anywhere]">
            {agent.error}
          </span>
          <Button
            size="xs"
            variant="ghost"
            className="h-6 shrink-0 rounded-lg px-2 text-ui-xs text-destructive transition-[background-color,scale] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none hover:bg-destructive/12 hover:text-destructive motion-safe:active:scale-[0.96]"
            onClick={() => void agent.load()}
          >
            {t("workspace:hubRetry")}
          </Button>
        </div>
      ) : null}

      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
        {configured && projectId && (tab === "context" || hasVisitedContextTab) ? (
          <HubPanelLayer
            active={activeLayer === "context"}
            direction="forward"
            id={hideHeader ? undefined : contextPanelId}
            labelledBy={hideHeader ? undefined : contextTabId}
            label={t("workspace:hubContext")}
          >
            <HubContextView
              open={open}
              active={activeLayer === "context"}
              projectId={projectId}
              memberThreadIds={memberThreadIds}
              agent={agent}
              onOpenSettings={openContextSettings}
              onCloseLibrary={() => setTab("activity")}
            />
          </HubPanelLayer>
        ) : null}

        {activeLayer === "scheduled" ? (
          <HubPanelLayer
            active
            direction="forward"
            id={hideHeader ? undefined : scheduledPanelId}
            labelledBy={hideHeader ? undefined : scheduledTabId}
            label={t("workspace:hubScheduledTasks")}
            onKeyDown={(event) => {
              if (!shouldHandleLayerEscape(event)) return;
              event.preventDefault();
              event.stopPropagation();
              event.nativeEvent.stopPropagation();
              setTab("activity");
            }}
          >
            <div className="mx-auto flex w-full max-w-[44rem] flex-col gap-3">
              <HubPanelBackHeader
                title={t("workspace:hubScheduledTasks")}
                onBack={() => setTab("activity")}
              />
              <GroupAutomationsSection
                definitions={scopedAutomations}
                automations={automations}
                onOpenAutomation={onOpenAutomation}
              />
            </div>
          </HubPanelLayer>
        ) : null}

        {activeLayer === "artifact" && openArtifact ? (
          <HubPanelLayer
            active
            direction="forward"
            label={openArtifact.name}
            className="flex flex-col gap-2 overflow-hidden"
            onKeyDown={(event) => {
              if (!shouldHandleLayerEscape(event)) return;
              event.preventDefault();
              event.stopPropagation();
              event.nativeEvent.stopPropagation();
              setOpenArtifact(null);
            }}
          >
            <HubPanelBackHeader title={openArtifact.name} onBack={() => setOpenArtifact(null)} />
            <div className="hub-card flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl">
              <Suspense fallback={null}>
                <LazyWorkspaceFilePreview
                  key={openArtifact.relativePath}
                  workspaceRoot={hubArtifacts.root}
                  filePath={openArtifact.relativePath}
                  markdownPreviewDefault
                  editable={false}
                />
              </Suspense>
            </div>
          </HubPanelLayer>
        ) : null}

        <HubPanelLayer
          active={activeLayer === "threads"}
          direction="back"
          slideOnMount={hasVisitedContextTab}
          id={configured && !hideHeader ? threadsPanelId : undefined}
          labelledBy={configured && !hideHeader ? threadsTabId : undefined}
          label={configured ? t("chat:views_threads") : undefined}
          onKeyDown={(event) => {
            if (event.defaultPrevented) return;
            handleThreadsLayerKeyDown(event, {
              projectId,
              searchQuery: persistedHubView.threadsSearchQuery,
              clearSearch: () => {
                if (projectId !== null) setThreadsSearchQuery(projectId, "");
              },
            });
          }}
        >
          <div className="mx-auto flex min-h-full w-full max-w-[44rem] flex-col gap-3.5">
            {!agent.overview && !configured ? (
              <p role="status" className="px-2.5 text-ui-sm text-muted-foreground">
                {agent.error ? null : t("workspace:loadingHub")}
              </p>
            ) : (
              <>
                {configured ? (
                  isCoordinatorThreadActive || activeThreadId === coordinatorThreadId ? null : (
                    <div className={GROUP_PANEL_TILE_CLASS_NAME} data-interactive="true">
                      <EnvironmentRow
                        icon={
                          coordinatorModelSummary ? (
                            <ProviderIcon
                              provider={coordinatorModelSummary.provider}
                              className={ENVIRONMENT_ROW_ICON_CLASS_NAME}
                            />
                          ) : (
                            <BotIcon className={ENVIRONMENT_ROW_ICON_CLASS_NAME} aria-hidden />
                          )
                        }
                        label={t("workspace:coordinator")}
                        aria-label={t("workspace:open", { value0: coordinatorDisplayName })}
                        title={coordinatorDisplayName}
                        className="min-h-9 rounded-lg px-2 py-1.5 font-medium transition-[background-color,scale] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none motion-safe:active:scale-[0.98]"
                        onClick={openCoordinatorThread}
                        trailing={
                          <>
                            {coordinatorModelSummary ? (
                              <span
                                className="hidden max-w-36 truncate text-ui-xs text-muted-foreground @[340px]/hubpanel:inline"
                                title={formatThreadModelSummaryLabel(coordinatorModelSummary)}
                              >
                                {formatThreadModelSummaryLabel(coordinatorModelSummary)}
                              </span>
                            ) : null}
                            {coordinatorModelSummary?.fastMode ? (
                              <FastModeBadgeIcon
                                notice={coordinatorFastModeNotice}
                                className="size-3 shrink-0 text-muted-foreground"
                              />
                            ) : null}
                            {coordinatorStatusDot ? (
                              <>
                                <span
                                  className="flex size-3 shrink-0 items-center justify-center"
                                  aria-hidden
                                >
                                  <span
                                    className={cn(
                                      "block size-1.5 rounded-full",
                                      coordinatorStatusDot.dotClassName,
                                      coordinatorStatusDot.pulse && "motion-safe:animate-pulse",
                                    )}
                                    title={t(coordinatorStatusDot.labelKey)}
                                  />
                                </span>
                                <span className="sr-only">{t(coordinatorStatusDot.labelKey)}</span>
                              </>
                            ) : null}
                            <ChevronRightIcon
                              className="size-3.5 shrink-0 text-[var(--color-text-foreground-tertiary)]"
                              aria-hidden
                            />
                          </>
                        }
                      />
                      {focusSummary || focusUpdating || digestFocus.length > 0 ? (
                        <div className="mt-0.5 flex flex-col gap-1.5 border-t border-[var(--app-surface-divider)] px-2 pt-2 pb-1.5">
                          {focusSummary ? (
                            <p className="text-ui-sm leading-snug text-pretty text-muted-foreground">
                              {focusSummary}
                            </p>
                          ) : focusUpdating ? (
                            <p className="text-ui-xs text-muted-foreground">
                              {t("workspace:updating")}
                            </p>
                          ) : null}
                          {digestFocus.length > 0 ? (
                            <ul className="flex flex-col gap-1">
                              {digestFocus.map((item) => (
                                <li
                                  key={item.id}
                                  className="flex items-start gap-2 text-ui-sm leading-snug"
                                >
                                  <span
                                    className="mt-[7px] size-1 shrink-0 rounded-full bg-[var(--color-text-foreground-tertiary)]"
                                    aria-hidden
                                  />
                                  <ProjectFocusLink row={item} onOpenThread={onOpenThread} />
                                </li>
                              ))}
                            </ul>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  )
                ) : (
                  <div className={GROUP_PANEL_TILE_CLASS_NAME} data-interactive="true">
                    <EnvironmentRow
                      icon={<BotIcon className={ENVIRONMENT_ROW_ICON_CLASS_NAME} aria-hidden />}
                      label={t("workspace:setUpCoordinator")}
                      className="min-h-9 rounded-lg px-2 py-1.5 font-medium transition-[background-color,scale] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none motion-safe:active:scale-[0.98]"
                      onClick={() => setAgentDialogOpen(true)}
                      trailing={
                        <ChevronRightIcon
                          className="size-3.5 shrink-0 text-[var(--color-text-foreground-tertiary)]"
                          aria-hidden
                        />
                      }
                    />
                  </div>
                )}

                {configured && projectId !== null ? (
                  <>
                    {agent.overview?.blockers.length ? (
                      <section className="flex flex-col gap-1">
                        {agent.overview.blockers.map((blocker) => {
                          const worker = agent.tasks.find(
                            (task) => task.id === blocker.taskId,
                          )?.assignedThreadId;
                          return (
                            <div
                              key={blocker.taskId}
                              className="flex flex-col gap-0.5 rounded-lg px-2 py-2 [overflow-wrap:anywhere]"
                            >
                              <p className="text-ui font-medium leading-snug text-foreground">
                                <span className="me-1.5 text-status-waiting">
                                  {t("workspace:blocked")}
                                </span>
                                {blocker.title}
                              </p>
                              <p className="text-ui-sm leading-snug text-pretty text-muted-foreground">
                                {blocker.reason}
                              </p>
                              {worker ? (
                                <div className="pt-1">
                                  <Button
                                    type="button"
                                    size="xs"
                                    variant="ghost"
                                    className="h-6 rounded-md px-0 text-ui-xs font-medium text-foreground underline underline-offset-2 hover:bg-transparent"
                                    onClick={() => onOpenThread(worker)}
                                  >
                                    {t("workspace:hubReviewThread")}
                                  </Button>
                                </div>
                              ) : null}
                            </div>
                          );
                        })}
                      </section>
                    ) : null}

                    {threadRows.length > 0 ||
                    queuedWorkItems.length > 0 ||
                    !agent.overview?.blockers.length ? (
                      <GroupThreadsSection
                        projectId={projectId}
                        rows={threadRows}
                        agent={agent}
                        activeThreadId={activeThreadId}
                        onOpenThread={onOpenThread}
                        onOpenFullThread={onOpenFullThread}
                        onOpenThreadSplit={onOpenThreadSplit}
                        onOpenPullRequest={onOpenPullRequest}
                        queuedSection={
                          queuedWorkItems.length > 0 ? (
                            <section
                              aria-label={t("workspace:queuedWork")}
                              className="flex flex-col gap-1"
                            >
                              <h3 className="flex min-h-7 items-center justify-between gap-2 px-2 py-1 text-ui-xs font-medium text-muted-foreground">
                                <span className="truncate">
                                  {t("workspace:hubWorkState_queued")}
                                </span>
                                <span className="shrink-0 font-normal tabular-nums text-muted-foreground/75">
                                  {queuedWorkItems.length}
                                </span>
                              </h3>
                              <HubWorkItemCards
                                items={queuedWorkItems}
                                onOpenThread={onOpenThread}
                                hideStatus
                              />
                            </section>
                          ) : null
                        }
                        strip={
                          <HubArtifactsStrip
                            root={hubArtifacts.root}
                            artifacts={hubArtifacts.artifacts}
                            isNew={hubArtifacts.isNew}
                            onOpen={handleOpenArtifact}
                          />
                        }
                      />
                    ) : null}

                    {hideHeader ? (
                      <div className="mt-auto shrink-0 border-t border-[var(--app-surface-divider)] pt-1.5">
                        <button
                          type="button"
                          data-testid="hub-panel-scheduled-row"
                          onClick={() => setTab("scheduled")}
                          className="flex min-h-8 w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-ui-xs font-medium text-muted-foreground transition-[background-color,color,scale] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none hover:bg-foreground/[0.04] hover:text-foreground motion-safe:active:scale-[0.985] focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <span className="truncate">{t("workspace:hubScheduledTasks")}</span>
                            {scopedAutomations.length > 0 ? (
                              <span className="font-normal tabular-nums text-muted-foreground/75">
                                {scopedAutomations.length}
                              </span>
                            ) : null}
                          </span>
                          <HubPanelRowChevron />
                        </button>
                      </div>
                    ) : null}
                  </>
                ) : (
                  <p className="px-2.5 py-1 text-ui leading-normal text-pretty text-muted-foreground">
                    {t("workspace:threadsContextAndMemoryForTheHubLiveIn")}
                  </p>
                )}
              </>
            )}
          </div>
        </HubPanelLayer>
      </div>
    </div>
  );

  const settingsDialog =
    projectId !== null ? (
      <GroupSettingsDialog
        key={projectId}
        open={agentDialogOpen}
        mode={configured ? "edit" : "onboarding"}
        projectId={projectId}
        projectName={projectName}
        workspacePath={workspacePath}
        defaultModelSelection={defaultModelSelection}
        initialSection={contextSettings ?? settingsInitialSection}
        importedInstructions={importedInstructions}
        onOpenChange={setAgentDialogOpen}
        onSaved={(overview) => {
          if (configured) return;
          const coordinatorThreadId = overview.config?.coordinatorThreadId;
          if (coordinatorThreadId) onOpenCoordinator(coordinatorThreadId);
        }}
      />
    ) : null;

  if (variant === "pane") {
    return (
      <>
        {content}
        {settingsDialog}
      </>
    );
  }

  return (
    <>
      <SidePanelOverlay open={open} variant={variant} cardClassName="h-full w-80">
        {content}
      </SidePanelOverlay>
      {settingsDialog}
    </>
  );
}

const GROUP_PANEL_TILE_CLASS_NAME =
  "flex flex-col border-b border-[var(--app-surface-divider)] pb-2";

const HUB_PANEL_ROW_ICON_CLASS_NAME = "size-4 shrink-0 text-muted-foreground";

const HUB_PANEL_NAV_ROW_CLASS_NAME =
  "min-h-8 rounded-lg px-2 py-1.5 font-normal text-muted-foreground hover:text-foreground transition-[background-color,color,scale] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none motion-safe:active:scale-[0.98]";

const HUB_PANEL_ROW_COUNT_CLASS_NAME =
  "text-ui-xs font-normal tabular-nums text-[var(--color-text-foreground-tertiary)]";

const HUB_CONTEXT_DOCUMENTS = PROJECT_CONTEXT_PREVIEW_DOCUMENTS.filter(
  (document) => document.logicalPath !== "notes.md",
);

type HubPanelLayerId = "threads" | "context" | "scheduled" | "artifact";

function resolveHubPanelLayer(input: {
  readonly configured: boolean;
  readonly tab: HubRightPaneTab;
  readonly artifactOpen: boolean;
}): HubPanelLayerId {
  if (!input.configured) return "threads";
  if (input.tab !== "activity") return input.tab;
  return input.artifactOpen ? "artifact" : "threads";
}

function HubGoalBar({
  goal,
  onPause,
  onResume,
}: {
  readonly goal: { readonly objective: string; readonly status: string } | null;
  readonly onPause: () => void;
  readonly onResume: () => void;
}) {
  const { t } = useTranslation();
  if (goal?.status !== "active" && goal?.status !== "paused") return null;
  const active = goal.status === "active";
  const Icon = active ? PauseOutlineIcon : PlayOutlineIcon;
  const objective = goal.objective || t("workspace:hub");
  return (
    <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--app-surface-divider)] px-3.5 py-1.5 text-ui-xs text-muted-foreground">
      <span className="flex min-w-0 items-center gap-2" title={objective}>
        <span
          className={cn(
            "size-1.5 shrink-0 rounded-full",
            active
              ? "bg-status-working motion-safe:animate-pulse"
              : "bg-[var(--color-text-foreground-tertiary)]",
          )}
          aria-hidden
        />
        <span className="min-w-0 truncate">{objective}</span>
      </span>
      <Button
        size="xs"
        variant="ghost"
        className="h-6 shrink-0 gap-1 rounded-lg px-2 text-ui-xs font-normal text-muted-foreground hover:text-foreground"
        onClick={active ? onPause : onResume}
      >
        <Icon className="size-3" aria-hidden />
        <span>{t(active ? "chat:pauseGoal" : "chat:resumeGoal")}</span>
      </Button>
    </div>
  );
}

function HubPanelRowChevron() {
  return (
    <ChevronRightIcon
      className="size-3.5 shrink-0 text-[var(--color-text-foreground-tertiary)] rtl:-scale-x-100"
      aria-hidden
    />
  );
}

function isEventInsideEditableField(event: React.KeyboardEvent<HTMLDivElement>): boolean {
  if (isEditableEventTarget(event.nativeEvent)) return true;
  const target = event.target instanceof HTMLElement ? event.target : null;
  return Boolean(target?.closest('[role="textbox"], [role="combobox"], [role="searchbox"]'));
}

function shouldHandleLayerEscape(event: React.KeyboardEvent<HTMLDivElement>): boolean {
  if (
    event.key !== "Escape" ||
    event.defaultPrevented ||
    event.nativeEvent.isComposing ||
    event.repeat ||
    event.metaKey ||
    event.ctrlKey ||
    event.altKey ||
    event.shiftKey
  ) {
    return false;
  }
  const target = event.target instanceof HTMLElement ? event.target : null;
  if (!target || !event.currentTarget.contains(target)) return false;
  if (isEventInsideEditableField(event) || hasOpenDismissibleOverlay(event.currentTarget)) {
    return false;
  }
  return true;
}

const THREAD_ROW_NAV_KEYS = new Set(["ArrowDown", "ArrowUp", "Home", "End"]);

function resolveNextThreadRowIndex(key: string, index: number, count: number): number {
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  if (key === "ArrowDown") return Math.min(index + 1, count - 1);
  return Math.max(index - 1, 0);
}

function focusAdjacentThreadRow(
  event: React.KeyboardEvent<HTMLDivElement>,
  target: HTMLElement,
): void {
  const currentRow = target.closest<HTMLButtonElement>("button[data-hub-thread-row]");
  if (!currentRow) return;
  const rows = [
    ...event.currentTarget.querySelectorAll<HTMLButtonElement>("button[data-hub-thread-row]"),
  ].filter((button) => button.offsetParent !== null);
  const index = rows.indexOf(currentRow);
  if (index === -1 || rows.length <= 1) return;

  const nextIndex = resolveNextThreadRowIndex(event.key, index, rows.length);
  if (nextIndex === index) return;
  event.preventDefault();
  rows[nextIndex]?.focus();
}

function handleThreadsLayerKeyDown(
  event: React.KeyboardEvent<HTMLDivElement>,
  context: {
    readonly projectId: ProjectId | null;
    readonly searchQuery: string;
    readonly clearSearch: () => void;
  },
) {
  if (event.nativeEvent.isComposing) return;
  const target = event.target instanceof HTMLElement ? event.target : null;
  if (!target || !event.currentTarget.contains(target)) return;
  if (hasOpenDismissibleOverlay(event.currentTarget)) return;

  if (
    event.key === "Escape" &&
    target.dataset.testid === "hub-threads-search" &&
    context.searchQuery.length > 0 &&
    context.projectId !== null
  ) {
    event.preventDefault();
    event.stopPropagation();
    event.nativeEvent.stopPropagation();
    context.clearSearch();
    return;
  }

  if (isEventInsideEditableField(event)) return;
  if (event.metaKey || event.ctrlKey || event.altKey) return;

  if (event.key === "/") {
    const searchInput = event.currentTarget.querySelector<HTMLInputElement>(
      '[data-testid="hub-threads-search"]',
    );
    if (searchInput) {
      event.preventDefault();
      searchInput.focus();
    }
    return;
  }

  if (!event.shiftKey && THREAD_ROW_NAV_KEYS.has(event.key)) {
    focusAdjacentThreadRow(event, target);
  }
}

function HubPanelLayer({
  active,
  direction,
  slideOnMount,
  id,
  labelledBy,
  label,
  className,
  onKeyDown,
  children,
}: {
  readonly active: boolean;
  readonly direction: "forward" | "back";
  readonly slideOnMount?: boolean | undefined;
  readonly id?: string | undefined;
  readonly labelledBy?: string | undefined;
  readonly label?: string | undefined;
  readonly className?: string | undefined;
  readonly onKeyDown?: React.KeyboardEventHandler<HTMLDivElement> | undefined;
  readonly children: React.ReactNode;
}) {
  return (
    <div
      id={id}
      role={active && label ? "tabpanel" : undefined}
      aria-labelledby={labelledBy}
      aria-label={labelledBy ? undefined : label}
      aria-hidden={!active || undefined}
      inert={!active}
      onKeyDown={onKeyDown}
      className={cn(
        "@container/hubpanel absolute inset-0 overflow-y-auto overscroll-contain px-3.5 py-2.5 [scrollbar-gutter:stable]",
        paneSwitchLayerClassName(active, direction, { slideOnMount: slideOnMount ?? true }),
        className,
      )}
    >
      {children}
    </div>
  );
}

function HubPanelBackHeader({
  title,
  onBack,
}: {
  readonly title: string;
  readonly onBack: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex min-w-0 shrink-0 items-center gap-1.5">
      <IconButton
        type="button"
        size="icon-xs"
        variant="chrome"
        label={t("workspace:hubBackToThreads")}
        tooltip={t("workspace:hubBackToThreads")}
        className={HUB_HEADER_ICON_BUTTON_CLASS}
        onClick={onBack}
      >
        <ArrowLeftIcon className="size-3.5 rtl:-scale-x-100" aria-hidden />
      </IconButton>
      <p className="min-w-0 truncate text-ui font-medium text-foreground" title={title}>
        {title}
      </p>
    </div>
  );
}

function HubContextView({
  open,
  active,
  projectId,
  memberThreadIds,
  agent,
  onOpenSettings,
  onCloseLibrary,
}: {
  readonly open: boolean;
  readonly active: boolean;
  readonly projectId: ProjectId;
  readonly memberThreadIds: ReadonlySet<ThreadId>;
  readonly agent: ReturnType<typeof useProjectAgent>;
  readonly onOpenSettings: (section: GroupSettingsSection | undefined) => void;
  readonly onCloseLibrary: () => void;
}) {
  const { t } = useTranslation();
  const libraryThreadIds = useMemo(() => [...memberThreadIds], [memberThreadIds]);
  return (
    <section
      aria-label={t("workspace:hubContext")}
      className="mx-auto flex w-full max-w-[44rem] flex-col gap-4"
    >
      <div
        data-testid="hub-context-library"
        className="relative h-[26rem] min-w-0 shrink-0 [&>[data-environment-panel-variant]>div:first-child]:size-full [&>[data-environment-panel-variant]>div:first-child]:max-h-none [&>[data-environment-panel-variant]]:inset-0 [&>[data-environment-panel-variant]]:p-0"
      >
        <Suspense fallback={null}>
          <LazyLibraryPanel
            open={open && active}
            variant="docked"
            projectId={projectId}
            memberThreadIds={libraryThreadIds}
            onClose={onCloseLibrary}
            fixedHeight
          />
        </Suspense>
      </div>
      <div className="flex flex-col gap-0.5 border-y border-[var(--app-surface-divider)] py-1.5">
        <EnvironmentRow
          icon={<PageTextIcon className={HUB_PANEL_ROW_ICON_CLASS_NAME} />}
          label={t("workspace:hubMemory")}
          className={HUB_PANEL_NAV_ROW_CLASS_NAME}
          onClick={() => onOpenSettings("memory")}
          trailing={<HubPanelRowChevron />}
        />
        <EnvironmentRow
          icon={<FolderOpenIcon className={HUB_PANEL_ROW_ICON_CLASS_NAME} />}
          label={t("workspace:linkedRepositories")}
          className={HUB_PANEL_NAV_ROW_CLASS_NAME}
          onClick={() => onOpenSettings("environment")}
          trailing={
            <>
              <span className={HUB_PANEL_ROW_COUNT_CLASS_NAME}>
                {agent.overview?.linkedProjectIds.length ?? 0}
              </span>
              <HubPanelRowChevron />
            </>
          }
        />
        <EnvironmentRow
          icon={<SettingsIcon className={HUB_PANEL_ROW_ICON_CLASS_NAME} />}
          label={t("workspace:toast_settings")}
          className={HUB_PANEL_NAV_ROW_CLASS_NAME}
          onClick={() => onOpenSettings(undefined)}
          trailing={<HubPanelRowChevron />}
        />
      </div>
      <div className="flex flex-col gap-3.5">
        {HUB_CONTEXT_DOCUMENTS.map((document) => (
          <ProjectContextFile
            key={document.logicalPath}
            label={document.label}
            logicalPath={document.logicalPath}
            editable={document.editable}
            enabled={open && active}
            projectId={projectId}
            agent={agent}
          />
        ))}
      </div>
    </section>
  );
}

const CONTEXT_TEXTAREA_CLASS_NAME =
  "relative inline-flex w-full bg-transparent text-ui text-foreground [&_[data-slot=textarea]]:h-44 [&_[data-slot=textarea]]:max-h-64 [&_[data-slot=textarea]]:min-h-24 [&_[data-slot=textarea]]:resize-y [&_[data-slot=textarea]]:overflow-y-auto [&_[data-slot=textarea]]:overscroll-contain [&_[data-slot=textarea]]:px-3.5 [&_[data-slot=textarea]]:py-2.5 [&_[data-slot=textarea]]:leading-relaxed [&_[data-slot=textarea]]:[field-sizing:fixed]";

function ProjectFocusLink({
  row,
  onOpenThread,
}: {
  row: ProjectFocusRow;
  onOpenThread: (threadId: ThreadId) => void;
}) {
  const title = row.threadId ? (
    <button
      type="button"
      title={row.title}
      className="line-clamp-2 cursor-pointer rounded-xs text-left font-medium text-foreground/90 underline-offset-2 outline-hidden transition-colors duration-150 hover:text-foreground hover:underline hover:decoration-foreground/40 focus-visible:ring-1 focus-visible:ring-ring"
      onClick={() => onOpenThread(row.threadId!)}
    >
      {row.title}
    </button>
  ) : (
    <span className="font-medium text-foreground/90">{row.title}</span>
  );
  return (
    <p className="min-w-0 text-ui-sm leading-snug text-pretty text-muted-foreground">
      {title}
      {row.detail ? <> — {row.detail}</> : null}
    </p>
  );
}

function ProjectContextFile({
  label,
  logicalPath,
  editable,
  enabled,
  projectId,
  agent,
}: {
  label: string;
  logicalPath: string;
  editable: boolean;
  enabled: boolean;
  projectId: ProjectId | null;
  agent: ReturnType<typeof useProjectAgent>;
}) {
  const { t } = useTranslation();

  const initialCached = readCachedProjectAgentDocument(projectId, logicalPath);
  const [body, setBody] = useState(() => initialCached?.document.content ?? "");
  const [revision, setRevision] = useState(() => initialCached?.document.revision ?? 0);
  const [conflict, setConflict] = useState<string | null>(() =>
    initialCached?.head.conflictPending
      ? "This file changed outside Synara. Keep typing to overwrite, or reopen the panel."
      : null,
  );
  const generationRef = useRef(0);
  const debounceRef = useRef<number | null>(null);
  const revisionRef = useRef(initialCached?.document.revision ?? 0);
  const focusedRef = useRef(false);
  // Saves run one at a time per document: overlapping writes with the same expectedRevision would cause a false conflict.
  const saveQueueRef = useRef<Promise<void>>(SETTLED_SAVE_QUEUE);
  const savingRef = useRef(false);
  const lastRequestedRef = useRef<string | null>(initialCached?.document.content ?? null);
  const lastSavedRef = useRef<string | null>(initialCached?.document.content ?? null);
  const pendingReadRef = useRef<{
    generation: number;
    read: NonNullable<Awaited<ReturnType<typeof agent.readDocument>>>;
  } | null>(null);
  const readDocument = agent.readDocument;
  const savedRevision =
    agent.documents.find((document) => document.logicalPath === logicalPath)?.revision ?? 0;
  const savedElsewhere = revision > 0 && savedRevision > revision;

  useEffect(() => {
    revisionRef.current = revision;
  }, [revision]);

  const applyRead = (read: NonNullable<Awaited<ReturnType<typeof agent.readDocument>>>) => {
    setBody(read.document.content);
    revisionRef.current = read.document.revision;
    setRevision(read.document.revision);
    lastRequestedRef.current = read.document.content;
    lastSavedRef.current = read.document.content;
    setConflict(
      read.head.conflictPending
        ? "This file changed outside Synara. Keep typing to overwrite, or reopen the panel."
        : null,
    );
  };

  useEffect(() => {
    if (!enabled || !projectId || (savedElsewhere && savingRef.current)) return;
    const generation = ++generationRef.current;
    pendingReadRef.current = null;
    void (async () => {
      try {
        const read = await readDocument(logicalPath);
        if (generationRef.current !== generation || !read) return;
        if (focusedRef.current) {
          pendingReadRef.current = { generation, read };
          return;
        }
        applyRead(read);
      } catch (cause) {
        if (generationRef.current !== generation) return;
        setConflict(cause instanceof Error ? cause.message : "Failed to load this file.");
      }
    })();
  }, [readDocument, enabled, logicalPath, projectId, savedElsewhere]);

  useEffect(() => {
    return () => {
      if (debounceRef.current !== null) window.clearTimeout(debounceRef.current);
    };
  }, []);

  const save = (content: string) => {
    lastRequestedRef.current = content;
    if (savingRef.current || lastSavedRef.current === content) return;
    savingRef.current = true;
    saveQueueRef.current = saveQueueRef.current.then(async () => {
      await settleAttempt(
        async () => {
          while (
            lastRequestedRef.current !== null &&
            lastRequestedRef.current !== lastSavedRef.current
          ) {
            const pending = lastRequestedRef.current;
            ++generationRef.current;
            pendingReadRef.current = null;
            const saved = await agent.writeDocument({
              logicalPath,
              content: pending,
              expectedRevision: revisionRef.current,
            });
            revisionRef.current = saved.revision;
            setRevision(saved.revision);
            lastSavedRef.current = pending;
            setConflict(null);
          }
        },
        (cause) => {
          setConflict(cause instanceof Error ? cause.message : "Could not save this file.");
        },
        () => {
          savingRef.current = false;
        },
      );
    });
  };

  return (
    <div className="hub-card flex flex-col overflow-hidden rounded-xl focus-within:ring-2 focus-within:ring-ring/20">
      <div className="flex items-center justify-between border-b border-[var(--app-surface-divider)] px-3.5 py-2">
        <p className="text-ui-xs font-medium tracking-[0.01em] text-muted-foreground">{label}</p>
      </div>
      {conflict ? (
        <p
          className="border-b border-[var(--app-surface-divider)] bg-destructive/6 px-3.5 py-2 text-ui-sm text-pretty text-destructive"
          role="alert"
        >
          {conflict}
        </p>
      ) : null}
      {editable ? (
        <Textarea
          unstyled
          className={CONTEXT_TEXTAREA_CLASS_NAME}
          value={body}
          aria-label={label}
          disabled={revision === 0}
          placeholder={t("workspace:instructionsEveryThreadInThisHubFollows")}
          onFocus={() => {
            focusedRef.current = true;
          }}
          onBlur={() => {
            focusedRef.current = false;
            if (debounceRef.current !== null) {
              window.clearTimeout(debounceRef.current);
              debounceRef.current = null;
            }
            const pendingRead = pendingReadRef.current;
            pendingReadRef.current = null;
            if (
              pendingRead &&
              pendingRead.generation === generationRef.current &&
              !savingRef.current &&
              body === lastSavedRef.current
            ) {
              applyRead(pendingRead.read);
              return;
            }
            save(body);
          }}
          onChange={(event) => {
            const next = event.target.value;
            ++generationRef.current;
            pendingReadRef.current = null;
            setBody(next);
            if (debounceRef.current !== null) window.clearTimeout(debounceRef.current);
            debounceRef.current = window.setTimeout(() => {
              debounceRef.current = null;
              save(next);
            }, 500);
          }}
        />
      ) : body.trim().length > 0 ? (
        <div className="max-h-64 overflow-y-auto overscroll-contain px-3.5 py-2.5">
          <ChatMarkdown
            text={body}
            cwd={undefined}
            isStreaming={false}
            className={cn(ENVIRONMENT_PANEL_RECAP_MARKDOWN_CLASS_NAME, "pull-request-prose")}
          />
        </div>
      ) : (
        <p className="px-3.5 py-3 text-ui-sm text-pretty text-[var(--color-text-foreground-tertiary)]">
          {t("workspace:nothingHereYet")}
        </p>
      )}
    </div>
  );
}
