import type { ProjectId } from "@synara/contracts";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import type { HubArtifactSeenState } from "./components/chat/project/hubArtifacts.logic";
import { executionStorage } from "./lib/hosts/executionStorage";

const MAX_OPENED_VERSIONS_PER_PROJECT = 200;

interface HubArtifactSeenStoreState {
  seenByProjectId: Record<string, HubArtifactSeenState | undefined>;
  startTracking: (projectId: ProjectId, baselineAt: string) => void;
  markOpened: (projectId: ProjectId, relativePath: string, modifiedAt: string) => void;
}

function isSeenState(value: unknown): value is HubArtifactSeenState {
  const candidate = value as Partial<HubArtifactSeenState> | null | undefined;
  return (
    typeof candidate?.baselineAt === "string" &&
    typeof candidate.openedVersions === "object" &&
    candidate.openedVersions !== null
  );
}

export const useHubArtifactSeenStore = create<HubArtifactSeenStoreState>()(
  persist(
    (set) => ({
      seenByProjectId: {},
      startTracking: (projectId, baselineAt) =>
        set((state) =>
          state.seenByProjectId[projectId]
            ? state
            : {
                seenByProjectId: {
                  ...state.seenByProjectId,
                  [projectId]: { baselineAt, openedVersions: {} },
                },
              },
        ),
      markOpened: (projectId, relativePath, modifiedAt) =>
        set((state) => {
          const seen = state.seenByProjectId[projectId];
          if (!seen || seen.openedVersions[relativePath] === modifiedAt) return state;
          const { [relativePath]: _previous, ...others } = seen.openedVersions;
          const openedVersions = Object.fromEntries(
            [...Object.entries(others), [relativePath, modifiedAt] as const].slice(
              -MAX_OPENED_VERSIONS_PER_PROJECT,
            ),
          );
          return {
            seenByProjectId: { ...state.seenByProjectId, [projectId]: { ...seen, openedVersions } },
          };
        }),
    }),
    {
      name: "synara:hub-artifacts-seen:v1",
      storage: createJSONStorage(() => executionStorage),
      partialize: (state) => ({ seenByProjectId: state.seenByProjectId }),
      merge: (persistedState, currentState) => {
        const persisted =
          (persistedState as Partial<HubArtifactSeenStoreState> | undefined)?.seenByProjectId ?? {};
        return {
          ...currentState,
          seenByProjectId: Object.fromEntries(
            Object.entries(persisted).filter(([, seen]) => isSeenState(seen)),
          ),
        };
      },
    },
  ),
);
