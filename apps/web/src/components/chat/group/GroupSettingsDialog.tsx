import type { ModelSelection, ProjectAgentOverview, ProjectId } from "@synara/contracts";
import { useEffect, useRef, useState } from "react";

import { useProjectAgent } from "~/components/chat/project/useProjectAgent";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPopup,
  DialogTitle,
} from "~/components/ui/dialog";
import { Spinner } from "~/components/ui/spinner";
import { useTranslation } from "~/i18n";

import { GroupDiscardHubDialog } from "./GroupDiscardHubDialog";
import { GroupSettingsNav } from "./GroupSettingsNav";
import { GroupSettingsSectionContent } from "./GroupSettingsSectionContent";
import {
  GROUP_ONBOARDING_SECTIONS,
  GROUP_SETTINGS_SECTIONS,
  HUB_TEXT_FIELD_SECTIONS,
  type GroupSettingsDraft,
  type GroupSettingsSection,
} from "./groupSettingsDialog.logic";
import { displayedHubSettings, type HubTextField } from "./hubSettingsEditor";
import { useHubOnboarding } from "./useHubOnboarding";
import { useHubSettingsEditor } from "./useHubSettingsEditor";

export function GroupSettingsDialog(props: {
  readonly open: boolean;
  readonly mode: "onboarding" | "edit";
  readonly projectId: ProjectId;
  readonly projectName: string;
  readonly workspacePath: string;
  readonly defaultModelSelection: ModelSelection | null;
  readonly initialSection?: GroupSettingsSection | undefined;
  readonly importedInstructions?: string | undefined;
  readonly allowDiscard?: boolean | undefined;
  readonly onOpenChange: (open: boolean) => void;
  readonly onSaved?: ((overview: ProjectAgentOverview) => void) | undefined;
}) {
  const { t } = useTranslation();

  const agent = useProjectAgent({ projectId: props.projectId, enabled: props.open });
  const config = agent.overview?.config ?? null;
  const onboarding = props.mode === "onboarding" || (agent.overview !== null && config === null);
  const onboardingHub = useHubOnboarding({ ...props, onboarding, agent });
  const { editor, state, textField, instructionsError } = useHubSettingsEditor({
    projectId: props.projectId,
    enabled: props.open && !onboarding,
    agent,
    projectName: props.projectName,
    defaultModelSelection: props.defaultModelSelection,
  });

  const [section, setSection] = useState<GroupSettingsSection>("general");
  const openRef = useRef(false);

  useEffect(() => {
    if (props.open && !openRef.current) {
      openRef.current = true;
      setSection(props.initialSection ?? "general");
      editor.clearError();
      return;
    }
    if (!props.open) {
      openRef.current = false;
    }
  }, [editor, props.open, props.initialSection]);

  const values = onboarding ? onboardingHub.draft : displayedHubSettings(state);
  const control = onboarding ? onboardingHub.textField : textField;
  const changeSettings = onboarding
    ? onboardingHub.change
    : (patch: Partial<GroupSettingsDraft>) => void editor.change(patch);
  const sectionsWithUnsavedText = onboarding
    ? onboardingHub.unsavedSections
    : new Set(
        (Object.keys(state.text) as HubTextField[]).map((field) => HUB_TEXT_FIELD_SECTIONS[field]),
      );

  const closeEditor = async () => {
    const { text, savesInFlight } = editor.getState();
    if (savesInFlight > 0 || Object.keys(text).length > 0) {
      const unsavedField = await editor.saveAllTextAndFindUnsaved();
      if (unsavedField !== null) {
        setSection(HUB_TEXT_FIELD_SECTIONS[unsavedField]);
        return;
      }
      if (editor.getState().error !== null) return;
    }
    props.onOpenChange(false);
  };

  const requestClose = onboarding ? onboardingHub.requestClose : () => void closeEditor();

  const title = onboarding ? t("settings:setUpYourHub") : props.projectName;
  const sections = onboarding ? GROUP_ONBOARDING_SECTIONS : GROUP_SETTINGS_SECTIONS;

  return (
    <>
      <Dialog
        open={props.open}
        onOpenChange={(open) => {
          if (!open && onboardingHub.creating) return;
          if (!open) {
            requestClose();
            return;
          }
          props.onOpenChange(open);
        }}
      >
        <DialogPopup className="h-[min(80vh,720px)] max-w-4xl">
          <DialogHeader className="border-b border-[color:var(--color-border-light)] px-5 pb-3">
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>
              {onboarding
                ? t("settings:chooseHowTheCoordinatorWorksWithThisHub")
                : state.savesInFlight > 0
                  ? t("common:saving")
                  : t("workspace:hubSettingsSaveAsYouGo")}
            </DialogDescription>
          </DialogHeader>
          <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
            <GroupSettingsNav
              sections={sections}
              active={section}
              unsaved={sectionsWithUnsavedText}
              onSelect={setSection}
            />
            <div className="min-w-0 flex-1 overflow-y-auto px-5 py-4">
              {state.error && !onboarding ? (
                <div
                  role="alert"
                  className="mb-4 flex items-center justify-between gap-3 text-ui text-destructive"
                >
                  <span className="min-w-0">{state.error}</span>
                  <Button type="button" size="xs" variant="ghost" onClick={editor.clearError}>
                    {t("workspace:hubSettingsDismissError")}
                  </Button>
                </div>
              ) : null}
              {values === null ? (
                <div className="flex h-full items-center justify-center text-muted-foreground">
                  {agent.error ? (
                    <p className="text-ui text-destructive" role="alert">
                      {agent.error}
                    </p>
                  ) : (
                    <Spinner aria-label={t("settings:loadingHubSettings")} className="size-4" />
                  )}
                </div>
              ) : (
                <GroupSettingsSectionContent
                  section={section}
                  onboarding={onboarding}
                  projectId={props.projectId}
                  projectName={props.projectName}
                  workspacePath={props.workspacePath}
                  defaultModelSelection={props.defaultModelSelection}
                  agent={agent}
                  values={values}
                  textField={control}
                  instructionsLoading={!onboarding && state.instructions === null}
                  instructionsError={onboarding ? null : instructionsError}
                  onChange={changeSettings}
                  onDeleted={() => props.onOpenChange(false)}
                />
              )}
            </div>
          </div>
          {onboarding ? (
            <DialogFooter className="border-t border-[color:var(--color-border-light)] px-5 py-3">
              {onboardingHub.createError ? (
                <p className="me-auto self-center text-ui text-destructive" role="alert">
                  {onboardingHub.createError}
                </p>
              ) : null}
              <Button
                type="button"
                variant="ghost"
                disabled={onboardingHub.creating}
                onClick={() => requestClose()}
              >
                {t("common:form_cancel")}
              </Button>
              <Button
                type="button"
                disabled={onboardingHub.creating || onboardingHub.draft === null}
                onClick={() => void onboardingHub.create()}
              >
                {t("workspace:createHub")}
              </Button>
            </DialogFooter>
          ) : null}
        </DialogPopup>
      </Dialog>
      <GroupDiscardHubDialog
        discard={onboardingHub.discard}
        projectName={props.projectName}
        onKeep={() => props.onOpenChange(false)}
      />
    </>
  );
}
