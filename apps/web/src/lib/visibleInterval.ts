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

export function startVisibleInterval(
  onTick: () => void,
  intervalMs: number,
  options?: VisibleIntervalOptions,
): () => void {
  let intervalId: number | null = null;
  let refreshId: number | null = null;
  let activeCadenceMs: number | null = null;
  let disposed = false;

  const stop = () => {
    if (refreshId !== null) {
      window.clearTimeout(refreshId);
      refreshId = null;
    }
    if (intervalId !== null) {
      window.clearInterval(intervalId);
      intervalId = null;
    }
    activeCadenceMs = null;
  };

  const sync = () => {
    if (disposed) return;
    const nextCadenceMs = resolveCadenceMs(intervalMs, options);
    if (nextCadenceMs === null) {
      stop();
      return;
    }
    if (intervalId !== null && activeCadenceMs === nextCadenceMs) {
      return;
    }
    const wasStoppedOrSlower = activeCadenceMs === null || nextCadenceMs < activeCadenceMs;
    stop();
    activeCadenceMs = nextCadenceMs;
    if (wasStoppedOrSlower) {
      refreshId = window.setTimeout(() => {
        refreshId = null;
        if (!disposed) onTick();
      }, 0);
    }
    intervalId = window.setInterval(() => {
      if (!disposed) onTick();
    }, nextCadenceMs);
  };

  const unsubscribeActivity = subscribePageActivity(sync);
  sync();
  return () => {
    disposed = true;
    unsubscribeActivity();
    stop();
  };
}

interface SharedClockBucket {
  readonly listeners: Set<() => void>;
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

function stopBucketTimers(bucket: SharedClockBucket) {
  if (bucket.refreshId !== null) {
    window.clearTimeout(bucket.refreshId);
    bucket.refreshId = null;
  }
  if (bucket.intervalId !== null) {
    window.clearInterval(bucket.intervalId);
    bucket.intervalId = null;
  }
  bucket.activeCadenceMs = null;
}

function fireBucket(bucket: SharedClockBucket) {
  for (const listener of [...bucket.listeners]) {
    listener();
  }
}

function syncBucket(bucket: SharedClockBucket) {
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
    bucket.refreshId = window.setTimeout(() => {
      bucket.refreshId = null;
      fireBucket(bucket);
    }, 0);
  }
  bucket.intervalId = window.setInterval(() => {
    fireBucket(bucket);
  }, nextCadenceMs);
}

export function subscribeSharedVisibleClock(
  intervalMs: number,
  listener: () => void,
  options?: VisibleIntervalOptions,
): () => void {
  const key = bucketKey(intervalMs, options);
  let bucket = sharedClockBuckets.get(key);
  const isNewBucket = !bucket;
  if (!bucket) {
    bucket = {
      listeners: new Set(),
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
  }
  bucket.listeners.add(listener);
  if (isNewBucket) {
    syncBucket(bucket);
  } else if (bucket.activeCadenceMs !== null && bucket.refreshId === null) {
    let cancelled = false;
    const refreshId = window.setTimeout(() => {
      if (!cancelled) listener();
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(refreshId);
      releaseBucketListener(key, bucket, listener);
    };
  }
  return () => {
    releaseBucketListener(key, bucket, listener);
  };
}

function releaseBucketListener(key: string, bucket: SharedClockBucket, listener: () => void) {
  bucket.listeners.delete(listener);
  if (bucket.listeners.size === 0) {
    stopBucketTimers(bucket);
    bucket.unsubscribeActivity?.();
    bucket.unsubscribeActivity = null;
    sharedClockBuckets.delete(key);
  }
}
