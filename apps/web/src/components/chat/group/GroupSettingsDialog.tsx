import type { ModelSelection, ProjectAgentOverview, ProjectId } from "@synara/contracts";
import { useCallback, useEffect, useRef, useState } from "react";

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
import { CheckIcon, CircleAlertIcon, PauseIcon } from "~/lib/icons";
import { cn } from "~/lib/utils";

import { resolveCoordinatorAppearance } from "./coordinatorAppearance";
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

const SAVED_INDICATOR_MS = 2400;

function useSavedFlash(input: {
  readonly open: boolean;
  readonly onboarding: boolean;
  readonly savesInFlight: number;
  readonly error: string | null;
  readonly hasTextError: boolean;
}) {
  const [recentlySaved, setRecentlySaved] = useState(false);
  const timerRef = useRef<number | null>(null);
  const prevSavesInFlightRef = useRef(0);

  const reset = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    prevSavesInFlightRef.current = 0;
    setRecentlySaved(false);
  }, []);

  const flash = useCallback(() => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    setRecentlySaved(true);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setRecentlySaved(false);
    }, SAVED_INDICATOR_MS);
  }, []);

  useEffect(() => reset, [reset]);
  useEffect(() => {
    if (!input.open) reset();
  }, [input.open, reset]);

  useEffect(() => {
    const previous = prevSavesInFlightRef.current;
    prevSavesInFlightRef.current = input.savesInFlight;
    if (input.savesInFlight > 0) {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      setRecentlySaved(false);
      return;
    }
    if (previous > 0 && !input.onboarding && input.error === null && !input.hasTextError) {
      flash();
    }
  }, [flash, input.error, input.hasTextError, input.onboarding, input.savesInFlight]);

  return { recentlySaved, flash, reset };
}

function GroupSettingsSaveStatus(props: {
  readonly onboarding: boolean;
  readonly saving: boolean;
  readonly recentlySaved: boolean;
  readonly hasError: boolean;
}) {
  const { t } = useTranslation();
  if (props.onboarding) {
    return t("settings:chooseHowTheCoordinatorWorksWithThisHub");
  }
  if (props.saving) {
    return (
      <span className="inline-flex items-center gap-1.5 text-foreground">
        <Spinner className="size-3" aria-hidden />
        {t("common:saving")}
      </span>
    );
  }
  if (props.recentlySaved && !props.hasError) {
    return (
      <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
        <CheckIcon className="size-3.5" aria-hidden />
        {t("workspace:saved")}
      </span>
    );
  }
  return t("workspace:hubSettingsSaveAsYouGo");
}

function GroupSettingsDialogHeader(props: {
  readonly onboarding: boolean;
  readonly title: string;
  readonly paused: boolean;
  readonly coordinatorIcon: string | null | undefined;
  readonly coordinatorColor: string | null | undefined;
  readonly saving: boolean;
  readonly recentlySaved: boolean;
  readonly hasError: boolean;
}) {
  const { t } = useTranslation();
  const appearance = resolveCoordinatorAppearance({
    coordinatorIcon: props.coordinatorIcon,
    coordinatorColor: props.coordinatorColor,
  });
  const HubTitleIcon = appearance.Icon;

  return (
    <DialogHeader className="border-b border-[color:var(--color-border-light)] px-4 pb-3 sm:px-5">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        {props.onboarding ? null : (
          <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-[var(--color-background-elevated-secondary)]">
            <HubTitleIcon
              className={cn("size-3.5 text-muted-foreground", appearance.iconClassName)}
              aria-hidden
            />
          </span>
        )}
        <DialogTitle className="min-w-0 truncate">{props.title}</DialogTitle>
        {props.paused ? (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-ui-xs font-medium text-amber-600 dark:text-amber-400">
            <PauseIcon className="size-3" aria-hidden />
            {t("workspace:thisHubIsPaused")}
          </span>
        ) : null}
      </div>
      <DialogDescription aria-live={props.onboarding ? undefined : "polite"}>
        <GroupSettingsSaveStatus
          onboarding={props.onboarding}
          saving={props.saving}
          recentlySaved={props.recentlySaved}
          hasError={props.hasError}
        />
      </DialogDescription>
    </DialogHeader>
  );
}

function GroupSettingsErrorBanner(props: {
  readonly error: string;
  readonly onDismiss: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div
      role="alert"
      className="mx-4 mt-3 flex items-center justify-between gap-3 rounded-lg border border-destructive/30 bg-destructive/8 px-3 py-2 text-ui text-destructive sm:mx-5"
    >
      <div className="flex min-w-0 items-center gap-2">
        <CircleAlertIcon className="size-4 shrink-0" aria-hidden />
        <span className="min-w-0 text-pretty">{props.error}</span>
      </div>
      <Button
        type="button"
        size="xs"
        variant="ghost"
        className="shrink-0 text-destructive hover:bg-destructive/10 hover:text-destructive"
        onClick={props.onDismiss}
      >
        {t("workspace:hubSettingsDismissError")}
      </Button>
    </div>
  );
}

function GroupSettingsOnboardingFooter(props: {
  readonly createError: string | null;
  readonly creating: boolean;
  readonly disabled: boolean;
  readonly onCancel: () => void;
  readonly onCreate: () => void;
}) {
  const { t } = useTranslation();
  return (
    <DialogFooter className="border-t border-[color:var(--color-border-light)] px-5 py-3">
      {props.createError ? (
        <p
          className="me-auto flex items-center gap-1.5 self-center text-ui text-destructive"
          role="alert"
        >
          <CircleAlertIcon className="size-4 shrink-0" aria-hidden />
          <span>{props.createError}</span>
        </p>
      ) : null}
      <Button type="button" variant="ghost" disabled={props.creating} onClick={props.onCancel}>
        {t("common:form_cancel")}
      </Button>
      <Button type="button" disabled={props.disabled} onClick={props.onCreate}>
        {t("workspace:createHub")}
      </Button>
    </DialogFooter>
  );
}

function GroupSettingsBody(props: {
  readonly onboarding: boolean;
  readonly section: GroupSettingsSection;
  readonly projectId: ProjectId;
  readonly projectName: string;
  readonly workspacePath: string;
  readonly defaultModelSelection: ModelSelection | null;
  readonly agent: ReturnType<typeof useProjectAgent>;
  readonly values: GroupSettingsDraft | null;
  readonly control: (
    field: HubTextField,
  ) => ReturnType<typeof useHubSettingsEditor>["textField"] extends (field: HubTextField) => infer R
    ? R
    : never;
  readonly instructionsLoading: boolean;
  readonly instructionsError: string | null;
  readonly onChange: (patch: Partial<GroupSettingsDraft>) => void;
  readonly onSettingSaved: (() => void) | undefined;
  readonly onDeleted: () => void;
}) {
  const { t } = useTranslation();
  if (props.values === null) {
    return (
      <div className="flex h-full items-center justify-center text-muted-foreground">
        {props.agent.error ? (
          <div
            role="alert"
            className="flex max-w-md items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/8 px-3.5 py-2.5 text-ui text-destructive"
          >
            <CircleAlertIcon className="size-4 shrink-0" aria-hidden />
            <span className="text-pretty">{props.agent.error}</span>
          </div>
        ) : (
          <Spinner aria-label={t("settings:loadingHubSettings")} className="size-4" />
        )}
      </div>
    );
  }
  return (
    <GroupSettingsSectionContent
      section={props.section}
      onboarding={props.onboarding}
      projectId={props.projectId}
      projectName={props.projectName}
      workspacePath={props.workspacePath}
      defaultModelSelection={props.defaultModelSelection}
      agent={props.agent}
      values={props.values}
      textField={props.control}
      instructionsLoading={props.instructionsLoading}
      instructionsError={props.instructionsError}
      onChange={props.onChange}
      onSettingSaved={props.onSettingSaved}
      onDeleted={props.onDeleted}
    />
  );
}

function unsavedTextSections(text: Readonly<Partial<Record<HubTextField, unknown>>>) {
  return new Set(
    (Object.keys(text) as HubTextField[]).map((field) => HUB_TEXT_FIELD_SECTIONS[field]),
  );
}

function hasAnyTextError(text: Readonly<Partial<Record<HubTextField, { error: string | null }>>>) {
  return Object.values(text).some((draft) => draft?.error != null);
}

function resolveDialogMode(input: {
  readonly onboarding: boolean;
  readonly projectName: string;
  readonly onboardingTitle: string;
  readonly onboardingHub: ReturnType<typeof useHubOnboarding>;
  readonly editor: ReturnType<typeof useHubSettingsEditor>["editor"];
  readonly state: ReturnType<typeof useHubSettingsEditor>["state"];
  readonly textField: ReturnType<typeof useHubSettingsEditor>["textField"];
  readonly instructionsError: string | null;
  readonly flashSaved: () => void;
}) {
  if (input.onboarding) {
    return {
      title: input.onboardingTitle,
      sections: GROUP_ONBOARDING_SECTIONS,
      values: input.onboardingHub.draft,
      control: input.onboardingHub.textField,
      changeSettings: input.onboardingHub.change,
      unsavedSections: input.onboardingHub.unsavedSections,
      instructionsLoading: false,
      instructionsError: null,
      error: null,
      onSettingSaved: undefined,
    };
  }
  return {
    title: input.projectName,
    sections: GROUP_SETTINGS_SECTIONS,
    values: displayedHubSettings(input.state),
    control: input.textField,
    changeSettings: (patch: Partial<GroupSettingsDraft>) => void input.editor.change(patch),
    unsavedSections: unsavedTextSections(input.state.text),
    instructionsLoading: input.state.instructions === null,
    instructionsError: input.instructionsError,
    error: input.state.error,
    onSettingSaved: input.flashSaved,
  };
}

export function GroupSettingsDialog(props: {
  readonly open: boolean;
  readonly mode: "onboarding" | "edit";
  readonly projectId: ProjectId;
  readonly projectName: string;
  readonly workspacePath: string;
  readonly defaultModelSelection: ModelSelection | null;
  readonly initialSection?: GroupSettingsSection | undefined;
  readonly importedInstructions?: string | undefined;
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
  const {
    recentlySaved,
    flash: flashSaved,
    reset: resetSaved,
  } = useSavedFlash({
    open: props.open,
    onboarding,
    savesInFlight: state.savesInFlight,
    error: state.error,
    hasTextError: hasAnyTextError(state.text),
  });
  const openRef = useRef(false);
  const contentScrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (props.open && !openRef.current) {
      openRef.current = true;
      setSection(props.initialSection ?? "general");
      resetSaved();
      editor.clearError();
      return;
    }
    if (!props.open) openRef.current = false;
  }, [editor, props.initialSection, props.open, resetSaved]);

  useEffect(() => {
    if (contentScrollRef.current) contentScrollRef.current.scrollTop = 0;
  }, [section]);

  const resolved = resolveDialogMode({
    onboarding,
    projectName: props.projectName,
    onboardingTitle: t("settings:setUpYourHub"),
    onboardingHub,
    editor,
    state,
    textField,
    instructionsError,
    flashSaved,
  });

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

  const handleOpenChange = (open: boolean) => {
    if (open) {
      props.onOpenChange(true);
      return;
    }
    if (onboardingHub.creating) return;
    if (onboarding) props.onOpenChange(false);
    else void closeEditor();
  };

  return (
    <Dialog open={props.open} onOpenChange={handleOpenChange}>
      <DialogPopup className="h-[min(80vh,720px)] max-w-4xl max-sm:h-[min(92dvh,720px)]">
        <GroupSettingsDialogHeader
          onboarding={onboarding}
          title={resolved.title}
          paused={!onboarding && config?.pausedAt != null}
          coordinatorIcon={resolved.values?.coordinatorIcon ?? config?.coordinatorIcon}
          coordinatorColor={resolved.values?.coordinatorColor ?? config?.coordinatorColor}
          saving={state.savesInFlight > 0}
          recentlySaved={recentlySaved}
          hasError={resolved.error !== null}
        />
        <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
          <GroupSettingsNav
            sections={resolved.sections}
            active={section}
            unsaved={resolved.unsavedSections}
            onSelect={setSection}
          />
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            {resolved.error ? (
              <GroupSettingsErrorBanner error={resolved.error} onDismiss={editor.clearError} />
            ) : null}
            <div
              ref={contentScrollRef}
              className="min-h-0 min-w-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5"
            >
              <GroupSettingsBody
                onboarding={onboarding}
                section={section}
                projectId={props.projectId}
                projectName={props.projectName}
                workspacePath={props.workspacePath}
                defaultModelSelection={props.defaultModelSelection}
                agent={agent}
                values={resolved.values}
                control={resolved.control}
                instructionsLoading={resolved.instructionsLoading}
                instructionsError={resolved.instructionsError}
                onChange={resolved.changeSettings}
                onSettingSaved={resolved.onSettingSaved}
                onDeleted={() => props.onOpenChange(false)}
              />
            </div>
          </div>
        </div>
        {onboarding ? (
          <GroupSettingsOnboardingFooter
            createError={onboardingHub.createError}
            creating={onboardingHub.creating}
            disabled={onboardingHub.creating || onboardingHub.draft === null}
            onCancel={() => props.onOpenChange(false)}
            onCreate={() => void onboardingHub.create()}
          />
        ) : null}
      </DialogPopup>
    </Dialog>
  );
}
