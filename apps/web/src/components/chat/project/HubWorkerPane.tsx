import type { ProjectId, ThreadId, TurnId } from "@synara/contracts";
import { useNavigate } from "@tanstack/react-router";
import { Schema } from "effect";
import {
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { getLocalStorageItem, setLocalStorageItem } from "~/hooks/useLocalStorage";
import { useTranslation } from "~/i18n";
import { hubWorkerPaneScopeId, SINGLE_CHAT_PANE_SCOPE_ID } from "~/lib/chatPaneScope";
import { hasOpenDismissibleOverlay } from "~/lib/editableEventTarget";
import {
  BookOpenIcon,
  CheckIcon,
  ChevronLeftIcon,
  ChevronsUpDownIcon,
  OpenFullSizeIcon,
  PlusIcon,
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

  const widthStorageKey = `${HUB_WORKER_WIDTH_STORAGE_KEY_PREFIX}:${projectId}`;
  const [widthState, setWidthState] = useState<{ key: string; value: number }>(() => ({
    key: widthStorageKey,
    value: getLocalStorageItem(widthStorageKey, Schema.Finite) ?? HUB_WORKER_PANE_DEFAULT_WIDTH_PX,
  }));
  const paneWidth =
    widthState.key === widthStorageKey
      ? widthState.value
      : (getLocalStorageItem(widthStorageKey, Schema.Finite) ?? HUB_WORKER_PANE_DEFAULT_WIDTH_PX);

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

    const onPointerMove = (moveEvent: PointerEvent) => {
      const delta = startX - moveEvent.clientX;
      const nextWidth = clampHubWorkerPaneWidth({
        requestedWidthPx: startWidth + delta,
        containerWidthPx: containerWidth,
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
      if (!orchestratorFits) {
        return;
      }
      setWidthState({ key: widthStorageKey, value: nextWidth });
      setLocalStorageItem(widthStorageKey, nextWidth, Schema.Finite);
    };

    const finish = () => {
      detachPointerSession();
      removePanelResizeOverlay(resizeOverlay);
      document.body.style.removeProperty("cursor");
      document.body.style.removeProperty("user-select");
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
          className="absolute inset-0 z-20 cursor-default bg-black/20 dark:bg-black/35"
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
              ? "absolute inset-y-0 right-0 z-30 w-[min(32rem,calc(100%-3rem))] border-l border-[var(--app-surface-divider)] shadow-xl"
              : "absolute inset-0 z-30 w-full",
        )}
        style={paneStyle}
        onMouseDown={onFocus}
        onFocusCapture={onFocus}
      >
        {fit === "side-by-side" ? (
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize thread pane"
            className="absolute inset-y-0 left-0 z-20 w-2 -translate-x-1/2 cursor-col-resize bg-transparent"
            onPointerDown={startResize}
          />
        ) : null}

        <HubWorkerPaneHeader
          workerThreadId={workerThreadId}
          workerTitle={workerTitle}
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

        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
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
  workerThreadId,
  workerTitle,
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
  readonly workerThreadId: ThreadId;
  readonly workerTitle: string;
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

  const statusDot = (
    <span
      className={cn(
        "block size-1.5 shrink-0 rounded-full",
        activeSection?.dotClass ?? "bg-muted-foreground/50",
        activeSection?.pulse && "animate-pulse",
      )}
      aria-hidden
    />
  );

  return (
    <div className="flex shrink-0 flex-col">
      <header className={cn(CHAT_SURFACE_HEADER_ROW_CLASS_NAME, "gap-1.5 px-2.5")}>
        <div className="flex min-w-0 items-center gap-1">
          <button
            type="button"
            data-testid="hub-worker-tab-threads"
            onClick={onBackToThreads}
            className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md bg-[var(--sidebar-selected)] px-2.5 text-ui font-medium text-foreground transition-colors hover:bg-[var(--color-background-button-secondary-hover)] focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
          >
            <span>Threads</span>
            {totalSwitchableThreads > 0 ? (
              <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-info/90 px-1 text-[10px] font-semibold tabular-nums text-white">
                {totalSwitchableThreads}
              </span>
            ) : null}
          </button>
          <button
            type="button"
            data-testid="hub-worker-tab-context"
            onClick={onOpenContext}
            className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md px-2 text-ui text-muted-foreground transition-colors hover:bg-[var(--color-background-button-secondary-hover)] hover:text-foreground focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
          >
            <BookOpenIcon className="size-3.5 shrink-0" />
            <span>{t("workspace:hubContext")}</span>
          </button>
          <IconButton
            type="button"
            size="icon-xs"
            variant="chrome"
            label="New thread"
            tooltip="New thread"
            className={DOCK_HEADER_ICON_BUTTON_CLASS}
            onClick={onClose}
          >
            <PlusIcon className="size-3.5" />
          </IconButton>
        </div>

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
            <OpenFullSizeIcon className="size-3.5" />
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
            <XIcon className="size-3.5" />
          </IconButton>
        </div>
      </header>

      <div className="flex h-9 shrink-0 items-center gap-1 border-b border-[var(--app-surface-divider)] px-2">
        <IconButton
          type="button"
          size="icon-xs"
          variant="chrome"
          label="Back to threads"
          tooltip="Back to threads"
          className={DOCK_HEADER_ICON_BUTTON_CLASS}
          onClick={onBackToThreads}
        >
          <ChevronLeftIcon className="size-3.5" />
        </IconButton>
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          {totalSwitchableThreads > 1 ? (
            <Menu>
              <MenuTrigger
                aria-label={t("workspace:hubSwitchThread")}
                className="inline-flex min-w-0 max-w-full cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 text-left transition-colors hover:bg-[var(--color-background-button-secondary-hover)] focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
              >
                {statusDot}
                <span className="min-w-0 truncate text-ui font-medium tracking-[-0.01em] text-foreground">
                  {workerTitle}
                </span>
                {activeProjectName ? (
                  <span className="hidden max-w-28 shrink-0 truncate rounded bg-muted px-1.5 py-0.5 text-ui-xs text-muted-foreground sm:inline-block">
                    {activeProjectName}
                  </span>
                ) : null}
                <ChevronsUpDownIcon className="size-3.5 shrink-0 text-muted-foreground" />
              </MenuTrigger>
              <ComposerPickerMenuPopup
                align="start"
                side="bottom"
                className="max-h-80 w-72 overflow-y-auto"
              >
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
                                group.section.pulse && "animate-pulse",
                              )}
                              aria-hidden
                            />
                            <span className="min-w-0 flex-1 truncate text-ui">{rowTitle}</span>
                            {row.projectName ? (
                              <span className="max-w-20 shrink-0 truncate text-ui-xs text-muted-foreground">
                                {row.projectName}
                              </span>
                            ) : null}
                            {selected ? (
                              <CheckIcon className="size-3.5 shrink-0 text-foreground" />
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
            <div className="flex min-w-0 items-center gap-2 px-1">
              {statusDot}
              <span className="min-w-0 truncate text-ui font-medium tracking-[-0.01em] text-foreground">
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
