import type { ProjectId } from "@synara/contracts";
import { Schema } from "effect";
import {
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  useRef,
  useState,
} from "react";

import { getLocalStorageItem, setLocalStorageItem } from "~/hooks/useLocalStorage";
import { useTranslation } from "~/i18n";
import { SINGLE_CHAT_PANE_SCOPE_ID } from "~/lib/chatPaneScope";
import {
  attachPanelPointerOverlaySession,
  canComposerHandlePanelWidth,
  createPanelResizeOverlay,
  removePanelResizeOverlay,
} from "~/lib/panelResize";
import { cn } from "~/lib/utils";

import { noopChatSurfaceAction } from "../ChatThreadSurfacePrimitives";
import { CHAT_BACKGROUND_CLASS_NAME } from "../composerPickerStyles";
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

  const paneStyle: CSSProperties | undefined =
    fit === "side-by-side"
      ? {
          width: `${paneWidth}px`,
          minWidth: HUB_WORKER_PANE_MIN_WIDTH_PX,
          maxWidth: `calc(100% - ${HUB_WORKER_ORCHESTRATOR_MIN_WIDTH_PX}px)`,
        }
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
                CHAT_BACKGROUND_CLASS_NAME,
              )
            : fit === "overlay"
              ? cn(
                  "absolute inset-y-0 right-0 z-30 border-l border-[var(--app-surface-divider)] bg-[var(--app-content-surface,var(--color-background-surface))] shadow-[-12px_0_32px_oklch(0_0_0/0.16)] dark:shadow-[-16px_0_40px_rgba(0,0,0,0.45)]",
                  mountedAsOverlay &&
                    "transition-[transform,opacity] duration-200 ease-out starting:translate-x-4 starting:opacity-0 motion-reduce:transition-none motion-reduce:starting:translate-x-0",
                )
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
        {children}
      </aside>
    </>
  );
}
