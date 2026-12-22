export interface VisibleIntervalOptions {
  readonly pauseWhenUnfocused?: boolean;
  readonly unfocusedIntervalMs?: number | null;
  readonly whileHidden?: boolean;
}

type ActivityListener = () => void;

const activityListeners = new Set<ActivityListener>();
let attachedDocument: Document | null = null;
let attachedWindow: Window | null = null;

export function isDocumentVisible(): boolean {
  return typeof document === "undefined" || document.visibilityState === "visible";
}

export function isWindowFocused(): boolean {
  if (typeof document === "undefined") {
    return true;
  }
  return typeof document.hasFocus === "function" ? document.hasFocus() : true;
}

function notifyActivityListeners() {
  for (const listener of [...activityListeners]) {
    listener();
  }
}

function detachActivityListeners() {
  if (attachedDocument && typeof attachedDocument.removeEventListener === "function") {
    attachedDocument.removeEventListener("visibilitychange", notifyActivityListeners);
  }
  if (attachedWindow && typeof attachedWindow.removeEventListener === "function") {
    attachedWindow.removeEventListener("focus", notifyActivityListeners);
    attachedWindow.removeEventListener("blur", notifyActivityListeners);
  }
  attachedDocument = null;
  attachedWindow = null;
}

function attachActivityListeners() {
  const currentDocument = typeof document !== "undefined" ? document : null;
  const currentWindow = typeof window !== "undefined" ? window : null;
  if (attachedDocument === currentDocument && attachedWindow === currentWindow) {
    return;
  }
  detachActivityListeners();
  if (currentDocument && typeof currentDocument.addEventListener === "function") {
    currentDocument.addEventListener("visibilitychange", notifyActivityListeners);
    attachedDocument = currentDocument;
  }
  if (currentWindow && typeof currentWindow.addEventListener === "function") {
    currentWindow.addEventListener("focus", notifyActivityListeners);
    currentWindow.addEventListener("blur", notifyActivityListeners);
    attachedWindow = currentWindow;
  }
}

export function subscribePageActivity(listener: ActivityListener): () => void {
  activityListeners.add(listener);
  attachActivityListeners();
  return () => {
    activityListeners.delete(listener);
    if (activityListeners.size === 0) {
      detachActivityListeners();
    }
  };
}

function resolveCadenceMs(intervalMs: number, options?: VisibleIntervalOptions): number | null {
  const whileHidden = options?.whileHidden ?? false;
  if (!whileHidden && !isDocumentVisible()) {
    return null;
  }
  if (!whileHidden && !isWindowFocused()) {
    if (options?.pauseWhenUnfocused) {
      return null;
    }
    if (options?.unfocusedIntervalMs !== undefined) {
      return options.unfocusedIntervalMs;
    }
  }
  return intervalMs;
}

interface SharedClockBucket {
  readonly listeners: Set<() => void>;
  readonly pendingRefresh: Set<() => void>;
  readonly intervalMs: number;
  readonly options: VisibleIntervalOptions;
  intervalId: number | null;
  refreshId: number | null;
  activeCadenceMs: number | null;
  unsubscribeActivity: (() => void) | null;
}

const sharedClockBuckets = new Map<string, SharedClockBucket>();

function bucketKey(intervalMs: number, options?: VisibleIntervalOptions): string {
  const pause = options?.pauseWhenUnfocused ? 1 : 0;
  const unfocused = options?.unfocusedIntervalMs ?? "";
  const hidden = options?.whileHidden ? 1 : 0;
  return `${intervalMs}:${pause}:${unfocused}:${hidden}`;
}

function invokeTickIsolated(listener: () => void): void {
  try {
    listener();
  } catch (error) {
    // A shared interval must isolate failures just like separate browser timers.
    globalThis.reportError(error);
  }
}

function stopBucketTimers(bucket: SharedClockBucket): void {
  if (bucket.refreshId !== null) {
    window.clearTimeout(bucket.refreshId);
    bucket.refreshId = null;
  }
  bucket.pendingRefresh.clear();
  if (bucket.intervalId !== null) {
    window.clearInterval(bucket.intervalId);
    bucket.intervalId = null;
  }
  bucket.activeCadenceMs = null;
}

function scheduleBucketRefresh(bucket: SharedClockBucket, listener: () => void): void {
  bucket.pendingRefresh.add(listener);
  if (bucket.refreshId !== null) return;
  // Keep the initial refresh asynchronous for React Compiler and resume freshness.
  bucket.refreshId = window.setTimeout(() => {
    bucket.refreshId = null;
    const callbacks = [...bucket.pendingRefresh];
    bucket.pendingRefresh.clear();
    for (const callback of callbacks) {
      if (bucket.listeners.has(callback)) {
        invokeTickIsolated(callback);
      }
    }
  }, 0);
}

function fireBucket(bucket: SharedClockBucket): void {
  for (const listener of [...bucket.listeners]) {
    if (bucket.listeners.has(listener)) {
      invokeTickIsolated(listener);
    }
  }
}

function syncBucket(bucket: SharedClockBucket): void {
  if (bucket.listeners.size === 0) {
    stopBucketTimers(bucket);
    return;
  }
  const nextCadenceMs = resolveCadenceMs(bucket.intervalMs, bucket.options);
  if (nextCadenceMs === null) {
    stopBucketTimers(bucket);
    return;
  }
  if (bucket.intervalId !== null && bucket.activeCadenceMs === nextCadenceMs) {
    return;
  }
  const wasStoppedOrSlower =
    bucket.activeCadenceMs === null || nextCadenceMs < bucket.activeCadenceMs;
  stopBucketTimers(bucket);
  bucket.activeCadenceMs = nextCadenceMs;
  if (wasStoppedOrSlower) {
    for (const listener of bucket.listeners) {
      scheduleBucketRefresh(bucket, listener);
    }
  }
  bucket.intervalId = window.setInterval(() => {
    fireBucket(bucket);
  }, nextCadenceMs);
}

function releaseBucketListener(key: string, bucket: SharedClockBucket, listener: () => void): void {
  bucket.pendingRefresh.delete(listener);
  if (bucket.pendingRefresh.size === 0 && bucket.refreshId !== null) {
    window.clearTimeout(bucket.refreshId);
    bucket.refreshId = null;
  }
  bucket.listeners.delete(listener);
  if (bucket.listeners.size === 0) {
    stopBucketTimers(bucket);
    bucket.unsubscribeActivity?.();
    bucket.unsubscribeActivity = null;
    sharedClockBuckets.delete(key);
  }
}

export function subscribeSharedVisibleClock(
  intervalMs: number,
  listener: () => void,
  options?: VisibleIntervalOptions,
): () => void {
  let active = true;
  const wrappedListener = () => {
    if (!active) return;
    listener();
  };
  const key = bucketKey(intervalMs, options);
  let bucket = sharedClockBuckets.get(key);
  const isNewBucket = !bucket;
  if (!bucket) {
    bucket = {
      listeners: new Set(),
      pendingRefresh: new Set(),
      intervalMs,
      options: options ?? {},
      intervalId: null,
      refreshId: null,
      activeCadenceMs: null,
      unsubscribeActivity: null,
    };
    sharedClockBuckets.set(key, bucket);
    const currentBucket = bucket;
    currentBucket.unsubscribeActivity = subscribePageActivity(() => syncBucket(currentBucket));
  } else {
    attachActivityListeners();
  }
  bucket.listeners.add(wrappedListener);
  if (isNewBucket) {
    syncBucket(bucket);
  } else if (bucket.activeCadenceMs !== null) {
    scheduleBucketRefresh(bucket, wrappedListener);
  }
  const targetBucket = bucket;
  return () => {
    if (!active) return;
    active = false;
    releaseBucketListener(key, targetBucket, wrappedListener);
  };
}

export function startVisibleInterval(
  onTick: () => void,
  intervalMs: number,
  options?: VisibleIntervalOptions,
): () => void {
  return subscribeSharedVisibleClock(intervalMs, onTick, options);
}
