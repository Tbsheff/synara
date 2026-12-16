import { isPaneResizing, onPaneResizeEnd } from "~/lib/panelResize";

type OverflowMeasure = (contentHeight: number) => void;

const measuresByElement = new Map<Element, OverflowMeasure>();
const pendingElements = new Map<Element, number>();
let sharedObserver: ResizeObserver | null = null;
let pendingFrame: number | null = null;
let unsubscribePaneResizeEnd: (() => void) | null = null;

function flushPendingMeasures(): void {
  pendingFrame = null;
  if (isPaneResizing()) {
    return;
  }
  const elements = [...pendingElements];
  pendingElements.clear();
  for (const [element, contentHeight] of elements) {
    measuresByElement.get(element)?.(contentHeight);
  }
}

function scheduleFlush(): void {
  if (isPaneResizing() || pendingFrame !== null || pendingElements.size === 0) {
    return;
  }
  pendingFrame = requestAnimationFrame(flushPendingMeasures);
}

function getSharedObserver(): ResizeObserver | null {
  if (typeof ResizeObserver === "undefined") {
    return null;
  }
  if (!sharedObserver) {
    sharedObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        pendingElements.set(entry.target, entry.contentRect.height);
      }
      scheduleFlush();
    });
    unsubscribePaneResizeEnd = onPaneResizeEnd(scheduleFlush);
  }
  return sharedObserver;
}

export function observeUserMessageOverflow(
  element: HTMLElement,
  measure: OverflowMeasure,
): () => void {
  const observer = getSharedObserver();
  if (!observer) {
    return () => undefined;
  }

  measuresByElement.set(element, measure);
  observer.observe(element);

  return () => {
    measuresByElement.delete(element);
    pendingElements.delete(element);
    observer.unobserve(element);
    if (measuresByElement.size === 0) {
      observer.disconnect();
      sharedObserver = null;
      unsubscribePaneResizeEnd?.();
      unsubscribePaneResizeEnd = null;
      if (pendingFrame !== null) {
        cancelAnimationFrame(pendingFrame);
        pendingFrame = null;
      }
      pendingElements.clear();
    }
  };
}
