import * as Http from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  createLiveReloadBackendReloadController,
  DESKTOP_ACTIVITY_ROUTE_PATH,
  fetchDesktopServerActivity,
  parseReloadConfirmationResponse,
  runGuardedBackendReload,
  type DesktopServerActivity,
} from "./liveReloadBackendReload";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("parseReloadConfirmationResponse", () => {
  it("parses valid reload confirmation actions and rejects invalid payloads", () => {
    expect(parseReloadConfirmationResponse({ requestId: "req-1", action: "reload" })).toEqual({
      requestId: "req-1",
      action: "reload",
    });
    expect(parseReloadConfirmationResponse({ requestId: "req-1", action: "wait-idle" })).toEqual({
      requestId: "req-1",
      action: "wait-idle",
    });
    expect(parseReloadConfirmationResponse({ requestId: "req-1", action: "cancel" })).toEqual({
      requestId: "req-1",
      action: "cancel",
    });
    expect(parseReloadConfirmationResponse({ requestId: "", action: "reload" })).toBeNull();
    expect(parseReloadConfirmationResponse({ requestId: "req-1", action: "quit" })).toBeNull();
    expect(parseReloadConfirmationResponse(null)).toBeNull();
  });
});

describe("createLiveReloadBackendReloadController", () => {
  it("auto-reloads after the idle window when no turns or background tasks are running", async () => {
    vi.useFakeTimers();
    const executeReload = vi.fn(async () => true);
    const onActivityUpdate = vi.fn();

    const controller = createLiveReloadBackendReloadController({
      queryActivity: vi.fn(async () => ({
        activeTurnCount: 0,
        backgroundTaskCount: 0,
        busy: false,
        activeThreads: [],
      })),
      executeReload,
      isReloadAllowedNow: () => true,
      onActivityUpdate,
      sendConfirmationRequest: vi.fn(() => true),
      confirmWithNativeDialog: vi.fn(async () => true),
      idleAutoReloadDelayMs: 500,
      busyPollIntervalMs: 200,
    });

    controller.notifyPendingSnapshot();
    await vi.advanceTimersByTimeAsync(100);
    expect(executeReload).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(450);
    expect(executeReload).toHaveBeenCalledTimes(1);
    expect(executeReload).toHaveBeenCalledWith("auto-idle");

    controller.dispose();
  });

  it("holds auto-reload while threads are busy, surfaces counts, and auto-reloads once idle", async () => {
    vi.useFakeTimers();
    let busy = true;
    const executeReload = vi.fn(async () => true);
    const onActivityUpdate = vi.fn();

    const controller = createLiveReloadBackendReloadController({
      queryActivity: vi.fn(async () =>
        busy
          ? {
              activeTurnCount: 2,
              backgroundTaskCount: 1,
              busy: true,
              activeThreads: [{ id: "t1", title: "Build", backgroundOnly: false }],
            }
          : {
              activeTurnCount: 0,
              backgroundTaskCount: 0,
              busy: false,
              activeThreads: [],
            },
      ),
      executeReload,
      isReloadAllowedNow: () => true,
      onActivityUpdate,
      sendConfirmationRequest: vi.fn(() => true),
      confirmWithNativeDialog: vi.fn(async () => true),
      idleAutoReloadDelayMs: 300,
      busyPollIntervalMs: 150,
    });

    controller.notifyPendingSnapshot();
    await vi.advanceTimersByTimeAsync(50);
    expect(executeReload).not.toHaveBeenCalled();
    expect(onActivityUpdate).toHaveBeenLastCalledWith({
      activeTurnCount: 2,
      backgroundTaskCount: 1,
      autoReloadEligibleAt: null,
    });

    // Threads finish -> next poll sees idle -> idle window fires -> auto-reloads!
    busy = false;
    await vi.advanceTimersByTimeAsync(160);
    expect(executeReload).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(320);
    expect(executeReload).toHaveBeenCalledTimes(1);
    expect(executeReload).toHaveBeenCalledWith("auto-idle");

    controller.dispose();
  });

  it("skips confirmation when manual reload is triggered while idle, and uses dedicated confirmation when busy", async () => {
    const sentRequests: Array<{ requestId: string; activeTurnCount: number }> = [];
    let activity: DesktopServerActivity = {
      activeTurnCount: 0,
      backgroundTaskCount: 0,
      busy: false,
      activeThreads: [],
    };

    const controller = createLiveReloadBackendReloadController({
      queryActivity: vi.fn(async () => activity),
      executeReload: vi.fn(async () => true),
      isReloadAllowedNow: () => true,
      onActivityUpdate: vi.fn(),
      sendConfirmationRequest: (req) => {
        sentRequests.push(req);
        return true;
      },
      confirmWithNativeDialog: vi.fn(async () => false),
      createRequestId: () => `req-${sentRequests.length + 1}`,
    });

    // Idle -> immediate approval without prompting.
    expect(await controller.confirmManualReload()).toBe(true);
    expect(sentRequests).toHaveLength(0);

    // Busy -> sends dedicated reload confirmation request, user clicks "reload".
    activity = {
      activeTurnCount: 1,
      backgroundTaskCount: 0,
      busy: true,
      activeThreads: [{ id: "t1", title: "Coding", backgroundOnly: false }],
    };
    const busyPromise = controller.confirmManualReload();
    await Promise.resolve();
    expect(sentRequests).toHaveLength(1);
    expect(controller.hasPendingConfirmation()).toBe(true);
    controller.receiveConfirmationResponse({ requestId: "req-1", action: "reload" });
    expect(await busyPromise).toBe(true);
    expect(controller.hasPendingConfirmation()).toBe(false);

    // Busy -> user clicks "wait-idle" -> returns false (keeps pending reload armed).
    const waitPromise = controller.confirmManualReload();
    await Promise.resolve();
    expect(sentRequests).toHaveLength(2);
    controller.receiveConfirmationResponse({ requestId: "req-2", action: "wait-idle" });
    expect(await waitPromise).toBe(false);

    controller.dispose();
  });

  it("falls back to native dialog when renderer is unavailable during busy manual reload", async () => {
    const confirmWithNativeDialog = vi.fn(async () => true);
    const controller = createLiveReloadBackendReloadController({
      queryActivity: vi.fn(async () => ({
        activeTurnCount: 1,
        backgroundTaskCount: 0,
        busy: true,
        activeThreads: [{ id: "t1", title: "Work", backgroundOnly: false }],
      })),
      executeReload: vi.fn(async () => true),
      isReloadAllowedNow: () => true,
      onActivityUpdate: vi.fn(),
      sendConfirmationRequest: () => false,
      confirmWithNativeDialog,
    });

    expect(await controller.confirmManualReload()).toBe(true);
    expect(confirmWithNativeDialog).toHaveBeenCalledTimes(1);
    controller.dispose();
  });

  it("admits manual and force reloads when idle without self-blocking on backendReloadInFlight", async () => {
    let backendReloadInFlight = false;
    let shuttingDown = false;
    let quitPromptOpen = false;
    const queryActivity = vi.fn<() => Promise<DesktopServerActivity>>(async () => ({
      activeTurnCount: 0,
      backgroundTaskCount: 0,
      busy: false,
      activeThreads: [],
    }));
    const performReload = vi.fn(async () => {
      expect(backendReloadInFlight).toBe(true);
      return true;
    });

    const controller = createLiveReloadBackendReloadController({
      queryActivity,
      executeReload: async () =>
        runGuardedBackendReload({
          isAllowedNow: () => !shuttingDown && !quitPromptOpen,
          isInFlight: () => backendReloadInFlight,
          setInFlight: (value) => {
            backendReloadInFlight = value;
          },
          confirmManualReload: (opts) => controller.confirmManualReload(opts),
          performReload,
          skipConfirm: true,
        }),
      isReloadAllowedNow: () => !shuttingDown && !backendReloadInFlight && !quitPromptOpen,
      onActivityUpdate: vi.fn(),
      sendConfirmationRequest: vi.fn(() => true),
      confirmWithNativeDialog: vi.fn(async () => true),
    });

    const reload = (options?: { readonly force?: boolean; readonly skipConfirm?: boolean }) =>
      runGuardedBackendReload({
        isAllowedNow: () => !shuttingDown && !quitPromptOpen,
        isInFlight: () => backendReloadInFlight,
        setInFlight: (value) => {
          backendReloadInFlight = value;
        },
        confirmManualReload: (opts) => controller.confirmManualReload(opts),
        performReload,
        ...options,
      });

    expect(await reload({ force: false })).toBe(true);
    expect(queryActivity).toHaveBeenCalledTimes(1);
    expect(performReload).toHaveBeenCalledTimes(1);
    expect(backendReloadInFlight).toBe(false);

    expect(await reload({ force: true })).toBe(true);
    expect(queryActivity).toHaveBeenCalledTimes(1);
    expect(performReload).toHaveBeenCalledTimes(2);
    expect(backendReloadInFlight).toBe(false);

    let resolveActivity: ((value: DesktopServerActivity) => void) | undefined;
    queryActivity.mockImplementationOnce(
      () =>
        new Promise<DesktopServerActivity>((resolve) => {
          resolveActivity = resolve;
        }),
    );
    const first = reload({ force: false });
    const concurrent = await reload({ force: false });
    expect(concurrent).toBe(false);
    quitPromptOpen = true;
    resolveActivity!({
      activeTurnCount: 0,
      backgroundTaskCount: 0,
      busy: false,
      activeThreads: [],
    });
    expect(await first).toBe(false);
    expect(performReload).toHaveBeenCalledTimes(2);

    controller.dispose();
  });

  it("reschedules polling when the idle window fires during a transient block and reloads once unblocked", async () => {
    vi.useFakeTimers();
    let reloadAllowed = true;
    const executeReload = vi.fn(async () => true);
    const onActivityUpdate = vi.fn();

    const controller = createLiveReloadBackendReloadController({
      queryActivity: vi.fn(async () => ({
        activeTurnCount: 0,
        backgroundTaskCount: 0,
        busy: false,
        activeThreads: [],
      })),
      executeReload,
      isReloadAllowedNow: () => reloadAllowed,
      onActivityUpdate,
      sendConfirmationRequest: vi.fn(() => true),
      confirmWithNativeDialog: vi.fn(async () => true),
      idleAutoReloadDelayMs: 3_000,
      busyPollIntervalMs: 2_000,
    });

    controller.notifyPendingSnapshot();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(executeReload).not.toHaveBeenCalled();

    reloadAllowed = false;
    await vi.advanceTimersByTimeAsync(2_100);
    expect(executeReload).not.toHaveBeenCalled();

    reloadAllowed = true;
    await vi.advanceTimersByTimeAsync(2_100);
    expect(executeReload).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(3_100);
    expect(executeReload).toHaveBeenCalledTimes(1);
    expect(executeReload).toHaveBeenCalledWith("auto-idle");

    controller.dispose();
  });
});

describe("fetchDesktopServerActivity", () => {
  it("queries /api/desktop/activity with Bearer shutdown token and parses activity JSON", async () => {
    const server = Http.createServer((req, res) => {
      if (
        req.url === DESKTOP_ACTIVITY_ROUTE_PATH &&
        req.headers.authorization === "Bearer secret-token"
      ) {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            activeTurnCount: 1,
            backgroundTaskCount: 2,
            busy: true,
            activeThreads: [{ id: "t1", title: "Refactor", backgroundOnly: false }],
          }),
        );
        return;
      }
      res.writeHead(401);
      res.end();
    });

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    const address = server.address();
    if (!address || typeof address === "string") {
      server.close();
      throw new Error("Expected port");
    }

    try {
      const baseUrl = `http://127.0.0.1:${address.port}`;
      expect(await fetchDesktopServerActivity({ baseUrl, shutdownToken: "secret-token" })).toEqual({
        activeTurnCount: 1,
        backgroundTaskCount: 2,
        busy: true,
        activeThreads: [{ id: "t1", title: "Refactor", backgroundOnly: false }],
      });
      expect(
        await fetchDesktopServerActivity({ baseUrl, shutdownToken: "wrong-token" }),
      ).toBeNull();
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
