import { SINGLE_CHAT_PANE_SCOPE_ID } from "./chatPaneScope";
import { findNearestMeasurableAncestor } from "./domLayout";
import { notifyNativeSurfaceOcclusionChange } from "./nativeSurfaceOcclusion";

const COMPOSER_COMPACT_MIN_LEFT_CONTROLS_WIDTH_PX = 160;

let activePaneResizeCount = 0;
let savedBodyCursor = "";
let savedBodyUserSelect = "";
const paneResizeEndListeners = new Set<() => void>();

export function isPaneResizing(): boolean {
  return activePaneResizeCount > 0;
}

export function onPaneResizeEnd(listener: () => void): () => void {
  paneResizeEndListeners.add(listener);
  return () => {
    paneResizeEndListeners.delete(listener);
  };
}

export function createResizeDragDeferral(callback: () => void): {
  readonly run: () => void;
  readonly dispose: () => void;
} {
  let pendingAfterDrag = false;
  const unsubscribe = onPaneResizeEnd(() => {
    if (!pendingAfterDrag) return;
    pendingAfterDrag = false;
    callback();
  });
  return {
    run: () => {
      if (isPaneResizing()) {
        pendingAfterDrag = true;
        return;
      }
      callback();
    },
    dispose: () => {
      pendingAfterDrag = false;
      unsubscribe();
    },
  };
}

export function beginGlobalPaneResize(cursor = "col-resize"): () => void {
  const hasDocument = typeof document !== "undefined";
  if (activePaneResizeCount === 0) {
    if (hasDocument) {
      savedBodyCursor = document.body.style.cursor;
      savedBodyUserSelect = document.body.style.userSelect;
      document.documentElement.dataset.paneResizing = "true";
      document.body.style.cursor = cursor;
      document.body.style.userSelect = "none";
    }
  } else if (hasDocument) {
    document.body.style.cursor = cursor;
  }
  activePaneResizeCount += 1;

  let ended = false;
  return () => {
    if (ended) return;
    ended = true;
    activePaneResizeCount = Math.max(0, activePaneResizeCount - 1);
    if (activePaneResizeCount === 0) {
      if (typeof document !== "undefined") {
        delete document.documentElement.dataset.paneResizing;
        document.body.style.cursor = savedBodyCursor;
        document.body.style.userSelect = savedBodyUserSelect;
      }
      const listeners = [...paneResizeEndListeners];
      for (const listener of listeners) {
        listener();
      }
    }
  };
}

function readComposerMetrics(paneScopeId: string): {
  composerForm: HTMLElement;
  composerViewport: HTMLElement;
  viewportContentWidth: number;
  minimumComposerWidth: number;
} | null {
  const composerForm = findComposerForm(paneScopeId);
  if (!composerForm) return null;

  // The form can sit in boxless display:contents wrappers; measuring those as the viewport would reject every width and freeze resizing.
  const composerViewport = findNearestMeasurableAncestor(composerForm);
  if (!composerViewport) return null;

  const viewportStyle = window.getComputedStyle(composerViewport);
  const viewportPaddingLeft = Number.parseFloat(viewportStyle.paddingLeft) || 0;
  const viewportPaddingRight = Number.parseFloat(viewportStyle.paddingRight) || 0;
  const viewportContentWidth = Math.max(
    0,
    composerViewport.clientWidth - viewportPaddingLeft - viewportPaddingRight,
  );
  const composerFooter = composerForm.querySelector<HTMLElement>(
    "[data-chat-composer-footer='true']",
  );
  const composerRightActions = composerForm.querySelector<HTMLElement>(
    "[data-chat-composer-actions='right']",
  );
  const composerRightActionsWidth = composerRightActions?.getBoundingClientRect().width ?? 0;
  const composerFooterGap = composerFooter
    ? Number.parseFloat(window.getComputedStyle(composerFooter).columnGap) ||
      Number.parseFloat(window.getComputedStyle(composerFooter).gap) ||
      0
    : 0;
  const minimumComposerWidth =
    COMPOSER_COMPACT_MIN_LEFT_CONTROLS_WIDTH_PX + composerRightActionsWidth + composerFooterGap;

  return {
    composerForm,
    composerViewport,
    viewportContentWidth,
    minimumComposerWidth,
  };
}

export function resolveComposerMaxPanelWidth(input: {
  startWidth: number;
  minWidth: number;
  maxWidth?: number;
  paneScopeId?: string;
}): number {
  const boundedMax =
    input.maxWidth !== undefined && Number.isFinite(input.maxWidth)
      ? input.maxWidth
      : Number.POSITIVE_INFINITY;
  const paneScopeId = input.paneScopeId ?? SINGLE_CHAT_PANE_SCOPE_ID;
  const metrics = readComposerMetrics(paneScopeId);
  if (!metrics) {
    return Math.max(input.minWidth, boundedMax);
  }

  const alreadyOverflowing =
    metrics.composerForm.scrollWidth > metrics.composerForm.clientWidth + 0.5;
  const availableShrink = alreadyOverflowing
    ? 0
    : metrics.viewportContentWidth - metrics.minimumComposerWidth;
  const composerMaxWidth = Math.floor(input.startWidth + availableShrink);
  return Math.max(input.minWidth, Math.min(boundedMax, composerMaxWidth));
}

export function canComposerHandlePanelWidth(input: {
  nextWidth: number;
  paneScopeId?: string;
  applyWidth: (width: number) => void;
  resetWidth: () => void;
}): boolean {
  const paneScopeId = input.paneScopeId ?? SINGLE_CHAT_PANE_SCOPE_ID;
  const composerForm = findComposerForm(paneScopeId);
  if (!composerForm) return true;

  const composerViewport = findNearestMeasurableAncestor(composerForm);
  if (!composerViewport) return true;

  input.applyWidth(input.nextWidth);

  const metrics = readComposerMetrics(paneScopeId);
  if (!metrics) {
    input.resetWidth();
    return true;
  }

  const formRect = metrics.composerForm.getBoundingClientRect();
  const hasComposerOverflow =
    metrics.composerForm.scrollWidth > metrics.composerForm.clientWidth + 0.5;
  const overflowsViewport = formRect.width > metrics.viewportContentWidth + 0.5;
  const violatesMinimumComposerWidth =
    metrics.composerForm.clientWidth + 0.5 < metrics.minimumComposerWidth;

  input.resetWidth();

  return !hasComposerOverflow && !overflowsViewport && !violatesMinimumComposerWidth;
}

function findComposerForm(paneScopeId: string): HTMLElement | null {
  const composerForms = document.querySelectorAll<HTMLElement>("[data-chat-composer-form='true']");
  for (const composerForm of composerForms) {
    if (composerForm.dataset.chatPaneScope === paneScopeId) {
      return composerForm;
    }
  }
  return null;
}

// Electron <webview> can swallow pointermove during drag; this keeps resizing in the React layer.
export function createPanelResizeOverlay(cursor = "col-resize"): HTMLDivElement {
  const overlay = document.createElement("div");
  overlay.setAttribute("data-panel-resize-overlay", "true");
  overlay.style.position = "fixed";
  overlay.style.inset = "0";
  overlay.style.zIndex = "2147483647";
  overlay.style.cursor = cursor;
  overlay.style.background = "transparent";
  document.body.append(overlay);
  notifyNativeSurfaceOcclusionChange();
  return overlay;
}

export function removePanelResizeOverlay(overlay: HTMLDivElement): void {
  overlay.remove();
  notifyNativeSurfaceOcclusionChange();
}

export function attachPanelPointerOverlaySession(
  overlay: HTMLElement,
  handlers: {
    onMove: (event: PointerEvent) => void;
    onRelease: (event: PointerEvent) => void;
    onAbort: () => void;
    captureElement?: HTMLElement | null;
    pointerId?: number;
  },
): () => void {
  const { captureElement, pointerId } = handlers;
  if (captureElement && pointerId !== undefined) {
    try {
      captureElement.setPointerCapture(pointerId);
    } catch {}
  }

  const onMove = (event: PointerEvent) => {
    if (pointerId !== undefined && event.pointerId !== pointerId) {
      return;
    }
    if (event.buttons === 0) {
      handlers.onAbort();
      return;
    }
    handlers.onMove(event);
  };
  const onRelease = (event: PointerEvent) => {
    if (pointerId !== undefined && event.pointerId !== pointerId) {
      return;
    }
    handlers.onRelease(event);
  };
  const onAbort = () => handlers.onAbort();
  const onPointerCancel = (event: PointerEvent) => {
    if (pointerId !== undefined && event.pointerId !== pointerId) {
      return;
    }
    handlers.onAbort();
  };
  const onMouseLeave = () => {
    if (captureElement && pointerId !== undefined) {
      try {
        if (captureElement.hasPointerCapture(pointerId)) {
          return;
        }
      } catch {}
    }
    handlers.onAbort();
  };

  window.addEventListener("pointermove", onMove, true);
  window.addEventListener("pointerup", onRelease, true);
  window.addEventListener("pointercancel", onPointerCancel, true);
  window.addEventListener("blur", onAbort);
  document.addEventListener("mouseleave", onMouseLeave);
  void overlay;

  return () => {
    window.removeEventListener("pointermove", onMove, true);
    window.removeEventListener("pointerup", onRelease, true);
    window.removeEventListener("pointercancel", onPointerCancel, true);
    window.removeEventListener("blur", onAbort);
    document.removeEventListener("mouseleave", onMouseLeave);
    if (captureElement && pointerId !== undefined) {
      try {
        if (captureElement.hasPointerCapture(pointerId)) {
          captureElement.releasePointerCapture(pointerId);
        }
      } catch {}
    }
  };
}

export function startRightPanelResize(input: {
  panel: HTMLElement;
  handle: HTMLElement;
  pointerId: number;
  startX: number;
  startWidth: number;
  minWidth: number;
  maxWidth: number;
  property: "--split-embedded-panel-width" | "--hub-right-pane-width";
  onFinish: (width: number) => void;
}): () => void {
  const { panel, startX, startWidth, minWidth, maxWidth } = input;
  panel.dataset.resizing = "true";
  const endResize = beginGlobalPaneResize();
  const overlay = createPanelResizeOverlay();
  let finished = false;
  let width = startWidth;
  const preview = (event: PointerEvent) => {
    const next = Math.max(
      minWidth,
      Math.min(maxWidth, Math.round(startWidth + (startX - event.clientX))),
    );
    if (next === width) return;
    width = next;
    panel.style.setProperty(input.property, `${width}px`);
  };
  const finish = () => {
    if (finished) return;
    finished = true;
    detach();
    removePanelResizeOverlay(overlay);
    delete panel.dataset.resizing;
    input.onFinish(width);
    endResize();
  };
  const detach = attachPanelPointerOverlaySession(overlay, {
    onMove: preview,
    onRelease: (event) => {
      preview(event);
      finish();
    },
    onAbort: finish,
    captureElement: input.handle,
    pointerId: input.pointerId,
  });
  return finish;
}
