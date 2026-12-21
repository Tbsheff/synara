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
import { lazy, useEffect, useId, useMemo, useRef, useState } from "react";

import ChatMarkdown from "~/components/ChatMarkdown";
import { DisclosureChevron } from "~/components/ui/DisclosureChevron";
import { ProviderIcon } from "~/components/ProviderIcon";
import { DisclosureRegion } from "~/components/ui/DisclosureRegion";
import { IconButton } from "~/components/ui/icon-button";
import { Textarea } from "~/components/ui/textarea";
import { CHAT_SURFACE_HEADER_ROW_CLASS_NAME } from "../chatHeaderControls";
import { ENVIRONMENT_PANEL_RECAP_MARKDOWN_CLASS_NAME } from "~/components/chat/environment/environmentPanelStyles";
import { useDesktopTopBarWindowControlsGutterClassName } from "~/hooks/useDesktopTopBarGutter";
import { useThreadPullRequests } from "~/hooks/useThreadPullRequests";
import { resolveGroupCoordinatorDisplayName } from "~/lib/groupCoordinatorName";
import { useThreadFastModeNotice } from "~/hooks/useThreadFastModeNotice";
import {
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
import {
  GroupAutomationsSection,
  GroupPullRequestsSection,
  GroupThreadsSection,
} from "./GroupOverview";
import { HUB_HEADER_ICON_BUTTON_CLASS, HubRightPaneTabBar } from "./HubRightPaneTabBar";
import type { HubRightPaneTab, HubRightPaneTabRequest } from "./hubWorkerPane.logic";
import { GROUP_PANEL_SECTIONS, type GroupPanelSectionId } from "./groupPanelSections";
import { projectAgentOverviewConfigured } from "./projectAgentOverview.logic";
import {
  buildGroupThreadRows,
  collectGroupAutomations,
  collectGroupPullRequestRows,
  collectGroupThreadSummaries,
  groupThreadNeedsAttention,
  partitionGroupThreadRows,
  type GroupPullRequestRow,
  type GroupThreadRow as GroupThreadRowData,
} from "./groupOverview.logic";
import { countActiveHubThreadRows, countWaitingHubThreadRows } from "./hubThreads.logic";
import {
  projectDigestFocusRows,
  sanitizeProjectDigestSummary,
  type ProjectFocusRow,
} from "./projectPanel.logic";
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

const EMPTY_SIDEBAR_THREADS: readonly SidebarThreadSummary[] = [];
const EMPTY_GROUP_THREAD_ROWS: readonly GroupThreadRowData[] = [];
const EMPTY_GROUP_PULL_REQUEST_ROWS: readonly GroupPullRequestRow[] = [];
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
  onOpenLibrary?: (() => void) | undefined;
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
  onOpenLibrary,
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

  const persistedHubView = useHubViewStateStore(selectHubViewState(projectId));
  const setPersistedActiveTab = useHubViewStateStore((state) => state.setActiveTab);
  const setPersistedOpenFooterSection = useHubViewStateStore((state) => state.setOpenFooterSection);
  const [localTab, setLocalTab] = useState<HubRightPaneTab>(requestedTab?.tab ?? "activity");
  const tab = projectId !== null ? persistedHubView.activeTab : localTab;
  const [hasVisitedContextTab, setHasVisitedContextTab] = useState(() => tab === "context");
  if (tab === "context" && !hasVisitedContextTab) {
    setHasVisitedContextTab(true);
  }
  const setTab = (nextTab: HubRightPaneTab) => {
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
  const contextDocuments = PROJECT_CONTEXT_PREVIEW_DOCUMENTS.filter(
    (document) => document.logicalPath !== "notes.md",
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

  const [localOpenSection, setLocalOpenSection] = useState<GroupPanelSectionId | null>(null);
  const openSection = projectId !== null ? persistedHubView.openFooterSection : localOpenSection;
  const setOpenSection = (nextSection: GroupPanelSectionId | null) => {
    if (projectId !== null) {
      setPersistedOpenFooterSection(projectId, nextSection);
      return;
    }
    setLocalOpenSection(nextSection);
  };
  const sectionsRegionId = useId();

  const pullRequestsByThreadId = useThreadPullRequests({
    threads: open && configured ? groupThreads : EMPTY_SIDEBAR_THREADS,
    projectCwdById,
  });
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
  const threadSections = useMemo(() => partitionGroupThreadRows(threadRows), [threadRows]);
  const activeThreadCount = useMemo(() => countActiveHubThreadRows(threadRows), [threadRows]);
  const waitingThreadCount = useMemo(() => countWaitingHubThreadRows(threadRows), [threadRows]);
  const pullRequestRows = useMemo(
    () =>
      projectId === null
        ? EMPTY_GROUP_PULL_REQUEST_ROWS
        : collectGroupPullRequestRows({
            threads: groupThreads,
            pullRequests: pullRequestsByThreadId,
            projectNameById,
            groupProjectId: projectId,
            groupProjectName: projectName,
          }),
    [groupThreads, pullRequestsByThreadId, projectNameById, projectId, projectName],
  );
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
  const sectionCounts: Record<GroupPanelSectionId, number> = {
    "pull-requests": pullRequestRows.length,
    automations: scopedAutomations.length,
  };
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

  const libraryRow = onOpenLibrary ? (
    <EnvironmentRow
      icon={<FolderOpenIcon className={HUB_PANEL_ROW_ICON_CLASS_NAME} />}
      label={t("workspace:hubLibrary")}
      className={HUB_PANEL_NAV_ROW_CLASS_NAME}
      onClick={onOpenLibrary}
      trailing={
        <ChevronRightIcon
          className="size-3.5 shrink-0 text-[var(--color-text-foreground-tertiary)]"
          aria-hidden
        />
      }
    />
  ) : null;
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
              newThreadTestId="hub-panel-new-thread"
              onSelectThreads={() => setTab("activity")}
              onSelectContext={() => setTab("context")}
              onJumpToNextWaiting={
                waitingThreadCount > 0
                  ? (onJumpToNextWaiting ??
                    (() => {
                      const firstWaiting = threadRows.find((row) => row.state === "waiting");
                      if (firstWaiting) onOpenThread(firstWaiting.thread.id);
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
                <IconButton
                  type="button"
                  size="icon-xs"
                  variant="chrome"
                  className={HUB_HEADER_ICON_BUTTON_CLASS}
                  label={t("workspace:toast_settings")}
                  tooltip={t("workspace:toast_settings")}
                  onClick={() => setAgentDialogOpen(true)}
                >
                  <SettingsIcon className="size-3.5" aria-hidden />
                </IconButton>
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
      {hideHeader &&
      configured &&
      !hubPaused &&
      (agent.overview?.goal?.status === "active" || agent.overview?.goal?.status === "paused") ? (
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--app-surface-divider)] px-3.5 py-1.5 text-ui-xs text-muted-foreground">
          <span className="min-w-0 truncate">
            {agent.overview.goal.objective || t("workspace:hub")}
          </span>
          {agent.overview.goal.status === "active" ? (
            <Button
              size="xs"
              variant="ghost"
              className="h-6 shrink-0 gap-1 px-2 text-ui-xs"
              onClick={() => void agent.pauseGoal()}
            >
              <PauseOutlineIcon className="size-3" aria-hidden />
              <span>{t("chat:pauseGoal")}</span>
            </Button>
          ) : (
            <Button
              size="xs"
              variant="ghost"
              className="h-6 shrink-0 gap-1 px-2 text-ui-xs"
              onClick={() => void agent.resumeGoal()}
            >
              <PlayOutlineIcon className="size-3" aria-hidden />
              <span>{t("chat:resumeGoal")}</span>
            </Button>
          )}
        </div>
      ) : null}
      {hubPaused ? (
        <p
          role="status"
          className="px-4 pt-2.5 pb-1 text-ui-sm leading-normal text-pretty text-muted-foreground"
        >
          {t("workspace:hubPausedHint")}
        </p>
      ) : null}
      {agent.error ? (
        <div
          className="mx-3.5 mt-2 flex items-center justify-between gap-2 rounded-xl bg-destructive/8 px-3 py-2 text-ui-xs leading-snug text-destructive shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--destructive)_25%,transparent)]"
          role="alert"
        >
          <span className="min-w-0 truncate">{agent.error}</span>
          <Button
            size="xs"
            variant="ghost"
            className="h-6 shrink-0 px-2 text-ui-xs text-destructive transition-[background-color,scale] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none hover:bg-destructive/12 hover:text-destructive motion-safe:active:scale-[0.96]"
            onClick={() => void agent.load()}
          >
            {t("workspace:hubRetry")}
          </Button>
        </div>
      ) : null}

      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
        {configured && projectId && (tab === "context" || hasVisitedContextTab) ? (
          <div
            id={hideHeader ? undefined : contextPanelId}
            role={tab === "context" ? "tabpanel" : undefined}
            aria-labelledby={hideHeader ? undefined : contextTabId}
            aria-label={hideHeader ? t("workspace:hubContext") : undefined}
            aria-hidden={tab !== "context" || undefined}
            inert={tab !== "context"}
            className={cn(
              "absolute inset-0 overflow-y-auto overscroll-contain px-3.5 py-3 [scrollbar-gutter:stable]",
              paneSwitchLayerClassName(tab === "context", "forward"),
            )}
          >
            <section
              aria-label={t("workspace:hubContext")}
              className="mx-auto flex w-full max-w-[44rem] flex-col gap-4"
            >
              <div className="hub-card flex flex-col gap-0.5 rounded-xl p-1">
                {libraryRow}
                <EnvironmentRow
                  icon={<PageTextIcon className={HUB_PANEL_ROW_ICON_CLASS_NAME} />}
                  label={t("workspace:hubMemory")}
                  className={HUB_PANEL_NAV_ROW_CLASS_NAME}
                  onClick={() => {
                    setContextSettings("memory");
                    setAgentDialogOpen(true);
                  }}
                  trailing={
                    <ChevronRightIcon
                      className="size-3.5 shrink-0 text-[var(--color-text-foreground-tertiary)]"
                      aria-hidden
                    />
                  }
                />
                <EnvironmentRow
                  icon={<FolderOpenIcon className={HUB_PANEL_ROW_ICON_CLASS_NAME} />}
                  label={t("workspace:linkedRepositories")}
                  className={HUB_PANEL_NAV_ROW_CLASS_NAME}
                  onClick={() => {
                    setContextSettings("environment");
                    setAgentDialogOpen(true);
                  }}
                  trailing={
                    <>
                      <span className="text-ui-xs font-normal tabular-nums text-[var(--color-text-foreground-tertiary)]">
                        {agent.overview?.linkedProjectIds.length ?? 0}
                      </span>
                      <ChevronRightIcon
                        className="size-3.5 shrink-0 text-[var(--color-text-foreground-tertiary)]"
                        aria-hidden
                      />
                    </>
                  }
                />
                {hideHeader ? (
                  <EnvironmentRow
                    icon={<SettingsIcon className={HUB_PANEL_ROW_ICON_CLASS_NAME} />}
                    label={t("workspace:toast_settings")}
                    className={HUB_PANEL_NAV_ROW_CLASS_NAME}
                    onClick={() => setAgentDialogOpen(true)}
                    trailing={
                      <ChevronRightIcon
                        className="size-3.5 shrink-0 text-[var(--color-text-foreground-tertiary)]"
                        aria-hidden
                      />
                    }
                  />
                ) : null}
              </div>
              <div className="flex flex-col gap-3.5">
                {contextDocuments.map((document) => (
                  <ProjectContextFile
                    key={document.logicalPath}
                    label={document.label}
                    logicalPath={document.logicalPath}
                    editable={document.editable}
                    enabled={open && tab === "context"}
                    projectId={projectId}
                    agent={agent}
                  />
                ))}
              </div>
            </section>
          </div>
        ) : null}

        <div
          id={configured && !hideHeader ? threadsPanelId : undefined}
          role={configured && tab !== "context" ? "tabpanel" : undefined}
          aria-labelledby={configured && !hideHeader ? threadsTabId : undefined}
          aria-label={configured && hideHeader ? t("workspace:hubOverview") : undefined}
          aria-hidden={(configured && tab === "context") || undefined}
          inert={configured && tab === "context"}
          className={cn(
            "absolute inset-0 overflow-y-auto overscroll-contain px-3.5 py-3 [scrollbar-gutter:stable]",
            paneSwitchLayerClassName(!(configured && tab === "context"), "back", {
              slideOnMount: hasVisitedContextTab,
            }),
          )}
        >
          <div className="mx-auto flex min-h-full w-full max-w-[44rem] flex-col gap-5">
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
                        className="min-h-9 rounded-lg px-2 py-1.5 font-medium transition-[background-color,scale] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none motion-safe:active:scale-[0.985]"
                        onClick={openCoordinatorThread}
                        trailing={
                          <>
                            {coordinatorModelSummary ? (
                              <span className="max-w-28 truncate text-ui-xs text-muted-foreground">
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
                        <div className="mt-1 flex flex-col gap-1.5 border-t border-[var(--app-surface-divider)] px-2 pt-2 pb-1">
                          {focusSummary ? (
                            <p className="text-ui-sm leading-relaxed text-pretty text-muted-foreground">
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
                                  className="flex items-start gap-2 text-ui-sm leading-normal"
                                >
                                  <span
                                    className="mt-2 size-1 shrink-0 rounded-full bg-[var(--color-text-foreground-tertiary)]"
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
                      className="min-h-9 rounded-lg px-2 py-1.5 font-medium transition-[background-color,scale] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none motion-safe:active:scale-[0.985]"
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
                    {agent.overview?.blockers.map((blocker) => {
                      const worker = agent.tasks.find(
                        (task) => task.id === blocker.taskId,
                      )?.assignedThreadId;
                      return (
                        <div
                          key={blocker.taskId}
                          data-tone="warning"
                          className="hub-card flex flex-col items-start gap-1.5 rounded-xl p-3 [overflow-wrap:anywhere]"
                        >
                          <p className="flex items-start gap-2 text-ui font-medium leading-snug text-foreground">
                            <span
                              className="mt-[6px] size-2 shrink-0 rounded-full bg-status-waiting"
                              aria-hidden
                            />
                            <span>
                              <span className="text-status-waiting">{t("workspace:blocked")}</span>{" "}
                              {blocker.title}
                            </span>
                          </p>
                          <p className="text-ui-sm leading-relaxed text-pretty text-muted-foreground">
                            {blocker.reason}
                          </p>
                          {worker ? (
                            <Button
                              type="button"
                              size="xs"
                              variant="secondary"
                              className="mt-0.5 rounded-lg font-medium transition-[background-color,transform] duration-150 ease-out motion-safe:active:scale-[0.97]"
                              onClick={() => onOpenThread(worker)}
                            >
                              {t("workspace:hubReviewThread")}
                            </Button>
                          ) : null}
                        </div>
                      );
                    })}

                    {queuedWorkItems.length > 0 ? (
                      <section
                        aria-label={t("workspace:queuedWork")}
                        className="flex flex-col gap-2"
                      >
                        <p className="flex items-center gap-1.5 px-1 text-ui-xs font-medium tracking-[0.01em] text-muted-foreground">
                          <span>{t("workspace:queuedWork")}</span>
                          <span
                            aria-hidden
                            className="text-[var(--color-text-foreground-tertiary)]"
                          >
                            ·
                          </span>
                          <span className="font-normal tabular-nums text-[var(--color-text-foreground-tertiary)]">
                            {queuedWorkItems.length}
                          </span>
                        </p>
                        <HubWorkItemCards items={queuedWorkItems} onOpenThread={onOpenThread} />
                      </section>
                    ) : null}

                    {threadRows.length > 0 ||
                    (!queuedWorkItems.length && !agent.overview?.blockers.length) ? (
                      <GroupThreadsSection
                        projectId={projectId}
                        rows={threadRows}
                        sections={threadSections}
                        agent={agent}
                        activeThreadId={activeThreadId}
                        onOpenThread={onOpenThread}
                        onOpenFullThread={onOpenFullThread}
                        onOpenThreadSplit={onOpenThreadSplit}
                      />
                    ) : null}

                    <div className="mt-auto flex shrink-0 flex-col gap-1 border-t border-[var(--app-surface-divider)] pt-3">
                      {libraryRow}
                      {GROUP_PANEL_SECTIONS.map((section) => {
                        const isOpen = openSection === section.id;
                        const regionId = `${sectionsRegionId}-${section.id}`;
                        const count = sectionCounts[section.id];
                        return (
                          <div key={section.id} className="flex flex-col">
                            <EnvironmentRow
                              icon={
                                <section.icon
                                  className="size-3.5 shrink-0 text-[var(--color-text-foreground-tertiary)]"
                                  aria-hidden
                                />
                              }
                              label={section.label}
                              aria-expanded={isOpen}
                              aria-controls={regionId}
                              className="min-h-9 rounded-xl px-2.5 py-2 text-ui-sm font-normal text-muted-foreground transition-[background-color,color,scale] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none hover:text-foreground motion-safe:active:scale-[0.985]"
                              onClick={() => setOpenSection(isOpen ? null : section.id)}
                              trailing={
                                <>
                                  {count > 0 ? (
                                    <span className="text-ui-xs font-normal tabular-nums text-[var(--color-text-foreground-tertiary)]">
                                      {count}
                                    </span>
                                  ) : null}
                                  <DisclosureChevron
                                    open={isOpen}
                                    className="size-3 shrink-0 text-[var(--color-text-foreground-tertiary)]"
                                  />
                                </>
                              }
                            />
                            <DisclosureRegion open={isOpen} contentClassName="pb-1 pt-1">
                              <div id={regionId} role="region" aria-label={section.label}>
                                {section.id === "pull-requests" ? (
                                  <GroupPullRequestsSection
                                    rows={pullRequestRows}
                                    onOpenThread={onOpenThread}
                                    onOpenPullRequest={onOpenPullRequest}
                                  />
                                ) : null}
                                {section.id === "automations" ? (
                                  <GroupAutomationsSection
                                    definitions={scopedAutomations}
                                    automations={automations}
                                    onOpenAutomation={onOpenAutomation}
                                  />
                                ) : null}
                              </div>
                            </DisclosureRegion>
                          </div>
                        );
                      })}
                    </div>
                  </>
                ) : (
                  <p className="px-2.5 py-1 text-ui leading-normal text-pretty text-muted-foreground">
                    {t("workspace:threadsContextAndMemoryForTheHubLiveIn")}
                  </p>
                )}
              </>
            )}
          </div>
        </div>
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

const GROUP_PANEL_TILE_CLASS_NAME = "hub-card flex flex-col rounded-xl p-1.5";

const HUB_PANEL_ROW_ICON_CLASS_NAME = "size-4 shrink-0 text-muted-foreground";

const HUB_PANEL_NAV_ROW_CLASS_NAME =
  "min-h-9 rounded-lg px-2.5 py-2 font-medium transition-[background-color,color,scale] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none motion-safe:active:scale-[0.985]";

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
      className="text-left font-medium text-foreground underline decoration-foreground/25 underline-offset-2 hover:decoration-foreground/60"
      onClick={() => onOpenThread(row.threadId!)}
    >
      {row.title}
    </button>
  ) : (
    <span className="font-medium text-foreground">{row.title}</span>
  );
  return (
    <p className="min-w-0 text-ui-sm leading-normal text-pretty text-muted-foreground">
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
    if (!enabled || !projectId) return;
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
  }, [readDocument, enabled, logicalPath, projectId]);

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
