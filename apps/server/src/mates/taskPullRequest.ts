import {
  MATE_CARD_TITLE_MAX_LENGTH,
  type HubWorkState,
  type MateAutonomy,
  type MateCard,
  type OrchestrationThreadPullRequest,
  type ProjectId,
  type PullRequestDetail,
  type PullRequestMergeMethod,
  type PullRequestState,
  type RuntimeMode,
  type ThreadId,
} from "@synara/contracts";

export const SHIP_WINDOW_MS = 60 * 60_000;
export const SHIP_CARD_OPTION_ID = "ship";
export const MERGE_CARD_OPTION_ID = "merge";
export const MERGE_CARD_DISMISS_ID = "not-now";
export const SHIP_CARD_WAITING_NOTE =
  "a card in your chat asks the user whether to open it, with Not now and Yes now; do not ask again in text, only their Yes now on that card opens it";
export const UPDATE_PR_CARD_WAITING_NOTE =
  "a card in your chat asks the user whether to push new commits to the pull request, with Not now and Yes now; do not ask again in text, only their Yes now on that card pushes them";

const SHIPPABLE_STATES: ReadonlySet<HubWorkState> = new Set(["idle", "completed"]);
const PR_BODY_RESULT_MAX = 4_000;

const NEGATED_PR_PUBLISH_PATTERNS: readonly RegExp[] = [
  /\b(?:don['’]?t|do\s+not|never|not|without|skip|hold\s+off(?:\s+on)?|stop|cancel|avoid|refrain\s+from)\b[^.!?\n,;]{0,40}\b(?:open|create|make|raise|submit|file|send|put\s+up|publish|push|update|ship|crea(?:mi|re)?|apri(?:re)?|pubblica(?:re)?|aggiorna(?:re)?)\b[^.!?\n,;]{0,40}(?:\b(?:pr|prs|pull\s+requests?|branch(?:es)?|commits?)\b|#\d+)/iu,
  /\b(?:no|without|skip)\s+(?:a\s+|the\s+|new\s+)?(?:pr|pull\s+request)\b/iu,
  /\b(?:don['’]?t|do\s+not|never|without|not)\s+(?:push|publish|ship)\b/iu,
  /\bnon\s+(?:aprire|creare|pubblicare|aggiornare|pushare)\b[^.!?\n,;]{0,40}(?:\b(?:pr|pull\s+request|branch)\b|#\d+)/iu,
];

const PR_COMMAND =
  /^(?:please\s+)?(?:just\s+)?(?:(?:open|create|raise|submit|put up|make|file|send|update|crea(?:mi|re)?|apri(?:re)?|aggiorna(?:re)?)(?:\s+(?:me|tu|us|a|an|the|this|that|new|draft|linked|existing|open|una|un|il|la|le|quest[ao]))*\s+(?:prs?\b|pull requests?\b|#\d+)|(?:ship|push|publish|pubblica(?:re)?)\s+(?:(?:the|this|these|my|new|a)\s+)*(?:it\b|fix\b|patch\b|changes?\b|commits?\b|branch\b|pr\b|pull request\b|#\d+))/iu;
const CUT_PR =
  /^(?:please\s+)?(?:just\s+)?cut\s+(?:(?:a|the)\s+)?(?:pr|pull request)(?:\s+for this task)?$/iu;
const MERGE_COMMAND =
  /^(?:please\s+)?(?:just\s+)?merge(?:\s+(?:(?:a|the|this|that)\s+)?(?:pr|pull request)(?:\s*#\d+)?|\s+#\d+|\s+it)?$/iu;

export function matchesTaskPrTarget(text: string, number: number | null): boolean {
  return (
    !/(?:[\w.-]+\/[\w.-]+#|\/pull\/\d)/iu.test(text) &&
    [...text.matchAll(/(?:#|\bpr\s+|\bpull request\s+)(\d+)\b/giu)].every(
      (match) => Number(match[1]) === number,
    )
  );
}

function cutPrIntent(commands: readonly string[], operation: "publish" | "merge"): boolean {
  const parts = commands.filter(Boolean);
  if (/^verify$/iu.test(parts[1] ?? "") && parts.length >= 3) parts.splice(1, 1);
  const [first, second, third] = parts;
  if (!first || parts.length > 3) return false;
  const sharedTarget =
    /^(?:please\s+)?cut$/iu.test(first) &&
    /^merge (?:a |the )?(?:pr|pull request)$/iu.test(second ?? "");
  if (!sharedTarget && !CUT_PR.test(first)) return false;
  if (third && !/^rebuild$/iu.test(third)) return false;
  if (!second) return operation === "publish";
  if (/^(?:do not|don['’]?t|never) merge(?: it)?$/iu.test(second)) return operation === "publish";
  return MERGE_COMMAND.test(second);
}
export function taskPrIntent(
  text: string,
  operation: "publish" | "merge",
  number?: number | null,
): boolean {
  if (
    /[?"“”`>]|\b(?:if|unless|whether|example|said|asked|instead|until|wait|cancel|stop|except|or|revoke|withdraw|never mind|ask me first|hypothetically|pretend|quoted|report says)\b/iu.test(
      text,
    )
  )
    return false;
  if (number !== undefined && !matchesTaskPrTarget(text, number)) return false;
  const commands = text
    .trim()
    .replace(/[.!]+$/u, "")
    .split(/[,;.!\n]+|\b(?:and|then)\b/iu)
    .map((part) => part.trim());
  if (/\bcut\b/iu.test(text)) return cutPrIntent(commands, operation);
  if (operation === "merge") {
    if (/\b(?:never|not|no|don['’]?t|without|skip|avoid|hold|only|before|after)\b/iu.test(text))
      return false;
    return commands.some(
      (command) =>
        MERGE_COMMAND.test(command) &&
        (!/^merge$/iu.test(command) ||
          commands.some((part) => PR_COMMAND.test(part)) ||
          /#\d+|\bpr\b/iu.test(text)),
    );
  }
  return (
    !/\b(?:don['’]?t|do not|never|without|skip|avoid|no)\b[^.!?\n,;]*\b(?:open|create|publish|push|update|ship)\b/iu.test(
      text,
    ) &&
    !NEGATED_PR_PUBLISH_PATTERNS.some((pattern) => pattern.test(text)) &&
    commands.some(
      (command) =>
        PR_COMMAND.test(command) ||
        (/^(?:open|create|publish)$/iu.test(command) &&
          /^merge (?:a |the )?(?:pr|pull request)$/iu.test(commands.at(-1) ?? "")),
    )
  );
}

export function hasExplicitPrPublishIntent(
  messages: ReadonlyArray<{ readonly text: string }>,
  number?: number | null,
): boolean {
  return messages.length === 1 && taskPrIntent(messages[0]!.text, "publish", number);
}

export function directTaskPrBlocker(input: {
  readonly operation?: "publish" | "merge";
  readonly number?: number | null;
  readonly humanRooted: boolean;
  readonly callerRuntimeMode: RuntimeMode | null;
  readonly sourceRuntimeModes: ReadonlyArray<RuntimeMode | null>;
  readonly ownerAutonomy: MateAutonomy;
  readonly sourceMessages: ReadonlyArray<{ readonly text: string }>;
}): string | null {
  if (!input.humanRooted || input.sourceMessages.length !== 1)
    return "One current human request is required.";
  if (input.callerRuntimeMode !== "full-access") return "The calling chat needs Full Access.";
  if (input.sourceRuntimeModes.length !== 1 || input.sourceRuntimeModes[0] !== "full-access")
    return "The original user chat needs Full Access.";
  if (input.ownerAutonomy !== "auto") return "The task owner requires approval.";
  const operation = input.operation ?? "publish";
  if (operation === "publish")
    return hasExplicitPrPublishIntent(input.sourceMessages, input.number)
      ? null
      : "No explicit request to publish this PR.";
  return taskPrIntent(input.sourceMessages[0]!.text, operation, input.number)
    ? null
    : "No explicit request to merge this PR.";
}

export function withinShipWindow(input: {
  readonly state: HubWorkState;
  readonly updatedAt: string;
  readonly nowMs: number;
}): boolean {
  if (!SHIPPABLE_STATES.has(input.state)) return false;
  const settledAt = Date.parse(input.updatedAt);
  return Number.isFinite(settledAt) && input.nowMs - settledAt <= SHIP_WINDOW_MS;
}

export type ShipCandidate =
  | { readonly ship: true }
  | { readonly ship: false; readonly reason: string; readonly retry: boolean };

export function shipCandidate(input: {
  readonly state: HubWorkState;
  readonly updatedAt: string;
  readonly nowMs: number;
  readonly requested?: boolean;
  readonly allowExistingPr?: boolean;
  readonly worktreePath: string | null;
  readonly branch: string | null;
  readonly hasPullRequest: boolean;
  readonly turnRunning: boolean;
  readonly lastTurnCompleted: boolean;
}): ShipCandidate {
  if (!SHIPPABLE_STATES.has(input.state)) {
    return { ship: false, reason: "not settled", retry: true };
  }
  const settledAt = Date.parse(input.updatedAt);
  if (
    !input.requested &&
    (!Number.isFinite(settledAt) || input.nowMs - settledAt > SHIP_WINDOW_MS)
  ) {
    return { ship: false, reason: "settled too long ago", retry: false };
  }
  if (!input.allowExistingPr && input.hasPullRequest) {
    return { ship: false, reason: "has a pull request", retry: false };
  }
  if (!input.worktreePath || !input.branch) {
    return { ship: false, reason: "no worktree branch", retry: false };
  }
  if (input.turnRunning) return { ship: false, reason: "a turn is running", retry: true };
  if (!input.lastTurnCompleted) {
    return { ship: false, reason: "its last turn did not complete", retry: true };
  }
  return { ship: true };
}

export interface ShipGitState {
  readonly isRepo: boolean;
  readonly branch: string | null;
  readonly threadBranch: string;
  readonly isDefaultBranch: boolean;
  readonly upstreamRef: string | null;
  readonly hasRemote: boolean;
  readonly hasWorkingTreeChanges: boolean;
  readonly aheadCount: number;
  readonly behindCount?: number;
  readonly allowZeroAhead?: boolean;
  readonly githubReady: boolean;
}

export type ShipReadiness =
  | { readonly ready: true }
  | {
      readonly ready: false;
      readonly reason: string;
      readonly notable: boolean;
    };

export function shipReadiness(state: ShipGitState): ShipReadiness {
  if (!state.isRepo) return { ready: false, reason: "not a Git repository", notable: false };
  if (!state.branch) return { ready: false, reason: "detached HEAD", notable: false };
  if (state.branch !== state.threadBranch) {
    return { ready: false, reason: "the worktree is on another branch", notable: false };
  }
  if (state.isDefaultBranch) {
    return { ready: false, reason: "it is the default branch", notable: false };
  }
  if (state.upstreamRef !== null && !upstreamIsOwnBranch(state.upstreamRef, state.branch)) {
    return {
      ready: false,
      reason: `the branch tracks ${state.upstreamRef}, not its own remote branch`,
      notable: true,
    };
  }
  if (!state.hasRemote) return { ready: false, reason: "no Git remote", notable: false };
  if ((state.behindCount ?? 0) > 0) {
    return {
      ready: false,
      reason:
        "the worktree branch is behind its remote branch; pull before pushing (Synara never force-pushes)",
      notable: true,
    };
  }
  if (!state.allowZeroAhead && state.upstreamRef === null && state.aheadCount === 0) {
    return { ready: false, reason: "no commits ahead of the base", notable: false };
  }
  if (state.hasWorkingTreeChanges) {
    return {
      ready: false,
      reason: "the worktree has uncommitted changes, so Synara did not push it",
      notable: true,
    };
  }
  if (!state.githubReady) {
    return {
      ready: false,
      reason: "the GitHub CLI is not installed or not signed in",
      notable: true,
    };
  }
  return { ready: true };
}

function upstreamIsOwnBranch(upstreamRef: string, branch: string): boolean {
  const slash = upstreamRef.indexOf("/");
  return slash > 0 && upstreamRef.slice(slash + 1) === branch;
}

export type LinkedPrUpdateDecision =
  | { readonly action: "noop"; readonly url: string; readonly state: PullRequestState }
  | { readonly action: "push"; readonly prHeadSha: string; readonly localHeadSha: string }
  | { readonly action: "refuse"; readonly reason: string };

function linkedPrOwnershipIssue(input: {
  readonly linkedRepo: string | null;
  readonly remoteRepo: string | null;
  readonly threadBranch: string;
  readonly linkedPrHeadBranch: string;
  readonly detail: Pick<PullRequestDetail, "repository" | "number" | "headBranch">;
}): string | null {
  const { detail } = input;
  if (!input.linkedRepo || detail.repository.toLowerCase() !== input.linkedRepo.toLowerCase()) {
    return "The linked pull request repository could not be verified.";
  }
  if (!input.remoteRepo || input.remoteRepo.toLowerCase() !== input.linkedRepo.toLowerCase()) {
    return "The worktree remote does not match the linked pull request's repository.";
  }
  if (detail.headBranch !== input.threadBranch || input.linkedPrHeadBranch !== input.threadBranch) {
    return `The worktree branch ${input.threadBranch} does not match pull request #${detail.number} (${detail.headBranch}).`;
  }
  return null;
}

function linkedPrPushBlockReason(input: {
  readonly state: PullRequestState;
  readonly number: number;
  readonly behindCount: number;
  readonly upstreamRef: string | null;
  readonly aheadCount: number;
  readonly prHeadIsAncestorOfLocalHead: boolean;
  readonly prHeadSha: string;
  readonly localHeadSha: string;
  readonly expectedPrHeadSha?: string | null;
  readonly expectedLocalHeadSha?: string | null;
}): string | null {
  if (input.state !== "open") {
    return `Pull request #${input.number} is ${input.state}, not open.`;
  }
  if (input.behindCount > 0) {
    return "The worktree branch is behind its remote branch; pull before pushing (Synara never force-pushes).";
  }
  if (input.upstreamRef !== null && input.aheadCount === 0) {
    return "The worktree tracking branch does not match the linked pull request head; fetch and check the branch first.";
  }
  if (!input.prHeadIsAncestorOfLocalHead) {
    return "The pull request head changed or diverged from this worktree; pull or reconcile before pushing (Synara never force-pushes).";
  }
  if (input.expectedPrHeadSha !== undefined && input.expectedPrHeadSha !== input.prHeadSha) {
    return "The pull request changed since this question. Look at the new commits first.";
  }
  if (
    input.expectedLocalHeadSha !== undefined &&
    input.expectedLocalHeadSha !== input.localHeadSha
  ) {
    return "The worktree commits changed since this question. Look at the new commits first.";
  }
  return null;
}

export function evaluateLinkedPrUpdate(input: {
  readonly linkedRepo: string | null;
  readonly remoteRepo: string | null;
  readonly threadBranch: string;
  readonly linkedPrHeadBranch: string;
  readonly localHeadSha: string | null;
  readonly upstreamRef: string | null;
  readonly aheadCount: number;
  readonly behindCount: number;
  readonly prHeadIsAncestorOfLocalHead: boolean;
  readonly detail: Pick<
    PullRequestDetail,
    "repository" | "number" | "url" | "state" | "headBranch" | "commits"
  >;
  readonly expectedPrHeadSha?: string | null;
  readonly expectedLocalHeadSha?: string | null;
}): LinkedPrUpdateDecision {
  const ownershipIssue = linkedPrOwnershipIssue(input);
  if (ownershipIssue) return { action: "refuse", reason: ownershipIssue };
  if (!input.localHeadSha) {
    return { action: "refuse", reason: "Could not read the worktree's HEAD commit." };
  }
  const prHeadSha = input.detail.commits.at(-1)?.oid ?? null;
  if (!prHeadSha) {
    return {
      action: "refuse",
      reason: "Synara could not verify the pull request's current head commit.",
    };
  }
  if (input.localHeadSha === prHeadSha) {
    return { action: "noop", url: input.detail.url, state: input.detail.state };
  }
  const blockReason = linkedPrPushBlockReason({
    state: input.detail.state,
    number: input.detail.number,
    behindCount: input.behindCount,
    upstreamRef: input.upstreamRef,
    aheadCount: input.aheadCount,
    prHeadIsAncestorOfLocalHead: input.prHeadIsAncestorOfLocalHead,
    prHeadSha,
    localHeadSha: input.localHeadSha,
    ...(input.expectedPrHeadSha !== undefined
      ? { expectedPrHeadSha: input.expectedPrHeadSha }
      : {}),
    ...(input.expectedLocalHeadSha !== undefined
      ? { expectedLocalHeadSha: input.expectedLocalHeadSha }
      : {}),
  });
  if (blockReason) return { action: "refuse", reason: blockReason };
  return { action: "push", prHeadSha, localHeadSha: input.localHeadSha };
}

export function pullRequestTextFor(input: {
  readonly taskTitle: string;
  readonly result: string | null;
  readonly mateName: string;
}): { readonly title: string; readonly body: string } {
  const result = input.result?.trim();
  const clipped =
    result && result.length > PR_BODY_RESULT_MAX
      ? `${result.slice(0, PR_BODY_RESULT_MAX - 1)}…`
      : result;
  return {
    title: input.taskTitle.trim().slice(0, 300),
    body: `${clipped || "The task filed no result."}\n\nOpened by Synara when ${input.mateName}'s task finished.`,
  };
}

export function shipCardId(taskThreadId: string): string {
  return `mates:card:ship:${taskThreadId}`;
}

export function updatePrCardId(taskThreadId: string, prNumber: number): string {
  return `mates:card:ship:${taskThreadId}:pr:${prNumber}`;
}

export function shipCardFor(input: {
  readonly taskId: string;
  readonly taskThreadId: ThreadId;
  readonly mateId: ProjectId;
  readonly branch: string;
  readonly projectName?: string | null;
  readonly headSha?: string | null;
  readonly taskTitle: string;
  readonly createdAt: string;
}): MateCard {
  const projectName = input.projectName?.trim() || null;
  const title = projectName
    ? `Open a pull request for ${input.branch} in ${projectName}?`
    : `Open a pull request for ${input.branch}?`;
  return {
    id: shipCardId(input.taskThreadId),
    kind: "ship-pr",
    mateId: input.mateId,
    title: title.slice(0, MATE_CARD_TITLE_MAX_LENGTH),
    body: input.taskTitle.trim().slice(0, 300),
    options: [
      { id: SHIP_CARD_OPTION_ID, label: "Yes now", tone: "primary" },
      { id: MERGE_CARD_DISMISS_ID, label: "Not now", tone: "dismiss" },
    ],
    task: {
      id: input.taskId,
      threadId: input.taskThreadId,
      branch: input.branch,
      ...(projectName ? { projectName: projectName.slice(0, 200) } : {}),
      ...(input.headSha ? { headSha: input.headSha } : {}),
    },
    createdAt: input.createdAt,
  };
}

export function updatePrCardFor(input: {
  readonly taskId: string;
  readonly taskThreadId: ThreadId;
  readonly mateId: ProjectId;
  readonly projectName?: string | null;
  readonly taskTitle: string;
  readonly pr: Pick<OrchestrationThreadPullRequest, "number" | "url" | "baseBranch" | "headBranch">;
  readonly prHeadSha: string;
  readonly localHeadSha: string;
  readonly createdAt: string;
}): MateCard {
  const projectName = input.projectName?.trim() || null;
  const title = projectName
    ? `Push new commits to PR #${input.pr.number} on ${input.pr.headBranch} in ${projectName}?`
    : `Push new commits to PR #${input.pr.number} on ${input.pr.headBranch}?`;
  return {
    id: updatePrCardId(input.taskThreadId, input.pr.number),
    kind: "ship-pr",
    mateId: input.mateId,
    title: title.slice(0, MATE_CARD_TITLE_MAX_LENGTH),
    body: input.taskTitle.trim().slice(0, 300),
    options: [
      { id: SHIP_CARD_OPTION_ID, label: "Yes now", tone: "primary" },
      { id: MERGE_CARD_DISMISS_ID, label: "Not now", tone: "dismiss" },
    ],
    pullRequest: {
      threadId: input.taskThreadId,
      number: input.pr.number,
      url: input.pr.url,
      baseBranch: input.pr.baseBranch,
      headBranch: input.pr.headBranch,
      headSha: input.prHeadSha,
      localHeadSha: input.localHeadSha,
      taskId: input.taskId,
    },
    createdAt: input.createdAt,
  };
}

export function mergeCardId(taskThreadId: string, prNumber: number): string {
  return `mates:card:merge:${taskThreadId}:${prNumber}`;
}

export function mergeCardDue(input: {
  readonly state: HubWorkState;
  readonly updatedAt: string;
  readonly nowMs: number;
  readonly pr: Pick<OrchestrationThreadPullRequest, "state" | "isDraft"> | null;
}): boolean {
  if (!input.pr || !withinShipWindow(input)) return false;
  return input.pr.state === "open" && input.pr.isDraft !== true;
}

export function mergeCardFor(input: {
  readonly taskThreadId: ThreadId;
  readonly mateId: ProjectId;
  readonly pr: Pick<
    OrchestrationThreadPullRequest,
    "number" | "title" | "url" | "baseBranch" | "headBranch"
  >;
  readonly headSha: string | null;
  readonly createdAt: string;
}): MateCard {
  return {
    id: mergeCardId(input.taskThreadId, input.pr.number),
    kind: "merge-pr",
    mateId: input.mateId,
    title: `Merge PR #${input.pr.number} into ${input.pr.baseBranch}?`,
    body: input.pr.title,
    options: [
      { id: MERGE_CARD_OPTION_ID, label: "Yes, merge", tone: "primary" },
      { id: MERGE_CARD_DISMISS_ID, label: "Not now", tone: "dismiss" },
    ],
    pullRequest: {
      threadId: input.taskThreadId,
      number: input.pr.number,
      url: input.pr.url,
      baseBranch: input.pr.baseBranch,
      headBranch: input.pr.headBranch,
      ...(input.headSha ? { headSha: input.headSha } : {}),
    },
    createdAt: input.createdAt,
  };
}

export type DirectMergeDecision =
  | { readonly merge: true; readonly method: PullRequestMergeMethod }
  | { readonly merge: false; readonly reason: string };

export function decideDirectMerge(input: {
  readonly cardHeadSha: string | null;
  readonly cardBaseBranch: string;
  readonly detail: Pick<
    PullRequestDetail,
    | "state"
    | "isDraft"
    | "mergeability"
    | "mergeStateStatus"
    | "commits"
    | "mergeCapabilities"
    | "baseBranch"
  >;
}): DirectMergeDecision {
  const { detail } = input;
  if (detail.state === "merged") return { merge: false, reason: "It is already merged." };
  if (detail.state === "closed") return { merge: false, reason: "The pull request is closed." };
  if (detail.isDraft) return { merge: false, reason: "The pull request is a draft." };
  const head = detail.commits.at(-1)?.oid ?? null;
  if (!input.cardHeadSha || head !== input.cardHeadSha) {
    return {
      merge: false,
      reason: "The pull request changed since this question. Look at the new commits first.",
    };
  }
  if (detail.baseBranch !== input.cardBaseBranch) {
    return {
      merge: false,
      reason: `The pull request now targets ${detail.baseBranch}, not ${input.cardBaseBranch}. Look at it first.`,
    };
  }
  const mergeState = (detail.mergeStateStatus ?? "").toUpperCase();
  if (detail.mergeability === "conflicting" || mergeState === "DIRTY") {
    return { merge: false, reason: `It conflicts with ${detail.baseBranch}.` };
  }
  if (mergeState === "BEHIND") {
    return { merge: false, reason: `The branch is behind ${detail.baseBranch}; update it first.` };
  }
  if (mergeState === "BLOCKED") {
    return { merge: false, reason: "GitHub blocks the merge (required checks or reviews)." };
  }
  const capabilities = detail.mergeCapabilities;
  const method: PullRequestMergeMethod | null = capabilities.squash
    ? "squash"
    : capabilities.merge
      ? "merge"
      : capabilities.rebase
        ? "rebase"
        : null;
  if (!method) return { merge: false, reason: "The repository allows no merge method." };
  return { merge: true, method };
}
