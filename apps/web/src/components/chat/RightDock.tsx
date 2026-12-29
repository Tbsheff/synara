import { readExecutionContext } from "~/lib/hosts/executionContext";
import { REMOTE_NATIVE_UNAVAILABLE } from "@synara/shared/remoteCapabilities";

import {
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Schema } from "effect";

import { cn } from "~/lib/utils";
import { createResizeDragDeferral } from "~/lib/panelResize";
import { getLocalStorageItem, setLocalStorageItem } from "~/hooks/useLocalStorage";
import { useIsMobile } from "~/hooks/useMediaQuery";
import {
  type DockPaneRuntimeMode,
  EMPTY_PANE_ID_SET,
  reconcileKeepMountedPaneIds,
} from "~/lib/dockPaneActivation";
import {
  ChildThreadsIcon,
  ClockIcon,
  LayoutRightIcon,
  PanelCollapseIcon,
  PanelExpandIcon,
  PlusIcon,
  PlusSignIcon,
} from "~/lib/icons";
import type {
  RightDockPane,
  RightDockPaneKind,
  RightDockThreadState,
} from "~/rightDockStore.logic";
import { resolveActivePane } from "~/rightDockStore.logic";
import { HubMenuPopup } from "../hub/HubMenuPopup";
import { HubExpandButton, HubSidePanelToggle } from "../hub/HubPanelControls";
import { Button } from "../ui/button";
import { IconButton } from "../ui/icon-button";
import { Menu, MenuItem, MenuSeparator, MenuTrigger } from "../ui/menu";
import {
  probeSidebarWidth,
  Sidebar,
  SIDEBAR_OFFCANVAS_MOTION_CLASS,
  SIDEBAR_OFFCANVAS_MOTION_SUPPRESSED_CLASS,
  SidebarProvider,
  SidebarRail,
} from "../ui/sidebar";
import { PANE_SURFACE_CLASS_NAME } from "~/surfaceStyles";
import { CHAT_BACKGROUND_CLASS_NAME } from "./composerPickerStyles";
import { ComposerPickerMenuPopup } from "./ComposerPickerMenuPopup";
import {
  CHAT_SURFACE_HEADER_ROW_CLASS_NAME,
  DOCK_HEADER_ICON_BUTTON_CLASS,
} from "./chatHeaderControls";
import { SurfaceContentTabs } from "./SurfaceContentTabs";
import { CompletionToastSlot } from "../ui/toast";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import {
  HUB_PANE_RATIO_STORAGE_KEY,
  HUB_WORKER_ORCHESTRATOR_MIN_WIDTH_PX,
  HUB_WORKER_SIDE_BY_SIDE_MIN_WIDTH_PX,
  resolveHubPaneKeyboardWidth,
} from "./project/hubWorkerPane.logic";
import { UnifiedRightDockTabBar } from "./UnifiedRightDockTabBar";
import {
  getRightDockPaneMeta,
  type RightDockLauncherItem,
  resolveRightDockPaneIcon,
  resolveRightDockPaneLabel,
} from "./rightDockPaneMeta";
import { DockedNavigationSpace } from "../SidebarHeaderNavigationControls";
import {
  HUB_PINNED_THREADS_TAB_KEY,
  type HubPinnedTabKey,
  RIGHT_DOCK_OVERLAY_SHELL_MIN_WIDTH_PX,
  resolveRightDockWidthPx,
} from "./rightSurfaceCoordination.logic";
import {
  useDesktopTopBarTrafficLightGutterClassName,
  useDesktopTopBarWindowControlsGutterClassName,
} from "~/hooks/useDesktopTopBarGutter";
import { useTranslation } from "~/i18n";

export const RIGHT_DOCK_PANE_SLOT_CLASS_NAME = "absolute inset-0 flex min-h-0 w-full";

const HUB_PANE_SEAM_PX = 1;

const RIGHT_DOCK_PREFERRED_WIDTH: Partial<Record<RightDockPaneKind, number>> = {
  device: 38 * 16,
};

function resolveHubMaxWidth(
  context: { startWidth: number; wrapper: HTMLElement },
  resolveMaxWidth: RightDockProps["resolveMaxWidth"],
): number {
  const shellWidth = context.wrapper.parentElement?.getBoundingClientRect().width ?? 0;
  return Math.min(
    resolveMaxWidth?.(context) ?? Number.POSITIVE_INFINITY,
    Math.round(shellWidth) - HUB_WORKER_ORCHESTRATOR_MIN_WIDTH_PX,
  );
}

function describeHubHandle(wrapper: HTMLElement, width: number): void {
  const handle = wrapper.querySelector("[data-hub-resize]");
  const shellWidth = wrapper.parentElement?.getBoundingClientRect().width ?? 0;
  handle?.setAttribute("aria-valuenow", String(width));
  handle?.toggleAttribute(
    "data-hub-at-max",
    width >= Math.round(shellWidth) - HUB_WORKER_ORCHESTRATOR_MIN_WIDTH_PX,
  );
}

function saveHubWidth(wrapper: HTMLElement, width: number): void {
  const shellWidth = wrapper.parentElement?.getBoundingClientRect().width ?? 0;
  if (shellWidth > 0) {
    setLocalStorageItem(HUB_PANE_RATIO_STORAGE_KEY, width / shellWidth, Schema.Finite);
  }
}

function remotePaneUnavailable(kind: RightDockPaneKind): boolean {
  return (
    Boolean(readExecutionContext()?.remote) && ["browser", "computer", "device"].includes(kind)
  );
}

export interface RightDockHubConfig {
  readonly ariaLabel: string;
  readonly activePinnedTabKey: HubPinnedTabKey | null;
  readonly threadCount: number;
  readonly waitingCount: number;
  readonly unreadCount?: number | undefined;
  readonly threadOpen?: boolean | undefined;
  readonly expandShortcut?: string | null | undefined;
  readonly toggleShortcut?: string | null | undefined;
  readonly onSelectThreads: () => void;
  readonly onSelectContext: () => void;
  readonly scheduledActive?: boolean | undefined;
  readonly onSelectScheduled?: (() => void) | undefined;
  readonly onJumpToNextWaiting?: (() => void) | undefined;
  readonly onCreateThread?: (() => void) | undefined;
  readonly renderContent: (context: { readonly isVisible: boolean }) => ReactNode;
}

interface RightDockProps {
  state: RightDockThreadState;
  hub?: RightDockHubConfig | undefined;
  renderWarmHubContent?: ((context: { readonly isVisible: boolean }) => ReactNode) | undefined;
  maximized?: boolean | undefined;
  onMaximizedChange?: ((maximized: boolean) => void) | undefined;
  minWidth: number;
  defaultWidth: string;
  openWidthFraction?: number;
  widthStorageKey?: string;
  resolveMaxWidth?: (context: { startWidth: number; wrapper: HTMLElement }) => number;
  shouldAcceptWidth: (context: { nextWidth: number; wrapper: HTMLElement }) => boolean;
  paneLabelOverrides?: Record<string, string | undefined>;
  paneIconOverrides?: Record<string, ReactNode | undefined>;
  addMenuKinds: readonly RightDockPaneKind[];
  launcherItems?: readonly RightDockLauncherItem[];
  addAction?: { label: string; onClick: () => void };
  onSelectPane?: ((paneId: string) => void) | undefined;
  onClosePane: (paneId: string) => void;
  onMovePane?: ((paneId: string, overPaneId: string) => void) | undefined;
  onCollapse: () => void;
  onOpenChange: (open: boolean) => void;
  onAddPane: (kind: RightDockPaneKind) => void;
  motionKey?: string;
  suppressMotion?: boolean;
  activePaneRuntimeMode?: DockPaneRuntimeMode;
  browserRuntimeMode?: DockPaneRuntimeMode;
  renderPane: (
    pane: RightDockPane,
    context: {
      runtimeMode: DockPaneRuntimeMode;
      isActive: boolean;
      isVisible: boolean;
    },
  ) => ReactNode;
}

const HUB_MENU_ITEM_ICON_CLASS = "size-5 shrink-0";

function HubAddTabMenu({
  hub,
  paneKinds,
  onAddPane,
}: {
  readonly hub: RightDockHubConfig;
  readonly paneKinds: readonly RightDockPaneKind[];
  readonly onAddPane: (kind: RightDockPaneKind) => void;
}) {
  const { t } = useTranslation();
  const canJumpToWaiting = hub.waitingCount > 0 && hub.onJumpToNextWaiting !== undefined;
  return (
    <Menu modal={false}>
      <Tooltip>
        <TooltipTrigger
          render={
            <MenuTrigger
              render={
                <button
                  type="button"
                  aria-label={t("workspace:hubNewTab")}
                  className="hub-focus inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-[8px] text-hub-ink hover:bg-hub-ghost data-popup-open:bg-hub-ghost"
                />
              }
            />
          }
        >
          <PlusIcon className="size-[18px]" aria-hidden />
        </TooltipTrigger>
        <TooltipPopup side="bottom" className="hub-tooltip hub-shell-tooltip">
          {t("workspace:hubNewTab")}
        </TooltipPopup>
      </Tooltip>
      <HubMenuPopup align="start" side="bottom" className="min-w-[165px]">
        {hub.onSelectScheduled ? (
          <MenuItem data-testid="hub-right-dock-scheduled" onClick={hub.onSelectScheduled}>
            <ClockIcon className={HUB_MENU_ITEM_ICON_CLASS} />
            <span>{t("workspace:hubScheduledTasks")}</span>
          </MenuItem>
        ) : null}
        {hub.onCreateThread ? (
          <MenuItem data-testid="hub-right-dock-new-thread" onClick={hub.onCreateThread}>
            <PlusIcon className={HUB_MENU_ITEM_ICON_CLASS} />
            <span>{t("chat:sections_newThread")}</span>
          </MenuItem>
        ) : null}
        {canJumpToWaiting ? (
          <MenuItem data-testid="hub-right-dock-next-waiting" onClick={hub.onJumpToNextWaiting}>
            <ChildThreadsIcon className={HUB_MENU_ITEM_ICON_CLASS} />
            <span>{t("workspace:hubJumpToNextWaitingThread")}</span>
          </MenuItem>
        ) : null}
        {paneKinds.length > 0 ? <MenuSeparator /> : null}
        {paneKinds.map((kind) => {
          const { Icon, label } = getRightDockPaneMeta(kind);
          return (
            <MenuItem
              key={kind}
              disabled={remotePaneUnavailable(kind)}
              title={remotePaneUnavailable(kind) ? REMOTE_NATIVE_UNAVAILABLE : undefined}
              onClick={() => onAddPane(kind)}
            >
              <Icon className={HUB_MENU_ITEM_ICON_CLASS} />
              <span>{label}</span>
            </MenuItem>
          );
        })}
      </HubMenuPopup>
    </Menu>
  );
}

function RightDockLauncher(props: {
  items: readonly RightDockLauncherItem[];
  onOpen: (kind: RightDockPaneKind) => void;
}) {
  const { t } = useTranslation();

  return (
    <nav
      aria-label={t("chat:openAPanel")}
      className="flex h-full min-h-0 items-center justify-center overflow-y-auto overscroll-contain p-6"
    >
      <div className="flex w-full max-w-sm flex-col gap-1.5">
        {props.items.map(({ kind, Icon, label }) => (
          <Button
            key={kind}
            variant="subtle"
            size="xl"
            className="h-11 w-full justify-start gap-3 rounded-xl px-4 text-ui-lg font-normal"
            disabled={remotePaneUnavailable(kind)}
            title={remotePaneUnavailable(kind) ? REMOTE_NATIVE_UNAVAILABLE : undefined}
            aria-label={t("workspace:open", { value0: label })}
            onClick={() => props.onOpen(kind)}
          >
            <Icon className="size-4 shrink-0" />
            <span>{label}</span>
          </Button>
        ))}
      </div>
    </nav>
  );
}

// Rendered set is derived synchronously so a kept pane never unmounts for a frame; a layout effect commits it.
function useKeepMountedPaneIds(
  panes: readonly RightDockPane[],
  activePane: RightDockPane | null,
): ReadonlySet<string> {
  const [committedPaneIds, setCommittedPaneIds] = useState<ReadonlySet<string>>(EMPTY_PANE_ID_SET);
  const activePaneId = activePane?.id ?? null;
  const activePaneKind = activePane?.kind ?? null;
  const renderedPaneIds = reconcileKeepMountedPaneIds({
    previous: committedPaneIds,
    panes,
    activePaneId,
    activePaneKind,
  });
  if (
    renderedPaneIds.size !== committedPaneIds.size ||
    ![...renderedPaneIds].every((paneId) => committedPaneIds.has(paneId))
  ) {
    setCommittedPaneIds(renderedPaneIds);
  }

  return renderedPaneIds;
}

export function RightDock(props: RightDockProps) {
  const { t } = useTranslation();

  const activePane = resolveActivePane(props.state);
  const hubConfig = props.hub;
  const onSelectPane = props.onSelectPane;
  const activePaneRuntimeMode = props.activePaneRuntimeMode ?? "live";
  const browserRuntimeMode = props.browserRuntimeMode ?? "live";
  const desktopTopBarWindowControlsGutterClassName =
    useDesktopTopBarWindowControlsGutterClassName();
  // Outside the dock's SidebarProvider this reads the left sidebar; a maximized dock can sit under the macOS traffic lights.
  const desktopTopBarTrafficLightGutterClassName = useDesktopTopBarTrafficLightGutterClassName();

  const keepMountedPaneIds = useKeepMountedPaneIds(props.state.panes, activePane);
  // CSS cannot observe the resizable left sidebar, so the shell is measured for the initial width.
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const expansionKey = props.motionKey ?? "dock";
  const isMobile = useIsMobile();
  const [shellTooNarrowForSplit, setShellTooNarrowForSplit] = useState(false);
  const useOverlaySheet = isMobile || shellTooNarrowForSplit;
  const isMaximizedControlled = props.maximized !== undefined;
  const rawMaximized = isMaximizedControlled
    ? props.maximized === true
    : expandedKey === expansionKey;
  const maximized = !useOverlaySheet && props.state.open && rawMaximized;
  const [expandedWidth, setExpandedWidth] = useState(0);
  const onCollapse = props.onCollapse;
  const hasHubConfig = hubConfig !== undefined;
  useLayoutEffect(() => {
    if (maximized && !hasHubConfig && props.state.panes.length === 0) {
      setExpandedKey(null);
      onCollapse();
    }
  }, [maximized, hasHubConfig, props.state.panes.length, onCollapse]);
  useLayoutEffect(() => {
    if (!maximized) return;
    const wrapper = wrapperRef.current;
    const shell = wrapper?.parentElement;
    if (!shell || !wrapper) return;
    const update = () => setExpandedWidth(shell.getBoundingClientRect().width);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(shell);
    const siblings = Array.from(shell.children).filter(
      (element): element is HTMLElement => element instanceof HTMLElement && element !== wrapper,
    );
    const previous = siblings.map((element) => ({
      inert: element.inert,
      visibility: element.style.visibility,
    }));
    siblings.forEach((element) => {
      element.inert = true;
      // Electron drag regions can intercept clicks through an overlapping panel, so hide the covered surface too.
      element.style.visibility = "hidden";
    });
    return () => {
      observer.disconnect();
      siblings.forEach((element, index) => {
        element.inert = previous[index]?.inert ?? false;
        element.style.visibility = previous[index]?.visibility ?? "";
      });
    };
  }, [maximized]);
  const [seenOpen, setSeenOpen] = useState(props.state.open);
  if (props.state.open !== seenOpen) {
    setSeenOpen(props.state.open);
    if (!props.state.open) setExpandedKey(null);
  }
  const minWidth = props.minWidth + (hasHubConfig ? HUB_PANE_SEAM_PX : 0);
  const openWidthFraction = props.openWidthFraction ?? 0.5;
  const activePaneKind = activePane?.kind ?? null;
  const widthStorageKey = props.widthStorageKey;
  const resolveMaxWidth = props.resolveMaxWidth;
  const shouldAcceptWidth = props.shouldAcceptWidth;
  const resizable = useMemo(() => {
    if (!hasHubConfig) {
      return {
        minWidth,
        ...(resolveMaxWidth ? { resolveMaxWidth } : {}),
        shouldAcceptWidth,
        ...(widthStorageKey ? { storageKey: widthStorageKey } : {}),
      };
    }
    return {
      minWidth,
      resolveMaxWidth: (context: { startWidth: number; wrapper: HTMLElement }) =>
        resolveHubMaxWidth(context, resolveMaxWidth),
      shouldAcceptWidth,
      onResize: (width: number) => {
        const wrapper = wrapperRef.current;
        if (!wrapper) return;
        describeHubHandle(wrapper, width);
        saveHubWidth(wrapper, width);
      },
    };
  }, [hasHubConfig, minWidth, resolveMaxWidth, shouldAcceptWidth, widthStorageKey]);
  const shellWidthRef = useRef(0);
  const applyOpenWidthRef = useRef<() => void>(() => {});
  const applyOpenWidth = () => {
    const wrapper = wrapperRef.current;
    const shell = wrapper?.parentElement;
    if (!wrapper || !shell) return;
    const shellWidth = shellWidthRef.current || shell.getBoundingClientRect().width;
    shellWidthRef.current = shellWidth;
    const overlayBelowPx = hasHubConfig
      ? HUB_WORKER_SIDE_BY_SIDE_MIN_WIDTH_PX
      : RIGHT_DOCK_OVERLAY_SHELL_MIN_WIDTH_PX;
    const nextTooNarrow = shellWidth > 0 && shellWidth < overlayBelowPx;
    setShellTooNarrowForSplit((current) => (current === nextTooNarrow ? current : nextTooNarrow));
    if (!props.state.open || isMobile || nextTooNarrow) {
      return;
    }
    const preferredWidth = activePaneKind ? RIGHT_DOCK_PREFERRED_WIDTH[activePaneKind] : undefined;
    const hubRatio = hasHubConfig
      ? getLocalStorageItem(HUB_PANE_RATIO_STORAGE_KEY, Schema.Finite)
      : null;
    const storedWidth = hasHubConfig
      ? hubRatio === null
        ? null
        : Math.round(hubRatio * shellWidth)
      : widthStorageKey
        ? getLocalStorageItem(widthStorageKey, Schema.Finite)
        : null;
    const savedWidth = storedWidth === null ? null : Math.max(minWidth, storedWidth);
    const acceptedStoredWidth =
      savedWidth !== null &&
      probeSidebarWidth(wrapper, () => shouldAcceptWidth({ nextWidth: savedWidth, wrapper }))
        ? savedWidth
        : null;
    const openWidth = resolveRightDockWidthPx({
      shellWidthPx: shellWidth,
      minWidthPx: minWidth,
      openWidthFraction,
      preferredWidthPx: preferredWidth,
      acceptedStoredWidthPx: acceptedStoredWidth,
      ...(hasHubConfig ? { minChatWidthPx: HUB_WORKER_ORCHESTRATOR_MIN_WIDTH_PX } : {}),
    });
    if (openWidth > 0) {
      wrapper.style.setProperty("--sidebar-width", `${openWidth}px`);
      if (hasHubConfig) describeHubHandle(wrapper, openWidth);
    }
  };
  useLayoutEffect(() => {
    applyOpenWidthRef.current = applyOpenWidth;
  });
  useLayoutEffect(() => {
    const wrapper = wrapperRef.current;
    const shell = wrapper?.parentElement;
    if (!wrapper || !shell) {
      return;
    }
    const measureShell = () => {
      shellWidthRef.current = shell.getBoundingClientRect().width;
      applyOpenWidthRef.current();
    };
    const deferred = createResizeDragDeferral(measureShell);
    measureShell();
    const observer = new ResizeObserver(deferred.run);
    observer.observe(shell);
    return () => {
      observer.disconnect();
      deferred.dispose();
    };
  }, []);
  useLayoutEffect(() => {
    if (!props.state.open || isMobile) {
      return;
    }
    applyOpenWidthRef.current();
  }, [
    isMobile,
    props.state.open,
    minWidth,
    openWidthFraction,
    activePaneKind,
    widthStorageKey,
    shouldAcceptWidth,
    hasHubConfig,
  ]);
  // Mounted in id order, not tab order: reordering must not move a pane's DOM node, which would reload an embedded frame.
  const renderedPanes = props.state.panes
    .filter((pane) => pane.id === activePane?.id || keepMountedPaneIds.has(pane.id))
    .toSorted((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const [seenMaximized, setSeenMaximized] = useState(maximized);
  const [motionState, setMotionState] = useState<{
    key: RightDockProps["motionKey"];
    open: boolean;
    allow: boolean;
  }>(() => ({
    key: props.motionKey,
    open: props.state.open,
    allow: !props.state.open && !props.suppressMotion,
  }));
  if (maximized !== seenMaximized) {
    setSeenMaximized(maximized);
    if (
      motionState.allow ||
      motionState.key !== props.motionKey ||
      motionState.open !== props.state.open
    ) {
      setMotionState({ key: props.motionKey, open: props.state.open, allow: false });
    }
  } else if (props.suppressMotion) {
    if (
      motionState.key !== props.motionKey ||
      motionState.open !== props.state.open ||
      motionState.allow
    ) {
      setMotionState({ key: props.motionKey, open: props.state.open, allow: false });
    }
  } else if (motionState.key !== props.motionKey) {
    const nextAllow = motionState.open === props.state.open ? motionState.allow : false;
    setMotionState({ key: props.motionKey, open: props.state.open, allow: nextAllow });
  } else if (motionState.open !== props.state.open) {
    setMotionState({ key: props.motionKey, open: props.state.open, allow: motionState.allow });
  }
  const shouldSuppressChromeMotion =
    props.suppressMotion === true || !(motionState.key === props.motionKey && motionState.allow);

  useEffect(() => {
    if (props.suppressMotion || !shouldSuppressChromeMotion) {
      return;
    }
    let secondFrameId: number | null = null;
    const firstFrameId = window.requestAnimationFrame(() => {
      secondFrameId = window.requestAnimationFrame(() => {
        setMotionState((current) =>
          current.key === props.motionKey && !current.allow ? { ...current, allow: true } : current,
        );
      });
    });
    return () => {
      window.cancelAnimationFrame(firstFrameId);
      if (secondFrameId !== null) window.cancelAnimationFrame(secondFrameId);
    };
  }, [props.motionKey, props.suppressMotion, shouldSuppressChromeMotion]);

  const chromeMotionClass =
    shouldSuppressChromeMotion || hasHubConfig
      ? SIDEBAR_OFFCANVAS_MOTION_SUPPRESSED_CLASS
      : SIDEBAR_OFFCANVAS_MOTION_CLASS;

  const tabItems = props.state.panes.map((pane) => ({
    key: pane.id,
    title: resolveRightDockPaneLabel(pane, props.paneLabelOverrides, t),
    icon: props.paneIconOverrides?.[pane.id] ?? resolveRightDockPaneIcon(pane),
    onSelect: onSelectPane ? () => onSelectPane(pane.id) : undefined,
    onClose: () => props.onClosePane(pane.id),
  }));

  const showAddMenu = props.addMenuKinds.length > 0;
  const trailingAddControl =
    hubConfig || props.state.panes.length === 0 ? null : showAddMenu ? (
      <Menu modal={false}>
        <MenuTrigger
          render={
            <Button
              variant="chrome"
              size="icon-xs"
              aria-label={t("chat:rightDock_addPanel")}
              title={t("chat:rightDock_addPanel")}
              className={DOCK_HEADER_ICON_BUTTON_CLASS}
            />
          }
        >
          <PlusSignIcon className="size-4" />
        </MenuTrigger>
        <ComposerPickerMenuPopup align="end" side="bottom" className="w-44 min-w-44">
          {props.addMenuKinds.map((kind) => {
            const { Icon, label } = getRightDockPaneMeta(kind);
            return (
              <MenuItem
                key={kind}
                disabled={remotePaneUnavailable(kind)}
                title={remotePaneUnavailable(kind) ? REMOTE_NATIVE_UNAVAILABLE : undefined}
                onClick={() => props.onAddPane(kind)}
              >
                <Icon className="size-3.5 shrink-0" />
                <span>{label}</span>
              </MenuItem>
            );
          })}
        </ComposerPickerMenuPopup>
      </Menu>
    ) : props.addAction ? (
      <IconButton
        variant="chrome"
        size="icon-xs"
        label={props.addAction.label}
        tooltip={props.addAction.label}
        tooltipSide="bottom"
        className={DOCK_HEADER_ICON_BUTTON_CLASS}
        onClick={props.addAction.onClick}
      >
        <PlusSignIcon className="size-3.5" />
      </IconButton>
    ) : null;

  const toggleMaximized = () => {
    if (!maximized) {
      const shellWidth = wrapperRef.current?.parentElement?.getBoundingClientRect().width ?? 0;
      if (shellWidth > 0) setExpandedWidth(shellWidth);
    }
    if (props.onMaximizedChange) {
      props.onMaximizedChange(!maximized);
    } else {
      setExpandedKey(maximized ? null : expansionKey);
    }
  };

  const applyHubKeyboardWidth = (
    event: Pick<ReactKeyboardEvent, "shiftKey" | "preventDefault">,
    key: string,
  ) => {
    const wrapper = wrapperRef.current;
    const shell = wrapper?.parentElement;
    const container = wrapper?.querySelector<HTMLElement>("[data-slot='sidebar-container']");
    if (!wrapper || !shell || !container) return;
    const startWidth = Math.round(container.getBoundingClientRect().width);
    const nextWidth = resolveHubPaneKeyboardWidth({
      key,
      shiftKey: event.shiftKey,
      widthPx: startWidth,
      minWidthPx: minWidth,
      maxWidthPx: resolveHubMaxWidth({ startWidth, wrapper }, resolveMaxWidth),
      halfWidthPx: shell.getBoundingClientRect().width / 2,
    });
    if (nextWidth === null) return;
    event.preventDefault();
    const previous = wrapper.style.getPropertyValue("--sidebar-width");
    const accepted = probeSidebarWidth(wrapper, () => shouldAcceptWidth({ nextWidth, wrapper }));
    if (!accepted) {
      wrapper.style.setProperty("--sidebar-width", previous);
      return;
    }
    wrapper.style.setProperty("--sidebar-width", `${nextWidth}px`);
    describeHubHandle(wrapper, nextWidth);
    saveHubWidth(wrapper, nextWidth);
  };

  const rail = !hasHubConfig ? (
    <SidebarRail syncWidth={false} />
  ) : (
    <SidebarRail
      syncWidth={false}
      data-hub-resize=""
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label={
        hubConfig?.threadOpen
          ? t("workspace:hubResizeChatAndThread")
          : t("workspace:hubResizeChatAndOverview")
      }
      aria-valuemin={minWidth}
      title={undefined}
      onKeyDown={(event) => applyHubKeyboardWidth(event, event.key)}
      onDoubleClick={(event) => applyHubKeyboardWidth(event, "Enter")}
    />
  );
  const unreadCount = hubConfig?.unreadCount ?? 0;

  return (
    <SidebarProvider
      ref={wrapperRef}
      defaultOpen={false}
      open={props.state.open}
      onOpenChange={props.onOpenChange}
      openMobile={props.state.open}
      onOpenMobileChange={props.onOpenChange}
      forceMobile={useOverlaySheet}
      className="w-auto min-h-0 flex-none bg-transparent"
      style={{ "--sidebar-width": props.defaultWidth } as CSSProperties}
    >
      <Sidebar
        side="right"
        collapsible="offcanvas"
        mobileWidth={isMobile ? undefined : "min(36rem, calc(100vw - 2rem))"}
        className={cn(
          "border-l text-foreground",
          hasHubConfig ? "border-hub-line" : "border-[var(--app-surface-divider)]",
          chromeMotionClass,
        )}
        style={
          maximized
            ? { width: expandedWidth || undefined, zIndex: hasHubConfig ? 31 : 30 }
            : undefined
        }
        data-dock-maximized={maximized ? "true" : undefined}
        data-hub-dock={hasHubConfig ? "" : undefined}
        innerClassName={cn(
          hasHubConfig
            ? "bg-hub-bg"
            : maximized
              ? CHAT_BACKGROUND_CLASS_NAME
              : PANE_SURFACE_CLASS_NAME,
          (shouldSuppressChromeMotion || hasHubConfig) && SIDEBAR_OFFCANVAS_MOTION_SUPPRESSED_CLASS,
        )}
        gapClassName={chromeMotionClass}
        transparentSurface
        rail={!maximized && rail}
        resizable={resizable}
      >
        <div
          ref={contentRef}
          data-right-dock-content
          className="flex h-full min-h-0 w-full flex-col"
        >
          {hubConfig ? (
            <div
              data-hub-header=""
              className={cn(
                "flex h-[45px] shrink-0 items-center gap-1 px-2 pb-px [-webkit-app-region:no-drag]",
                desktopTopBarWindowControlsGutterClassName,
                maximized && desktopTopBarTrafficLightGutterClassName,
              )}
            >
              {maximized ? <DockedNavigationSpace /> : null}
              <UnifiedRightDockTabBar
                ariaLabel={hubConfig.ariaLabel}
                activePinnedTabKey={activePane === null ? hubConfig.activePinnedTabKey : null}
                activeToolTabKey={activePane?.id ?? null}
                threadCount={hubConfig.threadCount}
                waitingCount={hubConfig.waitingCount}
                toolTabs={tabItems}
                onSelectThreads={hubConfig.onSelectThreads}
                onSelectContext={hubConfig.onSelectContext}
                scheduledActive={hubConfig.scheduledActive}
                onSelectScheduled={hubConfig.onSelectScheduled}
                onMoveToolTab={props.onMovePane}
                trailing={
                  <HubAddTabMenu
                    hub={hubConfig}
                    paneKinds={props.addMenuKinds}
                    onAddPane={props.onAddPane}
                  />
                }
              />
              {!useOverlaySheet ? (
                <HubExpandButton
                  expanded={maximized}
                  shortcut={hubConfig.expandShortcut}
                  onClick={toggleMaximized}
                />
              ) : null}
              <HubSidePanelToggle
                open
                unreadCount={unreadCount}
                showUnreadDot={hubConfig.threadOpen === true}
                shortcut={hubConfig.toggleShortcut}
                onClick={props.onCollapse}
              />
            </div>
          ) : (
            <div
              className={cn(
                CHAT_SURFACE_HEADER_ROW_CLASS_NAME,
                "gap-1 px-1.5",
                "[-webkit-app-region:no-drag]",
                desktopTopBarWindowControlsGutterClassName,
                maximized && desktopTopBarTrafficLightGutterClassName,
              )}
            >
              {maximized ? <DockedNavigationSpace /> : null}
              <SurfaceContentTabs
                ariaLabel={t("chat:openPanels")}
                activeKey={props.state.activePaneId}
                onMove={props.onMovePane}
                tabs={tabItems}
                trailing={trailingAddControl}
              />
              {!useOverlaySheet && (maximized || activePane !== null) ? (
                <IconButton
                  variant="chrome"
                  size="icon-xs"
                  label={maximized ? t("chat:restorePanel") : t("chat:maximizePanel")}
                  tooltip={maximized ? t("chat:restorePanel") : t("chat:maximizePanel")}
                  tooltipSide="bottom"
                  aria-pressed={maximized}
                  className={DOCK_HEADER_ICON_BUTTON_CLASS}
                  onClick={toggleMaximized}
                >
                  {maximized ? (
                    <PanelCollapseIcon className="size-4" />
                  ) : (
                    <PanelExpandIcon className="size-4" />
                  )}
                </IconButton>
              ) : null}
              <IconButton
                variant="chrome"
                size="icon-xs"
                label={t("chat:rightDock_collapsePanel")}
                tooltip={t("chat:rightDock_collapsePanel")}
                tooltipSide="bottom"
                className={DOCK_HEADER_ICON_BUTTON_CLASS}
                onClick={props.onCollapse}
              >
                <LayoutRightIcon className="size-4" />
              </IconButton>
            </div>
          )}
          <div className="relative min-h-0 flex-1">
            {hubConfig || props.renderWarmHubContent ? (
              <div
                data-hub-right-pane-content={hubConfig ? "" : undefined}
                className={cn(
                  RIGHT_DOCK_PANE_SLOT_CLASS_NAME,
                  "flex-col overflow-hidden",
                  hubConfig && props.state.open && activePane === null
                    ? "z-0 [content-visibility:visible]"
                    : "pointer-events-none invisible -z-10 [contain:strict] [content-visibility:hidden]",
                )}
                aria-hidden={
                  hubConfig && props.state.open && activePane === null ? undefined : true
                }
                inert={hubConfig && props.state.open && activePane === null ? undefined : true}
              >
                {(hubConfig?.renderContent ?? props.renderWarmHubContent)!({
                  isVisible: Boolean(hubConfig) && props.state.open && activePane === null,
                })}
              </div>
            ) : null}
            {!hubConfig && activePane === null && props.launcherItems ? (
              <RightDockLauncher items={props.launcherItems} onOpen={props.onAddPane} />
            ) : null}
            {renderedPanes.map((pane) => {
              const isActive = pane.id === activePane?.id;
              const isVisible = isActive && props.state.open;
              const runtimeMode: DockPaneRuntimeMode =
                pane.kind === "browser"
                  ? browserRuntimeMode
                  : isActive
                    ? activePaneRuntimeMode
                    : "live";
              return (
                <div
                  key={pane.id}
                  className={cn(
                    RIGHT_DOCK_PANE_SLOT_CLASS_NAME,
                    isActive ? undefined : "invisible pointer-events-none",
                  )}
                  aria-hidden={isVisible ? undefined : true}
                  inert={isVisible ? undefined : true}
                  data-dock-pane-id={pane.id}
                  data-native-browser-surface={
                    pane.kind === "browser" && isActive && runtimeMode === "live"
                      ? "true"
                      : undefined
                  }
                >
                  {remotePaneUnavailable(pane.kind) ? (
                    <p className="p-6 text-ui text-muted-foreground">{REMOTE_NATIVE_UNAVAILABLE}</p>
                  ) : (
                    props.renderPane(pane, { runtimeMode, isActive, isVisible })
                  )}
                </div>
              );
            })}
          </div>
          {useOverlaySheet &&
          props.state.open &&
          activePane === null &&
          hubConfig?.activePinnedTabKey === HUB_PINNED_THREADS_TAB_KEY ? (
            <CompletionToastSlot />
          ) : null}
        </div>
      </Sidebar>
    </SidebarProvider>
  );
}

export default RightDock;
