export type ChatAuxiliarySurface = "environment" | "project" | "library";

export function resolveProjectPanelEnabled(input: {
  readonly environmentEnabled: boolean;
  readonly isGroupContainer: boolean;
}): boolean {
  return input.environmentEnabled && input.isGroupContainer;
}

/**
 * An explicit dock-surface choice made in this ChatView mount. It is scoped to
 * the project that was active when the user toggled — once the chat switches to
 * another project, the choice no longer applies and the surface falls back to
 * the default below.
 */
export interface AuxiliarySurfaceChoice {
  readonly projectId: string | null;
  readonly surface: ChatAuxiliarySurface | null;
  readonly hubWorkerOpen?: boolean | undefined;
}

/**
 * Which auxiliary dock surface shows for the active chat. An in-scope explicit
 * choice always wins (including `surface: null`, an explicit "closed").
 * Otherwise a group container defaults to the Groups panel — so a newly created
 * group's coordinator chat opens with the panel visible — unless a side-by-side
 * Hub worker pane is currently occupying the right side or the user previously
 * closed the panel for that group (persisted in the group-panel closed store).
 * Every other chat falls back to the Environment panel preference.
 */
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
