import type {
  OrchestrationThreadPullRequest,
  ProjectId,
  ThreadId,
  TurnId,
} from "@synara/contracts";
import { useNavigate } from "@tanstack/react-router";
import { Schema } from "effect";
import {
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";

import { requestComposerFocus } from "~/composerFocusRequestStore";
import { useDesktopTopBarWindowControlsGutterClassName } from "~/hooks/useDesktopTopBarGutter";
import { getLocalStorageItem, setLocalStorageItem } from "~/hooks/useLocalStorage";
import {
  resolveThreadPullRequestFallback,
  type ThreadPullRequest,
} from "~/hooks/useThreadPullRequests";
import { useTranslation } from "~/i18n";
import { hubWorkerPaneScopeId, SINGLE_CHAT_PANE_SCOPE_ID } from "~/lib/chatPaneScope";
import { hasOpenDismissibleOverlay } from "~/lib/editableEventTarget";
import {
  ArrowUpRightIcon,
  CheckIcon,
  ChevronLeftIcon,
  ChevronsUpDownIcon,
  GitBranchIcon,
  OpenFullSizeIcon,
  RotateCcwIcon,
  XIcon,
} from "~/lib/icons";
import {
  attachPanelPointerOverlaySession,
  canComposerHandlePanelWidth,
  createPanelResizeOverlay,
  removePanelResizeOverlay,
} from "~/lib/panelResize";
import { isTerminalFocused } from "~/lib/terminalFocus";
import { unarchiveThreadFromClient } from "~/lib/threadArchive";
import { cn } from "~/lib/utils";
import { readNativeApi } from "~/nativeApi";
import { useStore } from "~/store";
import { createSidebarThreadSummariesSelector } from "~/storeSelectors";
import { retainThreadDetailSubscription } from "~/threadDetailSubscriptionRetention";

import { PrStateCountChip } from "../../pullRequest/PrStateChip";
import {
  PR_STATE_LABEL_KEYS,
  PR_STATE_PRESENTATION_ICONS,
  resolvePrStatePresentation,
} from "../../pullRequest/pullRequestStatePresentation";
import { resolveActivityRowPullRequests } from "../../SidebarActivityView.logic";
import {
  CHAT_SURFACE_HEADER_DIVIDER_CLASS_NAME,
  CHAT_SURFACE_HEADER_ROW_CLASS_NAME,
  DOCK_HEADER_ICON_BUTTON_CLASS,
} from "../chatHeaderControls";
import {
  DeferredChatView,
  EMBEDDED_CHAT_PANEL_STATE,
  noopChatSurfaceAction,
} from "../ChatThreadSurfacePrimitives";
import { CHAT_BACKGROUND_CLASS_NAME } from "../composerPickerStyles";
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
import { toastManager } from "../../ui/toast";
import { resolveGroupThreadState, type GroupThreadSectionId } from "./groupOverview.logic";
import { HubRightPaneTabBar } from "./HubRightPaneTabBar";
import { resolveHubThreadStatusBadge, type HubThreadStatusBadgeSpec } from "./hubThreads.logic";
import {
  clampHubWorkerPaneWidth,
  HUB_WORKER_ORCHESTRATOR_MIN_WIDTH_PX,
  HUB_WORKER_PANE_DEFAULT_WIDTH_PX,
  HUB_WORKER_PANE_MIN_WIDTH_PX,
  resolveHubWorkerLinkedThreadAction,
  resolveHubWorkerSwitchGroups,
  shouldCloseHubWorkerOnEscape,
  type HubWorkerFit,
  type HubWorkerSwitchGroup,
} from "./hubWorkerPane.logic";

const HUB_WORKER_WIDTH_STORAGE_KEY_PREFIX = "hub_worker_pane_width";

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
  readonly isFocused: boolean;
  readonly onFocus: () => void;
  readonly onSelectThread: (threadId: ThreadId) => void;
  readonly onOpenFullThread: (threadId: ThreadId) => void;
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
  pullRequestsByThreadId,
  fit,
  isFocused,
  onFocus,
  onSelectThread,
  onOpenFullThread,
  onBackToThreads,
  onOpenContext,
  onClose,
}: HubWorkerPaneProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const paneRef = useRef<HTMLElement>(null);

  useEffect(() => retainThreadDetailSubscription(workerThreadId), [workerThreadId]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        !shouldCloseHubWorkerOnEscape({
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
        })
      ) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", onKeyDown, { capture: true });
    return () => window.removeEventListener("keydown", onKeyDown, { capture: true });
  }, [onClose]);

  const selectSidebarThreads = useMemo(() => createSidebarThreadSummariesSelector(), []);
  const sidebarThreads = useStore(selectSidebarThreads);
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

  const activeRow = useMemo(() => {
    for (const group of switchGroups) {
      const found = group.rows.find((row) => row.thread.id === workerThreadId);
      if (found) return found;
    }
    return null;
  }, [switchGroups, workerThreadId]);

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
  const activeStatusBadge = resolveHubThreadStatusBadge(activeState);
  const linkedPullRequests = useMemo<readonly OrchestrationThreadPullRequest[]>(
    () =>
      resolveActivityRowPullRequests(activeWorkerPullRequest, activeWorkerSummary?.pullRequests),
    [activeWorkerPullRequest, activeWorkerSummary?.pullRequests],
  );
  const waitingThreadCount = useMemo(
    () => switchGroups.find((group) => group.section.id === "waiting")?.rows.length ?? 0,
    [switchGroups],
  );
  const workerTitle =
    activeWorkerSummary?.title.trim() ||
    activeWorkerShellTitle?.trim() ||
    t("workspace:searchPalette_untitledThread");
  const totalSwitchableThreads = switchGroups.reduce((sum, group) => sum + group.rows.length, 0);

  const handleReopenWorker = () => {
    const api = readNativeApi();
    if (!api) return;
    void unarchiveThreadFromClient(api.orchestration, workerThreadId).catch((cause: unknown) => {
      toastManager.add({
        type: "error",
        title: t("workspace:couldNotReopenTheThread"),
        description: cause instanceof Error ? cause.message : undefined,
      });
    });
  };

  const tabIdPrefix = useId();
  const threadsTabId = `${tabIdPrefix}-threads-tab`;
  const contextTabId = `${tabIdPrefix}-context-tab`;
  const threadsPanelId = `${tabIdPrefix}-threads-panel`;
  const widthStorageKey = `${HUB_WORKER_WIDTH_STORAGE_KEY_PREFIX}:${projectId}`;
  const [widthState, setWidthState] = useState<{ key: string; value: number }>(() => ({
    key: widthStorageKey,
    value: getLocalStorageItem(widthStorageKey, Schema.Finite) ?? HUB_WORKER_PANE_DEFAULT_WIDTH_PX,
  }));
  const paneWidth =
    widthState.key === widthStorageKey
      ? widthState.value
      : (getLocalStorageItem(widthStorageKey, Schema.Finite) ?? HUB_WORKER_PANE_DEFAULT_WIDTH_PX);

  const applyResizedWidth = (requestedWidthPx: number) => {
    const pane = paneRef.current;
    const parent = pane?.parentElement;
    if (!pane || !parent || fit !== "side-by-side") return false;
    const nextWidth = clampHubWorkerPaneWidth({
      requestedWidthPx,
      containerWidthPx: parent.clientWidth,
    });
    const orchestratorFits = canComposerHandlePanelWidth({
      nextWidth,
      paneScopeId: SINGLE_CHAT_PANE_SCOPE_ID,
      applyWidth: (width) => {
        pane.style.width = `${width}px`;
      },
      resetWidth: () => {
        pane.style.width = `${paneWidth}px`;
      },
    });
    if (!orchestratorFits) return false;
    setWidthState({ key: widthStorageKey, value: nextWidth });
    setLocalStorageItem(widthStorageKey, nextWidth, Schema.Finite);
    return true;
  };

  const handleResizeKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const step = event.shiftKey ? 48 : 24;
    const delta = event.key === "ArrowLeft" ? step : -step;
    applyResizedWidth(paneWidth + delta);
  };

  const startResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    const pane = paneRef.current;
    const parent = pane?.parentElement;
    if (!pane || !parent || fit !== "side-by-side") return;

    event.preventDefault();
    event.stopPropagation();
    const startX = event.clientX;
    const startWidth = pane.getBoundingClientRect().width;
    const containerWidth = parent.clientWidth;
    const resizeOverlay = createPanelResizeOverlay();
    let detachPointerSession: () => void = noopChatSurfaceAction;
    let lastAcceptedWidth = startWidth;
    let pendingWidth: number | null = null;
    let rafId: number | null = null;

    const flushWidth = () => {
      rafId = null;
      if (pendingWidth === null) return;
      const nextWidth = pendingWidth;
      pendingWidth = null;
      const orchestratorFits = canComposerHandlePanelWidth({
        nextWidth,
        paneScopeId: SINGLE_CHAT_PANE_SCOPE_ID,
        applyWidth: (width) => {
          pane.style.width = `${width}px`;
        },
        resetWidth: () => {
          pane.style.width = `${lastAcceptedWidth}px`;
        },
      });
      if (!orchestratorFits) return;
      lastAcceptedWidth = nextWidth;
    };

    const onPointerMove = (moveEvent: PointerEvent) => {
      const delta = startX - moveEvent.clientX;
      pendingWidth = clampHubWorkerPaneWidth({
        requestedWidthPx: startWidth + delta,
        containerWidthPx: containerWidth,
      });
      if (rafId === null) {
        rafId = window.requestAnimationFrame(flushWidth);
      }
    };

    const finish = () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      flushWidth();
      detachPointerSession();
      removePanelResizeOverlay(resizeOverlay);
      document.body.style.removeProperty("cursor");
      document.body.style.removeProperty("user-select");
      setWidthState({ key: widthStorageKey, value: lastAcceptedWidth });
      setLocalStorageItem(widthStorageKey, lastAcceptedWidth, Schema.Finite);
    };

    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    detachPointerSession = attachPanelPointerOverlaySession(resizeOverlay, {
      onMove: onPointerMove,
      onRelease: finish,
      onAbort: finish,
    });
  };

  const openWorkerTurnDiff = (turnId: TurnId, filePath?: string) => {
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

  const openWorkerBrowserUrl = () => {
    void navigate({
      to: "/$threadId",
      params: { threadId: workerThreadId },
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
      coordinatorThreadId,
      hubProjectId: projectId,
      memberThreadIds,
      targetThread: targetShell,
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

  const paneStyle: CSSProperties | undefined =
    fit === "side-by-side"
      ? {
          width: `${paneWidth}px`,
          minWidth: HUB_WORKER_PANE_MIN_WIDTH_PX,
          maxWidth: `calc(100% - ${HUB_WORKER_ORCHESTRATOR_MIN_WIDTH_PX}px)`,
        }
      : undefined;

  return (
    <>
      {fit === "overlay" ? (
        <button
          type="button"
          className="absolute inset-0 z-20 cursor-default bg-black/25 backdrop-blur-[1px] transition-opacity duration-200 ease-out starting:opacity-0 motion-reduce:transition-none dark:bg-black/45"
          aria-label={t("workspace:hubCloseThreadPane")}
          tabIndex={-1}
          onClick={onClose}
        />
      ) : null}
      <aside
        ref={paneRef}
        aria-label={workerTitle}
        data-hub-worker-pane=""
        data-hub-worker-fit={fit}
        data-split-pane-focused={isFocused ? "true" : undefined}
        className={cn(
          "isolate flex h-full min-h-0 min-w-0 flex-col overflow-hidden text-foreground",
          fit === "side-by-side"
            ? cn(
                "relative flex-none border-l border-[var(--app-surface-divider)]",
                CHAT_BACKGROUND_CLASS_NAME,
              )
            : fit === "overlay"
              ? "absolute inset-y-0 right-0 z-30 w-[min(32rem,calc(100%-3rem))] border-l border-[var(--app-surface-divider)] bg-[var(--app-content-surface,var(--color-background-surface))] shadow-[-12px_0_32px_oklch(0_0_0/0.16)] transition-[transform,opacity] duration-200 ease-out starting:translate-x-4 starting:opacity-0 motion-reduce:transition-none motion-reduce:starting:translate-x-0 dark:shadow-[-16px_0_40px_rgba(0,0,0,0.45)]"
              : "absolute inset-0 z-30 w-full bg-[var(--app-content-surface,var(--color-background-surface))]",
        )}
        style={paneStyle}
        onMouseDown={onFocus}
        onFocusCapture={onFocus}
      >
        {fit === "side-by-side" ? (
          <div
            role="separator"
            tabIndex={0}
            aria-orientation="vertical"
            aria-label="Resize thread pane"
            aria-valuemin={HUB_WORKER_PANE_MIN_WIDTH_PX}
            aria-valuenow={Math.round(paneWidth)}
            className="group/resize absolute inset-y-0 left-0 z-20 w-2 -translate-x-1/2 cursor-col-resize bg-transparent after:pointer-events-none after:absolute after:inset-y-0 after:left-1/2 after:w-0.5 after:-translate-x-1/2 after:bg-transparent after:transition-[background-color] after:duration-150 hover:after:bg-foreground/20 focus-visible:outline-hidden focus-visible:after:bg-ring/50"
            onPointerDown={startResize}
            onKeyDown={handleResizeKeyDown}
          />
        ) : null}

        <HubWorkerPaneHeader
          projectName={projectName}
          coordinatorThreadId={coordinatorThreadId}
          workerThreadId={workerThreadId}
          workerTitle={workerTitle}
          threadsTabId={threadsTabId}
          contextTabId={contextTabId}
          threadsPanelId={threadsPanelId}
          statusBadge={activeStatusBadge}
          waitingThreadCount={waitingThreadCount}
          activeBranch={activeWorkerSummary?.branch ?? null}
          activeProjectName={activeRow?.projectName ?? null}
          switchGroups={switchGroups}
          totalSwitchableThreads={totalSwitchableThreads}
          onSelectThread={onSelectThread}
          onOpenFullThread={onOpenFullThread}
          onReopen={activeState === "resolved" ? handleReopenWorker : undefined}
          onBackToThreads={onBackToThreads ?? onClose}
          onOpenContext={onOpenContext ?? onClose}
          onClose={onClose}
        />

        <div
          id={threadsPanelId}
          role="tabpanel"
          aria-labelledby={threadsTabId}
          className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
        >
          <DeferredChatView
            key={workerThreadId}
            threadId={workerThreadId}
            hideHeader
            paneScopeId={hubWorkerPaneScopeId(workerThreadId)}
            deferMount={false}
            surfaceMode="split"
            isFocusedPane={isFocused}
            composerPlaceholder={
              activeState === "resolved"
                ? t("workspace:hubReplyToReopenThread")
                : t("workspace:hubReplyInThread")
            }
            composerHeaderSlot={
              linkedPullRequests.length > 0 ? (
                <HubWorkerPullRequestFooter pullRequests={linkedPullRequests} />
              ) : null
            }
            panelState={EMBEDDED_CHAT_PANEL_STATE}
            onToggleDiff={noopChatSurfaceAction}
            onToggleBrowser={noopChatSurfaceAction}
            onOpenBrowserUrl={openWorkerBrowserUrl}
            onOpenTurnDiff={openWorkerTurnDiff}
            onOpenLinkedThread={handleWorkerLinkedThread}
          />
        </div>
      </aside>
    </>
  );
}

function HubWorkerPullRequestFooter({
  pullRequests,
}: {
  readonly pullRequests: readonly OrchestrationThreadPullRequest[];
}) {
  const { t } = useTranslation();
  const primary = pullRequests[0];
  if (!primary) return null;

  const openPullRequest = (url: string) => {
    void readNativeApi()?.shell.openExternal(url);
  };

  if (pullRequests.length > 1) {
    const nonEmptyPullRequests: readonly [
      OrchestrationThreadPullRequest,
      ...OrchestrationThreadPullRequest[],
    ] = [primary, ...pullRequests.slice(1)];
    return (
      <div
        data-testid="hub-worker-pr-footer"
        className="pointer-events-auto flex h-8 w-full min-w-0 items-center gap-2 rounded-xl bg-foreground/[0.03] px-2.5 text-ui-xs shadow-[0_0_0_1px_oklch(0_0_0/0.06)] dark:bg-foreground/[0.04] dark:shadow-[0_0_0_1px_oklch(1_0_0/0.07)]"
      >
        <PrStateCountChip
          pullRequests={nonEmptyPullRequests}
          onOpen={(_event, pr) => openPullRequest(pr.url)}
        />
        <span className="shrink-0 text-muted-foreground/45" aria-hidden>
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
      onClick={() => openPullRequest(primary.url)}
      className="pointer-events-auto flex h-8 w-full min-w-0 cursor-pointer items-center gap-2 rounded-xl bg-foreground/[0.03] px-2.5 text-left text-ui-xs shadow-[0_0_0_1px_oklch(0_0_0/0.06)] transition-[background-color,box-shadow,transform] duration-150 ease-out hover:bg-foreground/[0.06] hover:shadow-[0_0_0_1px_oklch(0_0_0/0.1)] motion-safe:active:scale-[0.985] focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring dark:bg-foreground/[0.04] dark:shadow-[0_0_0_1px_oklch(1_0_0/0.07)] dark:hover:bg-foreground/[0.07] dark:hover:shadow-[0_0_0_1px_oklch(1_0_0/0.12)]"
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
      <span className="min-w-0 flex-1 truncate text-foreground/85">{primary.title}</span>
      <span className="inline-flex shrink-0 items-center gap-1 text-muted-foreground/75">
        <span>{formattedStateLabel}</span>
        <ArrowUpRightIcon className="size-3 shrink-0" aria-hidden />
      </span>
    </button>
  );
}

function HubWorkerPaneHeader({
  projectName,
  coordinatorThreadId,
  workerThreadId,
  workerTitle,
  threadsTabId,
  contextTabId,
  threadsPanelId,
  statusBadge,
  waitingThreadCount,
  activeBranch,
  activeProjectName,
  switchGroups,
  totalSwitchableThreads,
  onSelectThread,
  onOpenFullThread,
  onReopen,
  onBackToThreads,
  onOpenContext,
  onClose,
}: {
  readonly projectName: string;
  readonly coordinatorThreadId: ThreadId;
  readonly workerThreadId: ThreadId;
  readonly workerTitle: string;
  readonly threadsTabId: string;
  readonly contextTabId: string;
  readonly threadsPanelId: string;
  readonly statusBadge: HubThreadStatusBadgeSpec;
  readonly waitingThreadCount: number;
  readonly activeBranch: string | null;
  readonly activeProjectName: string | null;
  readonly switchGroups: readonly HubWorkerSwitchGroup[];
  readonly totalSwitchableThreads: number;
  readonly onSelectThread: (threadId: ThreadId) => void;
  readonly onOpenFullThread: (threadId: ThreadId) => void;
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

  const statusDot = (
    <span
      className={cn(
        "block size-1.5 shrink-0 rounded-full",
        statusBadge.dotClass,
        statusBadge.pulse && "motion-safe:animate-pulse",
      )}
      aria-hidden
    />
  );

  return (
    <div className="flex shrink-0 flex-col">
      <header
        className={cn(
          CHAT_SURFACE_HEADER_ROW_CLASS_NAME,
          "gap-1 px-2",
          windowControlsGutterClassName,
        )}
      >
        <HubRightPaneTabBar
          ariaLabel={projectName}
          activeTab="activity"
          threadCount={totalSwitchableThreads}
          waitingCount={waitingThreadCount}
          threadsTabId={threadsTabId}
          contextTabId={contextTabId}
          threadsPanelId={threadsPanelId}
          threadsTestId="hub-worker-tab-threads"
          contextTestId="hub-worker-tab-context"
          newThreadTestId="hub-worker-new-thread"
          onSelectThreads={onBackToThreads}
          onSelectContext={onOpenContext}
          onNewThread={() => {
            onClose();
            requestComposerFocus(coordinatorThreadId);
          }}
        />

        <div className="ml-auto flex shrink-0 items-center gap-0.5">
          <IconButton
            type="button"
            size="icon-xs"
            variant="chrome"
            label={t("workspace:hubOpenFull")}
            tooltip={t("workspace:hubOpenFull")}
            className={headerButtonClassName}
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
            className={headerButtonClassName}
            onClick={onClose}
          >
            <XIcon className="size-3.5" aria-hidden />
          </IconButton>
        </div>
      </header>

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
                  className="size-3 shrink-0 text-muted-foreground/80"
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
                            onClick={() => onSelectThread(row.thread.id)}
                            className="flex items-center gap-2"
                          >
                            <span
                              className={cn(
                                "block size-1.5 shrink-0 rounded-full",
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
          {onReopen ? (
            <IconButton
              type="button"
              size="icon-xs"
              variant="chrome"
              label={t("git:reopen")}
              tooltip={t("git:reopen")}
              data-testid="hub-worker-reopen"
              className={headerButtonClassName}
              onClick={onReopen}
            >
              <RotateCcwIcon className="size-3.5" aria-hidden />
            </IconButton>
          ) : null}
        </div>
      </div>
    </div>
  );
}
