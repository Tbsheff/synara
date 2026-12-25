import type { OrchestrationThreadShell, ProjectTask } from "@synara/contracts";
import { resolveGroupThreadState, threadHasInFlightTurn } from "@synara/shared/groupThreadState";
import { resolveCurrentPullRequest } from "@synara/shared/threadPullRequestLinks";

export const HUB_AUTO_RESOLVE_AFTER_MS = 7 * 24 * 60 * 60 * 1_000;

export interface HubAutoResolveInput {
  readonly thread: OrchestrationThreadShell;
  readonly subagents: readonly OrchestrationThreadShell[];
  readonly task: ProjectTask | null;
  readonly needsYou: boolean;
  readonly queuedThreadIds: ReadonlySet<string>;
  readonly nowMs: number;
}

export type HubAutoResolveSkipReason =
  | "resolved"
  | "working"
  | "waiting"
  | "open-pr"
  | "scheduled"
  | "recent";

export type HubAutoResolveDecision =
  | { readonly resolve: true; readonly lastActivityMs: number }
  | { readonly resolve: false; readonly reason: HubAutoResolveSkipReason };

function currentPullRequest(thread: OrchestrationThreadShell) {
  const links = thread.pullRequests ?? [];
  return links.length > 0 ? resolveCurrentPullRequest(links) : (thread.lastKnownPr ?? null);
}

function awaitsUserEvenAfterSessionClosed(thread: OrchestrationThreadShell): boolean {
  return (
    thread.hasPendingApprovals === true ||
    thread.hasPendingUserInput === true ||
    thread.hasActionableProposedPlan === true ||
    thread.claudeCacheReview != null ||
    thread.latestTurn?.state === "error"
  );
}

function hasScheduleThatArchivingErases(thread: OrchestrationThreadShell): boolean {
  return thread.snoozedUntil != null || thread.usageLimitRecovery != null;
}

function blockedReason(
  thread: OrchestrationThreadShell,
  owner: {
    readonly task: ProjectTask | null;
    readonly needsYou: boolean;
    readonly queuedThreadIds: ReadonlySet<string>;
  },
): HubAutoResolveSkipReason | null {
  const pullRequest = currentPullRequest(thread);
  const state = resolveGroupThreadState({
    thread: {
      ...thread,
      needsYou: owner.needsYou,
      isQueued: owner.queuedThreadIds.has(thread.id),
    },
    task: owner.task,
    indexArchived: false,
    pullRequest,
  });
  if (state === "waiting" || state === "working" || state === "resolved") return state;
  if (threadHasInFlightTurn(thread) || (thread.pendingBackgroundTaskCount ?? 0) > 0) {
    return "working";
  }
  if (awaitsUserEvenAfterSessionClosed(thread)) return "waiting";
  if (pullRequest?.state === "open") return "open-pr";
  if (hasScheduleThatArchivingErases(thread)) return "scheduled";
  return null;
}

export function decideHubAutoResolve(input: HubAutoResolveInput): HubAutoResolveDecision {
  const { thread, task, queuedThreadIds } = input;
  const reason = blockedReason(thread, input);
  if (reason !== null) return { resolve: false, reason };
  const waitsForOtherTasks = task?.status === "planned" || task?.status === "blocked";
  if (waitsForOtherTasks) return { resolve: false, reason: "waiting" };

  const subagentsArchivedWithThread = input.subagents.filter(
    (subagent) => subagent.archivedAt == null,
  );
  for (const subagent of subagentsArchivedWithThread) {
    const subagentReason = blockedReason(subagent, {
      task: null,
      needsYou: false,
      queuedThreadIds,
    });
    if (subagentReason !== null && subagentReason !== "resolved") {
      return { resolve: false, reason: subagentReason };
    }
  }

  const taskReopenedOrChangedAt = task ? [task.updatedAt] : [];
  const lastActivityMs = Math.max(
    ...[
      thread.updatedAt,
      ...subagentsArchivedWithThread.map((subagent) => subagent.updatedAt),
      ...taskReopenedOrChangedAt,
    ].map((timestamp) => Date.parse(timestamp)),
  );
  return input.nowMs - lastActivityMs >= HUB_AUTO_RESOLVE_AFTER_MS
    ? { resolve: true, lastActivityMs }
    : { resolve: false, reason: "recent" };
}
