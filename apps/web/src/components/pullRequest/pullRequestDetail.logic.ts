import type {
  PullRequestDetail,
  PullRequestDetailInput,
  PullRequestMergeMethod,
  PullRequestReviewerDetail,
  PullRequestReviewState,
  PullRequestState,
} from "@synara/contracts";

import type { RightDockPane } from "~/rightDockStore.logic";

import { pullRequestMarkdownPreview } from "./pullRequestMarkdown.logic";

export function pullRequestDetailInputKey(input: PullRequestDetailInput): string {
  return `${input.projectId ?? ""}:${input.repository}#${input.number}`;
}

export function pullRequestPaneTabLabel(number: number): string {
  return `PR #${number}`;
}

export function pullRequestDetailInputFromPane(pane: RightDockPane): PullRequestDetailInput | null {
  if (pane.kind !== "pullRequest" || !pane.pullRequestRepository || !pane.pullRequestNumber) {
    return null;
  }
  return {
    ...(pane.pullRequestProjectId ? { projectId: pane.pullRequestProjectId } : {}),
    repository: pane.pullRequestRepository,
    number: pane.pullRequestNumber,
  };
}

export function describePullRequestState(state: PullRequestState, isDraft: boolean): string {
  if (isDraft && state === "open") return "Draft";
  if (state === "open") return "Ready for review";
  if (state === "merged") return "Merged";
  return "Closed";
}

export { stripHtmlComments } from "./pullRequestMarkdown.logic";

export interface PullRequestTimelineEvent {
  id: string;
  at: string;
  title: string;
  body: string | null;
}

export function githubActorName(
  actor: { login?: string | null; name?: string | null } | null | undefined,
): string | null {
  return actor?.name?.trim() || actor?.login?.trim() || null;
}

export type GitHubItemTimelineSource = Pick<
  PullRequestDetail,
  "createdAt" | "author" | "comments" | "closedAt"
> &
  Partial<Pick<PullRequestDetail, "commits" | "mergedAt">>;

/** Merged wins over closed: GitHub sets both timestamps on a merge, and "closed" would misstate it. */
export function buildPullRequestTimelineEvents(
  detail: GitHubItemTimelineSource,
  noun?: "pull request" | "issue",
): PullRequestTimelineEvent[] {
  const itemNoun = noun ?? "pull request";
  const ItemNoun = itemNoun === "issue" ? "Issue" : "Pull request";
  const mergedAt = detail.mergedAt ?? null;
  const events: PullRequestTimelineEvent[] = [
    {
      id: "created",
      at: detail.createdAt,
      title: `${githubActorName(detail.author) ?? "Someone"} opened this ${itemNoun}`,
      body: null,
    },
    ...(detail.commits ?? []).map((commit) => {
      const authorLabel = commit.authors.map(githubActorName).find((name) => name !== null);
      return {
        id: commit.oid,
        at: commit.committedDate,
        title: authorLabel
          ? `Commit ${commit.oid.slice(0, 7)} by ${authorLabel}`
          : `Commit ${commit.oid.slice(0, 7)}`,
        body: commit.messageHeadline || "No commit message.",
      };
    }),
    ...detail.comments.map((comment) => ({
      id: comment.id,
      at: comment.createdAt,
      title: `${githubActorName(comment.author) ?? "Someone"} ${comment.kind === "review" ? "reviewed" : "commented"}`,
      body: pullRequestMarkdownPreview(comment.body) || null,
    })),
    ...(mergedAt ? [{ id: "merged", at: mergedAt, title: `${ItemNoun} merged`, body: null }] : []),
    ...(detail.closedAt && !mergedAt
      ? [{ id: "closed", at: detail.closedAt, title: `${ItemNoun} closed`, body: null }]
      : []),
  ];
  return events.toSorted((left, right) => left.at.localeCompare(right.at));
}

export type PullRequestMergeStatusTone = "success" | "conflict" | "muted";

export function describePullRequestMergeStatus(
  detail: Pick<PullRequestDetail, "state" | "isDraft" | "mergeability" | "baseBranch">,
): { tone: PullRequestMergeStatusTone; label: string } {
  if (detail.state === "merged") return { tone: "muted", label: "Merged" };
  if (detail.state === "closed") return { tone: "muted", label: "Closed" };
  if (detail.isDraft) return { tone: "muted", label: "Draft" };
  if (detail.mergeability === "conflicting") {
    return { tone: "conflict", label: `Conflicts with ${detail.baseBranch}` };
  }
  if (detail.mergeability === "mergeable") {
    return { tone: "success", label: "Can merge without conflicts" };
  }
  return { tone: "muted", label: "Merge status unknown" };
}

export function describePullRequestChecksBrief(
  checks: ReadonlyArray<{
    status: PullRequestDetail["checks"][number]["status"];
  }>,
): { tone: "success" | "failure" | "pending" | "none"; label: string } {
  if (checks.length === 0) return { tone: "none", label: "No checks" };
  const count = (...statuses: string[]) => {
    const wanted = new Set(statuses);
    return checks.filter((check) => wanted.has(check.status)).length;
  };
  const failing = count("failure", "cancelled");
  const pending = count("pending");
  const successful = count("success");
  const parts = [
    failing > 0 ? `${failing} failing` : null,
    pending > 0 ? `${pending} pending` : null,
    successful > 0 ? `${successful} successful` : null,
  ].filter((part) => part !== null);
  const label = parts.length > 0 ? parts.join(", ") : `${checks.length} skipped`;
  return {
    tone: failing > 0 ? "failure" : pending > 0 ? "pending" : successful > 0 ? "success" : "none",
    label,
  };
}

export interface PullRequestReadinessSummary {
  readonly tone: "success" | "failure" | "warning" | "neutral";
  readonly headline: string;
  readonly subline: string | null;
}

function summarizeCheckNames(
  checks: ReadonlyArray<{ name: string }>,
  prefix: string | null,
): string | null {
  if (checks.length === 0) return null;
  const visible = checks.slice(0, 2).map((check) => check.name);
  const remainder = checks.length - visible.length;
  const names = remainder > 0 ? `${visible.join(", ")} +${remainder}` : visible.join(", ");
  return prefix ? `${prefix}: ${names}` : names;
}

function describeReviewDecisionLabel(decision: string | null): string | null {
  if (decision === "APPROVED") return "Approved";
  if (decision === "CHANGES_REQUESTED") return "Changes requested";
  if (decision === "REVIEW_REQUIRED") return "Review required";
  return null;
}

type PullRequestReadinessDetail = Pick<
  PullRequestDetail,
  | "state"
  | "isDraft"
  | "mergeability"
  | "mergeStateStatus"
  | "reviewDecision"
  | "baseBranch"
  | "changedFiles"
  | "checks"
  | "stack"
>;

interface ReadinessCheckCounts {
  readonly total: number;
  readonly passingCount: number;
  readonly failingChecks: ReadonlyArray<PullRequestDetail["checks"][number]>;
  readonly pendingChecks: ReadonlyArray<PullRequestDetail["checks"][number]>;
}

function summarizeReadinessChecks(checks: PullRequestDetail["checks"]): ReadinessCheckCounts {
  const failingChecks = checks.filter(
    (check) => check.status === "failure" || check.status === "cancelled",
  );
  const pendingChecks = checks.filter((check) => check.status === "pending");
  const passingCount = checks.filter((check) => check.status === "success").length;
  return { total: checks.length, passingCount, failingChecks, pendingChecks };
}

function resolveReadinessPhrase(
  detail: PullRequestReadinessDetail,
  counts: ReadinessCheckCounts,
  mergeBlocker: string | null,
): string {
  if (detail.state === "merged") return "Merged";
  if (detail.state === "closed") return "Closed";
  if (detail.isDraft) return "Draft";
  if (detail.mergeability === "conflicting") return `Conflicts with ${detail.baseBranch}`;
  if (mergeBlocker !== null) return "Merge blocked";
  if (counts.failingChecks.length > 0) return `${counts.failingChecks.length} failing`;
  if (counts.pendingChecks.length > 0) return `${counts.pendingChecks.length} pending`;
  if (detail.reviewDecision === "CHANGES_REQUESTED") return "Changes requested";
  if (detail.reviewDecision === "REVIEW_REQUIRED") return "Review required";
  if (detail.mergeability === "mergeable" || detail.mergeStateStatus === "CLEAN") {
    return "Ready to merge";
  }
  return "Open for review";
}

function resolveChecksSubline(
  checks: PullRequestDetail["checks"],
  counts: ReadinessCheckCounts,
): string | null {
  if (counts.failingChecks.length > 0) {
    return summarizeCheckNames(counts.failingChecks, "Failing");
  }
  if (counts.pendingChecks.length > 0) {
    return summarizeCheckNames(counts.pendingChecks, "Running");
  }
  if (counts.total > 0) {
    return summarizeCheckNames(checks, null);
  }
  return null;
}

function buildReadinessSubline(
  detail: PullRequestReadinessDetail,
  counts: ReadinessCheckCounts,
  readinessPhrase: string,
  input: { mergeBlocker: string | null; stackLabel: string | null },
): string | null {
  const parts: string[] = [];
  const reviewLabel = describeReviewDecisionLabel(detail.reviewDecision);
  if (reviewLabel && reviewLabel !== readinessPhrase) {
    parts.push(reviewLabel);
  }
  const checksSummary = resolveChecksSubline(detail.checks, counts);
  if (checksSummary) {
    parts.push(checksSummary);
  }
  if (detail.stack && input.stackLabel) {
    parts.push(`Stack ${detail.stack.position}/${detail.stack.size} · ${input.stackLabel}`);
  } else if (input.mergeBlocker && detail.mergeability !== "conflicting") {
    parts.push(input.mergeBlocker);
  }
  if (parts.length === 0 && detail.state === "open") {
    parts.push(`${detail.changedFiles} ${detail.changedFiles === 1 ? "file" : "files"} changed`);
  }
  return parts.length > 0 ? parts.join(" · ") : null;
}

function resolveReadinessTone(
  detail: PullRequestReadinessDetail,
  counts: ReadinessCheckCounts,
  mergeBlocker: string | null,
): PullRequestReadinessSummary["tone"] {
  if (detail.state === "merged") return "success";
  if (detail.state !== "open") return "neutral";
  const hasBlocker =
    counts.failingChecks.length > 0 ||
    detail.mergeability === "conflicting" ||
    detail.reviewDecision === "CHANGES_REQUESTED" ||
    mergeBlocker !== null;
  if (hasBlocker) return "failure";
  if (counts.pendingChecks.length > 0 || detail.reviewDecision === "REVIEW_REQUIRED") {
    return "warning";
  }
  if (detail.isDraft) return "neutral";
  const allChecksGreen = counts.total > 0 && counts.passingCount === counts.total;
  const ready =
    detail.mergeability === "mergeable" || detail.mergeStateStatus === "CLEAN" || allChecksGreen;
  return ready ? "success" : "neutral";
}

export function buildPullRequestReadinessSummary(
  detail: PullRequestReadinessDetail,
  input: {
    mergeBlocker: string | null;
    stackLabel: string | null;
  },
): PullRequestReadinessSummary {
  const counts = summarizeReadinessChecks(detail.checks);
  const readinessPhrase = resolveReadinessPhrase(detail, counts, input.mergeBlocker);
  const checksPhrase =
    counts.total > 0 ? `${counts.passingCount}/${counts.total} checks passed` : null;
  const isOpenReady = detail.state === "open" && !detail.isDraft;
  const headline = !checksPhrase
    ? readinessPhrase
    : isOpenReady
      ? `${checksPhrase} · ${readinessPhrase}`
      : `${readinessPhrase} · ${checksPhrase}`;

  return {
    tone: resolveReadinessTone(detail, counts, input.mergeBlocker),
    headline,
    subline: buildReadinessSubline(detail, counts, readinessPhrase, input),
  };
}

export interface PullRequestCheckCountBreakdown {
  readonly total: number;
  readonly passing: number;
  readonly failing: number;
  readonly pending: number;
  readonly skipped: number;
}

export function summarizePullRequestCheckCounts(
  checks: PullRequestDetail["checks"],
): PullRequestCheckCountBreakdown {
  let passing = 0;
  let failing = 0;
  let pending = 0;
  let skipped = 0;
  for (const check of checks) {
    if (check.status === "success") passing += 1;
    else if (check.status === "failure" || check.status === "cancelled") failing += 1;
    else if (check.status === "pending") pending += 1;
    else skipped += 1;
  }
  return { total: checks.length, passing, failing, pending, skipped };
}

const DECISIVE_REVIEW_STATES = new Set<PullRequestReviewState>([
  "APPROVED",
  "CHANGES_REQUESTED",
  "DISMISSED",
]);

function parseReviewState(raw: string | null | undefined): PullRequestReviewState | null {
  const value = raw?.trim().toUpperCase();
  if (
    value === "PENDING" ||
    value === "APPROVED" ||
    value === "CHANGES_REQUESTED" ||
    value === "COMMENTED" ||
    value === "DISMISSED"
  ) {
    return value;
  }
  return null;
}

export function resolvePullRequestReviewerDetails(
  detail: Pick<PullRequestDetail, "reviewers" | "reviewerDetails" | "comments">,
): ReadonlyArray<PullRequestReviewerDetail> {
  if (detail.reviewerDetails) {
    return detail.reviewerDetails;
  }
  const reviewStateByLogin = new Map<string, PullRequestReviewState>();
  const reviews = detail.comments
    .filter((comment) => comment.kind === "review" && comment.author !== null)
    .toSorted((left, right) => left.createdAt.localeCompare(right.createdAt));
  for (const review of reviews) {
    const loginKey = review.author!.login.toLowerCase();
    const nextState = parseReviewState(review.reviewState) ?? "COMMENTED";
    const existing = reviewStateByLogin.get(loginKey);
    if (
      existing &&
      DECISIVE_REVIEW_STATES.has(existing) &&
      !DECISIVE_REVIEW_STATES.has(nextState)
    ) {
      continue;
    }
    reviewStateByLogin.set(loginKey, nextState);
  }
  return detail.reviewers.map((actor) => ({
    actor,
    state: reviewStateByLogin.get(actor.login.toLowerCase()) ?? "PENDING",
  }));
}

export function formatPullRequestMergeActionLabel(
  method: PullRequestMergeMethod,
  stackCount: number | null,
  mergeStackLabel: string,
): string {
  if (stackCount !== null) return `${mergeStackLabel} (${stackCount})`;
  if (method === "squash") return "Squash and merge";
  if (method === "rebase") return "Rebase and merge";
  return "Merge pull request";
}
