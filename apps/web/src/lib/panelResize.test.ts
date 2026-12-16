import { afterEach, describe, expect, it, vi } from "vitest";

import {
  beginGlobalPaneResize,
  createResizeDragDeferral,
  isPaneResizing,
  onPaneResizeEnd,
} from "./panelResize";

describe("global pane resize coordination", () => {
  const cleanups: Array<() => void> = [];

  afterEach(() => {
    while (cleanups.length > 0) {
      cleanups.pop()?.();
    }
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("ref-counts active resize sessions, manages document attributes/styles, and notifies end listeners once", () => {
    const fakeDocument = {
      documentElement: { dataset: {} as Record<string, string | undefined> },
      body: { style: { cursor: "", userSelect: "" } },
    };
    vi.stubGlobal("document", fakeDocument);

    const onEnd = vi.fn();
    cleanups.push(onPaneResizeEnd(onEnd));

    expect(isPaneResizing()).toBe(false);

    const endFirst = beginGlobalPaneResize("col-resize");
    cleanups.push(endFirst);
    expect(isPaneResizing()).toBe(true);
    expect(fakeDocument.documentElement.dataset.paneResizing).toBe("true");
    expect(fakeDocument.body.style.cursor).toBe("col-resize");
    expect(fakeDocument.body.style.userSelect).toBe("none");

    const endSecond = beginGlobalPaneResize("row-resize");
    cleanups.push(endSecond);
    expect(isPaneResizing()).toBe(true);
    expect(fakeDocument.body.style.cursor).toBe("row-resize");

    endFirst();
    endFirst();
    expect(isPaneResizing()).toBe(true);
    expect(onEnd).not.toHaveBeenCalled();

    endSecond();
    expect(isPaneResizing()).toBe(false);
    expect(fakeDocument.documentElement.dataset.paneResizing).toBeUndefined();
    expect(fakeDocument.body.style.cursor).toBe("");
    expect(fakeDocument.body.style.userSelect).toBe("");
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it("defers ResizeObserver work during active drag and flushes once on drag end", () => {
    const callback = vi.fn();
    const deferred = createResizeDragDeferral(callback);
    cleanups.push(deferred.dispose);

    deferred.run();
    expect(callback).toHaveBeenCalledTimes(1);

    const endResize = beginGlobalPaneResize("col-resize");
    cleanups.push(endResize);
    deferred.run();
    deferred.run();
    deferred.run();
    expect(callback).toHaveBeenCalledTimes(1);

    endResize();
    expect(callback).toHaveBeenCalledTimes(2);

    const endSecond = beginGlobalPaneResize("col-resize");
    cleanups.push(endSecond);
    endSecond();
    expect(callback).toHaveBeenCalledTimes(2);
  });

  it("does not flush after deferral disposal", () => {
    const callback = vi.fn();
    const deferred = createResizeDragDeferral(callback);

    const endResize = beginGlobalPaneResize("col-resize");
    cleanups.push(endResize);
    deferred.run();
    deferred.dispose();
    endResize();

    expect(callback).not.toHaveBeenCalled();
  });
});
