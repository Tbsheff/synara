import type { PullRequestCheck } from "@synara/contracts";

export type PullRequestPillCheckStatus = "success" | "failure" | "neutral";

export function resolvePullRequestPillCheckStatus(
  checks: ReadonlyArray<Pick<PullRequestCheck, "status">> | null | undefined,
): PullRequestPillCheckStatus {
  if (!checks || checks.length === 0) {
    return "neutral";
  }

  let hasPending = false;
  let hasSuccess = false;
  for (const check of checks) {
    if (check.status === "failure" || check.status === "cancelled") {
      return "failure";
    }
    if (check.status === "pending") {
      hasPending = true;
    } else if (check.status === "success") {
      hasSuccess = true;
    }
  }

  if (hasPending) {
    return "neutral";
  }
  return hasSuccess ? "success" : "neutral";
}

export function selectPullRequestPillCheckStatus(
  detail: { readonly checks: ReadonlyArray<Pick<PullRequestCheck, "status">> } | null | undefined,
): PullRequestPillCheckStatus {
  return resolvePullRequestPillCheckStatus(detail?.checks);
}
