import type { ProjectDevServer, ProjectId } from "@synara/contracts";
import { create } from "zustand";

export type ProjectRunState = ProjectDevServer;

export interface ProjectRunSeedSession {
  apply: (servers: ReadonlyArray<ProjectDevServer>) => void;
  cancel: () => void;
}

interface PendingSeedTracker {
  supersededBySnapshot: boolean;
  touchedProjectIds: Set<ProjectId>;
}

interface ProjectRunStoreState {
  runsByProjectId: Record<ProjectId, ProjectRunState>;
  replaceAll: (servers: ReadonlyArray<ProjectDevServer>) => void;
  upsertRun: (server: ProjectDevServer) => void;
  removeRun: (projectId: ProjectId) => void;
  beginSeed: () => ProjectRunSeedSession;
}

function indexByProjectId(
  servers: ReadonlyArray<ProjectDevServer>,
): Record<ProjectId, ProjectRunState> {
  const next: Record<ProjectId, ProjectRunState> = {};
  for (const server of servers) {
    next[server.projectId] = server;
  }
  return next;
}

const pendingSeeds = new Set<PendingSeedTracker>();

export const useProjectRunStore = create<ProjectRunStoreState>((set) => ({
  runsByProjectId: {},
  replaceAll: (servers) => {
    for (const tracker of pendingSeeds) {
      tracker.supersededBySnapshot = true;
    }
    set(() => ({
      runsByProjectId: indexByProjectId(servers),
    }));
  },
  upsertRun: (server) => {
    for (const tracker of pendingSeeds) {
      tracker.touchedProjectIds.add(server.projectId);
    }
    set((state) => ({
      runsByProjectId: {
        ...state.runsByProjectId,
        [server.projectId]: server,
      },
    }));
  },
  removeRun: (projectId) => {
    for (const tracker of pendingSeeds) {
      tracker.touchedProjectIds.add(projectId);
    }
    set((state) => {
      if (!state.runsByProjectId[projectId]) {
        return state;
      }
      const nextRunsByProjectId = { ...state.runsByProjectId };
      delete nextRunsByProjectId[projectId];
      return { runsByProjectId: nextRunsByProjectId };
    });
  },
  beginSeed: () => {
    const tracker: PendingSeedTracker = {
      supersededBySnapshot: false,
      touchedProjectIds: new Set<ProjectId>(),
    };
    pendingSeeds.add(tracker);
    let settled = false;

    return {
      apply: (servers) => {
        if (settled) return;
        settled = true;
        for (const existing of pendingSeeds) {
          if (existing === tracker) break;
          existing.supersededBySnapshot = true;
        }
        pendingSeeds.delete(tracker);
        if (tracker.supersededBySnapshot) {
          return;
        }
        set((state) => {
          const next = indexByProjectId(servers);
          for (const projectId of tracker.touchedProjectIds) {
            const liveRun = state.runsByProjectId[projectId];
            if (liveRun) {
              next[projectId] = liveRun;
            } else {
              delete next[projectId];
            }
          }
          return { runsByProjectId: next };
        });
      },
      cancel: () => {
        if (settled) return;
        settled = true;
        pendingSeeds.delete(tracker);
      },
    };
  },
}));
