import type { ProjectId } from "@synara/contracts";
import { Schema } from "effect";
import {
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";

import { getLocalStorageItem, setLocalStorageItem } from "~/hooks/useLocalStorage";
import { useTranslation } from "~/i18n";
import { SINGLE_CHAT_PANE_SCOPE_ID } from "~/lib/chatPaneScope";
import {
  attachPanelPointerOverlaySession,
  beginGlobalPaneResize,
  canComposerHandlePanelWidth,
  createPanelResizeOverlay,
  removePanelResizeOverlay,
  resolveComposerMaxPanelWidth,
} from "~/lib/panelResize";
import { cn } from "~/lib/utils";

import { PANE_SURFACE_CLASS_NAME } from "~/surfaceStyles";
import { noopChatSurfaceAction } from "../ChatThreadSurfacePrimitives";
import {
  clampHubWorkerPaneWidth,
  HUB_WORKER_ORCHESTRATOR_MIN_WIDTH_PX,
  HUB_WORKER_PANE_DEFAULT_WIDTH_PX,
  HUB_WORKER_PANE_MIN_WIDTH_PX,
  type HubWorkerFit,
} from "./hubWorkerPane.logic";

const HUB_WORKER_WIDTH_STORAGE_KEY_PREFIX = "hub_worker_pane_width";

export interface HubRightPaneShellProps {
  readonly projectId: ProjectId;
  readonly ariaLabel: string;
  readonly fit: HubWorkerFit;
  readonly isFocused: boolean;
  readonly onFocus: () => void;
  readonly onClose: () => void;
  readonly children: ReactNode;
}

export function HubRightPaneShell({
  projectId,
  ariaLabel,
  fit,
  isFocused,
  onFocus,
  onClose,
  children,
}: HubRightPaneShellProps) {
  const { t } = useTranslation();
  const paneRef = useRef<HTMLElement>(null);
  const abortResizeRef = useRef<(() => void) | null>(null);
  useEffect(() => () => abortResizeRef.current?.(), []);
  const [mountedAsOverlay] = useState(() => fit === "overlay");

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
        pane.style.setProperty("--hub-right-pane-width", `${width}px`);
      },
      resetWidth: () => {
        pane.style.setProperty("--hub-right-pane-width", `${paneWidth}px`);
      },
    });
    if (!orchestratorFits) return false;
    pane.style.setProperty("--hub-right-pane-width", `${nextWidth}px`);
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
    if (!pane || !parent || fit !== "side-by-side" || event.button !== 0) return;

    event.preventDefault();
    event.stopPropagation();
    abortResizeRef.current?.();

    const startX = event.clientX;
    const startWidth = pane.getBoundingClientRect().width;
    const containerWidth = parent.clientWidth;
    const layoutMaxWidth = clampHubWorkerPaneWidth({
      requestedWidthPx: containerWidth,
      containerWidthPx: containerWidth,
    });
    const maxWidth = resolveComposerMaxPanelWidth({
      startWidth,
      minWidth: HUB_WORKER_PANE_MIN_WIDTH_PX,
      maxWidth: layoutMaxWidth,
      paneScopeId: SINGLE_CHAT_PANE_SCOPE_ID,
    });

    pane.dataset.resizing = "true";
    const endGlobalResize = beginGlobalPaneResize("col-resize");
    const resizeOverlay = createPanelResizeOverlay("col-resize");
    let detachPointerSession: () => void = noopChatSurfaceAction;
    let appliedWidth = startWidth;
    let pendingWidth = startWidth;
    let rafId: number | null = null;
    let finished = false;

    const flushWidth = () => {
      rafId = null;
      if (pendingWidth === appliedWidth) return;
      pane.style.setProperty("--hub-right-pane-width", `${pendingWidth}px`);
      appliedWidth = pendingWidth;
    };

    const onPointerMove = (moveEvent: PointerEvent) => {
      const delta = startX - moveEvent.clientX;
      pendingWidth = Math.max(
        HUB_WORKER_PANE_MIN_WIDTH_PX,
        Math.min(maxWidth, Math.round(startWidth + delta)),
      );
      if (rafId === null) {
        rafId = window.requestAnimationFrame(flushWidth);
      }
    };

    const finish = (commitPending: boolean) => {
      if (finished) return;
      finished = true;
      abortResizeRef.current = null;
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      if (commitPending) {
        flushWidth();
      }
      detachPointerSession();
      removePanelResizeOverlay(resizeOverlay);
      delete pane.dataset.resizing;
      const finalWidth = commitPending ? pendingWidth : appliedWidth;
      pane.style.setProperty("--hub-right-pane-width", `${finalWidth}px`);
      setWidthState({ key: widthStorageKey, value: finalWidth });
      setLocalStorageItem(widthStorageKey, finalWidth, Schema.Finite);
      endGlobalResize();
    };

    abortResizeRef.current = () => finish(false);
    detachPointerSession = attachPanelPointerOverlaySession(resizeOverlay, {
      onMove: onPointerMove,
      onRelease: () => finish(true),
      onAbort: () => finish(false),
      captureElement: event.currentTarget,
      pointerId: event.pointerId,
    });
  };

  const paneStyle: CSSProperties | undefined =
    fit === "side-by-side"
      ? ({
          "--hub-right-pane-width": `${paneWidth}px`,
          width: "var(--hub-right-pane-width)",
          minWidth: HUB_WORKER_PANE_MIN_WIDTH_PX,
          maxWidth: `calc(100% - ${HUB_WORKER_ORCHESTRATOR_MIN_WIDTH_PX}px)`,
        } as CSSProperties)
      : fit === "overlay"
        ? {
            width: `min(${paneWidth}px, calc(100% - 3rem))`,
          }
        : undefined;

  return (
    <>
      {fit === "overlay" ? (
        <button
          type="button"
          className={cn(
            "absolute inset-0 z-20 cursor-default bg-black/25 backdrop-blur-[1px] dark:bg-black/45",
            mountedAsOverlay &&
              "transition-opacity duration-200 ease-out starting:opacity-0 motion-reduce:transition-none",
          )}
          aria-label={t("workspace:hubCloseThreadPane")}
          tabIndex={-1}
          onClick={onClose}
        />
      ) : null}
      <aside
        ref={paneRef}
        aria-label={ariaLabel}
        data-hub-worker-pane=""
        data-hub-worker-fit={fit}
        data-split-pane-focused={isFocused ? "true" : undefined}
        className={cn(
          "isolate flex h-full min-h-0 min-w-0 flex-col overflow-hidden text-foreground",
          fit === "side-by-side"
            ? cn(
                "relative flex-none border-l border-[var(--app-surface-divider)]",
                PANE_SURFACE_CLASS_NAME,
              )
            : fit === "overlay"
              ? cn(
                  "absolute inset-y-0 right-0 z-30 border-l border-[var(--app-surface-divider)] bg-[var(--app-pane-surface-opaque,var(--color-background-surface))] shadow-[-12px_0_32px_rgba(17,19,24,0.16)] dark:shadow-[-16px_0_40px_rgba(0,0,0,0.45)]",
                  mountedAsOverlay &&
                    "transition-[transform,opacity] duration-200 ease-out starting:translate-x-4 starting:opacity-0 motion-reduce:transition-none motion-reduce:starting:translate-x-0",
                )
              : "absolute inset-0 z-30 w-full bg-[var(--app-pane-surface-opaque,var(--color-background-surface))]",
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
        {children}
      </aside>
    </>
  );
}
