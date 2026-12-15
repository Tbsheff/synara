import type { ProjectId, ThreadId, TurnId } from "@synara/contracts";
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
import { useTranslation } from "~/i18n";
import { hubWorkerPaneScopeId, SINGLE_CHAT_PANE_SCOPE_ID } from "~/lib/chatPaneScope";
import { hasOpenDismissibleOverlay } from "~/lib/editableEventTarget";
import {
  CheckIcon,
  ChevronLeftIcon,
  ChevronsUpDownIcon,
  OpenFullSizeIcon,
  XIcon,
} from "~/lib/icons";
import {
  attachPanelPointerOverlaySession,
  canComposerHandlePanelWidth,
  createPanelResizeOverlay,
  removePanelResizeOverlay,
} from "~/lib/panelResize";
import { isTerminalFocused } from "~/lib/terminalFocus";
import { cn } from "~/lib/utils";
import { useStore } from "~/store";
import { createSidebarThreadSummariesSelector } from "~/storeSelectors";
import { retainThreadDetailSubscription } from "~/threadDetailSubscriptionRetention";

import {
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
import { GROUP_THREAD_SECTIONS, type GroupThreadSectionSpec } from "./groupOverview.logic";
import { HubRightPaneTabBar } from "./HubRightPaneTabBar";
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

  const switchGroups = useMemo(
    () =>
      resolveHubWorkerSwitchGroups({
        threads: sidebarThreads,
        groupProjectId: projectId,
        groupProjectName: projectName,
        coordinatorThreadId,
        memberThreadIds,
        needsYouThreadIds,
        projectNameById,
      }),
    [
      coordinatorThreadId,
      memberThreadIds,
      needsYouThreadIds,
      projectId,
      projectName,
      projectNameById,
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

  const activeSection = activeRow
    ? GROUP_THREAD_SECTIONS.find((section) => section.id === activeRow.state)
    : undefined;
  const workerTitle =
    activeWorkerSummary?.title.trim() ||
    activeWorkerShellTitle?.trim() ||
    t("workspace:searchPalette_untitledThread");
  const totalSwitchableThreads = switchGroups.reduce((sum, group) => sum + group.rows.length, 0);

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
          className="absolute inset-0 z-20 cursor-default bg-black/20 transition-opacity duration-200 ease-out starting:opacity-0 motion-reduce:transition-none dark:bg-black/35"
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
          "relative flex h-full min-h-0 min-w-0 flex-col text-foreground",
          CHAT_BACKGROUND_CLASS_NAME,
          fit === "side-by-side"
            ? "flex-none border-l border-[var(--app-surface-divider)]"
            : fit === "overlay"
              ? "absolute inset-y-0 right-0 z-30 w-[min(32rem,calc(100%-3rem))] border-l border-[var(--app-surface-divider)] shadow-xl transition-[transform,opacity] duration-200 ease-out starting:translate-x-4 starting:opacity-0 motion-reduce:transition-none motion-reduce:starting:translate-x-0"
              : "absolute inset-0 z-30 w-full",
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
            className="absolute inset-y-0 left-0 z-20 w-2 -translate-x-1/2 cursor-col-resize bg-transparent focus-visible:bg-ring/35 focus-visible:outline-hidden"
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
          activeSection={activeSection}
          activeProjectName={activeRow?.projectName ?? null}
          switchGroups={switchGroups}
          totalSwitchableThreads={totalSwitchableThreads}
          onSelectThread={onSelectThread}
          onOpenFullThread={onOpenFullThread}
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

function HubWorkerPaneHeader({
  projectName,
  coordinatorThreadId,
  workerThreadId,
  workerTitle,
  threadsTabId,
  contextTabId,
  threadsPanelId,
  activeSection,
  activeProjectName,
  switchGroups,
  totalSwitchableThreads,
  onSelectThread,
  onOpenFullThread,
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
  readonly activeSection: GroupThreadSectionSpec | undefined;
  readonly activeProjectName: string | null;
  readonly switchGroups: readonly HubWorkerSwitchGroup[];
  readonly totalSwitchableThreads: number;
  readonly onSelectThread: (threadId: ThreadId) => void;
  readonly onOpenFullThread: (threadId: ThreadId) => void;
  readonly onBackToThreads: () => void;
  readonly onOpenContext: () => void;
  readonly onClose: () => void;
}) {
  const { t } = useTranslation();
  const windowControlsGutterClassName = useDesktopTopBarWindowControlsGutterClassName();
  const statusLabel = activeSection?.label ?? null;
  const backToThreadsLabel = t("chat:backTo", { value0: t("workspace:threads") });

  const statusDot = (
    <>
      <span
        className={cn(
          "block size-1.5 shrink-0 rounded-full",
          activeSection?.dotClass ?? "bg-muted-foreground",
          activeSection?.pulse && "motion-safe:animate-pulse",
        )}
        title={statusLabel ?? undefined}
        aria-hidden
      />
      {statusLabel ? <span className="sr-only">{statusLabel}</span> : null}
    </>
  );

  return (
    <div className="flex shrink-0 flex-col">
      <header
        className={cn(
          CHAT_SURFACE_HEADER_ROW_CLASS_NAME,
          "gap-1.5 px-2.5",
          windowControlsGutterClassName,
        )}
      >
        <HubRightPaneTabBar
          ariaLabel={projectName}
          activeTab="activity"
          threadCount={totalSwitchableThreads}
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
            className={DOCK_HEADER_ICON_BUTTON_CLASS}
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
            className={DOCK_HEADER_ICON_BUTTON_CLASS}
            onClick={onClose}
          >
            <XIcon className="size-3.5" aria-hidden />
          </IconButton>
        </div>
      </header>

      <div className="flex min-h-9 shrink-0 items-center gap-1 border-b border-[var(--app-surface-divider)] px-2.5 py-1">
        <IconButton
          type="button"
          size="icon-xs"
          variant="chrome"
          label={backToThreadsLabel}
          tooltip={backToThreadsLabel}
          className={DOCK_HEADER_ICON_BUTTON_CLASS}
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
                className="inline-flex min-h-7 min-w-0 max-w-full cursor-pointer items-center gap-1.5 rounded-lg squircle ps-2 pe-1.5 py-0.5 text-left transition-colors duration-150 ease-out motion-reduce:transition-none hover:bg-[var(--color-background-button-secondary-hover)] focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
              >
                {statusDot}
                <span className="min-w-0 truncate text-ui font-medium text-foreground">
                  {workerTitle}
                </span>
                <ChevronsUpDownIcon className="size-3 shrink-0 text-muted-foreground" aria-hidden />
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
            <div className="flex min-w-0 items-center gap-2 px-1" title={workerTitle}>
              {statusDot}
              <span className="min-w-0 truncate text-ui font-medium text-foreground">
                {workerTitle}
              </span>
              {activeProjectName ? (
                <span className="hidden max-w-28 shrink-0 truncate rounded bg-muted px-1.5 py-0.5 text-ui-xs text-muted-foreground sm:inline-block">
                  {activeProjectName}
                </span>
              ) : null}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
