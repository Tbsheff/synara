import { canvasDockHostId } from "~/rightDockStore.logic";

import { ThreadId, type Mate, type ServerSettings } from "@synara/contracts";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useParams, useRouter } from "@tanstack/react-router";
import { useMemo, useEffect, useRef, useState } from "react";
import { toastManager } from "../components/ui/toast";
import { resolveVisibleToastThreadIds } from "../components/ui/toastRouteVisibility";
import { useAppSettings, type AppSettings } from "../appSettings";
import { MATES_ON } from "../betaFeatures";
import { isElectron } from "../env";
import { useProjectAgentSummariesStore } from "../components/chat/project/useProjectAgentSummaries";
import { useDiffRouteSearch } from "../hooks/useDiffRouteSearch";
import { serverSettingsQueryOptions } from "../lib/serverReactQuery";
import { selectSplitView, useSplitViewStore } from "../splitViewStore";
import { selectRightDockState, useRightDockStore } from "../rightDockStore";
import { useStore } from "../store";
import { getThreadFromState } from "../threadDerivation";
import {
  collectSnoozedThreadIds,
  createNotificationThreadsSelector,
  createSidebarThreadSummariesSelector,
} from "../storeSelectors";
import { useTerminalStateStore } from "../terminalStateStore";
import type { Thread } from "../types";
import {
  buildTerminalAttentionCopy,
  buildTerminalCompletionCopy,
  buildInputNeededCopy,
  buildMateCompletionCopy,
  buildTaskCompletionCopy,
  buildThreadFailedCopy,
  collectFailedThreadCandidates,
  createHubMembershipLookup,
  hubAllowsNotification,
  type HubNotificationEvent,
  collectCompletedThreadCandidates,
  readTurnReply,
  completedThreadNotificationKey,
  collectCompletedTerminalCandidates,
  collectInputNeededThreadCandidates,
  collectTerminalAttentionCandidates,
  type CompletedThreadCandidate,
  collectSnoozeReminderCandidates,
  isNotificationRuntimeFreshTimestamp,
  shouldAttemptSystemTaskNotification,
  shouldShowThreadNotificationToast,
  type TurnReply,
} from "./taskCompletion.logic";
import { claimSnoozeReminder } from "./snoozeReminderReceipts";
import {
  mateCompletionNotice,
  matesNewlyWaiting,
  matesSpokeWithoutTurn,
  mateWaitReason,
  isMateOnScreen,
  matesPageForThread,
  type MateWaitReason,
} from "../mates/matesNotifications.logic";
import { mateById, matesPageThreadIdsAt } from "../mates/matesState.logic";
import { useMatesPageThreadIds } from "../mates/useMatesPageThreadIds";
import { useMatesStore } from "../mates/matesStore";
import { t } from "~/i18n";

export type BrowserNotificationPermissionState =
  | NotificationPermission
  | "unsupported"
  | "insecure";

function isBrowserNotificationSupported(): boolean {
  return typeof window !== "undefined" && "Notification" in window;
}

// Browsers require secure contexts and a user gesture before asking for permission.
export function readBrowserNotificationPermissionState(): BrowserNotificationPermissionState {
  if (typeof window === "undefined") {
    return "unsupported";
  }
  if (!isBrowserNotificationSupported()) {
    return "unsupported";
  }
  if (!window.isSecureContext) {
    return "insecure";
  }
  return Notification.permission;
}

export async function requestBrowserNotificationPermission(): Promise<BrowserNotificationPermissionState> {
  const current = readBrowserNotificationPermissionState();
  if (current === "unsupported" || current === "insecure" || current === "denied") {
    return current;
  }
  if (current === "granted") {
    return current;
  }
  return Notification.requestPermission();
}

function isWindowForeground(): boolean {
  if (typeof document === "undefined") {
    return true;
  }
  return document.visibilityState === "visible" && document.hasFocus();
}

interface ThreadNotificationCopy {
  title: string;
  body: string;
}

type NotificationSender = Pick<Mate, "mascot">;

function mateWaitText(reason: MateWaitReason): string {
  switch (reason.kind) {
    case "start":
      return t("mates:notifyStart", { brief: reason.brief.split("\n")[0] });
    case "approval":
      return t("mates:notifyApproval");
    case "question":
      return t("mates:notifyQuestion");
    case "task":
      return t("mates:notifyTask", { title: reason.title });
    case "unknown":
      return t("mates:status_waiting");
  }
}

const MATE_WAIT_SETTLE_MS = 1_200;

const MATE_REPLY_WAIT_MS = 3_000;

function awaitMateReply(
  threadId: Thread["id"],
  turnId: CompletedThreadCandidate["turnId"],
): Promise<TurnReply> {
  const read = () => readTurnReply(getThreadFromState(useStore.getState(), threadId), turnId);
  const ready = read();
  if (ready.kind !== "pending") return Promise.resolve(ready);
  return new Promise((resolve) => {
    const finish = (reply: TurnReply) => {
      unsubscribe();
      window.clearTimeout(timer);
      resolve(reply);
    };
    const unsubscribe = useStore.subscribe(() => {
      const reply = read();
      if (reply.kind !== "pending") finish(reply);
    });
    const timer = window.setTimeout(() => finish({ kind: "pending" }), MATE_REPLY_WAIT_MS);
  });
}

// Notification opens clear splitViewId instead of resurrecting a hidden split pairing.
function focusThread(threadId: Thread["id"], navigate: ReturnType<typeof useNavigate>): void {
  const matesPage = MATES_ON ? matesPageForThread(useMatesStore.getState().data, threadId) : null;
  if (matesPage) {
    void navigate({ to: "/mates", search: matesPage });
    return;
  }
  void navigate({
    to: "/$threadId",
    params: { threadId },
    search: (previous) => ({ ...previous, splitViewId: undefined }),
  });
}

async function showSystemThreadNotification(
  copy: ThreadNotificationCopy,
  threadId: Thread["id"],
  navigate: ReturnType<typeof useNavigate>,
  sender?: NotificationSender | null,
): Promise<boolean> {
  const { body, title } = copy;
  const senderIcon = async () => {
    if (!sender) return null;
    return import("../components/mates/kit/mascotNotificationIcon")
      .then(({ mateNotificationIcon }) => mateNotificationIcon(sender))
      .catch(() => null);
  };

  if (window.desktopBridge) {
    const supported = await window.desktopBridge.notifications.isSupported();
    if (!supported) {
      return false;
    }
    const icon = await senderIcon();
    return window.desktopBridge.notifications.show({
      title,
      body,
      silent: false,
      suppressWhenForeground: true,
      threadId,
      ...(icon ? { icon } : {}),
    });
  }

  if (readBrowserNotificationPermissionState() !== "granted") {
    return false;
  }
  const icon = await senderIcon();

  const notification = new Notification(title, {
    body,
    tag: `thread-notification:${threadId}`,
    ...(icon ? { icon } : {}),
  });
  notification.addEventListener("click", () => {
    window.focus();
    focusThread(threadId, navigate);
  });
  return true;
}

function showThreadToast(
  copy: ThreadNotificationCopy,
  threadId: Thread["id"],
  tone: "success" | "warning",
  navigate: ReturnType<typeof useNavigate>,
  options?: { taskCompletion: boolean },
): void {
  const { body, title } = copy;
  toastManager.add({
    type: tone,
    title,
    description: body,
    data: {
      allowCrossThreadVisibility: true,
      compactContextual: true,
      ...options,
      threadId,
      dismissAfterVisibleMs: 8000,
    },
    actionProps: {
      "aria-label": t("common:open", { title }),
      children: t("onboarding:notification_open"),
      onClick: () => focusThread(threadId, navigate),
    },
  });
}

export function TaskCompletionNotifications() {
  const { settings } = useAppSettings();
  const navigate = useNavigate();
  const canvasWorkId = useParams({ strict: false, select: (params) => params.workId ?? null });
  const activeThreadId = useParams({
    strict: false,
    select: (params) =>
      typeof params.threadId === "string" ? ThreadId.makeUnsafe(params.threadId) : null,
  });
  const routeSearch = useDiffRouteSearch();
  const splitView = useSplitViewStore(
    useMemo(() => selectSplitView(routeSearch.splitViewId ?? null), [routeSearch.splitViewId]),
  );
  const rightDockState = useRightDockStore(
    useMemo(
      () => selectRightDockState(canvasWorkId ? canvasDockHostId(canvasWorkId) : activeThreadId),
      [activeThreadId, canvasWorkId],
    ),
  );
  const [sidebarSummariesSelector] = useState(() => createSidebarThreadSummariesSelector());
  const sidebarSummaries = useStore(sidebarSummariesSelector);
  const snoozedThreadIds = useMemo(
    () => collectSnoozedThreadIds(sidebarSummaries),
    [sidebarSummaries],
  );
  const threadsHydrated = useStore((store) => store.threadsHydrated);
  const matesPageThreadIds = useMatesPageThreadIds();
  const visibleThreadIds = resolveVisibleToastThreadIds({
    activeThreadId,
    splitView,
    rightDockRendered: routeSearch.view !== "editor",
    rightDockState,
    pageThreadIds: matesPageThreadIds,
  });
  const hubSettings = useQuery(serverSettingsQueryOptions()).data?.hubs;
  const matesMates = useMatesStore((store) => store.data.mates);
  const router = useRouter();
  const notifiedSnoozeKeysRef = useRef(new Set<string>());
  const previousMateStatusRef = useRef<ReadonlyMap<string, Mate["status"]> | null>(null);
  const previousMateSpokeRef = useRef<ReadonlyMap<string, string | null> | null>(null);
  const notifiedMateSpokeKeysRef = useRef(new Set<string>());
  const pendingMateTimersRef = useRef(new Set<number>());

  useEffect(() => {
    const timers = pendingMateTimersRef.current;
    return () => {
      for (const timer of timers) {
        window.clearTimeout(timer);
      }
      timers.clear();
    };
  }, []);

  useEffect(() => {
    const onMenuAction = window.desktopBridge?.onMenuAction;
    if (typeof onMenuAction !== "function") {
      return;
    }

    const unsubscribe = onMenuAction((action) => {
      const prefix = "notification-open-thread:";
      if (!action.startsWith(prefix)) {
        return;
      }
      const threadId = action.slice(prefix.length).trim();
      if (threadId.length === 0) {
        return;
      }
      focusThread(threadId as Thread["id"], navigate);
    });

    return () => {
      unsubscribe?.();
    };
  }, [navigate]);

  useEffect(() => {
    if (!threadsHydrated) return;
    // Parent ToastProvider subscribes in its passive effect after this child; deliver after those so hydration cannot lose a toast.
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      let storage: Storage | undefined;
      try {
        storage = window.localStorage;
      } catch {}
      const systemEnabled = shouldAttemptSystemTaskNotification({
        enabled: settings.enableSystemTaskCompletionNotifications,
        isWindowForeground: isWindowForeground(),
      });
      for (const reminder of collectSnoozeReminderCandidates(sidebarSummaries)) {
        const key = `${reminder.threadId}:${reminder.reminderAt}`;
        if (notifiedSnoozeKeysRef.current.has(key)) continue;
        notifiedSnoozeKeysRef.current.add(key);
        if (!claimSnoozeReminder(reminder.threadId, reminder.reminderAt, storage)) continue;
        const copy = {
          title: reminder.title.trim() || t("workspace:searchPalette_untitledThread"),
          body: t("common:readyToPickThisThreadBackUp"),
        };
        if (settings.enableTaskCompletionToasts) {
          showThreadToast(copy, reminder.threadId, "success", navigate);
        }
        if (systemEnabled) {
          void showSystemThreadNotification(copy, reminder.threadId, navigate);
        }
      }
    });
    return () => {
      cancelled = true;
    };
  }, [
    navigate,
    settings.enableSystemTaskCompletionNotifications,
    settings.enableTaskCompletionToasts,
    sidebarSummaries,
    threadsHydrated,
  ]);

  // react-doctor-disable-next-line react-doctor/effect-needs-cleanup
  useEffect(() => {
    if (!MATES_ON) return;
    const previous = previousMateStatusRef.current;
    previousMateStatusRef.current = new Map(matesMates.map((mate) => [mate.id, mate.status]));
    const entered = previous ? matesNewlyWaiting(previous, matesMates) : [];
    if (entered.length === 0) return;
    const timer = window.setTimeout(() => {
      pendingMateTimersRef.current.delete(timer);
      const data = useMatesStore.getState().data;
      const systemEnabled = shouldAttemptSystemTaskNotification({
        enabled: settings.enableSystemTaskCompletionNotifications,
        isWindowForeground: isWindowForeground(),
      });
      const pageThreadIds = matesPageThreadIdsAt(data, router.state.location);
      for (const { id } of entered) {
        const mate = mateById(data, id);
        if (!mate || mate.status !== "waiting") continue;
        const reason = mateWaitReason(
          data,
          mate,
          useStore.getState().threadShellById?.[mate.threadId],
        );
        const copy = { title: mate.name, body: mateWaitText(reason) };
        const threadId =
          reason.kind === "task" && reason.threadId ? reason.threadId : mate.threadId;
        if (settings.enableTaskCompletionToasts && !isMateOnScreen(mate, pageThreadIds)) {
          showThreadToast(copy, threadId, "warning", navigate);
        }
        if (systemEnabled) {
          void showSystemThreadNotification(copy, threadId, navigate, mate);
        }
      }
    }, MATE_WAIT_SETTLE_MS);
    pendingMateTimersRef.current.add(timer);
  }, [
    navigate,
    router,
    settings.enableSystemTaskCompletionNotifications,
    settings.enableTaskCompletionToasts,
    matesMates,
  ]);

  // react-doctor-disable-next-line react-doctor/effect-needs-cleanup
  useEffect(() => {
    if (!MATES_ON) return;
    const previous = previousMateSpokeRef.current;
    previousMateSpokeRef.current = new Map(
      matesMates.map((mate) => [mate.id, mate.lastSpokeAt ?? null]),
    );
    if (!previous) return;
    const timer = window.setTimeout(() => {
      pendingMateTimersRef.current.delete(timer);
      const data = useMatesStore.getState().data;
      const spoke = matesSpokeWithoutTurn(
        previous,
        data.mates,
        (threadId) => useStore.getState().threadTurnStateById?.[threadId]?.latestTurn,
      );
      if (spoke.length === 0) return;
      const systemEnabled = shouldAttemptSystemTaskNotification({
        enabled: settings.enableSystemTaskCompletionNotifications,
        isWindowForeground: isWindowForeground(),
      });
      const pageThreadIds = matesPageThreadIdsAt(data, router.state.location);
      for (const mate of spoke) {
        const key = `${mate.id}:${mate.lastSpokeAt}`;
        if (notifiedMateSpokeKeysRef.current.has(key)) continue;
        notifiedMateSpokeKeysRef.current.add(key);
        const copy = buildMateCompletionCopy(mate, {
          assistantFirstLine: null,
          assistantSummary: null,
        });
        if (settings.enableTaskCompletionToasts && !isMateOnScreen(mate, pageThreadIds)) {
          showThreadToast(copy, mate.threadId, "success", navigate);
        }
        if (systemEnabled) {
          void showSystemThreadNotification(copy, mate.threadId, navigate, mate);
        }
      }
    }, MATE_WAIT_SETTLE_MS);
    pendingMateTimersRef.current.add(timer);
  }, [
    navigate,
    router,
    settings.enableSystemTaskCompletionNotifications,
    settings.enableTaskCompletionToasts,
    matesMates,
  ]);

  useThreadAndTerminalNotifications({
    navigate,
    settings,
    threadsHydrated,
    snoozedThreadIds,
    visibleThreadIds,
    hubSettings,
  });

  return null;
}

function isMateThread(threadId: ThreadId): boolean {
  return MATES_ON && matesPageForThread(useMatesStore.getState().data, threadId) !== null;
}

function readHubNotificationRules(
  visibleThreadIds: ReadonlySet<ThreadId>,
  hubSettings: ServerSettings["hubs"] | undefined,
) {
  const hubOf = createHubMembershipLookup(
    useProjectAgentSummariesStore.getState().summariesByProjectId.values(),
  );
  const shells = useStore.getState().threadShellById;
  const membershipOf = (threadId: ThreadId) => {
    const shell = isMateThread(threadId) ? undefined : shells?.[threadId];
    return shell ? hubOf(shell) : null;
  };
  const hubsInView = new Set(
    [...visibleThreadIds].flatMap((threadId) => membershipOf(threadId)?.hubId ?? []),
  );
  return {
    isHubThread: (threadId: ThreadId) => membershipOf(threadId) !== null,
    isHubInView: (threadId: ThreadId) => {
      const membership = membershipOf(threadId);
      return membership !== null && hubsInView.has(membership.hubId);
    },
    silences: (threadId: ThreadId, event: HubNotificationEvent) => {
      const membership = membershipOf(threadId);
      return (
        membership !== null && !hubAllowsNotification({ event, membership, hubs: hubSettings })
      );
    },
  };
}

// V8 can otherwise keep evicted transcripts in the closure context shared with reminder callbacks.
function useThreadAndTerminalNotifications({
  navigate,
  settings,
  threadsHydrated,
  snoozedThreadIds,
  visibleThreadIds,
  hubSettings,
}: {
  navigate: ReturnType<typeof useNavigate>;
  settings: AppSettings;
  threadsHydrated: boolean;
  snoozedThreadIds: ReadonlySet<ThreadId>;
  visibleThreadIds: ReadonlySet<ThreadId>;
  hubSettings: ServerSettings["hubs"] | undefined;
}) {
  const [notificationThreadsSelector] = useState(createNotificationThreadsSelector);
  const threads = useStore(notificationThreadsSelector);
  const terminalStateByThreadId = useTerminalStateStore((store) => store.terminalStateByThreadId);
  const previousThreadsRef = useRef<readonly Thread[]>([]);
  const previousTerminalStateRef = useRef(terminalStateByThreadId);
  const [runtimeStartedAtMs] = useState(() => Date.now());
  const readyRef = useRef(false);
  const notifiedCompletionKeysRef = useRef(new Set<string>());
  const notifiedFailureKeysRef = useRef(new Set<string>());

  useEffect(() => {
    if (!threadsHydrated) {
      return;
    }

    if (!readyRef.current) {
      previousThreadsRef.current = threads;
      previousTerminalStateRef.current = terminalStateByThreadId;
      readyRef.current = true;
      return;
    }

    const completions = collectCompletedThreadCandidates(previousThreadsRef.current, threads, {
      waitForSubagents: settings.notifyAfterSubagentsFinish,
    }).filter(
      (candidate) =>
        isNotificationRuntimeFreshTimestamp(candidate.completedAt, runtimeStartedAtMs) &&
        !snoozedThreadIds.has(candidate.threadId) &&
        !notifiedCompletionKeysRef.current.has(completedThreadNotificationKey(candidate)),
    );
    const terminalCompletions = collectCompletedTerminalCandidates(
      previousTerminalStateRef.current,
      terminalStateByThreadId,
    ).filter((candidate) => !snoozedThreadIds.has(candidate.threadId));
    const inputNeededCandidates = collectInputNeededThreadCandidates(
      previousThreadsRef.current,
      threads,
    ).filter(
      (candidate) =>
        isNotificationRuntimeFreshTimestamp(candidate.createdAt, runtimeStartedAtMs) &&
        !snoozedThreadIds.has(candidate.threadId),
    );
    const hubRules = readHubNotificationRules(visibleThreadIds, hubSettings);
    const failures = collectFailedThreadCandidates(previousThreadsRef.current, threads).filter(
      (candidate) =>
        hubRules.isHubThread(candidate.threadId) &&
        !snoozedThreadIds.has(candidate.threadId) &&
        !notifiedFailureKeysRef.current.has(candidate.failureKey) &&
        isNotificationRuntimeFreshTimestamp(candidate.failedAt, runtimeStartedAtMs),
    );
    const terminalAttentionCandidates = collectTerminalAttentionCandidates(
      previousTerminalStateRef.current,
      terminalStateByThreadId,
    ).filter((candidate) => !snoozedThreadIds.has(candidate.threadId));
    previousThreadsRef.current = threads;
    previousTerminalStateRef.current = terminalStateByThreadId;

    if (
      completions.length === 0 &&
      failures.length === 0 &&
      inputNeededCandidates.length === 0 &&
      terminalCompletions.length === 0 &&
      terminalAttentionCandidates.length === 0
    ) {
      return;
    }

    const shouldAttemptSystemNotification = shouldAttemptSystemTaskNotification({
      enabled: settings.enableSystemTaskCompletionNotifications,
      isWindowForeground: isWindowForeground(),
    });
    const notify = (
      copy: ThreadNotificationCopy,
      threadId: ThreadId,
      type: "success" | "warning",
      options: { readonly taskCompletion?: boolean; readonly mate?: Mate | null } = {},
    ) => {
      if (
        settings.enableTaskCompletionToasts &&
        shouldShowThreadNotificationToast({ threadId, visibleThreadIds }) &&
        !hubRules.isHubInView(threadId)
      ) {
        showThreadToast(copy, threadId, type, navigate, {
          taskCompletion: options.taskCompletion === true,
        });
      }
      if (shouldAttemptSystemNotification) {
        void showSystemThreadNotification(copy, threadId, navigate, options.mate ?? null);
      }
    };

    for (const completion of completions) {
      notifiedCompletionKeysRef.current.add(completedThreadNotificationKey(completion));
      const notice = MATES_ON
        ? mateCompletionNotice(
            useMatesStore.getState().data,
            completion.threadId,
            completion.turnId,
          )
        : ({ kind: "thread" } as const);
      if (notice.kind === "quiet") continue;
      const mate = notice.kind === "mate" ? notice.mate : null;
      if (!mate && hubRules.silences(completion.threadId, "finished-turn")) continue;
      const deliver = (copy: ThreadNotificationCopy) =>
        notify(copy, completion.threadId, "success", { taskCompletion: true, mate });
      if (!mate) {
        deliver(buildTaskCompletionCopy(completion));
        continue;
      }
      if (completion.assistantSummary !== null) {
        deliver(buildMateCompletionCopy(mate, completion));
        continue;
      }
      void awaitMateReply(completion.threadId, completion.turnId).then((reply) => {
        if (reply.kind === "superseded") return;
        const current = mateCompletionNotice(
          useMatesStore.getState().data,
          completion.threadId,
          completion.turnId,
        );
        if (current.kind !== "mate") return;
        deliver(
          buildMateCompletionCopy(
            current.mate,
            reply.kind === "arrived" ? reply : { assistantFirstLine: null, assistantSummary: null },
          ),
        );
      });
    }

    for (const failure of failures) {
      notifiedFailureKeysRef.current.add(failure.failureKey);
      if (isMateThread(failure.threadId) || hubRules.silences(failure.threadId, "failed")) continue;
      notify(buildThreadFailedCopy(failure), failure.threadId, "warning");
    }

    for (const candidate of inputNeededCandidates) {
      if (isMateThread(candidate.threadId)) continue;
      if (hubRules.silences(candidate.threadId, "needs-input")) continue;
      notify(buildInputNeededCopy(candidate), candidate.threadId, "warning");
    }

    for (const completion of terminalCompletions) {
      notify(buildTerminalCompletionCopy(completion), completion.threadId, "success");
    }

    for (const candidate of terminalAttentionCandidates) {
      notify(buildTerminalAttentionCopy(candidate), candidate.threadId, "warning");
    }
  }, [
    navigate,
    settings.enableSystemTaskCompletionNotifications,
    settings.enableTaskCompletionToasts,
    settings.notifyAfterSubagentsFinish,
    runtimeStartedAtMs,
    terminalStateByThreadId,
    snoozedThreadIds,
    threads,
    threadsHydrated,
    visibleThreadIds,
    hubSettings,
  ]);
}

export function buildNotificationSettingsSupportText(
  permissionState: BrowserNotificationPermissionState,
): string {
  if (isElectron) {
    return t("common:desktopAppNotificationsUseYourOperatingSystemNotificationCenter");
  }
  switch (permissionState) {
    case "granted":
      return t("common:browserNotificationsAreEnabledForThisApp");
    case "denied":
      return t("common:browserNotificationsAreBlockedReEnableThemInYour");
    case "insecure":
      return t("common:browserNotificationsNeedASecureContextLocalhostWorksPlain");
    case "unsupported":
      return t("common:thisBrowserDoesNotSupportDesktopNotifications");
    case "default":
      return t("common:allowBrowserNotificationsToGetAlertsWhenChatsOr");
  }
}
