import { readExecutionContext } from "~/lib/hosts/executionContext";
import { REMOTE_NATIVE_UNAVAILABLE } from "@synara/shared/remoteCapabilities";

import {
  type CSSProperties,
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
import { getLocalStorageItem } from "~/hooks/useLocalStorage";
import { useIsMobile } from "~/hooks/useMediaQuery";
import {
  type DockPaneRuntimeMode,
  EMPTY_PANE_ID_SET,
  reconcileKeepMountedPaneIds,
} from "~/lib/dockPaneActivation";
import { LayoutRightIcon, PanelCollapseIcon, PanelExpandIcon, PlusSignIcon } from "~/lib/icons";
import type {
  RightDockPane,
  RightDockPaneKind,
  RightDockThreadState,
} from "~/rightDockStore.logic";
import { resolveActivePane } from "~/rightDockStore.logic";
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
import { UnifiedRightDockTabBar } from "./UnifiedRightDockTabBar";
import {
  getRightDockPaneMeta,
  type RightDockLauncherItem,
  resolveRightDockPaneIcon,
  resolveRightDockPaneLabel,
} from "./rightDockPaneMeta";
import { DockedNavigationSpace } from "../SidebarHeaderNavigationControls";
import {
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

const RIGHT_DOCK_PREFERRED_WIDTH: Partial<Record<RightDockPaneKind, number>> = {
  device: 38 * 16,
};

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
  readonly onSelectThreads: () => void;
  readonly onSelectContext: () => void;
  readonly onJumpToNextWaiting?: (() => void) | undefined;
  readonly onCreateThread?: (() => void) | undefined;
  readonly renderContent: (context: { readonly isVisible: boolean }) => ReactNode;
}

interface RightDockProps {
  state: RightDockThreadState;
  hub?: RightDockHubConfig | undefined;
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
  const minWidth = props.minWidth;
  const openWidthFraction = props.openWidthFraction ?? 0.5;
  const activePaneKind = activePane?.kind ?? null;
  const widthStorageKey = props.widthStorageKey;
  const resolveMaxWidth = props.resolveMaxWidth;
  const shouldAcceptWidth = props.shouldAcceptWidth;
  const resizable = useMemo(
    () => ({
      minWidth,
      ...(resolveMaxWidth ? { resolveMaxWidth } : {}),
      shouldAcceptWidth,
      ...(widthStorageKey ? { storageKey: widthStorageKey } : {}),
    }),
    [minWidth, resolveMaxWidth, shouldAcceptWidth, widthStorageKey],
  );
  useLayoutEffect(() => {
    const wrapper = wrapperRef.current;
    const shell = wrapper?.parentElement;
    if (!wrapper || !shell) {
      return;
    }
    const preferredWidth = activePaneKind ? RIGHT_DOCK_PREFERRED_WIDTH[activePaneKind] : undefined;
    const readStoredWidth = () =>
      widthStorageKey ? getLocalStorageItem(widthStorageKey, Schema.Finite) : null;
    const updateWidth = (storedWidth: number | null) => {
      const shellWidth = shell.getBoundingClientRect().width;
      const nextTooNarrow = shellWidth > 0 && shellWidth < RIGHT_DOCK_OVERLAY_SHELL_MIN_WIDTH_PX;
      setShellTooNarrowForSplit((current) => (current === nextTooNarrow ? current : nextTooNarrow));
      if (!props.state.open || isMobile || nextTooNarrow) {
        return;
      }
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
      });
      if (openWidth > 0) {
        wrapper.style.setProperty("--sidebar-width", `${openWidth}px`);
      }
    };
    const deferred = createResizeDragDeferral(() => {
      updateWidth(readStoredWidth());
    });
    updateWidth(readStoredWidth());
    const observer = new ResizeObserver(deferred.run);
    observer.observe(shell);
    return () => {
      observer.disconnect();
      deferred.dispose();
    };
  }, [
    isMobile,
    props.state.open,
    minWidth,
    openWidthFraction,
    activePaneKind,
    widthStorageKey,
    shouldAcceptWidth,
  ]);
  // Mounted in id order, not tab order: reordering must not move a pane's DOM node, which would reload an embedded frame.
  const renderedPanes = props.state.panes
    .filter((pane) => pane.id === activePane?.id || keepMountedPaneIds.has(pane.id))
    .toSorted((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const [seenMaximized, setSeenMaximized] = useState(maximized);
  const [motionState, setMotionState] = useState<{
    key: RightDockProps["motionKey"];
    allow: boolean;
  }>(() => ({ key: props.motionKey, allow: !props.state.open && !props.suppressMotion }));
  if (maximized !== seenMaximized) {
    setSeenMaximized(maximized);
    if (motionState.allow) {
      setMotionState({ key: props.motionKey, allow: false });
    }
  }
  if (props.suppressMotion && (motionState.key !== props.motionKey || motionState.allow)) {
    setMotionState({ key: props.motionKey, allow: false });
  }
  const shouldSuppressChromeMotion =
    props.suppressMotion === true || !(motionState.key === props.motionKey && motionState.allow);

  useEffect(() => {
    if (props.suppressMotion || !shouldSuppressChromeMotion) {
      return;
    }
    const frameId = window.requestAnimationFrame(() => {
      setMotionState({ key: props.motionKey, allow: true });
    });
    return () => window.cancelAnimationFrame(frameId);
  }, [props.motionKey, props.suppressMotion, shouldSuppressChromeMotion]);

  const chromeMotionClass = shouldSuppressChromeMotion
    ? SIDEBAR_OFFCANVAS_MOTION_SUPPRESSED_CLASS
    : SIDEBAR_OFFCANVAS_MOTION_CLASS;

  const tabItems = props.state.panes.map((pane) => ({
    key: pane.id,
    title: resolveRightDockPaneLabel(pane, props.paneLabelOverrides, t),
    icon: props.paneIconOverrides?.[pane.id] ?? resolveRightDockPaneIcon(pane),
    onSelect: onSelectPane ? () => onSelectPane(pane.id) : undefined,
    onClose: () => props.onClosePane(pane.id),
  }));

  const showAddMenu = props.addMenuKinds.length > 0 || Boolean(hubConfig?.onCreateThread);
  const trailingAddControl =
    !hubConfig && props.state.panes.length === 0 ? null : showAddMenu ? (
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
          {hubConfig?.onCreateThread ? (
            <>
              <MenuItem data-testid="hub-right-dock-new-thread" onClick={hubConfig.onCreateThread}>
                <PlusSignIcon className="size-3.5 shrink-0" />
                <span>{t("chat:sections_newThread")}</span>
              </MenuItem>
              {props.addMenuKinds.length > 0 ? <MenuSeparator /> : null}
            </>
          ) : null}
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
          "border-l border-[var(--app-surface-divider)] text-foreground",
          chromeMotionClass,
        )}
        style={maximized ? { width: expandedWidth || undefined, zIndex: 30 } : undefined}
        data-dock-maximized={maximized ? "true" : undefined}
        innerClassName={cn(
          maximized ? CHAT_BACKGROUND_CLASS_NAME : PANE_SURFACE_CLASS_NAME,
          shouldSuppressChromeMotion && SIDEBAR_OFFCANVAS_MOTION_SUPPRESSED_CLASS,
        )}
        gapClassName={chromeMotionClass}
        transparentSurface
        rail={!maximized && <SidebarRail />}
        resizable={resizable}
      >
        <div
          ref={contentRef}
          data-right-dock-content
          className="flex h-full min-h-0 w-full flex-col"
        >
          <div
            className={cn(
              CHAT_SURFACE_HEADER_ROW_CLASS_NAME,
              hubConfig ? "gap-1.5 px-3" : "gap-1 px-1.5",
              "[-webkit-app-region:no-drag]",
              desktopTopBarWindowControlsGutterClassName,
              maximized && desktopTopBarTrafficLightGutterClassName,
            )}
          >
            {maximized ? <DockedNavigationSpace /> : null}
            {hubConfig ? (
              <UnifiedRightDockTabBar
                ariaLabel={hubConfig.ariaLabel}
                activePinnedTabKey={activePane === null ? hubConfig.activePinnedTabKey : null}
                activeToolTabKey={activePane?.id ?? null}
                threadCount={hubConfig.threadCount}
                waitingCount={hubConfig.waitingCount}
                toolTabs={tabItems}
                onSelectThreads={hubConfig.onSelectThreads}
                onSelectContext={hubConfig.onSelectContext}
                onJumpToNextWaiting={hubConfig.onJumpToNextWaiting}
                onMoveToolTab={props.onMovePane}
                trailing={trailingAddControl}
              />
            ) : (
              <SurfaceContentTabs
                ariaLabel={t("chat:openPanels")}
                activeKey={props.state.activePaneId}
                onMove={props.onMovePane}
                tabs={tabItems}
                trailing={trailingAddControl}
              />
            )}
            {!useOverlaySheet && (maximized || activePane !== null || Boolean(hubConfig)) ? (
              <IconButton
                variant="chrome"
                size="icon-xs"
                label={maximized ? t("chat:restorePanel") : t("chat:maximizePanel")}
                tooltip={maximized ? t("chat:restorePanel") : t("chat:maximizePanel")}
                tooltipSide="bottom"
                aria-pressed={maximized}
                className={DOCK_HEADER_ICON_BUTTON_CLASS}
                onClick={() => {
                  if (!maximized) {
                    const shellWidth =
                      wrapperRef.current?.parentElement?.getBoundingClientRect().width ?? 0;
                    if (shellWidth > 0) setExpandedWidth(shellWidth);
                  }
                  if (props.onMaximizedChange) {
                    props.onMaximizedChange(!maximized);
                  } else {
                    setExpandedKey(maximized ? null : expansionKey);
                  }
                }}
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
          <div className="relative min-h-0 flex-1">
            {hubConfig ? (
              <div
                data-hub-right-pane-content=""
                className={cn(
                  RIGHT_DOCK_PANE_SLOT_CLASS_NAME,
                  "flex-col overflow-hidden",
                  activePane === null ? undefined : "invisible pointer-events-none",
                )}
                aria-hidden={props.state.open && activePane === null ? undefined : true}
                inert={props.state.open && activePane === null ? undefined : true}
              >
                {hubConfig.renderContent({ isVisible: props.state.open && activePane === null })}
              </div>
            ) : activePane === null && props.launcherItems ? (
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
        </div>
      </Sidebar>
    </SidebarProvider>
  );
}

export default RightDock;
