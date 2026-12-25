export type GroupThreadSectionId =
  | "review"
  | "waiting"
  | "working"
  | "landing"
  | "idle"
  | "resolved";

export const GROUP_THREAD_STATE_LABELS: Record<GroupThreadSectionId, string> = {
  review: "Ready for review",
  waiting: "Waiting on you",
  working: "Working",
  landing: "Landing",
  idle: "Idle",
  resolved: "Resolved",
};

export function groupThreadStateLabel(state: GroupThreadSectionId): string {
  return GROUP_THREAD_STATE_LABELS[state];
}

/** Web `ThreadSession.status` is a display phase; the orchestration status is authoritative, so prefer its vocabulary when present. */
export interface GroupThreadSessionView {
  readonly status: string;
  readonly orchestrationStatus?: string | undefined;
  readonly activeTurnId?: string | null | undefined;
}

export interface GroupThreadLatestTurnView {
  readonly state: string;
  readonly startedAt?: string | null | undefined;
  readonly completedAt?: string | null | undefined;
}

export interface GroupThreadStateThread {
  readonly archivedAt?: string | null | undefined;
  readonly hasPendingApprovals?: boolean | undefined;
  readonly hasPendingUserInput?: boolean | undefined;
  readonly hasActionableProposedPlan?: boolean | undefined;
  readonly hasLiveTailWork?: boolean | undefined;
  readonly isQueued?: boolean | undefined;
  readonly lastVisitedAt?: string | null | undefined;
  readonly needsYou?: boolean | undefined;
  readonly session?: GroupThreadSessionView | null | undefined;
  readonly latestTurn?: GroupThreadLatestTurnView | null | undefined;
}

function resolveGroupSessionStatus(session: GroupThreadSessionView): string {
  return session.orchestrationStatus ?? session.status;
}

/** Stale pending flags on closed, stopped or errored sessions must not keep a thread waiting; with no session yet the flag may arrive first. */
export function canSessionAnswerPendingRequests(
  session: GroupThreadSessionView | null | undefined,
): boolean {
  if (session == null) {
    return true;
  }
  return !(
    session.status === "closed" ||
    session.status === "error" ||
    session.status === "stopped" ||
    session.orchestrationStatus === "stopped" ||
    session.orchestrationStatus === "error" ||
    session.orchestrationStatus === "closed"
  );
}

export function isLatestTurnSettled(
  latestTurn: GroupThreadLatestTurnView | null | undefined,
  session: GroupThreadSessionView | null | undefined,
): boolean {
  if (!latestTurn?.startedAt) return false;
  if (!latestTurn.completedAt) return false;
  if (latestTurn.state === "interrupted" || latestTurn.state === "error") {
    return true;
  }
  if (session == null) return true;
  if (resolveGroupSessionStatus(session) === "running") return false;
  return true;
}

export function hasLiveLatestTurn(
  latestTurn: GroupThreadLatestTurnView | null | undefined,
  session: GroupThreadSessionView | null | undefined,
): boolean {
  if (!latestTurn?.startedAt) {
    return false;
  }
  return !isLatestTurnSettled(latestTurn, session);
}

/** A runtime error can retain the failed turn id, so an errored session's activeTurnId is stale. */
export function threadHasInFlightTurn(thread: {
  readonly session: GroupThreadSessionView | null | undefined;
  readonly latestTurn: Pick<GroupThreadLatestTurnView, "state"> | null | undefined;
}): boolean {
  const session = thread.session ?? null;
  const status = session === null ? null : resolveGroupSessionStatus(session);
  return (
    (status !== "error" && session?.activeTurnId != null) ||
    status === "starting" ||
    status === "running" ||
    thread.latestTurn?.state === "running"
  );
}

export function isThreadActivelyWorking(thread: {
  readonly hasLiveTailWork?: boolean | undefined;
  readonly session?: GroupThreadSessionView | null | undefined;
  readonly latestTurn?: GroupThreadLatestTurnView | null | undefined;
}): boolean {
  if (thread.hasLiveTailWork === true) {
    return true;
  }
  const session = thread.session ?? null;
  return (
    session != null &&
    resolveGroupSessionStatus(session) === "running" &&
    (thread.latestTurn == null || hasLiveLatestTurn(thread.latestTurn, session))
  );
}

function isGroupThreadErrored(thread: GroupThreadStateThread): boolean {
  return (
    (thread.session != null && resolveGroupSessionStatus(thread.session) === "error") ||
    (thread.latestTurn?.state === "error" &&
      isLatestTurnSettled(thread.latestTurn, thread.session ?? null))
  );
}

export function groupThreadNeedsAttention(thread: GroupThreadStateThread): boolean {
  if (thread.archivedAt != null) {
    return false;
  }
  if (isGroupThreadErrored(thread)) {
    return true;
  }
  if (thread.needsYou === true) {
    return true;
  }
  const session = thread.session ?? null;
  return (
    canSessionAnswerPendingRequests(session) === true &&
    (thread.hasPendingApprovals === true || thread.hasPendingUserInput === true)
  );
}

export type GroupCoordinatorStatusId = "unconfigured" | "idle" | "running" | "paused" | "stopped";

/** Goal pause/stop beats liveness and an active goal alone is no live turn; pending requests count as running since the turn is in flight. */
export function resolveGroupCoordinatorStatus(input: {
  readonly configured: boolean;
  readonly hubPaused?: boolean;
  readonly goalStatus?: string | null | undefined;
  readonly thread?: GroupThreadStateThread | null | undefined;
}): GroupCoordinatorStatusId {
  if (!input.configured) {
    return "unconfigured";
  }
  if (input.hubPaused || input.goalStatus === "paused") {
    return "paused";
  }
  if (input.goalStatus === "stopped" || input.goalStatus === "cancelled") {
    return "stopped";
  }
  const thread = input.thread ?? null;
  if (thread === null || thread.archivedAt != null) {
    return "idle";
  }
  const session = thread.session ?? null;
  const pendingRequest =
    canSessionAnswerPendingRequests(session) === true &&
    (thread.hasPendingApprovals === true || thread.hasPendingUserInput === true);
  if (
    pendingRequest ||
    isThreadActivelyWorking(thread) ||
    (session != null &&
      (resolveGroupSessionStatus(session) === "connecting" ||
        resolveGroupSessionStatus(session) === "starting"))
  ) {
    return "running";
  }
  return "idle";
}

function hasUnvisitedCompletedTurn(
  latestTurn: GroupThreadLatestTurnView | null | undefined,
  session: GroupThreadSessionView | null | undefined,
  lastVisitedAt: string | null | undefined,
): boolean {
  if (latestTurn?.state !== "completed" || !latestTurn.completedAt) {
    return false;
  }
  if (!isLatestTurnSettled(latestTurn, session)) {
    return false;
  }
  const completedMs = Date.parse(latestTurn.completedAt);
  if (Number.isNaN(completedMs)) {
    return false;
  }
  if (!lastVisitedAt) {
    return true;
  }
  const visitedMs = Date.parse(lastVisitedAt);
  return Number.isNaN(visitedMs) || visitedMs < completedMs;
}

export interface GroupThreadPullRequestView {
  readonly state: string;
  readonly isDraft?: boolean | undefined;
  readonly landing?: string | null | undefined;
}

function isGroupThreadBusy(thread: GroupThreadStateThread): boolean {
  if (thread.isQueued === true || isThreadActivelyWorking(thread)) return true;
  const status = thread.session ? resolveGroupSessionStatus(thread.session) : null;
  return status === "connecting" || status === "starting";
}

function resolvePullRequestThreadState(
  pullRequest: GroupThreadPullRequestView,
): GroupThreadSectionId | null {
  if (pullRequest.state !== "open") return "resolved";
  if (pullRequest.isDraft === true) return null;
  return pullRequest.landing ? "landing" : "review";
}

export function resolveGroupThreadState(input: {
  readonly thread: GroupThreadStateThread;
  readonly task: {
    readonly status: string;
    readonly archivedAt?: string | null | undefined;
  } | null;
  readonly indexArchived: boolean;
  readonly pullRequest: GroupThreadPullRequestView | null;
}): GroupThreadSectionId {
  const { thread, task, pullRequest } = input;
  if (thread.archivedAt != null || input.indexArchived) return "resolved";
  const session = thread.session ?? null;
  const taskFinished = isGroupTaskFinished(task);
  const needsAttention = taskFinished
    ? canSessionAnswerPendingRequests(session) &&
      (thread.hasPendingApprovals === true || thread.hasPendingUserInput === true)
    : groupThreadNeedsAttention(thread);
  if (needsAttention) return "waiting";
  if (isGroupThreadBusy(thread)) return "working";
  if (taskFinished) return "resolved";
  if (pullRequest !== null) return resolvePullRequestThreadState(pullRequest) ?? "idle";
  const readyForReview =
    thread.hasActionableProposedPlan === true ||
    hasUnvisitedCompletedTurn(thread.latestTurn, session, thread.lastVisitedAt);
  return readyForReview ? "review" : "idle";
}

export function isGroupTaskFinished(
  task: { readonly status: string; readonly archivedAt?: string | null | undefined } | null,
): boolean {
  return task?.archivedAt != null || task?.status === "done" || task?.status === "cancelled";
}
