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
  /\b(?:don['’]?t|do\s+not|never|not|without|skip|hold\s+off(?:\s+on)?|stop|cancel|avoid|refrain\s+from)\b[^.!?\n,;—–]{0,40}\b(?:open(?:ing)?|creat(?:e|ing)|cut(?:ting)?|mak(?:e|ing)|rais(?:e|ing)|submit(?:ting)?|fil(?:e|ing)|send(?:ing)?|put(?:ting)?\s+up|post(?:ing)?|prep(?:ping|ar(?:e|ing))?|draft(?:ing)?|publish(?:ing)?|push(?:ing)?|updat(?:e|ing)|ship(?:ping)?|crea(?:mi|re)?|apri(?:re)?|pubblica(?:re)?|aggiorna(?:re)?)\b[^.!?\n,;—–]{0,40}(?:\b(?:pr|prs|pull\s+requests?|branch(?:es)?|commits?|them|everything|all)\b|#\d+)/iu,
  /\b(?:no|without|skip)\s+(?:a\s+|the\s+|new\s+|any\s+)?(?:prs?|pull\s+requests?)\b/iu,
  /\b(?:don['’]?t|do\s+not|never|without|not)\s+(?:push|publish|ship|cut)\b/iu,
  /\bnon\s+(?:aprire|creare|pubblicare|aggiornare|pushare)\b[^.!?\n,;—–]{0,40}(?:\b(?:pr|pull\s+request|branch)\b|#\d+)/iu,
];

const INLINE_NEGATED_PR_PUBLISH =
  /\b(?:don['’]?t|do not|never|without|skip|avoid|no|hold off(?:\s+on)?)\b[^.!?\n,;—–]*\b(?:open(?:ing)?|creat(?:e|ing)|cut(?:ting)?|publish(?:ing)?|push(?:ing)?|updat(?:e|ing)|ship(?:ping)?|post(?:ing)?|prep(?:ping|ar(?:e|ing))?|draft(?:ing)?)\b/iu;

const PR_LEAD_IN =
  /^(?:(?:please|just|now|actually|also|ok(?:ay)?|yes|yeah|yep|sure|alright|great|nice|lgtm|looks\s+good|go\s+ahead|let['’]?s|(?:can|could|will|would)\s+you)\s+)+/iu;

const PR_DETERMINER =
  "(?:me|tu|us|up|out|a|an|the|this|that|these|those|my|our|their|all|every|each|both|new|draft|linked|existing|open|remaining|finished|completed|ready|pending|clean|una|un|il|la|le|i|gli|quest[aoie])";

const PR_COMMAND = new RegExp(
  `^(?:` +
    `(?:open(?:\\s+up)?|create|cut|raise|submit|put\\s+up|make|file|send(?:\\s+up)?|update|post|prep(?:are)?|spin\\s+up|push\\s+up|draft|refresh|sync|crea(?:mi|re)?|apri(?:re)?|aggiorna(?:re)?)(?:\\s+${PR_DETERMINER})*\\s+(?:prs?\\b|pull\\s+requests?\\b|#\\d+)` +
    `|(?:ship|push(?:\\s+(?:up|out))?|publish|pubblica(?:re)?)\\s+(?:${PR_DETERMINER}\\s+)*(?:of\\s+(?:them|these|those)\\b|it\\b|them\\b|everything\\b|all(?:\\s+of\\s+(?:them|these|those))?\\b|both\\b|these\\b|those\\b|fix(?:es)?\\b|patch(?:es)?\\b|changes?\\b|commits?\\b|updates?\\b|branch(?:es)?\\b|work\\b|tasks?\\b|prs?\\b|pull\\s+requests?\\b|#\\d+)` +
    `|(?:turn|convert)\\s+(?:${PR_DETERMINER}\\s+)*(?:it|them|everything|all|both|these|those|branch(?:es)?|changes?|commits?|work|tasks?)\\s+into\\s+(?:${PR_DETERMINER}\\s+)*(?:prs?\\b|pull\\s+requests?\\b)` +
    `|get\\s+(?:${PR_DETERMINER}\\s+)*(?:prs?\\b|pull\\s+requests?\\b)\\s+(?:up|open|opened|out|created)\\b` +
    `|pr\\s+(?:it|this|that|them|these|those|everything|all(?:\\s+of\\s+(?:them|these|those))?)\\b` +
    `)`,
  "iu",
);

const UNNUMBERED_NEW_PR_COMMAND = new RegExp(
  `^(?:` +
    `(?:open(?:\\s+up)?|create|cut|raise|submit|put\\s+up|make|file|send(?:\\s+up)?|post|prep(?:are)?|spin\\s+up|push\\s+up|draft|crea(?:mi|re)?|apri(?:re)?)(?:\\s+${PR_DETERMINER})*\\s+(?:prs?\\b|pull\\s+requests?\\b)` +
    `|(?:turn|convert)\\s+(?:${PR_DETERMINER}\\s+)*(?:it|them|everything|all|both|these|those|branch(?:es)?|changes?|commits?|work|tasks?)\\s+into\\s+(?:${PR_DETERMINER}\\s+)*(?:prs?\\b|pull\\s+requests?\\b)` +
    `|get\\s+(?:${PR_DETERMINER}\\s+)*(?:prs?\\b|pull\\s+requests?\\b)\\s+(?:up|open|opened|out|created)\\b` +
    `|pr\\s+(?:everything|all(?:\\s+of\\s+(?:them|these|those))?|them|these|those)\\b` +
    `)`,
  "iu",
);
const MERGE_COMMAND =
  /^(?:please\s+)?(?:just\s+)?merge(?:\s+(?:(?:a|the|this|that|these|those|all|both)\s+)?(?:prs?|pull requests?)(?:\s*#?\d+)?|\s+#\d+(?:\s*,\s*#\d+)*|\s+(?:it|them|both))?$/iu;

const BARE_PR_NUMBER_CLAUSE = /^(?:(?:#|(?:pr|pull\s+request)\s+#?))(\d+)$/iu;
const PR_NUMBER_PATTERN = /(?:#|\bpr\s+|\bpull request\s+)(\d+)\b/giu;
const EXTERNAL_PR_REF_PATTERN = /(?:[\w.-]+\/[\w.-]+#|\/pull\/\d|\bfor\s+[\w.-]+\/[\w.-]+\b)/iu;
const DISALLOWED_PR_INTENT_WORDS =
  /\b(?:if|unless|whether|example|said|asked|instead|until|wait|cancel|stop|except|or|revoke|withdraw|never\s+mind|ask\s+me\s+first|hypothetically|pretend|quoted|report\s+says)\b/iu;
const INLINE_CODE_SPAN = /`([^`\n]{1,120})`/gu;
const CODE_SPAN_COMMAND_VERB =
  /\b(?:open|create|cut|publish|push|ship|update|merge|post|prep(?:are)?|draft)\b/iu;
const POLITE_PUBLISH_QUESTION =
  /^(?:(?:ok(?:ay)?|hey|hi|yes|yeah|yep|looks\s+good|lgtm|great|nice)[,!\s]+)?(?:can|could|will|would)\s+you\b/iu;
const IGNORED_SHIP_SCRATCH_PATH = /(?:^|\/)\.artifacts(?:\/|$)|^\.synara(?:-[^/]+)?(?:\/|$)/u;

export function isIgnoredShipScratchPath(filePath: string): boolean {
  const normalized = filePath.replaceAll("\\", "/").replace(/^\.\//u, "");
  return IGNORED_SHIP_SCRATCH_PATH.test(normalized);
}

export function hasBlockingPorcelainChanges(porcelainV1Z: string): boolean | null {
  const records = porcelainV1Z.split("\0");
  let count = 0;
  for (let index = 0; index < records.length; index += 1) {
    const record = records[index] ?? "";
    if (record.length === 0) continue;
    count += 1;
    if (record.length < 4) return true;
    const status = record.slice(0, 2);
    const filePath = record.slice(3);
    if (status[0] === "R" || status[0] === "C" || status[1] === "R" || status[1] === "C") {
      index += 1;
    }
    if (status !== "??" || !isIgnoredShipScratchPath(filePath)) {
      return true;
    }
  }
  return count === 0 ? null : false;
}

export function mentionedPrNumbers(text: string): readonly number[] {
  return [...text.matchAll(PR_NUMBER_PATTERN)].map((match) => Number(match[1]));
}

function stripLeadIn(command: string): string {
  return command.replace(PR_LEAD_IN, "").trim();
}

function splitCommandClauses(text: string): string[] {
  return text
    .trim()
    .replace(/[.!?]+$/u, "")
    .split(/[,;.!\n&—–]+|\b(?:and|then)\b/iu)
    .map((part) => part.trim())
    .filter(Boolean);
}

function sanitizePublishCodeSpans(text: string): string | null {
  if (!text.includes("`")) return text;
  let rejected = false;
  const sanitized = text.replace(INLINE_CODE_SPAN, (_full, inner: string) => {
    if (CODE_SPAN_COMMAND_VERB.test(inner)) {
      rejected = true;
      return "";
    }
    return inner;
  });
  return rejected || sanitized.includes("`") ? null : sanitized;
}

export function matchesTaskPrTarget(text: string, number: number | null): boolean {
  if (EXTERNAL_PR_REF_PATTERN.test(text)) return false;
  const numbers = mentionedPrNumbers(text);
  if (numbers.length === 0) return true;
  if (number !== null) return numbers.includes(number);
  const sanitized = sanitizePublishCodeSpans(text);
  if (sanitized === null) return false;
  return splitCommandClauses(sanitized).some((clause) => {
    const stripped = stripLeadIn(clause);
    return UNNUMBERED_NEW_PR_COMMAND.test(stripped) && mentionedPrNumbers(stripped).length === 0;
  });
}

function isValidBareMergeCommand(
  command: string,
  text: string,
  commands: readonly string[],
): boolean {
  return (
    !/^merge$/iu.test(command) ||
    commands.some((part) => PR_COMMAND.test(stripLeadIn(part))) ||
    /#\d+|\bprs?\b/iu.test(text)
  );
}

function collectMergePrNumbers(text: string, commands: readonly string[]): Set<number> | null {
  const mergeNumbers = new Set<number>();
  let inMergeList = false;
  let hasMergeCommand = false;
  let hasUnnumberedMerge = false;
  for (const command of commands) {
    if (MERGE_COMMAND.test(command)) {
      inMergeList = isValidBareMergeCommand(command, text, commands);
      if (!inMergeList) continue;
      hasMergeCommand = true;
      const targets = mentionedPrNumbers(command);
      if (targets.length === 0) hasUnnumberedMerge = true;
      for (const target of targets) mergeNumbers.add(target);
      continue;
    }
    const bare = inMergeList ? BARE_PR_NUMBER_CLAUSE.exec(command) : null;
    if (bare) mergeNumbers.add(Number(bare[1]));
    else inMergeList = false;
  }
  return hasMergeCommand && !(hasUnnumberedMerge && mergeNumbers.size > 0) ? mergeNumbers : null;
}

function hasReviewOnlyClause(commands: readonly string[]): boolean {
  return commands.some((clause) => /^(?:please\s+)?review\b/iu.test(stripLeadIn(clause)));
}

function mergePrIntent(text: string, number?: number | null): boolean {
  if (
    /[?"“”`>]/u.test(text) ||
    DISALLOWED_PR_INTENT_WORDS.test(text) ||
    EXTERNAL_PR_REF_PATTERN.test(text) ||
    /\b(?:never|not|no|don['’]?t|without|skip|avoid|hold|only|before|after)\b/iu.test(text)
  ) {
    return false;
  }
  const commands = splitCommandClauses(text);
  if (hasReviewOnlyClause(commands)) return false;
  const mergeNumbers = collectMergePrNumbers(text, commands);
  if (!mergeNumbers) return false;
  const allNumbers = mentionedPrNumbers(text);
  if (allNumbers.length === 0) return true;
  if (allNumbers.some((target) => !mergeNumbers.has(target))) return false;
  return number === undefined || (number !== null && mergeNumbers.has(number));
}

function isDisallowedPublishQuestion(text: string): boolean {
  if (!text.includes("?")) return false;
  const trimmed = text.trim();
  return (
    trimmed.indexOf("?") !== trimmed.length - 1 ||
    !POLITE_PUBLISH_QUESTION.test(trimmed) ||
    /\b(?:should|why|what|how|think)\b/iu.test(trimmed)
  );
}

function matchesPublishCommand(commands: readonly string[]): boolean {
  if (hasReviewOnlyClause(commands)) return false;
  const lastStripped = stripLeadIn(commands.at(-1) ?? "");
  const endsWithPrMerge = /^merge (?:(?:a|the|all|these|those) )?(?:prs?|pull requests?)$/iu.test(
    lastStripped,
  );
  return commands.some((command) => {
    const stripped = stripLeadIn(command);
    return (
      PR_COMMAND.test(stripped) ||
      (endsWithPrMerge && /^(?:open|create|cut|publish)$/iu.test(stripped))
    );
  });
}

function publishPrIntent(text: string, number?: number | null): boolean {
  const sanitized = sanitizePublishCodeSpans(text);
  if (sanitized === null) return false;
  if (
    /["“”>]/u.test(sanitized) ||
    DISALLOWED_PR_INTENT_WORDS.test(sanitized) ||
    EXTERNAL_PR_REF_PATTERN.test(sanitized) ||
    isDisallowedPublishQuestion(sanitized)
  ) {
    return false;
  }
  if (number !== undefined && !matchesTaskPrTarget(sanitized, number)) return false;
  if (
    INLINE_NEGATED_PR_PUBLISH.test(sanitized) ||
    NEGATED_PR_PUBLISH_PATTERNS.some((pattern) => pattern.test(sanitized))
  ) {
    return false;
  }
  return matchesPublishCommand(splitCommandClauses(sanitized));
}

export function taskPrIntent(
  text: string,
  operation: "publish" | "merge",
  number?: number | null,
): boolean {
  return operation === "merge" ? mergePrIntent(text, number) : publishPrIntent(text, number);
}

function isNegatedOrCancelledPublish(text: string): boolean {
  return (
    INLINE_NEGATED_PR_PUBLISH.test(text) ||
    NEGATED_PR_PUBLISH_PATTERNS.some((pattern) => pattern.test(text)) ||
    /^\s*(?:stop|cancel|wait|hold off|never ?mind)\b/iu.test(text)
  );
}

export function hasExplicitPrPublishIntent(
  messages: ReadonlyArray<{ readonly text: string }>,
  number?: number | null,
): boolean {
  if (messages.length === 0) return false;
  let matched = false;
  for (const message of messages) {
    if (isNegatedOrCancelledPublish(message.text)) return false;
    if (taskPrIntent(message.text, "publish", number)) matched = true;
  }
  return matched;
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
  const operation = input.operation ?? "publish";
  if (
    !input.humanRooted ||
    input.sourceMessages.length === 0 ||
    (operation === "merge" && input.sourceMessages.length !== 1)
  )
    return "One current human request is required.";
  if (input.callerRuntimeMode !== "full-access") return "The calling chat needs Full Access.";
  if (
    input.sourceRuntimeModes.length === 0 ||
    input.sourceRuntimeModes.some((mode) => mode !== "full-access")
  )
    return "The original user chat needs Full Access.";
  if (input.ownerAutonomy !== "auto") return "The task owner requires approval.";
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
