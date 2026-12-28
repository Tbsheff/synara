import {
  type AutomationDefinition,
  type HubWorkItem,
  type ModelSelection,
  type ProjectAgentOverview,
  type ProjectId,
  type ProjectTask,
  type ThreadId,
} from "@synara/contracts";
import { Button } from "~/components/ui/button";
import { SidePanelOverlay } from "~/components/chat/SidePanelOverlay";
import { resolveGroupCoordinatorStatus } from "@synara/shared/groupThreadState";
import { lazy, Suspense, useEffect, useId, useMemo, useRef, useState } from "react";

import { ProviderIcon } from "~/components/ProviderIcon";
import { IconButton } from "~/components/ui/icon-button";
import { CHAT_SURFACE_HEADER_ROW_CLASS_NAME } from "../chatHeaderControls";
import { useDesktopTopBarWindowControlsGutterClassName } from "~/hooks/useDesktopTopBarGutter";
import { useLandingPullRequests, useThreadPullRequests } from "~/hooks/useThreadPullRequests";
import { resolveGroupCoordinatorDisplayName } from "~/lib/groupCoordinatorName";
import { useThreadFastModeNotice } from "~/hooks/useThreadFastModeNotice";
import {
  BotIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  PanelCollapseIcon,
  PanelExpandIcon,
  PauseOutlineIcon,
  PlayOutlineIcon,
  XIcon,
} from "~/lib/icons";
import { FastModeBadgeIcon } from "../FastModeBadgeIcon";
import { formatThreadModelSummaryLabel, resolveThreadModelSummary } from "~/lib/threadModelSummary";
import { paneSwitchLayerClassName } from "~/lib/disclosureMotion";
import { hasOpenDismissibleOverlay, isEditableEventTarget } from "~/lib/editableEventTarget";
import { cn } from "~/lib/utils";
import { requestComposerFocus } from "~/composerFocusRequestStore";
import { useAutomations } from "~/routes/-automations.shared";
import { useStore } from "~/store";
import { createSidebarThreadSummariesSelector } from "~/storeSelectors";
import type { SidebarThreadSummary } from "~/types";

import { HubIconButton } from "../../hub/HubIconButton";
import { HubStatusIcon, type HubStatus } from "../../hub/HubStatusIcon";
import { EnvironmentPanelTitle } from "../environment/EnvironmentRow";
import { MountOnFirstOpen } from "~/components/MountOnFirstOpen";
import type { GroupSettingsSection } from "../group/groupSettingsDialog.logic";
import { GroupAutomationsSection, GroupThreadsSection } from "./GroupOverview";
import { HubContextPanel } from "./HubContextPanel";
import type { HubArtifact } from "./hubArtifacts.logic";
import { HubQuietRow } from "./HubThreadRow";
import { HubThreadsSection } from "./HubThreadsSection";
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
import { useProjectAgent } from "./useProjectAgent";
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
const LazyWorkspaceFilePreview = lazy(() =>
  import("~/components/WorkspaceFilePreview").then((module) => ({
    default: module.WorkspaceFilePreview,
  })),
);

const EMPTY_SIDEBAR_THREADS: readonly SidebarThreadSummary[] = [];
const EMPTY_GROUP_THREAD_ROWS: readonly GroupThreadRowData[] = [];
const NO_BLOCKERS: ProjectAgentOverview["blockers"] = [];
const EMPTY_AUTOMATION_DEFINITIONS: readonly AutomationDefinition[] = [];

const COORDINATOR_STATUS = {
  waiting: { state: "waiting", labelKey: "workspace:needsYou" },
  working: { state: "working", labelKey: "workspace:status_working" },
  paused: { state: "idle", labelKey: "automation:detail_paused" },
  stopped: { state: "idle", labelKey: "chat:stopped" },
  idle: { state: "idle", labelKey: "chat:idle" },
} as const satisfies Record<string, { readonly state: HubStatus; readonly labelKey: string }>;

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
      ? COORDINATOR_STATUS.waiting
      : coordinatorStatus === "running"
        ? COORDINATOR_STATUS.working
        : coordinatorStatus === "paused"
          ? COORDINATOR_STATUS.paused
          : coordinatorStatus === "stopped"
            ? COORDINATOR_STATUS.stopped
            : COORDINATOR_STATUS.idle;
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

  const blockers = agent.overview?.blockers ?? NO_BLOCKERS;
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
            <HubContextPanel
              open={open}
              active={activeLayer === "context"}
              projectId={projectId}
              memberThreadIds={memberThreadIds}
              agent={agent}
              onOpenSettings={openContextSettings}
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
            {hideHeader ? (
              <HubPanelBackHeader
                title={t("workspace:hubScheduledTasks")}
                onBack={() => setTab("activity")}
              />
            ) : null}
            <div className="mx-auto flex min-h-0 w-full max-w-[44rem] flex-1 flex-col overflow-y-auto">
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
            onKeyDown={(event) => {
              if (!shouldHandleLayerEscape(event)) return;
              event.preventDefault();
              event.stopPropagation();
              event.nativeEvent.stopPropagation();
              setOpenArtifact(null);
            }}
          >
            <HubPanelBackHeader title={openArtifact.name} onBack={() => setOpenArtifact(null)} />
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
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
          {configured && projectId !== null ? (
            <GroupThreadsSection
              projectId={projectId}
              rows={threadRows}
              agent={agent}
              activeThreadId={activeThreadId}
              onOpenThread={onOpenThread}
              onOpenFullThread={onOpenFullThread}
              onOpenThreadSplit={onOpenThreadSplit}
              onOpenPullRequest={onOpenPullRequest}
              onThreadDeleted={(threadId) => {
                if (threadId === activeThreadId) openCoordinatorThread();
              }}
              hideEmptyState={blockers.length > 0}
              artifacts={{ ...hubArtifacts, onOpen: handleOpenArtifact }}
              leading={
                <>
                  {isCoordinatorThreadActive || activeThreadId === coordinatorThreadId ? null : (
                    <HubCoordinatorCard
                      displayName={coordinatorDisplayName}
                      model={coordinatorModelSummary}
                      fastModeNotice={coordinatorFastModeNotice}
                      status={coordinatorStatusDot}
                      focusSummary={focusSummary}
                      focusUpdating={focusUpdating}
                      focusRows={digestFocus}
                      onOpen={openCoordinatorThread}
                      onOpenThread={onOpenThread}
                    />
                  )}
                  {blockers.length > 0 ? (
                    <HubThreadsSection
                      id="blocked"
                      label={t("workspace:hubBlocked")}
                      count={blockers.length}
                      open
                    >
                      <HubBlockerRows
                        blockers={blockers}
                        tasks={agent.tasks}
                        onOpenThread={onOpenThread}
                      />
                    </HubThreadsSection>
                  ) : null}
                </>
              }
              queuedSection={
                queuedWorkItems.length > 0 ? (
                  <HubQueuedSection
                    projectId={projectId}
                    items={queuedWorkItems}
                    onOpenThread={onOpenThread}
                  />
                ) : null
              }
              trailing={
                hideHeader ? (
                  <HubScheduledEntry
                    count={scopedAutomations.length}
                    onOpen={() => setTab("scheduled")}
                  />
                ) : null
              }
            />
          ) : !agent.overview && !configured ? (
            <p role="status" className="px-5 py-3.5 text-hub text-hub-ink-2">
              {agent.error ? null : t("workspace:loadingHub")}
            </p>
          ) : (
            <div className="flex flex-col gap-2 py-2.5">
              <HubPanelNavRow
                icon={<BotIcon className="size-4 text-hub-ink-2" aria-hidden />}
                label={t("workspace:setUpCoordinator")}
                onClick={() => setAgentDialogOpen(true)}
              />
              <p className="px-5 text-hub text-pretty text-hub-ink-2">
                {t("workspace:threadsContextAndMemoryForTheHubLiveIn")}
              </p>
            </div>
          )}
        </HubPanelLayer>
      </div>
      {hideHeader && configured && !hubPaused ? (
        <HubGoalBar
          goal={agent.overview?.goal ?? null}
          onPause={() => void agent.pauseGoal()}
          onResume={() => void agent.resumeGoal()}
        />
      ) : null}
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
  const objective = goal.objective || t("workspace:hub");
  return (
    <div className="mx-2 mb-2 flex h-10 shrink-0 items-center gap-2 rounded-[12px] bg-hub-field ps-3 pe-1.5 text-hub text-hub-ink">
      <HubStatusIcon state={active ? "working" : "idle"} />
      <span className="min-w-0 flex-1 truncate" title={objective}>
        {objective}
      </span>
      <HubIconButton
        label={t(active ? "chat:pauseGoal" : "chat:resumeGoal")}
        onClick={active ? onPause : onResume}
      >
        {active ? <PauseOutlineIcon aria-hidden /> : <PlayOutlineIcon aria-hidden />}
      </HubIconButton>
    </div>
  );
}

function HubPanelNavRow({
  icon,
  label,
  ariaLabel,
  title,
  trailing,
  onClick,
}: {
  readonly icon: React.ReactNode;
  readonly label: string;
  readonly ariaLabel?: string | undefined;
  readonly title?: string | undefined;
  readonly trailing?: React.ReactNode;
  readonly onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={ariaLabel}
      title={title}
      onClick={onClick}
      className="hub-focus mx-2 flex h-10 cursor-pointer items-center gap-3.5 rounded-[8px] ps-3 pe-[11px] text-start hover:bg-hub-fill"
    >
      <span className="grid size-4 shrink-0 place-items-center">{icon}</span>
      <span className="min-w-0 flex-1 truncate text-hub font-hub-label text-hub-ink">{label}</span>
      {trailing}
      <ChevronRightIcon className="size-4 shrink-0 text-hub-ink-2 rtl:-scale-x-100" aria-hidden />
    </button>
  );
}

function HubCoordinatorCard({
  displayName,
  model,
  fastModeNotice,
  status,
  focusSummary,
  focusUpdating,
  focusRows,
  onOpen,
  onOpenThread,
}: {
  readonly displayName: string;
  readonly model: ReturnType<typeof resolveThreadModelSummary>;
  readonly fastModeNotice: ReturnType<typeof useThreadFastModeNotice>;
  readonly status: { readonly state: HubStatus; readonly labelKey: string } | null;
  readonly focusSummary: string | null;
  readonly focusUpdating: boolean;
  readonly focusRows: readonly ProjectFocusRow[];
  readonly onOpen: () => void;
  readonly onOpenThread: (threadId: ThreadId) => void;
}) {
  const { t } = useTranslation();
  return (
    <section className="group pt-2.5">
      <div className="flex flex-col">
        <HubPanelNavRow
          icon={
            status ? (
              <HubStatusIcon state={status.state} />
            ) : (
              <BotIcon className="size-4" aria-hidden />
            )
          }
          label={t("workspace:coordinator")}
          ariaLabel={t("workspace:open", { value0: displayName })}
          title={displayName}
          onClick={onOpen}
          trailing={
            <>
              {status ? <span className="sr-only">{t(status.labelKey)}</span> : null}
              {model ? (
                <span className="flex min-w-0 items-center gap-1 text-hub-sm text-hub-ink-2">
                  <ProviderIcon provider={model.provider} className="size-4 shrink-0" />
                  <span className="truncate">{formatThreadModelSummaryLabel(model)}</span>
                  {model.fastMode ? (
                    <FastModeBadgeIcon notice={fastModeNotice} className="size-3 shrink-0" />
                  ) : null}
                </span>
              ) : null}
            </>
          }
        />
      </div>
      {focusSummary || focusUpdating || focusRows.length > 0 ? (
        <div className="flex flex-col gap-1 ps-[50px] pe-5 pb-1.5 text-hub text-pretty text-hub-ink-2">
          {focusSummary ? (
            <p>{focusSummary}</p>
          ) : focusUpdating ? (
            <p>{t("workspace:updating")}</p>
          ) : null}
          {focusRows.length > 0 ? (
            <ul className="list-disc ps-4">
              {focusRows.map((item) => (
                <li key={item.id}>
                  <ProjectFocusLink row={item} onOpenThread={onOpenThread} />
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

function HubBlockerRows({
  blockers,
  tasks,
  onOpenThread,
}: {
  readonly blockers: ProjectAgentOverview["blockers"];
  readonly tasks: readonly ProjectTask[];
  readonly onOpenThread: (threadId: ThreadId) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-0.5 pt-1.5">
      {blockers.map((blocker) => {
        const worker = tasks.find((task) => task.id === blocker.taskId)?.assignedThreadId;
        return (
          <HubQuietRow
            key={blocker.taskId}
            state="waiting"
            title={blocker.title}
            summary={blocker.reason}
          >
            {worker ? (
              <button
                type="button"
                className="hub-focus mt-1 cursor-pointer rounded-[2px] text-hub text-hub-link hover:underline"
                onClick={() => onOpenThread(worker)}
              >
                {t("workspace:hubReviewThread")}
              </button>
            ) : null}
          </HubQuietRow>
        );
      })}
    </div>
  );
}

const QUEUED_CLOSED_FLAG = "closed:queued";

function HubQueuedSection({
  projectId,
  items,
  onOpenThread,
}: {
  readonly projectId: ProjectId;
  readonly items: readonly HubWorkItem[];
  readonly onOpenThread: (threadId: ThreadId) => void;
}) {
  const { t } = useTranslation();
  const open = !useHubViewStateStore(selectHubViewState(projectId)).expandedBuckets.includes(
    QUEUED_CLOSED_FLAG,
  );
  const setFlag = useHubViewStateStore((state) => state.setBucketExpanded);
  return (
    <HubThreadsSection
      id="queued"
      label={t("workspace:hubWorkState_queued")}
      count={items.length}
      open={open}
      onToggle={() => setFlag(projectId, QUEUED_CLOSED_FLAG, open)}
    >
      <div className="flex flex-col gap-0.5 pt-1.5">
        {items.map((item) => {
          const threadId = item.workerThreadId;
          return (
            <HubQuietRow
              key={item.id}
              state="queued"
              title={item.title}
              summary={item.queueReason ?? item.progress?.summary}
              onOpen={threadId ? () => onOpenThread(threadId) : undefined}
            />
          );
        })}
      </div>
    </HubThreadsSection>
  );
}

function HubScheduledEntry({
  count,
  onOpen,
}: {
  readonly count: number;
  readonly onOpen: () => void;
}) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      data-testid="hub-panel-scheduled-row"
      onClick={onOpen}
      className="hub-focus ms-[11px] mt-4 flex h-7 w-fit shrink-0 cursor-pointer items-center gap-1 rounded-[8px] px-[9px] text-hub font-hub-label text-hub-ink-2"
    >
      <span>{t("workspace:hubScheduledTasks")}</span>
      {count > 0 ? (
        <>
          <span aria-hidden>·</span>
          <span className="tabular-nums">{count}</span>
        </>
      ) : null}
      <ChevronRightIcon className="-ms-0.5 size-3.5 rtl:-scale-x-100" aria-hidden />
    </button>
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
        "@container/hubpanel absolute inset-0 flex flex-col overflow-hidden bg-hub-bg",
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
    <div className="flex h-[37px] min-w-0 shrink-0 items-center gap-1 border-b border-hub-line px-2">
      <HubIconButton label={t("workspace:hubBackToThreads")} onClick={onBack}>
        <ChevronLeftIcon className="rtl:-scale-x-100" aria-hidden />
      </HubIconButton>
      <p className="min-w-0 truncate px-1.5 text-hub font-hub-label text-hub-ink-2" title={title}>
        {title}
      </p>
    </div>
  );
}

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
      className="hub-focus line-clamp-2 cursor-pointer rounded-[2px] text-start text-hub-ink underline-offset-[3px] hover:underline"
      onClick={() => onOpenThread(row.threadId!)}
    >
      {row.title}
    </button>
  ) : (
    <span className="text-hub-ink">{row.title}</span>
  );
  return (
    <p className="min-w-0">
      {title}
      {row.detail ? <> — {row.detail}</> : null}
    </p>
  );
}
