import type {
  AutomationDefinition,
  HubWorkItem,
  ProjectId,
  ProjectTask,
  ThreadId,
} from "@synara/contracts";

import type { AppState } from "../../../storeState";
import type { ThreadPullRequest } from "../../../hooks/useThreadPullRequests";
import type { SidebarThreadSummary } from "../../../types";
import { isSidechatThread } from "@synara/shared/sidechatThread";
import { pullRequestLinkKey, visiblePullRequestLinks } from "@synara/shared/threadPullRequestLinks";
import { hasUnseenCompletion } from "../../Sidebar.logic";
import {
  canSessionAnswerPendingRequests,
  groupThreadNeedsAttention as sharedGroupThreadNeedsAttention,
  isGroupTaskFinished,
  resolveGroupThreadState,
  type GroupThreadSectionId,
  type GroupThreadStateThread,
} from "@synara/shared/groupThreadState";

export type { GroupThreadSectionId };

export interface GroupThreadSectionSpec {
  readonly id: GroupThreadSectionId;
  readonly labelKey: string;
  readonly defaultOpen: boolean;
}

export const GROUP_THREAD_SECTIONS: readonly GroupThreadSectionSpec[] = [
  { id: "waiting", labelKey: "workspace:hubStateWaiting", defaultOpen: true },
  { id: "working", labelKey: "workspace:hubStateWorking", defaultOpen: true },
  { id: "review", labelKey: "workspace:hubStateReview", defaultOpen: true },
  { id: "landing", labelKey: "workspace:hubStateLanding", defaultOpen: true },
  { id: "idle", labelKey: "workspace:hubStateIdle", defaultOpen: true },
  { id: "resolved", labelKey: "workspace:hubStateResolved", defaultOpen: false },
];

export const GROUP_THREAD_FAMILY_PRIORITY: readonly GroupThreadSectionId[] = [
  "waiting",
  "working",
  "review",
  "landing",
  "idle",
  "resolved",
];

export const groupThreadNeedsAttention: (thread: GroupThreadStateThread) => boolean =
  sharedGroupThreadNeedsAttention;
export { resolveGroupThreadState };

export function hasIncludedAncestor(
  thread: {
    readonly sourceThreadId?: ThreadId | null | undefined;
    readonly parentThreadId?: ThreadId | null | undefined;
  },
  includedIds: ReadonlySet<ThreadId>,
): boolean {
  return (
    (thread.sourceThreadId != null && includedIds.has(thread.sourceThreadId)) ||
    (thread.parentThreadId != null && includedIds.has(thread.parentThreadId))
  );
}

function isDirectGroupMemberThread(
  thread: SidebarThreadSummary,
  input: {
    readonly groupProjectId: ProjectId;
    readonly memberThreadIds: ReadonlySet<ThreadId>;
    readonly coordinatorThreadId: ThreadId | null;
  },
): boolean {
  if (thread.projectId === input.groupProjectId || input.memberThreadIds.has(thread.id)) {
    return true;
  }
  return (
    input.coordinatorThreadId !== null &&
    (thread.sourceThreadId === input.coordinatorThreadId ||
      thread.parentThreadId === input.coordinatorThreadId)
  );
}
export function collectGroupThreadSummaries(input: {
  readonly threads: readonly SidebarThreadSummary[];
  readonly groupProjectId: ProjectId;
  readonly memberThreadIds: ReadonlySet<ThreadId>;
  readonly coordinatorThreadId: ThreadId | null;
}): SidebarThreadSummary[] {
  const candidates = input.threads.filter(
    (thread) => thread.id !== input.coordinatorThreadId && !isSidechatThread(thread),
  );
  const includedIds = new Set<ThreadId>(
    candidates
      .filter((thread) => isDirectGroupMemberThread(thread, input))
      .map((thread) => thread.id),
  );
  let changed = true;
  while (changed) {
    changed = false;
    for (const thread of candidates) {
      if (!includedIds.has(thread.id) && hasIncludedAncestor(thread, includedIds)) {
        includedIds.add(thread.id);
        changed = true;
      }
    }
  }
  return candidates.filter((thread) => includedIds.has(thread.id));
}

export type GroupThreadRowLine =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "key"; readonly key: string };

export type GroupThreadRowLineTone = "default" | "action" | "error";

export type GroupThreadPullRequest = Pick<
  NonNullable<ThreadPullRequest>,
  "number" | "state" | "title" | "url"
> & {
  readonly additions?: number | null | undefined;
  readonly deletions?: number | null | undefined;
};

const PULL_REQUEST_STATE_ORDER = { open: 0, merged: 1, closed: 2 } as const;

export function collectGroupThreadPullRequests(
  thread: Pick<SidebarThreadSummary, "pullRequests">,
  current: GroupThreadPullRequest | null,
): GroupThreadPullRequest[] {
  const byKey = new Map<string, GroupThreadPullRequest>(
    visiblePullRequestLinks(thread.pullRequests).map(({ pullRequest }) => [
      pullRequestLinkKey(pullRequest.url),
      pullRequest,
    ]),
  );
  if (current) byKey.set(pullRequestLinkKey(current.url), current);
  return [...byKey.values()].toSorted(
    (left, right) =>
      PULL_REQUEST_STATE_ORDER[left.state] - PULL_REQUEST_STATE_ORDER[right.state] ||
      left.number - right.number,
  );
}

export interface GroupThreadRow {
  readonly thread: SidebarThreadSummary;
  readonly task: ProjectTask | null;
  readonly state: GroupThreadSectionId;
  readonly pullRequest: ThreadPullRequest;
  readonly pullRequests: readonly GroupThreadPullRequest[];
  readonly projectName: string | null;
  readonly resultLine: string | null;
  readonly taskLine: string | null;
  readonly line: GroupThreadRowLine | null;
  readonly lineTone: GroupThreadRowLineTone;
  readonly unread: boolean;
  readonly canReopen: boolean;
}

export function firstLineOf(text: string | null | undefined): string | null {
  const line = text?.split("\n").find((entry) => entry.trim().length > 0) ?? null;
  return line === null ? null : line.trim();
}

function textLine(text: string | null | undefined): GroupThreadRowLine | null {
  const line = firstLineOf(text);
  return line === null ? null : { kind: "text", text: line };
}

function keyLine(key: string): GroupThreadRowLine {
  return { kind: "key", key: `workspace:${key}` };
}

function resolveWaitingLine(
  thread: SidebarThreadSummary,
  resultLine: string | null,
): { readonly line: GroupThreadRowLine; readonly lineTone: GroupThreadRowLineTone } {
  if (canSessionAnswerPendingRequests(thread.session)) {
    if (thread.hasPendingApprovals) {
      return { line: keyLine("hubReviewPermission"), lineTone: "action" };
    }
    if (thread.hasPendingUserInput) {
      return { line: keyLine("hubAnswerQuestion"), lineTone: "action" };
    }
  }
  const failed =
    thread.session?.orchestrationStatus === "error" || thread.latestTurn?.state === "error";
  if (failed) {
    return {
      line: textLine(thread.session?.lastError) ?? keyLine("hubThreadFailed"),
      lineTone: "error",
    };
  }
  return {
    line: textLine(resultLine ?? thread.latestReplyPreview) ?? keyLine("hubReviewThread"),
    lineTone: "default",
  };
}

function resolveWorkingLine(
  thread: SidebarThreadSummary & { readonly isQueued: boolean },
  work: HubWorkItem | undefined,
  taskLine: string | null,
) {
  if (thread.isQueued) return textLine(work?.queueReason) ?? keyLine("hubThreadQueued");
  const step = work?.progress?.steps.find((entry) => entry.status === "inProgress");
  return textLine(step?.text ?? work?.progress?.summary ?? taskLine);
}

function resolveGroupThreadRowLine(input: {
  readonly thread: SidebarThreadSummary & { readonly isQueued: boolean };
  readonly state: GroupThreadSectionId;
  readonly work: HubWorkItem | undefined;
  readonly pullRequest: ThreadPullRequest;
  readonly resultLine: string | null;
  readonly taskLine: string | null;
  readonly projectName: string | null;
}): { readonly line: GroupThreadRowLine | null; readonly lineTone: GroupThreadRowLineTone } {
  const { thread, state, resultLine, taskLine } = input;
  if (state === "waiting") return resolveWaitingLine(thread, resultLine);
  if (state === "working") {
    return { line: resolveWorkingLine(thread, input.work, taskLine), lineTone: "default" };
  }
  if (state === "landing") {
    return {
      line: keyLine(
        input.pullRequest?.landing === "merge-queue" ? "hubLandingQueue" : "hubLandingAutoMerge",
      ),
      lineTone: "default",
    };
  }
  const happened = textLine(resultLine ?? thread.latestReplyPreview);
  if (happened) return { line: happened, lineTone: "default" };
  if (state === "review") {
    if (input.pullRequest) {
      return { line: null, lineTone: "default" };
    }
    return {
      line: keyLine("hubReviewThread"),
      lineTone: "default",
    };
  }
  return { line: textLine(taskLine ?? input.projectName), lineTone: "default" };
}

function resolveWorkResultLine(
  thread: SidebarThreadSummary,
  work: HubWorkItem | undefined,
): string | null {
  if (work?.state !== "completed" && work?.state !== "failed") return null;
  const isCurrent = !thread.latestTurn || work.updatedAt >= thread.latestTurn.requestedAt;
  return isCurrent ? firstLineOf(work.resultSummary) : null;
}

interface BuildGroupThreadRowsInput {
  readonly threads: readonly SidebarThreadSummary[];
  readonly taskByThreadId: ReadonlyMap<ThreadId, ProjectTask>;
  readonly indexArchivedThreadIds: ReadonlySet<ThreadId>;
  readonly pullRequests: ReadonlyMap<ThreadId, ThreadPullRequest>;
  readonly projectNameById: ReadonlyMap<ProjectId, string>;
  readonly groupProjectId: ProjectId;
  readonly groupProjectName: string;
  readonly needsYouThreadIds?: ReadonlySet<ThreadId>;
  readonly latestWorkByThread?: ReadonlyMap<ThreadId, HubWorkItem>;
  readonly queuedThreadIds?: ReadonlySet<ThreadId>;
}

function resolveForeignProjectName(
  thread: SidebarThreadSummary,
  input: BuildGroupThreadRowsInput,
): string | null {
  if (thread.projectId === input.groupProjectId) return null;
  const name = input.projectNameById.get(thread.projectId) ?? null;
  return name === input.groupProjectName ? null : name;
}

function buildGroupThreadRow(
  summary: SidebarThreadSummary,
  input: BuildGroupThreadRowsInput,
): GroupThreadRow {
  const work = input.latestWorkByThread?.get(summary.id);
  const task = input.taskByThreadId.get(summary.id) ?? null;
  const pullRequest = input.pullRequests.get(summary.id) ?? null;
  const indexArchived = input.indexArchivedThreadIds.has(summary.id);
  const thread = {
    ...summary,
    needsYou: input.needsYouThreadIds?.has(summary.id) === true,
    isQueued: input.queuedThreadIds?.has(summary.id) === true,
  };
  const state = resolveGroupThreadState({ thread, task, indexArchived, pullRequest });
  const projectName = resolveForeignProjectName(summary, input);
  const taskLine = firstLineOf(task?.description);
  const resultLine = resolveWorkResultLine(summary, work);
  const { line, lineTone } = resolveGroupThreadRowLine({
    thread,
    state,
    work,
    pullRequest,
    resultLine,
    taskLine,
    projectName,
  });
  return {
    thread: summary,
    task,
    state,
    pullRequest,
    pullRequests: collectGroupThreadPullRequests(summary, pullRequest),
    projectName,
    resultLine,
    taskLine,
    line,
    lineTone,
    unread: state !== "working" && state !== "resolved" && hasUnseenCompletion(summary),
    canReopen:
      state === "resolved" &&
      (summary.archivedAt != null || indexArchived || isGroupTaskFinished(task)),
  };
}

export function buildGroupThreadRows(input: BuildGroupThreadRowsInput): GroupThreadRow[] {
  return input.threads.map((thread) => buildGroupThreadRow(thread, input));
}

export function partitionGroupThreadRows(
  rows: readonly GroupThreadRow[],
): ReadonlyMap<GroupThreadSectionId, GroupThreadRow[]> {
  const sections = new Map<GroupThreadSectionId, GroupThreadRow[]>();
  for (const spec of GROUP_THREAD_SECTIONS) {
    sections.set(spec.id, []);
  }
  for (const row of rows) {
    sections.get(row.state)?.push(row);
  }
  for (const sectionRows of sections.values()) {
    sectionRows.sort((left, right) =>
      (right.thread.updatedAt ?? "").localeCompare(left.thread.updatedAt ?? ""),
    );
  }
  return sections;
}

export interface GroupThreadHierarchyEntry {
  readonly row: GroupThreadRow;
  readonly depth: number;
}

const MAX_GROUP_THREAD_NEST_DEPTH = 2;

function resolveParentInSet(row: GroupThreadRow, rowIds: ReadonlySet<ThreadId>): ThreadId | null {
  const candidate = row.thread.parentThreadId ?? row.thread.sourceThreadId ?? null;
  if (!candidate || candidate === row.thread.id || !rowIds.has(candidate)) {
    return null;
  }
  return candidate;
}

export function orderGroupThreadRowsWithHierarchy(
  rows: readonly GroupThreadRow[],
): GroupThreadHierarchyEntry[] {
  const rowIds = new Set(rows.map((row) => row.thread.id));
  const childrenByParentId = new Map<ThreadId, GroupThreadRow[]>();
  const roots: GroupThreadRow[] = [];

  for (const row of rows) {
    const parentId = resolveParentInSet(row, rowIds);
    if (!parentId) {
      roots.push(row);
      continue;
    }
    const existing = childrenByParentId.get(parentId);
    if (existing) {
      existing.push(row);
    } else {
      childrenByParentId.set(parentId, [row]);
    }
  }

  const ordered: GroupThreadHierarchyEntry[] = [];
  const visited = new Set<ThreadId>();

  const visit = (row: GroupThreadRow, depth: number) => {
    if (visited.has(row.thread.id)) return;
    visited.add(row.thread.id);
    ordered.push({ row, depth: Math.min(depth, MAX_GROUP_THREAD_NEST_DEPTH) });
    for (const child of childrenByParentId.get(row.thread.id) ?? []) {
      visit(child, depth + 1);
    }
  };

  for (const root of roots) {
    visit(root, 0);
  }
  for (const row of rows) {
    visit(row, 0);
  }

  return ordered;
}

export const GROUP_THREAD_COLLAPSED_ROWS = 5;

export function limitGroupThreadEntries(
  entries: readonly GroupThreadHierarchyEntry[],
  limit: number = GROUP_THREAD_COLLAPSED_ROWS,
): { readonly visible: readonly GroupThreadHierarchyEntry[]; readonly hiddenCount: number } {
  let end = Math.min(limit, entries.length);
  while (end < entries.length && entries[end]!.depth > 0) end += 1;
  return { visible: entries.slice(0, end), hiddenCount: entries.length - end };
}

export function collectGroupAutomations(input: {
  readonly definitions: readonly AutomationDefinition[];
  readonly groupProjectId: ProjectId;
  readonly memberThreadIds: ReadonlySet<ThreadId>;
}): AutomationDefinition[] {
  return input.definitions.filter(
    (definition) =>
      definition.archivedAt === null &&
      (definition.projectId === input.groupProjectId ||
        (definition.targetThreadId !== null &&
          input.memberThreadIds.has(definition.targetThreadId)) ||
        (definition.sourceThreadId !== null &&
          input.memberThreadIds.has(definition.sourceThreadId))),
  );
}

export interface GroupNeedsAttentionGroup {
  readonly projectId: ProjectId;
  readonly coordinatorThreadId?: ThreadId | null;
  readonly memberThreadIds?: ReadonlySet<ThreadId>;
  readonly needsYouThreadIds?: ReadonlySet<ThreadId>;
}

function memberNeedsAttention(summary: SidebarThreadSummary, group: GroupNeedsAttentionGroup) {
  return (
    summary.id !== group.coordinatorThreadId &&
    (summary.projectId === group.projectId || group.memberThreadIds?.has(summary.id) === true) &&
    groupThreadNeedsAttention({
      ...summary,
      needsYou: group.needsYouThreadIds?.has(summary.id) === true,
    })
  );
}

export function createGroupAttentionCountSelector(group: GroupNeedsAttentionGroup | undefined) {
  let previous: AppState["sidebarThreadSummaryById"] | undefined;
  let count = 0;
  return (state: AppState) => {
    if (!group) return 0;
    if (previous === state.sidebarThreadSummaryById) return count;
    previous = state.sidebarThreadSummaryById;
    count = 0;
    for (const summary of Object.values(previous)) {
      if (summary && memberNeedsAttention(summary, group)) count++;
    }
    return count;
  };
}

const EMPTY_ATTENTION_SET: ReadonlySet<ProjectId> = new Set();

export function createGroupNeedsAttentionSelector(input: {
  readonly groups: ReadonlyMap<ProjectId, GroupNeedsAttentionGroup>;
}): (state: AppState) => ReadonlySet<ProjectId> {
  let previousSummaryById: AppState["sidebarThreadSummaryById"] | undefined;
  let previousResult: ReadonlySet<ProjectId> = EMPTY_ATTENTION_SET;
  return (state) => {
    const summaryById = state.sidebarThreadSummaryById;
    if (summaryById === previousSummaryById) {
      return previousResult;
    }
    previousSummaryById = summaryById;
    if (input.groups.size === 0) {
      previousResult = EMPTY_ATTENTION_SET;
      return previousResult;
    }
    const next = new Set<ProjectId>();
    for (const summary of Object.values(summaryById)) {
      if (summary === undefined) continue;
      for (const group of input.groups.values()) {
        if (!next.has(group.projectId) && memberNeedsAttention(summary, group)) {
          next.add(group.projectId);
        }
      }
    }
    let changed = next.size !== previousResult.size;
    if (!changed) {
      for (const projectId of next) {
        if (!previousResult.has(projectId)) {
          changed = true;
          break;
        }
      }
    }
    previousResult = changed ? next : previousResult;
    return previousResult;
  };
}
