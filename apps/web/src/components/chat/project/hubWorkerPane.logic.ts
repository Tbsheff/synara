import type {
  HubWorkItem,
  ProjectAgentSummary,
  ProjectId,
  ProjectTask,
  ThreadId,
  ThreadSidechatContext,
} from "@synara/contracts";
import { isLatestTurnSettled } from "@synara/shared/groupThreadState";
import { isSidechatThread } from "@synara/shared/sidechatThread";

import type { ThreadPullRequest } from "../../../hooks/useThreadPullRequests";
import type { SidebarThreadSummary } from "../../../types";
import {
  buildGroupThreadRows,
  collectGroupThreadSummaries,
  hasIncludedAncestor,
  GROUP_THREAD_SECTIONS,
  partitionGroupThreadRows,
  type GroupThreadRow,
  type GroupThreadSectionId,
  type GroupThreadSectionSpec,
} from "./groupOverview.logic";
import { resolveHubThreadStatusBadge } from "./hubThreads.logic";

export const HUB_WORKER_PANE_MIN_WIDTH_PX = 280;
export const HUB_WORKER_ORCHESTRATOR_MIN_WIDTH_PX = 320;
export const HUB_WORKER_SIDE_BY_SIDE_MIN_WIDTH_PX =
  HUB_WORKER_PANE_MIN_WIDTH_PX + HUB_WORKER_ORCHESTRATOR_MIN_WIDTH_PX;
export const HUB_WORKER_FULL_WIDTH_PX = 540;
export const HUB_WORKER_PANE_DEFAULT_WIDTH_PX = 461;
export const HUB_PANE_DEFAULT_WIDTH_RATIO = 0.4;
export const HUB_PANE_RATIO_STORAGE_KEY = "hub_right_pane_ratio";
export const HUB_PANE_LIST_WIDTH_PX = 360;
const HUB_PANE_KEY_STEP_PX = 24;
const HUB_PANE_KEY_LARGE_STEP_PX = 120;

export function resolveHubPaneKeyboardWidth(input: {
  readonly key: string;
  readonly shiftKey: boolean;
  readonly widthPx: number;
  readonly minWidthPx: number;
  readonly maxWidthPx: number;
  readonly halfWidthPx: number;
}): number | null {
  const step = input.shiftKey ? HUB_PANE_KEY_LARGE_STEP_PX : HUB_PANE_KEY_STEP_PX;
  const requested =
    input.key === "ArrowLeft"
      ? input.widthPx + step
      : input.key === "ArrowRight"
        ? input.widthPx - step
        : input.key === "Home"
          ? input.maxWidthPx
          : input.key === "End"
            ? input.minWidthPx
            : input.key === "Enter"
              ? input.halfWidthPx
              : null;
  if (requested === null) return null;
  return Math.round(Math.max(input.minWidthPx, Math.min(input.maxWidthPx, requested)));
}

export type HubWorkerFit = "side-by-side" | "overlay" | "full";

export type HubRightPaneTab = "activity" | "context" | "scheduled";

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

export function isHubWorkerThread(input: {
  readonly targetThreadId: ThreadId;
  readonly coordinatorThreadId: ThreadId;
  readonly hubProjectId: ProjectId;
  readonly memberThreadIds: ReadonlySet<ThreadId>;
  readonly targetThread?: HubWorkerCandidateThread | null | undefined;
}): boolean {
  if (input.targetThreadId === input.coordinatorThreadId) {
    return false;
  }
  if (input.targetThread && isSidechatThread(input.targetThread)) {
    return false;
  }
  if (input.memberThreadIds.has(input.targetThreadId)) {
    return true;
  }
  const thread = input.targetThread;
  if (!thread) {
    return false;
  }
  return (
    thread.projectId === input.hubProjectId ||
    hasIncludedAncestor(thread, input.memberThreadIds) ||
    thread.parentThreadId === input.coordinatorThreadId ||
    thread.sourceThreadId === input.coordinatorThreadId
  );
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

export type HubWorkerEscapeAction = "none" | "unzoom" | "back" | "close";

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
  readonly focused?: boolean | undefined;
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
    return input.focused ? "back" : "none";
  }
  return "close";
}

export type HubWorkerHeaderStatusKind = GroupThreadSectionId | "failed" | "loading";

export interface HubWorkerHeaderStatusSpec {
  readonly kind: HubWorkerHeaderStatusKind;
  readonly labelKey: string;
  readonly toneClassName: string;
  readonly detail: string | null;
}

export function isHubWorkerThreadErrored(
  thread: Pick<SidebarThreadSummary, "session" | "latestTurn"> | null | undefined,
): boolean {
  if (!thread) {
    return false;
  }
  const sessionStatus = thread.session?.orchestrationStatus ?? thread.session?.status ?? null;
  if (sessionStatus === "error") {
    return true;
  }
  return (
    thread.latestTurn?.state === "error" &&
    isLatestTurnSettled(thread.latestTurn, thread.session ?? null)
  );
}

export function resolveHubWorkerHeaderStatus(input: {
  readonly activeState: GroupThreadSectionId;
  readonly thread: Pick<SidebarThreadSummary, "session" | "latestTurn"> | null | undefined;
  readonly hasShellTitle: boolean;
  readonly hasDraftWorker: boolean;
}): HubWorkerHeaderStatusSpec {
  if (!input.thread && !input.hasShellTitle && !input.hasDraftWorker) {
    return {
      kind: "loading",
      labelKey: "chat:spinner_loading",
      toneClassName: "text-muted-foreground",
      detail: null,
    };
  }
  if (input.activeState !== "resolved" && isHubWorkerThreadErrored(input.thread)) {
    const lastError = input.thread?.session?.lastError?.trim() || null;
    return {
      kind: "failed",
      labelKey: "chat:runStatus_failed",
      toneClassName: "text-status-failure",
      detail: lastError,
    };
  }
  const badge = resolveHubThreadStatusBadge(input.activeState);
  return {
    kind: badge.id,
    labelKey: badge.labelKey,
    toneClassName: badge.toneClassName,
    detail: null,
  };
}

export function resolveHubWorkerComposerPlaceholderKey(
  statusKind: HubWorkerHeaderStatusKind,
): string {
  if (statusKind === "resolved") {
    return "workspace:hubReplyToReopenThread";
  }
  return "workspace:hubReplyInThread";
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

export function resolveAdjacentHubThreadIds(input: {
  readonly orderedThreadIds: readonly ThreadId[];
  readonly threadId: ThreadId;
}): { readonly previousThreadId: ThreadId | null; readonly nextThreadId: ThreadId | null } {
  const index = input.orderedThreadIds.indexOf(input.threadId);
  if (index < 0) return { previousThreadId: null, nextThreadId: null };
  return {
    previousThreadId: input.orderedThreadIds[index - 1] ?? null,
    nextThreadId: input.orderedThreadIds[index + 1] ?? null,
  };
}
