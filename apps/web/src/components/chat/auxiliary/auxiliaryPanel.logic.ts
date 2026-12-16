export type ChatAuxiliarySurface = "environment" | "project" | "library";

export function resolveProjectPanelEnabled(input: {
  readonly environmentEnabled: boolean;
  readonly isGroupContainer: boolean;
}): boolean {
  return input.environmentEnabled && input.isGroupContainer;
}

export interface AuxiliarySurfaceChoice {
  readonly projectId: string | null;
  readonly surface: ChatAuxiliarySurface | null;
  readonly hubWorkerOpen?: boolean | undefined;
}

export function resolveAuxiliarySurface(input: {
  readonly choice: AuxiliarySurfaceChoice | null;
  readonly projectId: string | null;
  readonly projectPanelEnabled: boolean;
  readonly environmentPanelVisible: boolean;
  readonly groupPanelClosed: boolean;
  readonly hubWorkerOpen?: boolean | undefined;
}): ChatAuxiliarySurface | null {
  const hubWorkerOpen = input.hubWorkerOpen === true;
  const choice = input.choice;
  if (
    choice !== null &&
    choice.projectId === input.projectId &&
    (choice.hubWorkerOpen === true) === hubWorkerOpen
  ) {
    if (choice.surface === "project" || choice.surface === "library") {
      return input.projectPanelEnabled ? choice.surface : null;
    }
    return choice.surface === "environment" && input.environmentPanelVisible ? "environment" : null;
  }
  if (input.projectPanelEnabled && !input.groupPanelClosed && !hubWorkerOpen) {
    return "project";
  }
  if (hubWorkerOpen) {
    return null;
  }
  return input.environmentPanelVisible ? "environment" : null;
}
