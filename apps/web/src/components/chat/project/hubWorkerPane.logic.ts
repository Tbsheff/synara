import type {
  HubWorkItem,
  ProjectAgentSummary,
  ProjectId,
  ProjectTask,
  ThreadId,
  ThreadSidechatContext,
} from "@synara/contracts";
import { isSidechatThread } from "@synara/shared/sidechatThread";

import type { ThreadPullRequest } from "../../../hooks/useThreadPullRequests";
import type { SidebarThreadSummary } from "../../../types";
import {
  buildGroupThreadRows,
  collectGroupThreadSummaries,
  GROUP_THREAD_SECTIONS,
  partitionGroupThreadRows,
  type GroupThreadRow,
  type GroupThreadSectionSpec,
} from "./groupOverview.logic";

export const HUB_WORKER_SIDE_BY_SIDE_MIN_WIDTH_PX = 860;
export const HUB_WORKER_FULL_WIDTH_PX = 540;
export const HUB_WORKER_PANE_MIN_WIDTH_PX = 360;
export const HUB_WORKER_ORCHESTRATOR_MIN_WIDTH_PX = 360;
export const HUB_WORKER_PANE_DEFAULT_WIDTH_PX = 480;

export type HubWorkerFit = "side-by-side" | "overlay" | "full";

export type HubRightPaneTab = "activity" | "context";

export interface HubRightPaneTabRequest {
  readonly tab: HubRightPaneTab;
  readonly seq: number;
  readonly threadId?: ThreadId | undefined;
}

export function nextHubRightPaneTabRequest(
  previous: HubRightPaneTabRequest | null | undefined,
  tab: HubRightPaneTab,
  threadId?: ThreadId | undefined,
): HubRightPaneTabRequest {
  return {
    tab,
    seq: (previous?.seq ?? 0) + 1,
    ...(threadId !== undefined ? { threadId } : {}),
  };
}

export type HubRightPaneNavAction =
  | { readonly kind: "switch-tab"; readonly tab: HubRightPaneTab }
  | { readonly kind: "close-worker-to-tab"; readonly tab: HubRightPaneTab }
  | { readonly kind: "focus-coordinator" }
  | { readonly kind: "close-worker-and-focus-coordinator" };

export function resolveHubRightPaneNavAction(input: {
  readonly mode: "panel" | "worker";
  readonly trigger: "threads" | "context" | "back" | "new-thread";
}): HubRightPaneNavAction {
  if (input.trigger === "new-thread") {
    return input.mode === "worker"
      ? { kind: "close-worker-and-focus-coordinator" }
      : { kind: "focus-coordinator" };
  }
  const targetTab: HubRightPaneTab = input.trigger === "context" ? "context" : "activity";
  if (input.mode === "worker") {
    return { kind: "close-worker-to-tab", tab: targetTab };
  }
  return { kind: "switch-tab", tab: targetTab };
}

export interface HubCoordinatorContext {
  readonly projectId: ProjectId;
  readonly coordinatorThreadId: ThreadId;
  readonly memberThreadIds: ReadonlySet<ThreadId>;
  readonly needsYouThreadIds: ReadonlySet<ThreadId>;
}

export interface HubWorkerCandidateThread {
  readonly projectId?: ProjectId | null | undefined;
  readonly parentThreadId?: ThreadId | null | undefined;
  readonly sourceThreadId?: ThreadId | null | undefined;
  readonly sidechatSourceThreadId?: ThreadId | null | undefined;
  readonly sidechatContext?: ThreadSidechatContext | null | undefined;
}

function findCoordinatorSummary(
  summariesByProjectId: ReadonlyMap<ProjectId, ProjectAgentSummary>,
  projectId: ProjectId | null | undefined,
  routeThreadId: ThreadId,
): ProjectAgentSummary | null {
  if (projectId) {
    const direct = summariesByProjectId.get(projectId);
    if (direct?.configured && direct.coordinatorThreadId === routeThreadId) {
      return direct;
    }
  }
  for (const summary of summariesByProjectId.values()) {
    if (summary.configured && summary.coordinatorThreadId === routeThreadId) {
      return summary;
    }
  }
  return null;
}

export function resolveHubCoordinatorContext(input: {
  readonly routeThreadId: ThreadId | null | undefined;
  readonly projectId: ProjectId | null | undefined;
  readonly summariesByProjectId: ReadonlyMap<ProjectId, ProjectAgentSummary>;
  readonly mateProjectIds?: ReadonlySet<ProjectId> | null | undefined;
  readonly hubWorkItems?: readonly HubWorkItem[] | undefined;
}): HubCoordinatorContext | null {
  const { routeThreadId, summariesByProjectId, mateProjectIds, hubWorkItems } = input;
  if (!routeThreadId) {
    return null;
  }

  const matched = findCoordinatorSummary(summariesByProjectId, input.projectId, routeThreadId);
  if (!matched || mateProjectIds?.has(matched.projectId)) {
    return null;
  }

  const memberThreadIds = new Set<ThreadId>(matched.memberThreadIds ?? []);
  for (const item of hubWorkItems ?? []) {
    if (item.workerThreadId) {
      memberThreadIds.add(item.workerThreadId);
    }
  }
  memberThreadIds.delete(routeThreadId);

  return {
    projectId: matched.projectId,
    coordinatorThreadId: routeThreadId,
    memberThreadIds,
    needsYouThreadIds: new Set<ThreadId>(matched.needsYouThreadIds ?? []),
  };
}

type HubWorkerThreadLookup =
  | ReadonlyMap<ThreadId, HubWorkerCandidateThread>
  | Readonly<Record<string, HubWorkerCandidateThread | undefined>>;

function lookupHubWorkerCandidate(
  threadsById: HubWorkerThreadLookup,
  threadId: ThreadId,
): HubWorkerCandidateThread | undefined {
  if ("get" in threadsById && typeof threadsById.get === "function") {
    return (threadsById as ReadonlyMap<ThreadId, HubWorkerCandidateThread>).get(threadId);
  }
  return (threadsById as Readonly<Record<string, HubWorkerCandidateThread | undefined>>)[threadId];
}

function isDirectHubWorkerMatch(
  candidate: HubWorkerCandidateThread,
  input: {
    readonly coordinatorThreadId: ThreadId;
    readonly hubProjectId: ProjectId;
    readonly memberThreadIds: ReadonlySet<ThreadId>;
  },
): boolean {
  return (
    candidate.projectId === input.hubProjectId ||
    candidate.parentThreadId === input.coordinatorThreadId ||
    candidate.sourceThreadId === input.coordinatorThreadId ||
    (candidate.parentThreadId != null && input.memberThreadIds.has(candidate.parentThreadId)) ||
    (candidate.sourceThreadId != null && input.memberThreadIds.has(candidate.sourceThreadId))
  );
}

function hasHubWorkerAncestor(input: {
  readonly targetThreadId: ThreadId;
  readonly thread: HubWorkerCandidateThread;
  readonly coordinatorThreadId: ThreadId;
  readonly hubProjectId: ProjectId;
  readonly memberThreadIds: ReadonlySet<ThreadId>;
  readonly threadsById: HubWorkerThreadLookup;
}): boolean {
  const visited = new Set<ThreadId>([input.targetThreadId]);
  const queue: ThreadId[] = [];
  if (input.thread.parentThreadId) queue.push(input.thread.parentThreadId);
  if (input.thread.sourceThreadId) queue.push(input.thread.sourceThreadId);
  while (queue.length > 0) {
    const ancestorId = queue.shift()!;
    if (visited.has(ancestorId)) continue;
    visited.add(ancestorId);
    if (ancestorId === input.coordinatorThreadId || input.memberThreadIds.has(ancestorId)) {
      return true;
    }
    const ancestor = lookupHubWorkerCandidate(input.threadsById, ancestorId);
    if (!ancestor || isSidechatThread(ancestor)) continue;
    if (isDirectHubWorkerMatch(ancestor, input)) return true;
    if (ancestor.parentThreadId) queue.push(ancestor.parentThreadId);
    if (ancestor.sourceThreadId) queue.push(ancestor.sourceThreadId);
  }
  return false;
}

export function isHubWorkerThread(input: {
  readonly targetThreadId: ThreadId;
  readonly coordinatorThreadId: ThreadId;
  readonly hubProjectId: ProjectId;
  readonly memberThreadIds: ReadonlySet<ThreadId>;
  readonly targetThread?: HubWorkerCandidateThread | null | undefined;
  readonly threadsById?: HubWorkerThreadLookup | null | undefined;
}): boolean {
  if (input.targetThreadId === input.coordinatorThreadId) return false;
  if (input.targetThread && isSidechatThread(input.targetThread)) return false;
  if (input.memberThreadIds.has(input.targetThreadId)) return true;
  if (!input.targetThread) return false;
  if (isDirectHubWorkerMatch(input.targetThread, input)) return true;
  if (!input.threadsById) return false;
  return hasHubWorkerAncestor({
    targetThreadId: input.targetThreadId,
    thread: input.targetThread,
    coordinatorThreadId: input.coordinatorThreadId,
    hubProjectId: input.hubProjectId,
    memberThreadIds: input.memberThreadIds,
    threadsById: input.threadsById,
  });
}

export function resolveHubWorkerFit(
  containerWidthPx: number,
  options?: {
    readonly sideBySideMinWidthPx?: number;
    readonly fullWidthPx?: number;
  },
): HubWorkerFit {
  if (!Number.isFinite(containerWidthPx) || containerWidthPx <= 0) {
    return "overlay";
  }
  const fullWidthPx = options?.fullWidthPx ?? HUB_WORKER_FULL_WIDTH_PX;
  const sideBySideMinWidthPx =
    options?.sideBySideMinWidthPx ?? HUB_WORKER_SIDE_BY_SIDE_MIN_WIDTH_PX;
  if (containerWidthPx < fullWidthPx) {
    return "full";
  }
  if (containerWidthPx < sideBySideMinWidthPx) {
    return "overlay";
  }
  return "side-by-side";
}

export function clampHubWorkerPaneWidth(input: {
  readonly requestedWidthPx: number;
  readonly containerWidthPx: number;
  readonly minWidthPx?: number;
  readonly orchestratorMinWidthPx?: number;
}): number {
  const minWidthPx = input.minWidthPx ?? HUB_WORKER_PANE_MIN_WIDTH_PX;
  const orchestratorMinWidthPx =
    input.orchestratorMinWidthPx ?? HUB_WORKER_ORCHESTRATOR_MIN_WIDTH_PX;
  const maxWidthPx = Math.max(minWidthPx, input.containerWidthPx - orchestratorMinWidthPx);
  return Math.max(minWidthPx, Math.min(maxWidthPx, input.requestedWidthPx));
}

export type HubWorkerLinkedAction =
  | { readonly kind: "close" }
  | { readonly kind: "switch"; readonly threadId: ThreadId }
  | { readonly kind: "navigate"; readonly threadId: ThreadId };

export function resolveHubWorkerLinkedThreadAction(input: {
  readonly targetThreadId: ThreadId;
  readonly coordinatorThreadId: ThreadId;
  readonly hubProjectId: ProjectId;
  readonly memberThreadIds: ReadonlySet<ThreadId>;
  readonly targetThread?: HubWorkerCandidateThread | null | undefined;
  readonly threadsById?: HubWorkerThreadLookup | null | undefined;
}): HubWorkerLinkedAction {
  if (input.targetThreadId === input.coordinatorThreadId) {
    return { kind: "close" };
  }
  if (isHubWorkerThread(input)) {
    return { kind: "switch", threadId: input.targetThreadId };
  }
  return { kind: "navigate", threadId: input.targetThreadId };
}

export interface HubWorkerSwitchGroup {
  readonly section: GroupThreadSectionSpec;
  readonly rows: readonly GroupThreadRow[];
}

export function resolveHubWorkerSwitchGroups(input: {
  readonly threads: readonly SidebarThreadSummary[];
  readonly groupProjectId: ProjectId;
  readonly groupProjectName: string;
  readonly coordinatorThreadId: ThreadId;
  readonly memberThreadIds: ReadonlySet<ThreadId>;
  readonly needsYouThreadIds?: ReadonlySet<ThreadId>;
  readonly queuedThreadIds?: ReadonlySet<ThreadId>;
  readonly taskByThreadId?: ReadonlyMap<ThreadId, ProjectTask>;
  readonly indexArchivedThreadIds?: ReadonlySet<ThreadId>;
  readonly pullRequests?: ReadonlyMap<ThreadId, ThreadPullRequest>;
  readonly projectNameById: ReadonlyMap<ProjectId, string>;
}): HubWorkerSwitchGroup[] {
  const groupThreads = collectGroupThreadSummaries({
    threads: input.threads,
    groupProjectId: input.groupProjectId,
    memberThreadIds: input.memberThreadIds,
    coordinatorThreadId: input.coordinatorThreadId,
  });
  const rows = buildGroupThreadRows({
    threads: groupThreads,
    taskByThreadId: input.taskByThreadId ?? new Map(),
    indexArchivedThreadIds: input.indexArchivedThreadIds ?? new Set(),
    pullRequests: input.pullRequests ?? new Map(),
    projectNameById: input.projectNameById,
    groupProjectId: input.groupProjectId,
    groupProjectName: input.groupProjectName,
    ...(input.needsYouThreadIds ? { needsYouThreadIds: input.needsYouThreadIds } : {}),
    ...(input.queuedThreadIds ? { queuedThreadIds: input.queuedThreadIds } : {}),
  });
  const partitioned = partitionGroupThreadRows(rows);
  const groups: HubWorkerSwitchGroup[] = [];
  for (const section of GROUP_THREAD_SECTIONS) {
    const sectionRows = partitioned.get(section.id);
    if (sectionRows && sectionRows.length > 0) {
      groups.push({ section, rows: sectionRows });
    }
  }
  return groups;
}

export type HubWorkerEscapeAction = "none" | "unzoom" | "close";

export function resolveHubWorkerEscapeAction(input: {
  readonly key: string;
  readonly defaultPrevented: boolean;
  readonly isComposing: boolean;
  readonly repeat: boolean;
  readonly metaKey: boolean;
  readonly ctrlKey: boolean;
  readonly altKey: boolean;
  readonly shiftKey: boolean;
  readonly hasDismissibleOverlay: boolean;
  readonly terminalFocused: boolean;
  readonly fit?: HubWorkerFit | undefined;
  readonly zoomed?: boolean | undefined;
}): HubWorkerEscapeAction {
  if (input.key !== "Escape") {
    return "none";
  }
  if (
    input.defaultPrevented ||
    input.isComposing ||
    input.repeat ||
    input.metaKey ||
    input.ctrlKey ||
    input.altKey ||
    input.shiftKey
  ) {
    return "none";
  }
  if (input.hasDismissibleOverlay || input.terminalFocused) {
    return "none";
  }
  if (input.zoomed) {
    return "unzoom";
  }
  if (input.fit === "side-by-side") {
    return "none";
  }
  return "close";
}

export function shouldCloseHubWorkerOnEscape(input: {
  readonly key: string;
  readonly defaultPrevented: boolean;
  readonly isComposing: boolean;
  readonly repeat: boolean;
  readonly metaKey: boolean;
  readonly ctrlKey: boolean;
  readonly altKey: boolean;
  readonly shiftKey: boolean;
  readonly hasDismissibleOverlay: boolean;
  readonly terminalFocused: boolean;
  readonly fit?: HubWorkerFit | undefined;
  readonly zoomed?: boolean | undefined;
}): boolean {
  return resolveHubWorkerEscapeAction(input) === "close";
}
