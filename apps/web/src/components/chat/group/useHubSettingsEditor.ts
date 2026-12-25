import type { ModelSelection, ProjectAgentOverview, ProjectId } from "@synara/contracts";
import { useCallback, useEffect, useState } from "react";
import { useStore as useZustandStore } from "zustand";

import { t, useTranslation } from "~/i18n";
import { isDefaultGroupCoordinatorName } from "~/lib/groupCoordinatorName";
import { newCommandId } from "~/lib/utils";
import { readNativeApi } from "~/nativeApi";
import { useStore } from "~/store";
import type { useProjectAgent } from "~/components/chat/project/useProjectAgent";
import { useProjectAgentSummariesStore } from "~/components/chat/project/useProjectAgentSummaries";

import type { HubTextFieldControl } from "./GroupTextFieldFrame";
import {
  createHubSettingsEditor,
  hubTextHasConflict,
  savedHubText,
  type HubTextField,
} from "./hubSettingsEditor";

const INSTRUCTIONS_PATH = "instructions.md";

function requireHubApi() {
  const api = readNativeApi();
  if (!api?.projectAgent) throw new Error(t("workspace:projectCoordinatorIsUnavailable"));
  return api;
}

function projectRemoteName(projectId: ProjectId): string | undefined {
  return useStore.getState().projects.find((project) => project.id === projectId)?.remoteName;
}

export async function renameHub(
  projectId: ProjectId,
  title: string,
  previousTitle: string,
): Promise<void> {
  const api = requireHubApi();
  await api.orchestration.dispatchCommand({
    type: "project.meta.update",
    commandId: newCommandId(),
    projectId,
    title,
  });
  useStore.getState().renameProjectLocally(projectId, title);
  const coordinatorThreadId = useProjectAgentSummariesStore
    .getState()
    .summariesByProjectId.get(projectId)?.coordinatorThreadId;
  if (!coordinatorThreadId) return;
  const threadTitle = useStore.getState().sidebarThreadSummaryById[coordinatorThreadId]?.title;
  const followsHubName =
    threadTitle !== undefined &&
    threadTitle !== "" &&
    isDefaultGroupCoordinatorName(threadTitle, [projectRemoteName(projectId), previousTitle]);
  if (!followsHubName) return;
  await api.orchestration.dispatchCommand({
    type: "thread.meta.update",
    commandId: newCommandId(),
    threadId: coordinatorThreadId,
    title,
  });
}

async function readInstructions(projectId: ProjectId) {
  const read = await requireHubApi().projectAgent.readDocument({
    projectId,
    logicalPath: INSTRUCTIONS_PATH,
  });
  return {
    content: read.document.content,
    revision: read.document.revision,
    changedOnDisk: read.head.conflictPending,
  };
}

function createEditor(projectId: ProjectId) {
  return createHubSettingsEditor({
    projectId,
    configure: async (input) => requireHubApi().projectAgent.configure(input),
    getOverview: async () => requireHubApi().projectAgent.getOverview({ projectId }),
    renameProject: (title, previousTitle) => renameHub(projectId, title, previousTitle),
    projectRemoteName: () => projectRemoteName(projectId),
    readInstructions: () => readInstructions(projectId),
    writeInstructions: async (input) => {
      const saved = await requireHubApi().projectAgent.writeDocument({
        requestId: crypto.randomUUID(),
        projectId,
        logicalPath: INSTRUCTIONS_PATH,
        ...input,
      });
      return { content: saved.content, revision: saved.revision, changedOnDisk: false };
    },
    onSaved: (overview: ProjectAgentOverview) =>
      useProjectAgentSummariesStore.getState().applyOverview(overview),
    fallbackError: () => t("workspace:hubSettingsCouldNotSave"),
  });
}

export function useHubSettingsEditor(input: {
  readonly projectId: ProjectId;
  readonly enabled: boolean;
  readonly agent: ReturnType<typeof useProjectAgent>;
  readonly projectName: string;
  readonly defaultModelSelection: ModelSelection | null;
}) {
  const { t: translate } = useTranslation();
  const { projectId, enabled, projectName, defaultModelSelection } = input;
  const [editor] = useState(() => createEditor(projectId));
  const state = useZustandStore(editor);
  const [instructionsError, setInstructionsError] = useState<string | null>(null);

  const overview = input.agent.overview;
  const config = overview?.projectId === projectId ? overview.config : null;
  useEffect(() => {
    if (enabled && config) editor.receive({ config, projectName, defaultModelSelection });
  }, [config, defaultModelSelection, editor, enabled, projectName]);

  const configured = config !== null;
  const instructionsRevision =
    input.agent.documents.find((document) => document.logicalPath === INSTRUCTIONS_PATH)
      ?.revision ?? 0;
  useEffect(() => {
    if (!enabled || !configured) return;
    let cancelled = false;
    void readInstructions(projectId).then(
      (document) => {
        if (cancelled) return;
        setInstructionsError(null);
        editor.receiveInstructions(document);
      },
      (cause: unknown) => {
        if (cancelled) return;
        setInstructionsError(
          cause instanceof Error ? cause.message : translate("workspace:failedToLoadThisFile"),
        );
      },
    );
    return () => {
      cancelled = true;
    };
  }, [configured, editor, enabled, instructionsRevision, projectId, translate]);

  const textField = useCallback(
    (field: HubTextField): HubTextFieldControl => {
      const draft = state.text[field];
      const conflict = hubTextHasConflict(state, field);
      return {
        value: draft?.value ?? savedHubText(state, field),
        onChange: (value) => editor.setText(field, value),
        autosave: {
          edited: draft !== undefined,
          saving: draft?.saving === true,
          conflict,
          error: draft?.error ?? null,
          save: () => void editor.saveText(field, { replace: conflict }),
          saveOnLeave: () => void editor.saveText(field),
          discard: () => editor.discardText(field),
        },
      };
    },
    [editor, state],
  );

  return { editor, state, textField, instructionsError };
}
