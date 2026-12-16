import type { ProjectId, ThreadId } from "@synara/contracts";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import type { GroupPanelSectionId } from "./components/chat/project/groupPanelSections";
import type { HubThreadGroupBy, HubThreadSortBy } from "./components/chat/project/hubThreads.logic";
import type { HubRightPaneTab } from "./components/chat/project/hubWorkerPane.logic";
import {
  DEFAULT_HUB_VIEW_STATE,
  isDefaultHubViewState,
  normalizeThreadIdList,
  pushRecentCoordinatorThreadId,
  sanitizeHubViewStateByProjectId,
  selectHubViewStateFromRecord,
  setHubActiveTabInState,
  setHubBucketExpandedInState,
  setHubOpenFooterSectionInState,
  setHubOpenWorkerInState,
  setHubRightPaneZoomedInState,
  setHubThreadsGroupByInState,
  setHubThreadsSearchQueryInState,
  setHubThreadsSortByInState,
  setHubWorkerPinnedInState,
  type HubViewState,
} from "./hubViewStateStore.logic";
import { executionStorage } from "./lib/hosts/executionStorage";

const HUB_VIEW_STATE_STORAGE_KEY = "synara:hub-view-state:v1";

interface HubViewStateStore {
  viewStateByProjectId: Record<string, HubViewState | undefined>;
  recentCoordinatorThreadIds: readonly ThreadId[];
  setOpenWorkerThreadId: (projectId: ProjectId, workerThreadId: ThreadId | null) => void;
  setWorkerPinned: (projectId: ProjectId, workerThreadId: ThreadId, pinned: boolean) => void;
  toggleWorkerPinned: (projectId: ProjectId, workerThreadId: ThreadId) => void;
  setRightPaneZoomed: (projectId: ProjectId, zoomed: boolean) => void;
  toggleRightPaneZoomed: (projectId: ProjectId) => void;
  recordVisitedCoordinator: (coordinatorThreadId: ThreadId) => void;
  setActiveTab: (projectId: ProjectId, tab: HubRightPaneTab) => void;
  setThreadsGroupBy: (projectId: ProjectId, groupBy: HubThreadGroupBy) => void;
  setThreadsSortBy: (projectId: ProjectId, sortBy: HubThreadSortBy) => void;
  setThreadsSearchQuery: (projectId: ProjectId, query: string) => void;
  setBucketExpanded: (projectId: ProjectId, bucketId: string, expanded: boolean) => void;
  setOpenFooterSection: (projectId: ProjectId, section: GroupPanelSectionId | null) => void;
}

function commit(
  set: (fn: (store: HubViewStateStore) => Partial<HubViewStateStore>) => void,
  get: () => HubViewStateStore,
  projectId: ProjectId,
  transform: (state: HubViewState) => HubViewState,
): void {
  if (projectId.length === 0) {
    return;
  }
  const previous = get().viewStateByProjectId[projectId] ?? DEFAULT_HUB_VIEW_STATE;
  const next = transform(previous);
  if (next === previous) {
    return;
  }
  set((store) => {
    if (isDefaultHubViewState(next)) {
      if (!(projectId in store.viewStateByProjectId)) {
        return store;
      }
      const { [projectId]: _removed, ...rest } = store.viewStateByProjectId;
      return { viewStateByProjectId: rest };
    }
    return {
      viewStateByProjectId: {
        ...store.viewStateByProjectId,
        [projectId]: next,
      },
    };
  });
}

export const useHubViewStateStore = create<HubViewStateStore>()(
  persist(
    (set, get) => ({
      viewStateByProjectId: {},
      recentCoordinatorThreadIds: [],
      setOpenWorkerThreadId: (projectId, workerThreadId) =>
        commit(set, get, projectId, (state) => setHubOpenWorkerInState(state, workerThreadId)),
      setWorkerPinned: (projectId, workerThreadId, pinned) =>
        commit(set, get, projectId, (state) =>
          setHubWorkerPinnedInState(state, workerThreadId, pinned),
        ),
      toggleWorkerPinned: (projectId, workerThreadId) =>
        commit(set, get, projectId, (state) =>
          setHubWorkerPinnedInState(
            state,
            workerThreadId,
            !state.pinnedWorkerThreadIds.includes(workerThreadId),
          ),
        ),
      setRightPaneZoomed: (projectId, zoomed) =>
        commit(set, get, projectId, (state) => setHubRightPaneZoomedInState(state, zoomed)),
      toggleRightPaneZoomed: (projectId) =>
        commit(set, get, projectId, (state) =>
          setHubRightPaneZoomedInState(state, !state.rightPaneZoomed),
        ),
      recordVisitedCoordinator: (coordinatorThreadId) => {
        if (coordinatorThreadId.length === 0) {
          return;
        }
        set((store) => {
          const next = pushRecentCoordinatorThreadId(
            store.recentCoordinatorThreadIds,
            coordinatorThreadId,
          );
          if (next === store.recentCoordinatorThreadIds) {
            return store;
          }
          return { recentCoordinatorThreadIds: next };
        });
      },
      setActiveTab: (projectId, tab) =>
        commit(set, get, projectId, (state) => setHubActiveTabInState(state, tab)),
      setThreadsGroupBy: (projectId, groupBy) =>
        commit(set, get, projectId, (state) => setHubThreadsGroupByInState(state, groupBy)),
      setThreadsSortBy: (projectId, sortBy) =>
        commit(set, get, projectId, (state) => setHubThreadsSortByInState(state, sortBy)),
      setThreadsSearchQuery: (projectId, query) =>
        commit(set, get, projectId, (state) => setHubThreadsSearchQueryInState(state, query)),
      setBucketExpanded: (projectId, bucketId, expanded) =>
        commit(set, get, projectId, (state) =>
          setHubBucketExpandedInState(state, bucketId, expanded),
        ),
      setOpenFooterSection: (projectId, section) =>
        commit(set, get, projectId, (state) => setHubOpenFooterSectionInState(state, section)),
    }),
    {
      name: HUB_VIEW_STATE_STORAGE_KEY,
      storage: createJSONStorage(() => executionStorage),
      partialize: (state) => ({
        viewStateByProjectId: sanitizeHubViewStateByProjectId(state.viewStateByProjectId),
        recentCoordinatorThreadIds: normalizeThreadIdList(state.recentCoordinatorThreadIds, 8),
      }),
      merge: (persistedState, currentState) => {
        const persisted = persistedState as
          | Partial<Pick<HubViewStateStore, "viewStateByProjectId" | "recentCoordinatorThreadIds">>
          | undefined;
        return {
          ...currentState,
          viewStateByProjectId: sanitizeHubViewStateByProjectId(persisted?.viewStateByProjectId),
          recentCoordinatorThreadIds: normalizeThreadIdList(
            persisted?.recentCoordinatorThreadIds,
            8,
          ),
        };
      },
    },
  ),
);

export function selectHubViewState(
  projectId: ProjectId | null,
): (store: HubViewStateStore) => HubViewState {
  return (store) => selectHubViewStateFromRecord(store.viewStateByProjectId, projectId);
}
