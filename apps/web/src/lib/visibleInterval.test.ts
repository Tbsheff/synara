import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { startVisibleInterval, subscribeSharedVisibleClock } from "./visibleInterval";

let visibility: DocumentVisibilityState;
let target: EventTarget;

function setVisibility(value: DocumentVisibilityState) {
  visibility = value;
  target.dispatchEvent(new Event("visibilitychange"));
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-09-17T12:00:00Z"));
  visibility = "visible";
  target = new EventTarget();
  Object.defineProperty(target, "visibilityState", { get: () => visibility });
  vi.stubGlobal("document", target);
  vi.stubGlobal("window", globalThis);
});

afterEach(() => {
  vi.clearAllTimers();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("startVisibleInterval", () => {
  it("refreshes asynchronously and preserves the visible cadence", () => {
    const tick = vi.fn();
    const stop = startVisibleInterval(tick, 1_000);
    expect(tick).not.toHaveBeenCalled();
    vi.advanceTimersByTime(0);
    expect(tick).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(999);
    expect(tick).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(tick).toHaveBeenCalledTimes(2);
    stop();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not allocate timers when mounted hidden", () => {
    setVisibility("hidden");
    const tick = vi.fn();
    const stop = startVisibleInterval(tick, 1_000);
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(300_000);
    expect(tick).not.toHaveBeenCalled();
    stop();
  });

  it("cancels both the pending initial refresh and interval on hide", () => {
    const tick = vi.fn();
    const stop = startVisibleInterval(tick, 1_000);
    setVisibility("hidden");
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(300_000);
    expect(tick).not.toHaveBeenCalled();
    stop();
  });

  it("reads current wall time once on resume without replaying missed ticks", () => {
    const tick = vi.fn(() => Date.now());
    const stop = startVisibleInterval(tick, 1_000);
    vi.advanceTimersByTime(0);
    setVisibility("hidden");
    vi.advanceTimersByTime(35_123);
    expect(tick).toHaveBeenCalledTimes(1);
    setVisibility("visible");
    vi.advanceTimersByTime(0);
    expect(tick).toHaveBeenCalledTimes(2);
    expect(tick.mock.results.at(-1)?.value).toBe(Date.now());
    vi.advanceTimersByTime(1_000);
    expect(tick).toHaveBeenCalledTimes(3);
    stop();
  });

  it("does not duplicate or postpone a timer on repeated visible notifications", () => {
    const tick = vi.fn();
    const stop = startVisibleInterval(tick, 1_000);
    vi.advanceTimersByTime(0);
    vi.advanceTimersByTime(500);
    setVisibility("visible");
    setVisibility("visible");
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(500);
    expect(tick).toHaveBeenCalledTimes(2);
    stop();
  });

  it.each(["visible", "hidden"] as const)("stays disposed after cleanup while %s", (state) => {
    const tick = vi.fn();
    const stop = startVisibleInterval(tick, 1_000);
    setVisibility(state);
    stop();
    stop();
    setVisibility("hidden");
    setVisibility("visible");
    vi.advanceTimersByTime(300_000);
    expect(tick).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("keeps the other subscribers running when a tick throws", () => {
    const report = vi.fn();
    vi.stubGlobal("reportError", report);
    const error = new Error("tick failed");
    const stopA = startVisibleInterval(() => {
      throw error;
    }, 1_000);
    const tick = vi.fn();
    const stopB = startVisibleInterval(tick, 1_000);
    try {
      vi.advanceTimersByTime(1_000);
      expect(report).toHaveBeenCalledWith(error);
      expect(tick).toHaveBeenCalledTimes(2);
    } finally {
      stopA();
      stopB();
    }
  });

  it("shares a single interval timer across subscribers with the same cadence", () => {
    const tickA = vi.fn();
    const tickB = vi.fn();
    const stopA = startVisibleInterval(tickA, 1_000);
    const stopB = startVisibleInterval(tickB, 1_000);
    vi.advanceTimersByTime(0);
    expect(tickA).toHaveBeenCalledTimes(1);
    expect(tickB).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(1_000);
    expect(tickA).toHaveBeenCalledTimes(2);
    expect(tickB).toHaveBeenCalledTimes(2);
    stopA();
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(1_000);
    expect(tickA).toHaveBeenCalledTimes(2);
    expect(tickB).toHaveBeenCalledTimes(3);
    stopB();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("subscribeSharedVisibleClock", () => {
  it("coalesces many subscribers with the same cadence into one interval", () => {
    const callbacks = Array.from({ length: 20 }, () => vi.fn());
    const stops = callbacks.map((cb) => subscribeSharedVisibleClock(15_000, cb));
    try {
      vi.advanceTimersByTime(0);
      expect(vi.getTimerCount()).toBe(1);
      for (const cb of callbacks) expect(cb).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(15_000);
      for (const cb of callbacks) expect(cb).toHaveBeenCalledTimes(2);
    } finally {
      for (const stop of stops) stop();
    }
    expect(vi.getTimerCount()).toBe(0);
  });

  it("pauses when unfocused and refreshes immediately on focus", () => {
    let focused = true;
    const win = new EventTarget();
    Object.defineProperty(target, "hasFocus", { configurable: true, value: () => focused });
    vi.stubGlobal(
      "window",
      Object.assign(win, {
        setTimeout: globalThis.setTimeout.bind(globalThis),
        clearTimeout: globalThis.clearTimeout.bind(globalThis),
        setInterval: globalThis.setInterval.bind(globalThis),
        clearInterval: globalThis.clearInterval.bind(globalThis),
      }),
    );

    const tick = vi.fn();
    const stop = subscribeSharedVisibleClock(1_000, tick, { pauseWhenUnfocused: true });
    try {
      vi.advanceTimersByTime(0);
      expect(tick).toHaveBeenCalledTimes(1);

      focused = false;
      win.dispatchEvent(new Event("blur"));
      expect(vi.getTimerCount()).toBe(0);
      vi.advanceTimersByTime(30_000);
      expect(tick).toHaveBeenCalledTimes(1);

      focused = true;
      win.dispatchEvent(new Event("focus"));
      vi.advanceTimersByTime(0);
      expect(tick).toHaveBeenCalledTimes(2);
    } finally {
      stop();
    }
    expect(vi.getTimerCount()).toBe(0);
  });
});
