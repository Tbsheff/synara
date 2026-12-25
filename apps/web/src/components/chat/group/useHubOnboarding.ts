import type { ModelSelection, ProjectAgentOverview, ProjectId } from "@synara/contracts";
import { toDisplayName } from "@synara/profile-ui/formatting";
import { useEffect, useRef, useState } from "react";

import type { useProjectAgent } from "~/components/chat/project/useProjectAgent";
import { useProjectAgentSummariesStore } from "~/components/chat/project/useProjectAgentSummaries";
import { useProjectInstructionsSource } from "~/components/chat/project/useProjectInstructionsSource";
import { useProfileName } from "~/components/profile/useProfileName";
import { useTranslation } from "~/i18n";
import { readNativeApi } from "~/nativeApi";
import { useStore } from "~/store";
import { useWorkspacePathsStore } from "~/workspacePathsStore";

import type { HubTextFieldControl } from "./GroupTextFieldFrame";
import {
  buildGroupSettingsBaseline,
  groupSettingsDirtySections,
  resolveSaveAttemptRequestId,
  saveAttemptFingerprint,
  saveGroupSettings,
  type GroupSettingsBaseline,
  type GroupSettingsDraft,
  type GroupSettingsSection,
} from "./groupSettingsDialog.logic";
import type { HubTextField } from "./hubSettingsEditor";
import { renameHub } from "./useHubSettingsEditor";

const NO_SECTIONS: ReadonlySet<GroupSettingsSection> = new Set();

export type HubOnboarding = ReturnType<typeof useHubOnboarding>;

export function useHubOnboarding(props: {
  readonly open: boolean;
  readonly onboarding: boolean;
  readonly projectId: ProjectId;
  readonly projectName: string;
  readonly defaultModelSelection: ModelSelection | null;
  readonly importedInstructions?: string | undefined;
  readonly agent: ReturnType<typeof useProjectAgent>;
  readonly onOpenChange: (open: boolean) => void;
  readonly onSaved?: ((overview: ProjectAgentOverview) => void) | undefined;
}) {
  const { t } = useTranslation();
  const { agent, onboarding } = props;
  const homeDir = useWorkspacePathsStore((store) => store.homeDir);
  const { name: userDisplayName } = useProfileName(
    toDisplayName(
      (homeDir ?? "")
        .replace(/[\\/]+$/, "")
        .split(/[\\/]/)
        .pop() ?? "there",
    ),
  );
  const instructionsSource = useProjectInstructionsSource(
    props.open && onboarding ? props.projectId : null,
  );
  const [draft, setDraft] = useState<GroupSettingsDraft | null>(null);
  const [baseline, setBaseline] = useState<GroupSettingsBaseline | null>(null);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const failedAttemptRef = useRef<{ requestId: string; fingerprint: string } | null>(null);
  const openRef = useRef(false);
  const seededNameRef = useRef(props.projectName);

  useEffect(() => {
    if (props.open && !openRef.current) {
      openRef.current = true;
      seededNameRef.current = props.projectName;
      failedAttemptRef.current = null;
      setDraft(null);
      setBaseline(null);
      setCreating(false);
      setCreateError(null);
      return;
    }
    if (!props.open) openRef.current = false;
  }, [props.open, props.projectName]);

  useEffect(() => {
    if (!props.open || !onboarding || draft !== null || agent.overview === null) return;
    const base = buildGroupSettingsBaseline({
      config: null,
      projectName: props.projectName,
      defaultModelSelection: props.defaultModelSelection,
    });
    setBaseline(base);
    setDraft(base.draft);
  }, [
    agent.overview,
    draft,
    onboarding,
    props.defaultModelSelection,
    props.open,
    props.projectName,
  ]);

  useEffect(() => {
    if (!props.open || seededNameRef.current === props.projectName) return;
    const previousName = seededNameRef.current;
    seededNameRef.current = props.projectName;
    setBaseline((current) =>
      current && current.draft.name === previousName
        ? { ...current, draft: { ...current.draft, name: props.projectName } }
        : current,
    );
    setDraft((current) =>
      current && current.name === previousName ? { ...current, name: props.projectName } : current,
    );
  }, [props.open, props.projectName]);

  useEffect(() => {
    setCreateError(null);
  }, [draft]);

  const handleCreate = async () => {
    if (!draft || !baseline || creating) return;
    const api = readNativeApi();
    if (!api?.projectAgent) {
      setCreateError(t("workspace:projectCoordinatorIsUnavailable"));
      return;
    }
    setCreating(true);
    setCreateError(null);
    const typedInstructions = instructionsSource.serverBacked
      ? ""
      : instructionsSource.instructions;
    const importedInstructions = [typedInstructions, props.importedInstructions].find(
      (text) => (text ?? "").trim().length > 0,
    );
    const fingerprint = saveAttemptFingerprint({ mode: "onboarding", draft, importedInstructions });
    const requestId = resolveSaveAttemptRequestId({
      failed: failedAttemptRef.current,
      fingerprint,
    });
    const result = await saveGroupSettings({
      projectId: props.projectId,
      requestId,
      mode: "onboarding",
      draft,
      baseline,
      importedInstructions,
      userDisplayName,
      projectRemoteName: useStore
        .getState()
        .projects.find((project) => project.id === props.projectId)?.remoteName,
      renameProject: (title) => renameHub(props.projectId, title, baseline.draft.name),
      configure: (payload) => api.projectAgent.configure(payload),
    }).finally(() => setCreating(false));
    if (!result.ok) {
      failedAttemptRef.current = { requestId, fingerprint };
      setCreateError(result.error);
      return;
    }
    failedAttemptRef.current = null;
    useProjectAgentSummariesStore.getState().applyOverview(result.overview);
    void agent.load();
    props.onSaved?.(result.overview);
    props.onOpenChange(false);
  };

  const change = (patch: Partial<GroupSettingsDraft>) =>
    setDraft((current) => (current ? { ...current, ...patch } : current));

  const textField = (field: HubTextField): HubTextFieldControl =>
    field === "instructions"
      ? {
          value: instructionsSource.instructions,
          onChange: (value) => instructionsSource.onChange(props.projectId, value),
          autosave: null,
        }
      : {
          value: draft?.[field] ?? "",
          onChange: (value) => change({ [field]: value }),
          autosave: null,
        };

  return {
    draft,
    unsavedSections:
      draft && baseline ? groupSettingsDirtySections(draft, baseline.draft) : NO_SECTIONS,
    change,
    textField,
    creating,
    createError,
    create: handleCreate,
  };
}
