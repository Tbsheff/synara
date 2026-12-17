import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";
import { cva, type VariantProps } from "class-variance-authority";
import * as React from "react";
import { createPortal } from "react-dom";
import { LayoutAlignLeftIcon, LayoutLeftIcon } from "~/lib/icons";
import { cn } from "~/lib/utils";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { ScrollArea } from "~/components/ui/scroll-area";
import { Separator } from "~/components/ui/separator";
import {
  Sheet,
  SheetDescription,
  SheetHeader,
  SheetPopup,
  SheetTitle,
} from "~/components/ui/sheet";
import { Skeleton } from "~/components/ui/skeleton";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import { useIsMobile } from "~/hooks/useMediaQuery";
import { getLocalStorageItem, setLocalStorageItem } from "~/hooks/useLocalStorage";
import { resolveResponsiveSidebarWidthPx } from "~/components/chat/rightSurfaceCoordination.logic";
import { beginGlobalPaneResize, createResizeDragDeferral } from "~/lib/panelResize";
import { Schema } from "effect";
import { useTranslation } from "~/i18n";

const SIDEBAR_WIDTH = "16rem";
const SIDEBAR_WIDTH_MOBILE = "calc(100vw - 0.75rem)";
const SIDEBAR_WIDTH_ICON = "3rem";
const SIDEBAR_RESIZE_DEFAULT_MIN_WIDTH = 16 * 16;

/** No standing will-change: it keeps text rasterized at the old scale after a display or zoom change, leaving the sidebar blurry. */
const SIDEBAR_OFFCANVAS_MOTION_CLASS = "duration-300 ease-[cubic-bezier(0.32,0.72,0,1)]";

const SIDEBAR_OFFCANVAS_MOTION_SUPPRESSED_CLASS = "transition-none! duration-0!";

export type SidebarContextProps = {
  state: "expanded" | "collapsed";
  open: boolean;
  setOpen: (open: boolean) => void;
  openMobile: boolean;
  setOpenMobile: (open: boolean) => void;
  isMobile: boolean;
  toggleSidebar: () => void;
};

type SidebarResizableOptions = {
  maxWidth?: number;
  minWidth?: number;
  onResize?: (width: number) => void;
  resolveMaxWidth?: (context: {
    startWidth: number;
    rail: HTMLButtonElement;
    side: "left" | "right";
    sidebarRoot: HTMLElement;
    wrapper: HTMLElement;
  }) => number;
  shouldAcceptWidth?: (context: {
    currentWidth: number;
    nextWidth: number;
    rail: HTMLButtonElement;
    side: "left" | "right";
    sidebarRoot: HTMLElement;
    wrapper: HTMLElement;
  }) => boolean;
  storageKey?: string;
};

type SidebarResolvedResizableOptions = {
  maxWidth: number;
  minWidth: number;
  onResize?: (width: number) => void;
  resolveMaxWidth?: (context: {
    startWidth: number;
    rail: HTMLButtonElement;
    side: "left" | "right";
    sidebarRoot: HTMLElement;
    wrapper: HTMLElement;
  }) => number;
  shouldAcceptWidth?: (context: {
    currentWidth: number;
    nextWidth: number;
    rail: HTMLButtonElement;
    side: "left" | "right";
    sidebarRoot: HTMLElement;
    wrapper: HTMLElement;
  }) => boolean;
  storageKey: string | null;
};

type SidebarInstanceContextProps = {
  resizable: SidebarResolvedResizableOptions | null;
  side: "left" | "right";
};

const SidebarContext = React.createContext<SidebarContextProps | null>(null);
const SidebarInstanceContext = React.createContext<SidebarInstanceContextProps | null>(null);

function useSidebar() {
  const context = React.useContext(SidebarContext);
  if (!context) {
    throw new Error("useSidebar must be used within a SidebarProvider.");
  }

  return context;
}

function useOptionalSidebar(): SidebarContextProps | null {
  return React.useContext(SidebarContext);
}

function SidebarProvider({
  defaultOpen: defaultOpenProp,
  open: openProp,
  onOpenChange: setOpenProp,
  openMobile: openMobileProp,
  onOpenMobileChange: setOpenMobileProp,
  forceMobile: forceMobileProp,
  controls,
  className,
  style,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  defaultOpen?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  openMobile?: boolean;
  onOpenMobileChange?: (open: boolean) => void;
  forceMobile?: boolean;
  controls?: SidebarContextProps | null;
}) {
  const defaultOpen = defaultOpenProp ?? true;
  const mediaIsMobile = useIsMobile();
  const isMobile = forceMobileProp ? true : mediaIsMobile;
  const [_openMobile, _setOpenMobile] = React.useState(false);
  const openMobile = openMobileProp ?? _openMobile;
  const setOpenMobile = React.useCallback(
    (value: boolean | ((value: boolean) => boolean)) => {
      const nextOpen = typeof value === "function" ? value(openMobile) : value;
      if (setOpenMobileProp) {
        setOpenMobileProp(nextOpen);
      } else {
        _setOpenMobile(nextOpen);
      }
    },
    [openMobile, setOpenMobileProp],
  );

  const [_open, _setOpen] = React.useState(defaultOpen);
  const open = openProp ?? _open;
  const setOpen = React.useCallback(
    (value: boolean | ((value: boolean) => boolean)) => {
      const openState = typeof value === "function" ? value(open) : value;
      if (setOpenProp) {
        setOpenProp(openState);
      } else {
        _setOpen(openState);
      }
    },
    [setOpenProp, open],
  );

  const toggleSidebar = React.useCallback(() => {
    return isMobile ? setOpenMobile((open) => !open) : setOpen((open) => !open);
  }, [isMobile, setOpen, setOpenMobile]);

  const state = open ? "expanded" : "collapsed";

  const contextValue = React.useMemo<SidebarContextProps>(
    () => ({
      isMobile,
      open,
      openMobile,
      setOpen,
      setOpenMobile,
      state,
      toggleSidebar,
    }),
    [state, open, setOpen, isMobile, openMobile, toggleSidebar],
  );

  return (
    <SidebarContext.Provider value={controls ?? contextValue}>
      <div
        className={cn(
          "group/sidebar-wrapper flex min-h-svh w-full has-data-[variant=inset]:bg-sidebar",
          className,
        )}
        data-slot="sidebar-wrapper"
        style={
          {
            "--sidebar-width": SIDEBAR_WIDTH,
            "--sidebar-width-icon": SIDEBAR_WIDTH_ICON,
            ...style,
          } as React.CSSProperties
        }
        {...props}
      >
        {children}
      </div>
    </SidebarContext.Provider>
  );
}

function resolveSidebarResizable(
  resizable: boolean | SidebarResizableOptions,
  { collapsible, isMobile }: { collapsible: "offcanvas" | "icon" | "none"; isMobile: boolean },
): SidebarResolvedResizableOptions | null {
  if (isMobile || collapsible === "none" || !resizable) {
    return null;
  }
  const options = typeof resizable === "boolean" ? {} : resizable;
  return {
    maxWidth: options.maxWidth ?? Number.POSITIVE_INFINITY,
    minWidth: options.minWidth ?? SIDEBAR_RESIZE_DEFAULT_MIN_WIDTH,
    storageKey: options.storageKey ?? null,
    ...(options.onResize ? { onResize: options.onResize } : {}),
    ...(options.resolveMaxWidth ? { resolveMaxWidth: options.resolveMaxWidth } : {}),
    ...(options.shouldAcceptWidth ? { shouldAcceptWidth: options.shouldAcceptWidth } : {}),
  };
}

function SidebarInstanceProvider({
  side,
  resizable,
  collapsible: collapsibleProp,
  children,
}: {
  side: "left" | "right";
  resizable: boolean | SidebarResizableOptions;
  collapsible?: "offcanvas" | "icon" | "none";
  children: React.ReactNode;
}) {
  const collapsible = collapsibleProp ?? "offcanvas";
  const { isMobile } = useSidebar();
  const resolvedResizable = React.useMemo(
    () => resolveSidebarResizable(resizable, { collapsible, isMobile }),
    [collapsible, isMobile, resizable],
  );
  const value = React.useMemo<SidebarInstanceContextProps>(
    () => ({ resizable: resolvedResizable, side }),
    [resolvedResizable, side],
  );
  return (
    <SidebarInstanceContext.Provider value={value}>{children}</SidebarInstanceContext.Provider>
  );
}

function Sidebar({
  side: sideProp,
  variant: variantProp,
  collapsible: collapsibleProp,
  resizable: resizableProp,
  className,
  gapClassName,
  innerClassName,
  mobileWidth,
  transparentSurface: transparentSurfaceProp,
  rail,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  side?: "left" | "right";
  variant?: "sidebar" | "floating" | "inset";
  collapsible?: "offcanvas" | "icon" | "none";
  resizable?: boolean | SidebarResizableOptions;
  gapClassName?: string;
  innerClassName?: string;
  mobileWidth?: string | undefined;
  transparentSurface?: boolean;
  rail?: React.ReactNode;
}) {
  const { t } = useTranslation();

  const side = sideProp ?? "left";
  const variant = variantProp ?? "sidebar";
  const collapsible = collapsibleProp ?? "offcanvas";
  const resizable = resizableProp ?? false;
  const transparentSurface = transparentSurfaceProp ?? false;
  const { isMobile, state, openMobile, setOpenMobile } = useSidebar();
  const resolvedResizable = React.useMemo<SidebarResolvedResizableOptions | null>(
    () => resolveSidebarResizable(resizable, { collapsible, isMobile }),
    [collapsible, isMobile, resizable],
  );
  const instanceContextValue = React.useMemo<SidebarInstanceContextProps>(
    () => ({ side, resizable: resolvedResizable }),
    [resolvedResizable, side],
  );
  const [portalHost] = React.useState<HTMLDivElement | null>(() => {
    if (typeof document === "undefined") return null;
    const element = document.createElement("div");
    element.className = "contents";
    return element;
  });
  const attachPortalHost = React.useCallback(
    (slot: HTMLDivElement | null) => {
      if (!portalHost || !slot) return;
      if (portalHost.parentNode !== slot) {
        slot.appendChild(portalHost);
      }
      return () => {
        if (portalHost.parentNode === slot) {
          portalHost.remove();
        }
      };
    },
    [portalHost],
  );

  if (collapsible === "none") {
    return (
      <SidebarInstanceContext.Provider value={instanceContextValue}>
        <div
          className={cn(
            "flex h-full w-(--sidebar-width) flex-col bg-sidebar text-sidebar-foreground",
            innerClassName,
            className,
          )}
          data-slot="sidebar"
          {...props}
        >
          {children}
        </div>
      </SidebarInstanceContext.Provider>
    );
  }

  return (
    <SidebarInstanceContext.Provider value={instanceContextValue}>
      {isMobile ? (
        <Sheet onOpenChange={setOpenMobile} open={openMobile} {...props}>
          <SheetPopup
            className={cn(
              "w-(--sidebar-width) max-w-none bg-sidebar p-0 text-sidebar-foreground",
              className,
            )}
            data-mobile="true"
            data-sidebar="sidebar"
            data-slot="sidebar"
            showCloseButton={false}
            side={side}
            style={
              {
                "--sidebar-width": mobileWidth ?? SIDEBAR_WIDTH_MOBILE,
              } as React.CSSProperties
            }
          >
            <SheetHeader className="sr-only">
              <SheetTitle>{t("workspace:sidebar")}</SheetTitle>
              <SheetDescription>{t("workspace:displaysTheMobileSidebar")}</SheetDescription>
            </SheetHeader>
            <div
              ref={attachPortalHost}
              className={cn("flex h-full w-full flex-col", innerClassName)}
            >
              {portalHost ? null : children}
            </div>
          </SheetPopup>
        </Sheet>
      ) : (
        <div
          className="group peer text-sidebar-foreground"
          data-collapsible={state === "collapsed" ? collapsible : ""}
          data-side={side}
          data-slot="sidebar"
          data-state={state}
          data-variant={variant}
        >
          <div
            className={cn(
              "relative w-(--sidebar-width) bg-transparent transition-[width] duration-200 ease-linear motion-reduce:transition-none",
              "group-data-[collapsible=offcanvas]:w-0",
              "group-data-[side=right]:rotate-180",
              variant === "floating" || variant === "inset"
                ? "group-data-[collapsible=icon]:w-[calc(var(--sidebar-width-icon)+(--spacing(4)))]"
                : "group-data-[collapsible=icon]:w-(--sidebar-width-icon)",
              gapClassName,
            )}
            data-slot="sidebar-gap"
          />
          <div
            className={cn(
              "fixed inset-y-0 z-0 flex h-svh w-(--sidebar-width) transition-[left,right,width,translate] duration-200 ease-linear motion-reduce:transition-none",
              side === "left"
                ? "left-0 group-data-[collapsible=offcanvas]:-translate-x-full"
                : "right-0 group-data-[collapsible=offcanvas]:translate-x-full",
              variant === "floating" || variant === "inset"
                ? "p-2 group-data-[collapsible=icon]:w-[calc(var(--sidebar-width-icon)+(--spacing(4))+2px)]"
                : cn(
                    "group-data-[collapsible=icon]:w-(--sidebar-width-icon)",
                    !transparentSurface &&
                      "group-data-[side=left]:border-r group-data-[side=right]:border-l",
                  ),
              className,
            )}
            data-slot="sidebar-container"
            {...props}
          >
            <div
              ref={attachPortalHost}
              className={cn(
                "relative z-0 flex h-full w-full flex-col group-data-[variant=floating]:rounded-lg group-data-[variant=floating]:border group-data-[variant=floating]:border-sidebar-border group-data-[variant=floating]:shadow-sm/5",
                "transition-[visibility] duration-200 group-data-[collapsible=offcanvas]:invisible motion-reduce:transition-none",
                !transparentSurface && "bg-sidebar",
                innerClassName,
              )}
              data-sidebar="sidebar"
              data-slot="sidebar-inner"
            >
              {portalHost ? null : children}
            </div>
            {rail}
          </div>
        </div>
      )}
      {portalHost ? createPortal(children, portalHost) : null}
    </SidebarInstanceContext.Provider>
  );
}

function SidebarTrigger({ className, onClick, ...props }: React.ComponentProps<typeof Button>) {
  const { t } = useTranslation();

  const { toggleSidebar, isMobile, open, openMobile } = useSidebar();
  const SidebarStateIcon = (isMobile ? openMobile : open) ? LayoutLeftIcon : LayoutAlignLeftIcon;

  return (
    <Button
      className={cn("size-7", className)}
      data-sidebar="trigger"
      data-slot="sidebar-trigger"
      onClick={(event) => {
        onClick?.(event);
        toggleSidebar();
      }}
      size="icon-xs"
      variant="ghost"
      {...props}
    >
      <SidebarStateIcon aria-hidden className="size-4" />
      <span className="sr-only">{t("workspace:toggleSidebar")}</span>
    </Button>
  );
}

function SidebarHeaderTrigger({
  className,
  onClick,
  ...props
}: React.ComponentProps<typeof Button>) {
  const { isMobile, open } = useSidebar();

  if (!isMobile && open) {
    return null;
  }

  return <SidebarTrigger className={className} onClick={onClick} {...props} />;
}

function clampSidebarWidth(width: number, options: SidebarResolvedResizableOptions): number {
  return Math.max(options.minWidth, Math.min(width, options.maxWidth));
}

function resolveSidebarDragMaxWidth(input: {
  initialWidth: number;
  rail: HTMLButtonElement;
  resolvedResizable: SidebarResolvedResizableOptions;
  side: "left" | "right";
  sidebarRoot: HTMLElement;
  wrapper: HTMLElement;
}): number {
  const { initialWidth, rail, resolvedResizable, side, sidebarRoot, wrapper } = input;
  let maxWidth = resolvedResizable.maxWidth;
  if (resolvedResizable.resolveMaxWidth) {
    return Math.max(
      resolvedResizable.minWidth,
      Math.min(
        maxWidth,
        resolvedResizable.resolveMaxWidth({
          startWidth: initialWidth,
          rail,
          side,
          sidebarRoot,
          wrapper,
        }),
      ),
    );
  }
  if (!resolvedResizable.shouldAcceptWidth) {
    return maxWidth;
  }
  const upperBound = Number.isFinite(maxWidth)
    ? maxWidth
    : Math.max(
        initialWidth,
        wrapper.parentElement?.clientWidth ?? 0,
        wrapper.clientWidth,
        window.innerWidth,
      );
  const previousSidebarWidth = wrapper.style.getPropertyValue("--sidebar-width");
  maxWidth = resolveResponsiveSidebarWidthPx({
    targetWidthPx: upperBound,
    minWidthPx: resolvedResizable.minWidth,
    maxWidthPx: upperBound,
    acceptsWidth: (candidateWidth) =>
      resolvedResizable.shouldAcceptWidth?.({
        currentWidth: initialWidth,
        nextWidth: candidateWidth,
        rail,
        side,
        sidebarRoot,
        wrapper,
      }) ?? true,
  });
  if (previousSidebarWidth.length > 0) {
    wrapper.style.setProperty("--sidebar-width", previousSidebarWidth);
  } else {
    wrapper.style.removeProperty("--sidebar-width");
  }
  return maxWidth;
}

// Measure widths without the gap's open/close animation masking overflow; settle the probe's width reset before restoring motion.
function probeSidebarWidth(wrapper: HTMLElement, probe: () => boolean): boolean {
  const gap = wrapper.querySelector<HTMLElement>("[data-slot='sidebar-gap']");
  if (!gap) return probe();
  const previousDuration = gap.style.transitionDuration;
  gap.style.transitionDuration = "0ms";
  try {
    return probe();
  } finally {
    gap.getBoundingClientRect();
    gap.style.transitionDuration = previousDuration;
  }
}

function SidebarRail({
  placement: placementProp,
  className,
  onClick,
  onPointerCancel,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  ...props
}: React.ComponentProps<"button"> & {
  placement?: "sidebar-shell" | "content-seam";
}) {
  const { t } = useTranslation();

  const placement = placementProp ?? "sidebar-shell";
  const { open, toggleSidebar } = useSidebar();
  const sidebarInstance = React.useContext(SidebarInstanceContext);
  const side = sidebarInstance?.side ?? "left";
  const isContentSeam = placement === "content-seam";
  const railRef = React.useRef<HTMLButtonElement | null>(null);
  const suppressClickRef = React.useRef(false);
  const resizeStateRef = React.useRef<{
    detachListeners: () => void;
    endGlobalResize: () => void;
    maxWidth: number;
    minWidth: number;
    moved: boolean;
    pointerId: number;
    pendingWidth: number;
    rail: HTMLButtonElement;
    rafId: number | null;
    sidebarContainer: HTMLElement;
    sidebarGap: HTMLElement | null;
    sidebarInset: HTMLElement | null;
    side: "left" | "right";
    startWidth: number;
    startX: number;
    width: number;
    wrapper: HTMLElement;
  } | null>(null);
  const resolvedResizable = sidebarInstance?.resizable ?? null;
  const canResize = resolvedResizable !== null && open;
  const railLabel = canResize ? t("workspace:resizeSidebar") : t("workspace:toggleSidebar");
  const railTitle = canResize ? t("workspace:dragToResizeSidebar") : t("workspace:toggleSidebar");

  const stopResize = React.useCallback(
    (commitPending: boolean) => {
      const resizeState = resizeStateRef.current;
      if (!resizeState) {
        return;
      }
      resizeStateRef.current = null;
      if (resizeState.rafId !== null) {
        window.cancelAnimationFrame(resizeState.rafId);
      }
      resizeState.detachListeners();
      const finalWidth = commitPending ? resizeState.pendingWidth : resizeState.width;
      resizeState.wrapper.style.setProperty("--sidebar-width", `${finalWidth}px`);
      resizeState.sidebarGap?.style.removeProperty("width");
      resizeState.sidebarContainer.style.removeProperty("width");
      resizeState.sidebarInset?.style.removeProperty("--sidebar-width");
      delete resizeState.wrapper.dataset.resizing;
      if (resolvedResizable?.storageKey && typeof window !== "undefined") {
        setLocalStorageItem(resolvedResizable.storageKey, finalWidth, Schema.Finite);
      }
      resolvedResizable?.onResize?.(finalWidth);
      try {
        if (resizeState.rail.hasPointerCapture(resizeState.pointerId)) {
          resizeState.rail.releasePointerCapture(resizeState.pointerId);
        }
      } catch {}
      resizeState.endGlobalResize();
    },
    [resolvedResizable],
  );

  const handlePointerDown = React.useCallback(
    (event: React.PointerEvent<HTMLButtonElement>) => {
      onPointerDown?.(event);
      if (event.defaultPrevented) return;
      if (!resolvedResizable || !open || event.button !== 0) return;

      const wrapper = event.currentTarget.closest<HTMLElement>("[data-slot='sidebar-wrapper']");
      const sidebarRoot =
        event.currentTarget.closest<HTMLElement>("[data-slot='sidebar']") ??
        wrapper?.querySelector<HTMLElement>("[data-slot='sidebar']") ??
        null;
      if (!wrapper || !sidebarRoot) {
        return;
      }

      const sidebarContainer = sidebarRoot.querySelector<HTMLElement>(
        "[data-slot='sidebar-container']",
      );
      if (!sidebarContainer) {
        return;
      }
      const sidebarGap = sidebarRoot.querySelector<HTMLElement>("[data-slot='sidebar-gap']");
      const nextSibling = sidebarRoot.nextElementSibling;
      const sidebarInset =
        nextSibling instanceof HTMLElement && nextSibling.matches("[data-slot='sidebar-inset']")
          ? nextSibling
          : null;

      stopResize(false);

      const rail = event.currentTarget;
      const activeSide = sidebarInstance?.side ?? "left";
      const startWidth = Math.round(sidebarContainer.getBoundingClientRect().width);
      const initialWidth = clampSidebarWidth(startWidth, resolvedResizable);

      wrapper.dataset.resizing = "true";
      const endGlobalResize = beginGlobalPaneResize("col-resize");

      const maxWidth = resolveSidebarDragMaxWidth({
        initialWidth,
        rail,
        resolvedResizable,
        side: activeSide,
        sidebarRoot,
        wrapper,
      });

      const clampedInitialWidth = Math.max(
        resolvedResizable.minWidth,
        Math.min(maxWidth, initialWidth),
      );
      const initialPx = `${clampedInitialWidth}px`;
      if (sidebarGap) sidebarGap.style.width = initialPx;
      sidebarContainer.style.width = initialPx;
      if (sidebarInset) sidebarInset.style.setProperty("--sidebar-width", initialPx);

      event.preventDefault();
      event.stopPropagation();

      const pointerId = event.pointerId;
      try {
        rail.setPointerCapture(pointerId);
      } catch {}

      const flushFrame = () => {
        const active = resizeStateRef.current;
        if (!active) return;
        active.rafId = null;
        const nextWidth = active.pendingWidth;
        if (nextWidth === active.width) return;
        const widthPx = `${nextWidth}px`;
        if (active.sidebarGap) active.sidebarGap.style.width = widthPx;
        active.sidebarContainer.style.width = widthPx;
        if (active.sidebarInset) {
          active.sidebarInset.style.setProperty("--sidebar-width", widthPx);
        }
        active.width = nextWidth;
      };

      const onWindowPointerMove = (moveEvent: PointerEvent) => {
        const active = resizeStateRef.current;
        if (!active || active.pointerId !== moveEvent.pointerId) return;
        if (moveEvent.buttons === 0) {
          suppressClickRef.current = active.moved;
          stopResize(false);
          return;
        }
        moveEvent.preventDefault();
        const delta =
          active.side === "right"
            ? active.startX - moveEvent.clientX
            : moveEvent.clientX - active.startX;
        if (Math.abs(delta) > 2) {
          active.moved = true;
        }
        active.pendingWidth = Math.max(
          active.minWidth,
          Math.min(active.maxWidth, Math.round(active.startWidth + delta)),
        );
        if (active.rafId === null) {
          active.rafId = window.requestAnimationFrame(flushFrame);
        }
      };

      const onWindowPointerUp = (upEvent: PointerEvent) => {
        const active = resizeStateRef.current;
        if (!active || active.pointerId !== upEvent.pointerId) return;
        upEvent.preventDefault();
        suppressClickRef.current = active.moved;
        stopResize(true);
      };

      const onWindowPointerCancel = (cancelEvent: PointerEvent) => {
        const active = resizeStateRef.current;
        if (!active || active.pointerId !== cancelEvent.pointerId) return;
        cancelEvent.preventDefault();
        suppressClickRef.current = active.moved;
        stopResize(false);
      };

      const onWindowBlur = () => {
        const active = resizeStateRef.current;
        if (!active) return;
        suppressClickRef.current = active.moved;
        stopResize(false);
      };

      const listenerController = new AbortController();
      // react-doctor-disable-next-line react-doctor/effect-needs-cleanup
      window.addEventListener("pointermove", onWindowPointerMove, {
        capture: true,
        signal: listenerController.signal,
      });
      window.addEventListener("pointerup", onWindowPointerUp, {
        capture: true,
        signal: listenerController.signal,
      });
      window.addEventListener("pointercancel", onWindowPointerCancel, {
        capture: true,
        signal: listenerController.signal,
      });
      window.addEventListener("blur", onWindowBlur, { signal: listenerController.signal });

      resizeStateRef.current = {
        detachListeners: () => {
          listenerController.abort();
        },
        endGlobalResize,
        maxWidth,
        minWidth: resolvedResizable.minWidth,
        moved: false,
        pointerId,
        pendingWidth: clampedInitialWidth,
        rail,
        rafId: null,
        sidebarContainer,
        sidebarGap,
        sidebarInset,
        side: activeSide,
        startWidth: clampedInitialWidth,
        startX: event.clientX,
        width: clampedInitialWidth,
        wrapper,
      };
    },
    [onPointerDown, open, resolvedResizable, sidebarInstance?.side, stopResize],
  );

  const handlePointerMove = React.useCallback(
    (event: React.PointerEvent<HTMLButtonElement>) => {
      onPointerMove?.(event);
    },
    [onPointerMove],
  );

  const handlePointerUp = (event: React.PointerEvent<HTMLButtonElement>) => {
    onPointerUp?.(event);
  };

  const handlePointerCancel = (event: React.PointerEvent<HTMLButtonElement>) => {
    onPointerCancel?.(event);
  };

  const handleClick = (event: React.MouseEvent<HTMLButtonElement>) => {
    onClick?.(event);
    if (event.defaultPrevented) return;
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      event.preventDefault();
      return;
    }
    if (resolvedResizable && open) {
      event.preventDefault();
      return;
    }
    toggleSidebar();
  };

  React.useLayoutEffect(() => {
    if (!resolvedResizable || typeof window === "undefined") return;
    const rail = railRef.current;
    if (!rail) return;
    const wrapper = rail.closest<HTMLElement>("[data-slot='sidebar-wrapper']");
    if (!wrapper) return;

    const syncWidth = () => {
      if (resizeStateRef.current !== null) return;
      const storedWidth = resolvedResizable.storageKey
        ? getLocalStorageItem(resolvedResizable.storageKey, Schema.Finite)
        : null;
      const inlineWidthRaw = wrapper.style.getPropertyValue("--sidebar-width").trim();
      const inlineWidth = inlineWidthRaw.endsWith("px")
        ? Number.parseFloat(inlineWidthRaw)
        : Number.NaN;
      const targetWidth =
        storedWidth !== null
          ? clampSidebarWidth(storedWidth, resolvedResizable)
          : Number.isFinite(inlineWidth)
            ? clampSidebarWidth(inlineWidth, resolvedResizable)
            : null;
      if (targetWidth === null) return;
      const sidebarRoot =
        rail.closest<HTMLElement>("[data-slot='sidebar']") ??
        wrapper.querySelector<HTMLElement>("[data-slot='sidebar']");
      if (!sidebarRoot) return;
      const currentWidth =
        sidebarRoot
          .querySelector<HTMLElement>("[data-slot='sidebar-container']")
          ?.getBoundingClientRect().width ?? targetWidth;
      const nextWidth = resolvedResizable.shouldAcceptWidth
        ? resolveResponsiveSidebarWidthPx({
            targetWidthPx: targetWidth,
            minWidthPx: resolvedResizable.minWidth,
            maxWidthPx: resolvedResizable.maxWidth,
            acceptsWidth: (candidateWidth) =>
              probeSidebarWidth(
                wrapper,
                () =>
                  resolvedResizable.shouldAcceptWidth?.({
                    currentWidth,
                    nextWidth: candidateWidth,
                    rail,
                    side,
                    sidebarRoot,
                    wrapper,
                  }) ?? true,
              ),
          })
        : targetWidth;
      wrapper.style.setProperty("--sidebar-width", `${nextWidth}px`);
      resolvedResizable.onResize?.(nextWidth);
    };

    const deferred = createResizeDragDeferral(syncWidth);
    syncWidth();
    if (typeof ResizeObserver === "undefined") {
      return () => deferred.dispose();
    }
    const observer = new ResizeObserver(deferred.run);
    observer.observe(wrapper);
    return () => {
      observer.disconnect();
      deferred.dispose();
    };
  }, [resolvedResizable, side]);

  React.useEffect(() => {
    return () => {
      const resizeState = resizeStateRef.current;
      if (!resizeState) return;
      resizeStateRef.current = null;
      if (resizeState.rafId !== null) {
        window.cancelAnimationFrame(resizeState.rafId);
      }
      resizeState.detachListeners();
      resizeState.sidebarGap?.style.removeProperty("width");
      resizeState.sidebarContainer.style.removeProperty("width");
      resizeState.sidebarInset?.style.removeProperty("--sidebar-width");
      delete resizeState.wrapper.dataset.resizing;
      resizeState.endGlobalResize();
    };
  }, []);

  return (
    <button
      aria-label={railLabel}
      className={cn(
        isContentSeam
          ? [
              /* This rail lives outside <Sidebar>, so in-data-[side] cursor variants never match; set the cursor directly. */
              "absolute inset-y-0 z-[25] hidden w-4 sm:flex",
              canResize ? "cursor-col-resize" : "cursor-pointer",
              side === "left" ? "left-0 -translate-x-1/2" : "right-0 translate-x-1/2",
            ]
          : [
              "-translate-x-1/2 group-data-[side=left]:-right-4 absolute inset-y-0 z-20 hidden w-4 transition-all ease-linear after:absolute after:inset-y-0 after:left-1/2 after:w-[2px] after:-translate-x-1/2 after:bg-transparent after:transition-colors hover:after:bg-sidebar-border group-data-[side=right]:left-0 sm:flex [[data-collapsible=offcanvas][data-state=collapsed]_&]:pointer-events-none",
              "in-data-[side=left]:cursor-w-resize in-data-[side=right]:cursor-e-resize",
              "[[data-side=left][data-state=collapsed]_&]:cursor-e-resize [[data-side=right][data-state=collapsed]_&]:cursor-w-resize",
              "group-data-[collapsible=offcanvas]:translate-x-0 group-data-[collapsible=offcanvas]:after:left-full",
              "[[data-side=left][data-collapsible=offcanvas]_&]:-right-2",
              "[[data-side=right][data-collapsible=offcanvas]_&]:-left-2",
            ],
        className,
      )}
      data-sidebar="rail"
      data-placement={placement}
      data-slot="sidebar-rail"
      onClick={handleClick}
      onPointerCancel={handlePointerCancel}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      ref={railRef}
      tabIndex={-1}
      title={railTitle}
      type="button"
      {...props}
    />
  );
}

function SidebarInset({
  className,
  children,
  surfaceClassName,
  ...props
}: React.ComponentProps<"main"> & {
  surfaceClassName?: string;
}) {
  return (
    <main
      className={cn(
        "relative flex min-h-0 min-w-0 w-full flex-1 flex-col bg-transparent",
        "md:peer-data-[variant=sidebar]:peer-data-[side=left]:peer-data-[state=expanded]:-ms-[var(--sidebar-width)]",
        "md:peer-data-[variant=sidebar]:peer-data-[side=left]:peer-data-[state=expanded]:w-[calc(100%+var(--sidebar-width))]",
        "md:peer-data-[variant=sidebar]:peer-data-[side=left]:peer-data-[state=expanded]:ps-[var(--sidebar-width)]",
        "md:peer-data-[variant=inset]:peer-data-[state=collapsed]:ms-2 md:peer-data-[variant=inset]:m-2 md:peer-data-[variant=inset]:ms-0 md:peer-data-[variant=inset]:rounded-xl md:peer-data-[variant=inset]:shadow-sm/5",
        className,
      )}
      data-slot="sidebar-inset"
      {...props}
    >
      <div
        className={cn(
          "flex min-h-0 min-w-0 flex-1 flex-col text-inherit",
          surfaceClassName ?? "bg-background",
        )}
        data-slot="sidebar-inset-surface"
      >
        {children}
      </div>
    </main>
  );
}

function SidebarInput({ className, ...props }: React.ComponentProps<typeof Input>) {
  return (
    <Input
      className={cn("h-8 w-full bg-background shadow-none", className)}
      data-sidebar="input"
      data-slot="sidebar-input"
      {...props}
    />
  );
}

function SidebarHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      className={cn("flex flex-col gap-2 p-2", className)}
      data-sidebar="header"
      data-slot="sidebar-header"
      {...props}
    />
  );
}

function SidebarFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      className={cn("flex flex-col gap-2 p-2", className)}
      data-sidebar="footer"
      data-slot="sidebar-footer"
      {...props}
    />
  );
}

function SidebarSeparator({ className, ...props }: React.ComponentProps<typeof Separator>) {
  return (
    <Separator
      className={cn("mx-2 w-auto bg-sidebar-border", className)}
      data-sidebar="separator"
      data-slot="sidebar-separator"
      {...props}
    />
  );
}

function SidebarContent({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <ScrollArea hideScrollbars scrollFade className="h-auto min-h-0 flex-1">
      <div
        className={cn(
          "flex w-full min-w-0 flex-col gap-2 group-data-[collapsible=icon]:overflow-hidden",
          className,
        )}
        data-sidebar="content"
        data-slot="sidebar-content"
        {...props}
      />
    </ScrollArea>
  );
}

function SidebarGroup({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      className={cn("relative flex w-full min-w-0 flex-col p-2", className)}
      data-sidebar="group"
      data-slot="sidebar-group"
      {...props}
    />
  );
}

function SidebarGroupLabel({ className, render, ...props }: useRender.ComponentProps<"div">) {
  const defaultProps = {
    className: cn(
      "flex h-8 shrink-0 items-center rounded-lg px-2 font-medium text-sidebar-foreground text-ui leading-snug outline-hidden ring-ring/60 transition-[margin,opacity] duration-200 ease-linear focus-visible:ring-1 [&>svg]:size-4 [&>svg]:shrink-0",
      "group-data-[collapsible=icon]:-mt-8 group-data-[collapsible=icon]:opacity-0",
      className,
    ),
    "data-sidebar": "group-label",
    "data-slot": "sidebar-group-label",
  };

  return useRender({
    defaultTagName: "div",
    props: mergeProps(defaultProps, props),
    render,
  });
}

function SidebarGroupAction({ className, render, ...props }: useRender.ComponentProps<"button">) {
  const defaultProps = {
    className: cn(
      "absolute top-3.5 right-3 flex aspect-square w-5 items-center justify-center rounded-lg p-0 text-sidebar-foreground outline-hidden ring-ring/60 transition-transform hover:bg-[var(--sidebar-accent)] focus-visible:ring-1 [&>svg:not([class*='size-'])]:size-4 [&>svg]:shrink-0",
      "after:-inset-2 after:absolute md:after:hidden",
      "group-data-[collapsible=icon]:hidden",
      className,
    ),
    "data-sidebar": "group-action",
    "data-slot": "sidebar-group-action",
  };

  return useRender({
    defaultTagName: "button",
    props: mergeProps(defaultProps, props),
    render,
  });
}

function SidebarGroupContent({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      className={cn("w-full text-ui leading-snug", className)}
      data-sidebar="group-content"
      data-slot="sidebar-group-content"
      {...props}
    />
  );
}

function SidebarMenu({ className, ...props }: React.ComponentProps<"ul">) {
  return (
    <ul
      className={cn("flex w-full min-w-0 flex-col gap-1", className)}
      data-sidebar="menu"
      data-slot="sidebar-menu"
      {...props}
    />
  );
}

function SidebarMenuItem({ className, ...props }: React.ComponentProps<"li">) {
  return (
    <li
      className={cn("group/menu-item relative", className)}
      data-sidebar="menu-item"
      data-slot="sidebar-menu-item"
      {...props}
    />
  );
}

const sidebarMenuButtonVariants = cva(
  "peer/menu-button flex w-full cursor-pointer items-center gap-2 overflow-hidden rounded-xl p-2 text-left text-ui-lg leading-snug outline-hidden ring-ring/60 transition-[width,height,padding] hover:bg-[var(--sidebar-accent)] focus-visible:ring-1 active:bg-[var(--sidebar-accent-active)] active:text-[var(--sidebar-accent-foreground)] disabled:pointer-events-none disabled:opacity-50 menu-item-has-action:pe-8 aria-disabled:pointer-events-none aria-disabled:opacity-50 data-[active=true]:bg-[var(--sidebar-selected)] data-[active=true]:text-[var(--sidebar-accent-foreground)] data-[state=open]:hover:bg-[var(--sidebar-accent)] group-data-[collapsible=icon]:size-8! group-data-[collapsible=icon]:p-2! [&>span:last-child]:truncate [&>svg:not([class*='size-'])]:size-4 [&>svg]:shrink-0",
  {
    defaultVariants: {
      size: "default",
      variant: "default",
    },
    variants: {
      size: {
        default: "h-8 text-ui-lg leading-snug",
        lg: "h-12 text-ui-lg leading-snug group-data-[collapsible=icon]:p-0!",
        sm: "h-7 text-ui leading-snug",
      },
      variant: {
        default: "hover:bg-[var(--sidebar-accent)]",
        outline:
          "bg-background shadow-[0_0_0_1px_var(--sidebar-border)] hover:bg-[var(--sidebar-accent)] hover:shadow-[0_0_0_1px_var(--sidebar-border)]",
      },
    },
  },
);

function SidebarMenuButton({
  isActive: isActiveProp,
  variant: variantProp,
  size: sizeProp,
  tooltip,
  className,
  render,
  ...props
}: useRender.ComponentProps<"button"> & {
  isActive?: boolean;
  tooltip?: string | React.ComponentProps<typeof TooltipPopup>;
} & VariantProps<typeof sidebarMenuButtonVariants>) {
  const isActive = isActiveProp ?? false;
  // cva VariantProps admit an explicit null meaning defaults; only undefined may fall back, so ?? would change behavior.
  const variant = variantProp === undefined ? "default" : variantProp;
  const size = sizeProp === undefined ? "default" : sizeProp;
  const { isMobile, state } = useSidebar();

  const defaultProps = {
    className: cn(sidebarMenuButtonVariants({ size, variant }), className),
    "data-active": isActive,
    "data-sidebar": "menu-button",
    "data-size": size,
    "data-slot": "sidebar-menu-button",
  };

  const buttonProps = mergeProps<"button">(defaultProps, props);

  const buttonElement = useRender({
    defaultTagName: "button",
    props: buttonProps,
    render,
  });

  if (!tooltip) {
    return buttonElement;
  }

  if (typeof tooltip === "string") {
    tooltip = {
      children: tooltip,
    };
  }

  return (
    <Tooltip>
      <TooltipTrigger render={buttonElement as React.ReactElement<Record<string, unknown>>} />
      <TooltipPopup
        align="center"
        hidden={state !== "collapsed" || isMobile}
        side="right"
        {...tooltip}
      />
    </Tooltip>
  );
}

function SidebarMenuBadge({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "pointer-events-none absolute right-1 flex h-5 min-w-5 select-none items-center justify-center rounded-lg px-1 font-medium text-sidebar-foreground text-ui leading-snug tabular-nums",
        "peer-data-[active=true]/menu-button:text-[var(--sidebar-accent-foreground)]",
        "peer-data-[size=sm]/menu-button:top-1",
        "peer-data-[size=default]/menu-button:top-1.5",
        "peer-data-[size=lg]/menu-button:top-2.5",
        "group-data-[collapsible=icon]:hidden",
        className,
      )}
      data-sidebar="menu-badge"
      data-slot="sidebar-menu-badge"
      {...props}
    />
  );
}

function SidebarMenuSkeleton({
  className,
  showIcon: showIconProp,
  ...props
}: React.ComponentProps<"div"> & {
  showIcon?: boolean;
}) {
  const showIcon = showIconProp ?? false;
  const [width] = React.useState(() => `${Math.floor(Math.random() * 40) + 50}%`);

  return (
    <div
      className={cn("flex h-8 items-center gap-2 rounded-lg px-2", className)}
      data-sidebar="menu-skeleton"
      data-slot="sidebar-menu-skeleton"
      {...props}
    >
      {showIcon && <Skeleton className="size-4 rounded-lg" data-sidebar="menu-skeleton-icon" />}
      <Skeleton
        className="h-4 max-w-(--skeleton-width) flex-1"
        data-sidebar="menu-skeleton-text"
        style={
          {
            "--skeleton-width": width,
          } as React.CSSProperties
        }
      />
    </div>
  );
}

function SidebarMenuSub({ className, ...props }: React.ComponentProps<"ul">) {
  return (
    <ul
      className={cn(
        "mx-3.5 flex min-w-0 translate-x-px flex-col gap-1 border-sidebar-border border-l px-2.5 py-0.5",
        "group-data-[collapsible=icon]:hidden",
        className,
      )}
      data-sidebar="menu-sub"
      data-slot="sidebar-menu-sub"
      {...props}
    />
  );
}

function SidebarMenuSubItem({ className, ...props }: React.ComponentProps<"li">) {
  return (
    <li
      className={cn("group/menu-sub-item relative", className)}
      data-sidebar="menu-sub-item"
      data-slot="sidebar-menu-sub-item"
      {...props}
    />
  );
}

function SidebarMenuSubButton({
  size: sizeProp,
  isActive: isActiveProp,
  className,
  render,
  ...props
}: useRender.ComponentProps<"a"> & {
  size?: "sm" | "md";
  isActive?: boolean;
}) {
  const size = sizeProp ?? "md";
  const isActive = isActiveProp ?? false;
  const defaultProps = {
    className: cn(
      "-translate-x-px flex h-7 min-w-0 cursor-pointer items-center gap-2 overflow-hidden rounded-lg px-2 text-sidebar-foreground outline-hidden ring-ring/60 hover:bg-[var(--sidebar-accent)] focus-visible:ring-1 active:bg-[var(--sidebar-accent-active)] active:text-[var(--sidebar-accent-foreground)] disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50 [&>span:last-child]:truncate [&>svg:not([class*='size-'])]:size-4 [&>svg]:shrink-0",
      "data-[active=true]:bg-[var(--sidebar-selected)] data-[active=true]:text-[var(--sidebar-accent-foreground)]",
      size === "sm" && "text-ui leading-snug",
      size === "md" && "text-ui-lg leading-snug",
      "group-data-[collapsible=icon]:hidden",
      className,
    ),
    "data-active": isActive,
    "data-sidebar": "menu-sub-button",
    "data-size": size,
    "data-slot": "sidebar-menu-sub-button",
  };

  return useRender({
    defaultTagName: "a",
    props: mergeProps<"a">(defaultProps, props),
    render,
  });
}

export {
  probeSidebarWidth,
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeaderTrigger,
  SidebarHeader,
  SidebarInput,
  SidebarInstanceProvider,
  SidebarInset,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSkeleton,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarProvider,
  SidebarRail,
  SidebarSeparator,
  SidebarTrigger,
  SIDEBAR_OFFCANVAS_MOTION_CLASS,
  SIDEBAR_OFFCANVAS_MOTION_SUPPRESSED_CLASS,
  useOptionalSidebar,
  useSidebar,
};

export type { SidebarResizableOptions };
