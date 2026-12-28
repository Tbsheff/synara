import type { ThreadId } from "@synara/contracts";
import { useMemo } from "react";

import { useMateProjectIds } from "~/mates/mateHubs";
import {
  resolveCoordinatorAppearance,
  type CoordinatorAppearance,
} from "../chat/group/coordinatorAppearance";
import { useProjectAgentSummariesStore } from "../chat/project/useProjectAgentSummaries";

export function useHubTabAppearances(): ReadonlyMap<ThreadId, CoordinatorAppearance> {
  const summaries = useProjectAgentSummariesStore((state) => state.summariesByProjectId);
  const mateProjectIds = useMateProjectIds();
  return useMemo(() => {
    const appearances = new Map<ThreadId, CoordinatorAppearance>();
    if (mateProjectIds === null) return appearances;
    for (const summary of summaries.values()) {
      if (!summary.coordinatorThreadId || mateProjectIds.has(summary.projectId)) continue;
      appearances.set(summary.coordinatorThreadId, resolveCoordinatorAppearance(summary));
    }
    return appearances;
  }, [mateProjectIds, summaries]);
}

export function HubTabIcon({ appearance }: { readonly appearance: CoordinatorAppearance }) {
  return (
    <span data-hub-color={appearance.colorKey} className="inline-flex text-hub-tint">
      <appearance.Icon className="size-4" />
    </span>
  );
}
