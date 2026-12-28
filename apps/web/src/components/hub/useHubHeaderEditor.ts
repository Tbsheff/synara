import type { ModelSelection, ProjectAgentSummary, ProjectId } from "@synara/contracts";
import { useRef, useState } from "react";

import { t as translate, useTranslation } from "~/i18n";
import { errorText } from "~/lib/hubActions";
import { readNativeApi } from "~/nativeApi";
import { useStore } from "~/store";
import { resolveCoordinatorAppearance } from "../chat/group/coordinatorAppearance";
import type { GroupSettingsDraft } from "../chat/group/groupSettingsDialog.logic";
import { createHubSettingsEditor } from "../chat/group/hubSettingsEditor";
import { renameHub } from "../chat/group/useHubSettingsEditor";
import { useProjectAgentSummariesStore } from "../chat/project/useProjectAgentSummaries";
import { toastManager } from "../ui/toast";

type HubHeaderPatch = Partial<
  Pick<GroupSettingsDraft, "name" | "coordinatorIcon" | "coordinatorColor">
>;

function requireProjectAgent() {
  const projectAgent = readNativeApi()?.projectAgent;
  if (!projectAgent) throw new Error(translate("workspace:projectCoordinatorIsUnavailable"));
  return projectAgent;
}

const noInstructions = async (): Promise<never> => {
  throw new Error("The hub header does not edit instructions.");
};

function createHeaderEditor(projectId: ProjectId) {
  return createHubSettingsEditor({
    projectId,
    configure: async (input) => requireProjectAgent().configure(input),
    getOverview: async () => requireProjectAgent().getOverview({ projectId }),
    renameProject: (title, previousTitle) => renameHub(projectId, title, previousTitle),
    projectRemoteName: () =>
      useStore.getState().projects.find((project) => project.id === projectId)?.remoteName,
    readInstructions: noInstructions,
    writeInstructions: noInstructions,
    onSaved: (overview) => useProjectAgentSummariesStore.getState().applyOverview(overview),
    fallbackError: () => translate("workspace:hubSettingsCouldNotSave"),
  });
}

export function useHubHeaderEditor(input: {
  readonly projectId: ProjectId;
  readonly projectName: string;
  readonly defaultModelSelection: ModelSelection | null;
  readonly summary: ProjectAgentSummary | null;
}) {
  const { t } = useTranslation();
  const { projectId, projectName, defaultModelSelection, summary } = input;
  const [editor] = useState(() => createHeaderEditor(projectId));
  const [pending, setPending] = useState<HubHeaderPatch>({});
  const latestSave = useRef(0);

  const persist = async (patch: HubHeaderPatch) => {
    const overview = await requireProjectAgent().getOverview({ projectId });
    if (!overview.config) throw new Error(t("workspace:projectCoordinatorIsUnavailable"));
    editor.receive({ config: overview.config, projectName, defaultModelSelection });
    if (!(await editor.change(patch))) {
      throw new Error(editor.getState().error ?? t("common:proposedPlan_unknownError"));
    }
  };

  const save = (patch: HubHeaderPatch) => {
    const saveId = ++latestSave.current;
    const next = { ...pending, ...patch };
    setPending(next);
    void persist(next).then(
      () => {
        if (latestSave.current === saveId) setPending({});
      },
      (error: unknown) => {
        if (latestSave.current === saveId) setPending({});
        toastManager.add({
          type: "error",
          title: t("workspace:hubSettingsCouldNotSave"),
          description: errorText(error),
        });
      },
    );
  };

  return {
    name: pending.name ?? projectName,
    appearance: resolveCoordinatorAppearance({
      coordinatorIcon: pending.coordinatorIcon ?? summary?.coordinatorIcon,
      coordinatorColor: pending.coordinatorColor ?? summary?.coordinatorColor,
    }),
    save,
  };
}
