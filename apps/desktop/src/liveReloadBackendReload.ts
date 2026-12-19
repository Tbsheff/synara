// FILE: liveReloadBackendReload.ts
// Purpose: Dedicated backend reload guard and idle-gated auto-reload controller for
//          Live Reload. Queries server active-turn/background-task counts, auto-reloads
//          after a short idle window when threads are idle, and uses a dedicated reload
//          confirmation IPC handshake (never reusing the Quit Synara dialog) when busy.
// Layer: Desktop main-process lifecycle helper
// Exports: createLiveReloadBackendReloadController, parseReloadConfirmationResponse,
//          fetchDesktopServerActivity, DesktopServerActivity, LiveReloadBackendReloadController

import * as Crypto from "node:crypto";
import * as Http from "node:http";
import type {
  DesktopLiveReloadActiveThreadSummary,
  DesktopLiveReloadConfirmationRequest,
  DesktopLiveReloadConfirmationResponse,
} from "@synara/contracts";

export const DESKTOP_ACTIVITY_ROUTE_PATH = "/api/desktop/activity";
export const DESKTOP_CLEAR_PROMPT_CACHE_ROUTE_PATH = "/api/desktop/clear-prompt-cache";

const DEFAULT_IDLE_AUTO_RELOAD_DELAY_MS = 3_000;
const DEFAULT_BUSY_POLL_INTERVAL_MS = 2_000;
const DEFAULT_CONFIRM_TIMEOUT_MS = 30_000;
const DEFAULT_ACTIVITY_TIMEOUT_MS = 1_500;

export interface DesktopServerActivity {
  readonly activeTurnCount: number;
  readonly backgroundTaskCount: number;
  readonly busy: boolean;
  readonly activeThreads: ReadonlyArray<DesktopLiveReloadActiveThreadSummary>;
}

export function parseReloadConfirmationResponse(
  payload: unknown,
): DesktopLiveReloadConfirmationResponse | null {
  if (payload === null || typeof payload !== "object") {
    return null;
  }
  const record = payload as { readonly requestId?: unknown; readonly action?: unknown };
  if (typeof record.requestId !== "string" || record.requestId.trim().length === 0) {
    return null;
  }
  if (record.action === "reload" || record.action === "wait-idle" || record.action === "cancel") {
    return { requestId: record.requestId, action: record.action };
  }
  return null;
}

export function fetchDesktopServerActivity(input: {
  readonly baseUrl: string;
  readonly shutdownToken: string;
  readonly timeoutMs?: number;
}): Promise<DesktopServerActivity | null> {
  const timeoutMs = input.timeoutMs ?? DEFAULT_ACTIVITY_TIMEOUT_MS;
  return new Promise<DesktopServerActivity | null>((resolve) => {
    let settled = false;
    const finish = (value: DesktopServerActivity | null): void => {
      if (settled) return;
      settled = true;
      resolve(value);
    };

    let url: URL;
    try {
      url = new URL(DESKTOP_ACTIVITY_ROUTE_PATH, input.baseUrl);
    } catch {
      finish(null);
      return;
    }

    const req = Http.request(
      url,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${input.shutdownToken}`,
          Connection: "close",
        },
        timeout: timeoutMs,
      },
      (res) => {
        if ((res.statusCode ?? 0) !== 200) {
          res.resume();
          finish(null);
          return;
        }
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (chunk: string) => {
          body += chunk;
        });
        res.on("end", () => {
          try {
            const parsed = JSON.parse(body) as Partial<DesktopServerActivity>;
            if (
              typeof parsed.activeTurnCount === "number" &&
              typeof parsed.backgroundTaskCount === "number" &&
              typeof parsed.busy === "boolean" &&
              Array.isArray(parsed.activeThreads)
            ) {
              finish({
                activeTurnCount: parsed.activeTurnCount,
                backgroundTaskCount: parsed.backgroundTaskCount,
                busy: parsed.busy,
                activeThreads: parsed.activeThreads,
              });
              return;
            }
          } catch {
            // Fall through to null.
          }
          finish(null);
        });
        res.on("error", () => finish(null));
      },
    );
    req.on("timeout", () => {
      req.destroy();
      finish(null);
    });
    req.on("error", () => finish(null));
    req.end();
  });
}

export function postClearPromptOverrideCache(input: {
  readonly baseUrl: string;
  readonly shutdownToken: string;
  readonly timeoutMs?: number;
}): Promise<boolean> {
  const timeoutMs = input.timeoutMs ?? DEFAULT_ACTIVITY_TIMEOUT_MS;
  return new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (ok: boolean): void => {
      if (settled) return;
      settled = true;
      resolve(ok);
    };
    let url: URL;
    try {
      url = new URL(DESKTOP_CLEAR_PROMPT_CACHE_ROUTE_PATH, input.baseUrl);
    } catch {
      finish(false);
      return;
    }
    const req = Http.request(
      url,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${input.shutdownToken}`,
          Connection: "close",
        },
        timeout: timeoutMs,
      },
      (res) => {
        res.resume();
        finish((res.statusCode ?? 0) === 200);
      },
    );
    req.on("timeout", () => {
      req.destroy();
      finish(false);
    });
    req.on("error", () => finish(false));
    req.end();
  });
}

export interface LiveReloadBackendReloadControllerOptions {
  readonly queryActivity: () => Promise<DesktopServerActivity | null>;
  readonly executeReload: (trigger: "auto-idle" | "manual") => Promise<boolean>;
  readonly isReloadAllowedNow: () => boolean;
  readonly onActivityUpdate: (input: {
    readonly activeTurnCount: number;
    readonly backgroundTaskCount: number;
    readonly autoReloadEligibleAt: string | null;
  }) => void;
  readonly sendConfirmationRequest: (request: DesktopLiveReloadConfirmationRequest) => boolean;
  readonly confirmWithNativeDialog: (activity: DesktopServerActivity | null) => Promise<boolean>;
  readonly idleAutoReloadDelayMs?: number;
  readonly busyPollIntervalMs?: number;
  readonly confirmTimeoutMs?: number;
  readonly createRequestId?: () => string;
  readonly now?: () => number;
}

export interface LiveReloadBackendReloadController {
  readonly notifyPendingSnapshot: () => void;
  readonly clearPendingSnapshot: () => void;
  readonly hasPendingConfirmation: () => boolean;
  readonly confirmManualReload: (options?: { readonly force?: boolean }) => Promise<boolean>;
  readonly receiveConfirmationResponse: (payload: unknown) => void;
  readonly cancelPendingConfirmation: () => void;
  readonly dispose: () => void;
}

export interface GuardedBackendReloadOptions {
  readonly isAllowedNow: () => boolean;
  readonly isInFlight: () => boolean;
  readonly setInFlight: (inFlight: boolean) => void;
  readonly confirmManualReload: (options: { readonly force: boolean }) => Promise<boolean>;
  readonly performReload: () => Promise<boolean>;
  readonly skipConfirm?: boolean | undefined;
  readonly force?: boolean | undefined;
}

export async function runGuardedBackendReload(
  input: GuardedBackendReloadOptions,
): Promise<boolean> {
  if (!input.isAllowedNow() || input.isInFlight()) {
    return false;
  }
  if (!input.skipConfirm) {
    const confirmed = await input.confirmManualReload({ force: input.force === true });
    if (!confirmed || !input.isAllowedNow() || input.isInFlight()) {
      return false;
    }
  }
  input.setInFlight(true);
  try {
    return await input.performReload();
  } finally {
    input.setInFlight(false);
  }
}

export function createLiveReloadBackendReloadController(
  options: LiveReloadBackendReloadControllerOptions,
): LiveReloadBackendReloadController {
  const idleAutoReloadDelayMs = options.idleAutoReloadDelayMs ?? DEFAULT_IDLE_AUTO_RELOAD_DELAY_MS;
  const busyPollIntervalMs = options.busyPollIntervalMs ?? DEFAULT_BUSY_POLL_INTERVAL_MS;
  const confirmTimeoutMs = options.confirmTimeoutMs ?? DEFAULT_CONFIRM_TIMEOUT_MS;
  const createRequestId = options.createRequestId ?? (() => Crypto.randomUUID());
  const now = options.now ?? Date.now;

  let disposed = false;
  let pendingSnapshot = false;
  let pollTimer: ReturnType<typeof setTimeout> | null = null;
  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  let checkInFlight = false;
  let manualConfirmInFlight = false;
  let pendingConfirmation: {
    readonly requestId: string;
    readonly timer: ReturnType<typeof setTimeout>;
    readonly resolve: (action: DesktopLiveReloadConfirmationResponse["action"]) => void;
  } | null = null;

  const clearTimers = (): void => {
    if (pollTimer !== null) {
      clearTimeout(pollTimer);
      pollTimer = null;
    }
    if (idleTimer !== null) {
      clearTimeout(idleTimer);
      idleTimer = null;
    }
  };

  const resolveConfirmation = (action: DesktopLiveReloadConfirmationResponse["action"]): void => {
    const current = pendingConfirmation;
    pendingConfirmation = null;
    if (!current) return;
    clearTimeout(current.timer);
    current.resolve(action);
  };

  const schedulePoll = (): void => {
    if (disposed || !pendingSnapshot) return;
    if (pollTimer !== null) clearTimeout(pollTimer);
    pollTimer = setTimeout(() => {
      pollTimer = null;
      void evaluatePendingAutoReload();
    }, busyPollIntervalMs);
    pollTimer.unref();
  };

  const evaluatePendingAutoReload = async (): Promise<void> => {
    if (disposed || !pendingSnapshot || checkInFlight) return;
    if (manualConfirmInFlight || !options.isReloadAllowedNow()) {
      schedulePoll();
      return;
    }
    checkInFlight = true;
    try {
      const activity = await options.queryActivity();
      if (disposed || !pendingSnapshot) return;
      if (manualConfirmInFlight || !options.isReloadAllowedNow()) {
        schedulePoll();
        return;
      }
      if (!activity) {
        // Backend isn't answering activity yet; retry shortly without blindly interrupting.
        options.onActivityUpdate({
          activeTurnCount: 0,
          backgroundTaskCount: 0,
          autoReloadEligibleAt: null,
        });
        schedulePoll();
        return;
      }
      if (activity.busy) {
        if (idleTimer !== null) {
          clearTimeout(idleTimer);
          idleTimer = null;
        }
        options.onActivityUpdate({
          activeTurnCount: activity.activeTurnCount,
          backgroundTaskCount: activity.backgroundTaskCount,
          autoReloadEligibleAt: null,
        });
        schedulePoll();
        return;
      }

      // Idle! Arm the short idle window timer if not already armed.
      if (idleTimer === null) {
        const eligibleAt = new Date(now() + idleAutoReloadDelayMs).toISOString();
        options.onActivityUpdate({
          activeTurnCount: 0,
          backgroundTaskCount: 0,
          autoReloadEligibleAt: eligibleAt,
        });
        idleTimer = setTimeout(() => {
          idleTimer = null;
          void (async () => {
            if (disposed || !pendingSnapshot) return;
            if (manualConfirmInFlight || !options.isReloadAllowedNow()) {
              options.onActivityUpdate({
                activeTurnCount: 0,
                backgroundTaskCount: 0,
                autoReloadEligibleAt: null,
              });
              schedulePoll();
              return;
            }
            checkInFlight = true;
            let recheck: DesktopServerActivity | null;
            try {
              recheck = await options.queryActivity();
            } finally {
              checkInFlight = false;
            }
            if (disposed || !pendingSnapshot) return;
            if (manualConfirmInFlight || !options.isReloadAllowedNow()) {
              options.onActivityUpdate({
                activeTurnCount: recheck?.activeTurnCount ?? 0,
                backgroundTaskCount: recheck?.backgroundTaskCount ?? 0,
                autoReloadEligibleAt: null,
              });
              schedulePoll();
              return;
            }
            if (!recheck || recheck.busy) {
              options.onActivityUpdate({
                activeTurnCount: recheck?.activeTurnCount ?? 0,
                backgroundTaskCount: recheck?.backgroundTaskCount ?? 0,
                autoReloadEligibleAt: null,
              });
              schedulePoll();
              return;
            }
            pendingSnapshot = false;
            clearTimers();
            options.onActivityUpdate({
              activeTurnCount: 0,
              backgroundTaskCount: 0,
              autoReloadEligibleAt: null,
            });
            await options.executeReload("auto-idle");
          })();
        }, idleAutoReloadDelayMs);
        idleTimer.unref();
      }
    } finally {
      checkInFlight = false;
    }
  };

  const approveReload = (): boolean => {
    pendingSnapshot = false;
    clearTimers();
    options.onActivityUpdate({
      activeTurnCount: 0,
      backgroundTaskCount: 0,
      autoReloadEligibleAt: null,
    });
    return true;
  };

  const requestBusyConfirmationAction = async (
    activity: DesktopServerActivity | null,
  ): Promise<DesktopLiveReloadConfirmationResponse["action"]> => {
    const requestId = createRequestId();
    const request: DesktopLiveReloadConfirmationRequest = {
      requestId,
      activeTurnCount: activity?.activeTurnCount ?? 0,
      backgroundTaskCount: activity?.backgroundTaskCount ?? 0,
      activeThreads: activity?.activeThreads ?? [],
    };
    if (!options.sendConfirmationRequest(request)) {
      return (await options.confirmWithNativeDialog(activity)) ? "reload" : "cancel";
    }
    return new Promise<DesktopLiveReloadConfirmationResponse["action"]>((resolve) => {
      resolveConfirmation("cancel");
      const timer = setTimeout(() => {
        if (pendingConfirmation?.requestId === requestId) {
          resolveConfirmation("cancel");
        }
      }, confirmTimeoutMs);
      timer.unref();
      pendingConfirmation = { requestId, timer, resolve };
    });
  };

  const confirmManualReload = async (input?: { readonly force?: boolean }): Promise<boolean> => {
    if (disposed || manualConfirmInFlight || !options.isReloadAllowedNow()) {
      return false;
    }
    manualConfirmInFlight = true;
    let shouldScheduleAutoReload = false;
    try {
      if (input?.force) {
        return approveReload();
      }
      const activity = await options.queryActivity();
      if (disposed || !options.isReloadAllowedNow()) return false;
      if (activity && !activity.busy) {
        return approveReload();
      }
      if (activity) {
        options.onActivityUpdate({
          activeTurnCount: activity.activeTurnCount,
          backgroundTaskCount: activity.backgroundTaskCount,
          autoReloadEligibleAt: null,
        });
      }
      const action = await requestBusyConfirmationAction(activity);
      if (action === "reload") {
        return !disposed && options.isReloadAllowedNow() ? approveReload() : false;
      }
      if (action === "wait-idle") {
        pendingSnapshot = true;
        shouldScheduleAutoReload = true;
      }
      return false;
    } finally {
      manualConfirmInFlight = false;
      if (shouldScheduleAutoReload && !disposed && pendingSnapshot) {
        void evaluatePendingAutoReload();
      }
    }
  };

  return {
    notifyPendingSnapshot: () => {
      if (disposed) return;
      pendingSnapshot = true;
      void evaluatePendingAutoReload();
    },
    clearPendingSnapshot: () => {
      pendingSnapshot = false;
      clearTimers();
      options.onActivityUpdate({
        activeTurnCount: 0,
        backgroundTaskCount: 0,
        autoReloadEligibleAt: null,
      });
    },
    hasPendingConfirmation: () => pendingConfirmation !== null,
    confirmManualReload,
    receiveConfirmationResponse: (payload) => {
      const parsed = parseReloadConfirmationResponse(payload);
      if (!parsed || pendingConfirmation?.requestId !== parsed.requestId) {
        return;
      }
      resolveConfirmation(parsed.action);
    },
    cancelPendingConfirmation: () => resolveConfirmation("cancel"),
    dispose: () => {
      disposed = true;
      pendingSnapshot = false;
      clearTimers();
      resolveConfirmation("cancel");
    },
  };
}
