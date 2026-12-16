import type { ProjectId, ThreadId } from "@synara/contracts";

import type { GroupPanelSectionId } from "./components/chat/project/groupPanelSections";
import type { HubThreadGroupBy, HubThreadSortBy } from "./components/chat/project/hubThreads.logic";
import type { HubRightPaneTab } from "./components/chat/project/hubWorkerPane.logic";

const MAX_RECENT_WORKERS_PER_HUB = 12;
const MAX_RECENT_COORDINATORS = 8;
export const DEFAULT_HUB_WORKER_STRIP_LIMIT = 4;

export interface HubViewState {
  readonly openWorkerThreadId: ThreadId | null;
  readonly recentWorkerThreadIds: readonly ThreadId[];
  readonly pinnedWorkerThreadIds: readonly ThreadId[];
  readonly rightPaneZoomed: boolean;
  readonly activeTab: HubRightPaneTab;
  readonly threadsGroupBy: HubThreadGroupBy;
  readonly threadsSortBy: HubThreadSortBy;
  readonly threadsSearchQuery: string;
  readonly expandedBuckets: readonly string[];
  readonly openFooterSection: GroupPanelSectionId | null;
}

export const DEFAULT_HUB_VIEW_STATE: HubViewState = Object.freeze({
  openWorkerThreadId: null,
  recentWorkerThreadIds: Object.freeze([]),
  pinnedWorkerThreadIds: Object.freeze([]),
  rightPaneZoomed: false,
  activeTab: "activity",
  threadsGroupBy: "status",
  threadsSortBy: "last_activity",
  threadsSearchQuery: "",
  expandedBuckets: Object.freeze([]),
  openFooterSection: null,
});

function isHubRightPaneTab(value: unknown): value is HubRightPaneTab {
  return value === "activity" || value === "context";
}

function isHubThreadGroupBy(value: unknown): value is HubThreadGroupBy {
  return value === "status" || value === "date" || value === "none";
}

function isHubThreadSortBy(value: unknown): value is HubThreadSortBy {
  return value === "last_activity" || value === "created" || value === "name";
}

function isGroupPanelSectionId(value: unknown): value is GroupPanelSectionId {
  return value === "pull-requests" || value === "automations";
}

function normalizeStringList(value: unknown, limit?: number): readonly string[] {
  if (!Array.isArray(value)) {
    return DEFAULT_HUB_VIEW_STATE.expandedBuckets;
  }
  const seen = new Set<string>();
  const normalized: string[] = [];
  for (const item of value) {
    if (typeof item !== "string" || item.length === 0 || seen.has(item)) {
      continue;
    }
    seen.add(item);
    normalized.push(item);
    if (limit !== undefined && normalized.length >= limit) {
      break;
    }
  }
  return normalized.length === 0 ? DEFAULT_HUB_VIEW_STATE.expandedBuckets : normalized;
}

export function normalizeThreadIdList(value: unknown, limit?: number): readonly ThreadId[] {
  return normalizeStringList(value, limit) as readonly ThreadId[];
}

export function pushRecentThreadId(
  current: readonly ThreadId[],
  threadId: ThreadId,
  limit: number,
): readonly ThreadId[] {
  if (threadId.length === 0) {
    return current;
  }
  if (current[0] === threadId) {
    return current;
  }
  const next = [threadId, ...current.filter((id) => id !== threadId)];
  return next.length > limit ? next.slice(0, limit) : next;
}

export function isDefaultHubViewState(state: HubViewState): boolean {
  return (
    state.openWorkerThreadId === null &&
    state.recentWorkerThreadIds.length === 0 &&
    state.pinnedWorkerThreadIds.length === 0 &&
    !state.rightPaneZoomed &&
    state.activeTab === DEFAULT_HUB_VIEW_STATE.activeTab &&
    state.threadsGroupBy === DEFAULT_HUB_VIEW_STATE.threadsGroupBy &&
    state.threadsSortBy === DEFAULT_HUB_VIEW_STATE.threadsSortBy &&
    state.threadsSearchQuery.length === 0 &&
    state.expandedBuckets.length === 0 &&
    state.openFooterSection === null
  );
}

export function sanitizeHubViewState(raw: unknown): HubViewState {
  if (typeof raw !== "object" || raw === null) {
    return DEFAULT_HUB_VIEW_STATE;
  }
  const record = raw as Record<string, unknown>;
  const openWorkerThreadId =
    typeof record.openWorkerThreadId === "string" && record.openWorkerThreadId.length > 0
      ? (record.openWorkerThreadId as ThreadId)
      : null;
  const recentWorkerThreadIds = normalizeThreadIdList(
    record.recentWorkerThreadIds,
    MAX_RECENT_WORKERS_PER_HUB,
  );
  const pinnedWorkerThreadIds = normalizeThreadIdList(record.pinnedWorkerThreadIds);
  const rightPaneZoomed = record.rightPaneZoomed === true;
  const activeTab = isHubRightPaneTab(record.activeTab)
    ? record.activeTab
    : DEFAULT_HUB_VIEW_STATE.activeTab;
  const threadsGroupBy = isHubThreadGroupBy(record.threadsGroupBy)
    ? record.threadsGroupBy
    : DEFAULT_HUB_VIEW_STATE.threadsGroupBy;
  const threadsSortBy = isHubThreadSortBy(record.threadsSortBy)
    ? record.threadsSortBy
    : DEFAULT_HUB_VIEW_STATE.threadsSortBy;
  const threadsSearchQuery =
    typeof record.threadsSearchQuery === "string" ? record.threadsSearchQuery : "";
  const expandedBuckets = normalizeStringList(record.expandedBuckets);
  const openFooterSection = isGroupPanelSectionId(record.openFooterSection)
    ? record.openFooterSection
    : null;
  const next: HubViewState = {
    openWorkerThreadId,
    recentWorkerThreadIds,
    pinnedWorkerThreadIds,
    rightPaneZoomed,
    activeTab,
    threadsGroupBy,
    threadsSortBy,
    threadsSearchQuery,
    expandedBuckets,
    openFooterSection,
  };
  return isDefaultHubViewState(next) ? DEFAULT_HUB_VIEW_STATE : next;
}

export function sanitizeHubViewStateByProjectId(raw: unknown): Record<string, HubViewState> {
  if (typeof raw !== "object" || raw === null) {
    return {};
  }
  const result: Record<string, HubViewState> = {};
  for (const [projectId, value] of Object.entries(raw as Record<string, unknown>)) {
    if (projectId.length === 0) continue;
    const sanitized = sanitizeHubViewState(value);
    if (!isDefaultHubViewState(sanitized)) {
      result[projectId] = sanitized;
    }
  }
  return result;
}

export function setHubOpenWorkerInState(
  state: HubViewState,
  openWorkerThreadId: ThreadId | null,
): HubViewState {
  const nextRecent =
    openWorkerThreadId !== null
      ? pushRecentThreadId(
          state.recentWorkerThreadIds,
          openWorkerThreadId,
          MAX_RECENT_WORKERS_PER_HUB,
        )
      : state.recentWorkerThreadIds;
  if (
    state.openWorkerThreadId === openWorkerThreadId &&
    nextRecent === state.recentWorkerThreadIds
  ) {
    return state;
  }
  return { ...state, openWorkerThreadId, recentWorkerThreadIds: nextRecent };
}

export function setHubWorkerPinnedInState(
  state: HubViewState,
  workerThreadId: ThreadId,
  pinned: boolean,
): HubViewState {
  if (workerThreadId.length === 0) {
    return state;
  }
  const isPinned = state.pinnedWorkerThreadIds.includes(workerThreadId);
  if (pinned === isPinned) {
    return state;
  }
  const pinnedWorkerThreadIds = pinned
    ? [...state.pinnedWorkerThreadIds, workerThreadId]
    : state.pinnedWorkerThreadIds.filter((id) => id !== workerThreadId);
  return { ...state, pinnedWorkerThreadIds };
}

export function setHubRightPaneZoomedInState(
  state: HubViewState,
  rightPaneZoomed: boolean,
): HubViewState {
  if (state.rightPaneZoomed === rightPaneZoomed) {
    return state;
  }
  return { ...state, rightPaneZoomed };
}

export function setHubActiveTabInState(
  state: HubViewState,
  activeTab: HubRightPaneTab,
): HubViewState {
  if (state.activeTab === activeTab) {
    return state;
  }
  return { ...state, activeTab };
}

export function setHubThreadsGroupByInState(
  state: HubViewState,
  threadsGroupBy: HubThreadGroupBy,
): HubViewState {
  if (state.threadsGroupBy === threadsGroupBy) {
    return state;
  }
  return { ...state, threadsGroupBy };
}

export function setHubThreadsSortByInState(
  state: HubViewState,
  threadsSortBy: HubThreadSortBy,
): HubViewState {
  if (state.threadsSortBy === threadsSortBy) {
    return state;
  }
  return { ...state, threadsSortBy };
}

export function setHubThreadsSearchQueryInState(
  state: HubViewState,
  threadsSearchQuery: string,
): HubViewState {
  if (state.threadsSearchQuery === threadsSearchQuery) {
    return state;
  }
  return { ...state, threadsSearchQuery };
}

export function setHubBucketExpandedInState(
  state: HubViewState,
  bucketId: string,
  expanded: boolean,
): HubViewState {
  if (bucketId.length === 0) {
    return state;
  }
  const hasBucket = state.expandedBuckets.includes(bucketId);
  if (expanded === hasBucket) {
    return state;
  }
  const expandedBuckets = expanded
    ? [...state.expandedBuckets, bucketId]
    : state.expandedBuckets.filter((id) => id !== bucketId);
  return { ...state, expandedBuckets };
}

export function setHubOpenFooterSectionInState(
  state: HubViewState,
  openFooterSection: GroupPanelSectionId | null,
): HubViewState {
  if (state.openFooterSection === openFooterSection) {
    return state;
  }
  return { ...state, openFooterSection };
}

export interface EffectiveHubWorkerResolution {
  readonly activeWorkerThreadId: ThreadId | null;
  readonly source: "url" | "remembered" | "none";
  readonly shouldClearRemembered: boolean;
}

export function resolveEffectiveHubWorkerThreadId(input: {
  readonly hasHubCoordinator: boolean;
  readonly isEditorView: boolean;
  readonly coordinatorThreadId: ThreadId;
  readonly urlHubWorkerId: ThreadId | null;
  readonly rememberedWorkerThreadId: ThreadId | null;
  readonly hubPanelClosed: boolean;
  readonly rightDockOpen: boolean;
  readonly scratchpadOpen?: boolean | undefined;
  readonly existingThreadIds: ReadonlySet<ThreadId>;
  readonly archivedThreadIds: ReadonlySet<ThreadId>;
  readonly threadsHydrated: boolean;
  readonly suppressRememberedRestore?: boolean | undefined;
}): EffectiveHubWorkerResolution {
  if (!input.hasHubCoordinator || input.isEditorView) {
    return { activeWorkerThreadId: null, source: "none", shouldClearRemembered: false };
  }

  if (input.urlHubWorkerId !== null) {
    if (input.urlHubWorkerId === input.coordinatorThreadId) {
      return {
        activeWorkerThreadId: null,
        source: "none",
        shouldClearRemembered: input.rememberedWorkerThreadId === input.urlHubWorkerId,
      };
    }
    if (input.existingThreadIds.has(input.urlHubWorkerId)) {
      return {
        activeWorkerThreadId: input.urlHubWorkerId,
        source: "url",
        shouldClearRemembered: false,
      };
    }
    return {
      activeWorkerThreadId: null,
      source: "none",
      shouldClearRemembered:
        input.threadsHydrated && input.rememberedWorkerThreadId === input.urlHubWorkerId,
    };
  }

  if (input.suppressRememberedRestore) {
    return {
      activeWorkerThreadId: null,
      source: "none",
      shouldClearRemembered: input.rememberedWorkerThreadId !== null,
    };
  }

  if (
    input.rightDockOpen ||
    input.scratchpadOpen ||
    input.hubPanelClosed ||
    input.rememberedWorkerThreadId === null
  ) {
    return { activeWorkerThreadId: null, source: "none", shouldClearRemembered: false };
  }

  if (input.rememberedWorkerThreadId === input.coordinatorThreadId) {
    return { activeWorkerThreadId: null, source: "none", shouldClearRemembered: true };
  }

  if (input.existingThreadIds.has(input.rememberedWorkerThreadId)) {
    if (input.archivedThreadIds.has(input.rememberedWorkerThreadId)) {
      return { activeWorkerThreadId: null, source: "none", shouldClearRemembered: true };
    }
    return {
      activeWorkerThreadId: input.rememberedWorkerThreadId,
      source: "remembered",
      shouldClearRemembered: false,
    };
  }

  return {
    activeWorkerThreadId: null,
    source: "none",
    shouldClearRemembered: input.threadsHydrated,
  };
}

export function resolvePreviousRecentHubWorkerId(input: {
  readonly recentWorkerThreadIds: readonly ThreadId[];
  readonly activeWorkerThreadId: ThreadId | null;
  readonly existingThreadIds: ReadonlySet<ThreadId>;
  readonly archivedThreadIds: ReadonlySet<ThreadId>;
}): ThreadId | null {
  for (const threadId of input.recentWorkerThreadIds) {
    if (threadId === input.activeWorkerThreadId) {
      continue;
    }
    if (input.existingThreadIds.has(threadId) && !input.archivedThreadIds.has(threadId)) {
      return threadId;
    }
  }
  return null;
}

export function resolvePreviousCoordinatorThreadId(input: {
  readonly recentCoordinatorThreadIds: readonly ThreadId[];
  readonly activeThreadId: ThreadId | null;
  readonly availableCoordinatorThreadIds: ReadonlySet<ThreadId>;
}): ThreadId | null {
  for (const threadId of input.recentCoordinatorThreadIds) {
    if (threadId === input.activeThreadId) {
      continue;
    }
    if (input.availableCoordinatorThreadIds.has(threadId)) {
      return threadId;
    }
  }
  for (const threadId of input.availableCoordinatorThreadIds) {
    if (threadId !== input.activeThreadId) {
      return threadId;
    }
  }
  return null;
}

export function resolveNextWaitingHubWorkerId(input: {
  readonly waitingThreadIds: readonly ThreadId[];
  readonly activeWorkerThreadId: ThreadId | null;
}): ThreadId | null {
  if (input.waitingThreadIds.length === 0) {
    return null;
  }
  if (input.activeWorkerThreadId === null) {
    return input.waitingThreadIds[0] ?? null;
  }
  const index = input.waitingThreadIds.indexOf(input.activeWorkerThreadId);
  if (index === -1) {
    return input.waitingThreadIds[0] ?? null;
  }
  return input.waitingThreadIds[(index + 1) % input.waitingThreadIds.length] ?? null;
}

export function buildHubWorkerStripThreadIds(input: {
  readonly activeWorkerThreadId: ThreadId;
  readonly pinnedWorkerThreadIds: readonly ThreadId[];
  readonly recentWorkerThreadIds: readonly ThreadId[];
  readonly existingThreadIds: ReadonlySet<ThreadId>;
  readonly archivedThreadIds: ReadonlySet<ThreadId>;
  readonly limit?: number | undefined;
}): ThreadId[] {
  const limit = Math.max(1, input.limit ?? DEFAULT_HUB_WORKER_STRIP_LIMIT);
  const result: ThreadId[] = [];
  const seen = new Set<ThreadId>();
  const tryAdd = (threadId: ThreadId, allowArchived: boolean) => {
    if (seen.has(threadId) || result.length >= limit) {
      return;
    }
    if (!input.existingThreadIds.has(threadId)) {
      return;
    }
    if (!allowArchived && input.archivedThreadIds.has(threadId)) {
      return;
    }
    seen.add(threadId);
    result.push(threadId);
  };

  for (const pinnedId of input.pinnedWorkerThreadIds) {
    tryAdd(pinnedId, false);
  }
  tryAdd(input.activeWorkerThreadId, true);
  for (const recentId of input.recentWorkerThreadIds) {
    tryAdd(recentId, false);
  }

  if (
    !seen.has(input.activeWorkerThreadId) &&
    input.existingThreadIds.has(input.activeWorkerThreadId)
  ) {
    if (result.length >= limit) {
      result[result.length - 1] = input.activeWorkerThreadId;
    } else {
      result.push(input.activeWorkerThreadId);
    }
  }

  return result;
}

export function pushRecentCoordinatorThreadId(
  current: readonly ThreadId[],
  coordinatorThreadId: ThreadId,
): readonly ThreadId[] {
  return pushRecentThreadId(current, coordinatorThreadId, MAX_RECENT_COORDINATORS);
}

export function selectHubViewStateFromRecord(
  viewStateByProjectId: Record<string, HubViewState | undefined>,
  projectId: ProjectId | null,
): HubViewState {
  if (projectId === null) {
    return DEFAULT_HUB_VIEW_STATE;
  }
  return viewStateByProjectId[projectId] ?? DEFAULT_HUB_VIEW_STATE;
}
