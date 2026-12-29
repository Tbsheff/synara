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
import { PANE_REVEAL_FROM_RIGHT_CLASS, PANE_REVEAL_MOTION_CLASS } from "~/lib/disclosureMotion";
import {
  canComposerHandlePanelWidth,
  resolveComposerMaxPanelWidth,
  startRightPanelResize,
} from "~/lib/panelResize";
import { cn } from "~/lib/utils";

import {
  clampHubWorkerPaneWidth,
  HUB_WORKER_ORCHESTRATOR_MIN_WIDTH_PX,
  HUB_WORKER_PANE_DEFAULT_WIDTH_PX,
  HUB_WORKER_PANE_MIN_WIDTH_PX,
  type HubWorkerFit,
  resolveHubPaneKeyboardWidth,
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

  const resizeByKey = (key: string, shiftKey: boolean) => {
    const containerWidthPx = paneRef.current?.parentElement?.clientWidth;
    if (containerWidthPx === undefined) return false;
    const nextWidth = resolveHubPaneKeyboardWidth({
      key,
      shiftKey,
      widthPx: paneWidth,
      minWidthPx: HUB_WORKER_PANE_MIN_WIDTH_PX,
      maxWidthPx: containerWidthPx - HUB_WORKER_ORCHESTRATOR_MIN_WIDTH_PX,
      halfWidthPx: containerWidthPx / 2,
    });
    if (nextWidth === null) return false;
    applyResizedWidth(nextWidth);
    return true;
  };

  const handleResizeKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (resizeByKey(event.key, event.shiftKey)) event.preventDefault();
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

    abortResizeRef.current = startRightPanelResize({
      panel: pane,
      handle: event.currentTarget,
      pointerId: event.pointerId,
      startX,
      startWidth,
      minWidth: HUB_WORKER_PANE_MIN_WIDTH_PX,
      maxWidth,
      property: "--hub-right-pane-width",
      onFinish: (width) => {
        abortResizeRef.current = null;
        setWidthState({ key: widthStorageKey, value: width });
        setLocalStorageItem(widthStorageKey, width, Schema.Finite);
      },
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
              "transition-opacity duration-180 ease-[cubic-bezier(0.23,1,0.32,1)] starting:opacity-0 motion-reduce:transition-none motion-reduce:starting:opacity-100",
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
          "isolate flex h-full min-h-0 min-w-0 flex-col overflow-hidden bg-hub-bg text-foreground",
          fit === "side-by-side"
            ? cn(
                "relative flex-none border-l border-hub-line",
                PANE_REVEAL_MOTION_CLASS,
                PANE_REVEAL_FROM_RIGHT_CLASS,
              )
            : fit === "overlay"
              ? cn(
                  "absolute inset-y-0 right-0 z-30 border-l border-[var(--app-surface-divider)] bg-[var(--app-pane-surface-opaque,var(--color-background-surface))] shadow-[-12px_0_32px_rgba(17,19,24,0.16)] dark:shadow-[-16px_0_40px_rgba(0,0,0,0.45)]",
                  mountedAsOverlay &&
                    cn(
                      PANE_REVEAL_MOTION_CLASS,
                      "translate-none opacity-100 starting:translate-x-3 starting:opacity-0 motion-reduce:starting:translate-x-0 motion-reduce:starting:opacity-100",
                    ),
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
            aria-label={t("workspace:resizeSidebar")}
            aria-valuemin={HUB_WORKER_PANE_MIN_WIDTH_PX}
            aria-valuenow={Math.round(paneWidth)}
            className="absolute inset-y-0 left-0 z-20 w-2 touch-none cursor-col-resize after:pointer-events-none after:absolute after:inset-y-0 after:left-0 after:w-px after:bg-hub-accent after:opacity-0 after:transition-opacity after:duration-60 hover:after:opacity-100 hover:after:delay-60 focus-visible:outline-hidden focus-visible:after:w-[3px] focus-visible:after:opacity-100 motion-reduce:after:transition-none [[data-resizing=true]_&]:after:w-[3px] [[data-resizing=true]_&]:after:opacity-100"
            onPointerDown={startResize}
            onKeyDown={handleResizeKeyDown}
            onDoubleClick={() => resizeByKey("Enter", false)}
          />
        ) : null}
        {children}
      </aside>
    </>
  );
}
