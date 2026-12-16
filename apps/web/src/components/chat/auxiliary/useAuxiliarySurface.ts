import type { ProjectId } from "@synara/contracts";
import { useCallback, useState } from "react";

import { useGroupPanelClosedStore } from "~/groupPanelClosedStore";

import {
  resolveAuxiliarySurface,
  type AuxiliarySurfaceChoice,
  type ChatAuxiliarySurface,
} from "./auxiliaryPanel.logic";

export function useAuxiliarySurface(input: {
  readonly projectId: ProjectId | null;
  readonly projectPanelEnabled: boolean;
  readonly environmentPanelVisible: boolean;
  readonly hubWorkerOpen?: boolean | undefined;
}): {
  readonly auxiliarySurface: ChatAuxiliarySurface | null;
  readonly chooseAuxiliarySurface: (surface: ChatAuxiliarySurface | null) => void;
  readonly setGroupPanelClosed: (closed: boolean) => void;
} {
  const closedProjectIds = useGroupPanelClosedStore((state) => state.closedProjectIds);
  const persistGroupPanelClosed = useGroupPanelClosedStore((state) => state.setGroupPanelClosed);
  const [choice, setChoice] = useState<AuxiliarySurfaceChoice | null>(null);
  const hubWorkerOpen = input.hubWorkerOpen === true;
  const auxiliarySurface = resolveAuxiliarySurface({
    choice,
    projectId: input.projectId,
    projectPanelEnabled: input.projectPanelEnabled,
    environmentPanelVisible: input.environmentPanelVisible,
    groupPanelClosed: input.projectId !== null && closedProjectIds.includes(input.projectId),
    hubWorkerOpen,
  });
  const chooseAuxiliarySurface = useCallback(
    (surface: ChatAuxiliarySurface | null) => {
      setChoice({ projectId: input.projectId, surface, hubWorkerOpen });
    },
    [hubWorkerOpen, input.projectId],
  );
  const setGroupPanelClosed = useCallback(
    (closed: boolean) => {
      if (input.projectId !== null) {
        persistGroupPanelClosed(input.projectId, closed);
      }
    },
    [input.projectId, persistGroupPanelClosed],
  );
  return { auxiliarySurface, chooseAuxiliarySurface, setGroupPanelClosed };
}
