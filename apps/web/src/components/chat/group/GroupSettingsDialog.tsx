import type { ModelSelection, ProjectAgentOverview, ProjectId, ThreadId } from "@synara/contracts";
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

import { appHistory } from "~/appNavigation";
import { useProjectAgent } from "~/components/chat/project/useProjectAgent";
import { HubIconButton } from "~/components/hub/HubIconButton";
import { HUB_PRIMARY_BUTTON_CLASS, HUB_SECONDARY_BUTTON_CLASS } from "~/components/hub/hubStyles";
import "~/components/hub/settings.css";
import { Dialog, DialogDescription, DialogPopup, DialogTitle } from "~/components/ui/dialog";
import { Spinner } from "~/components/ui/spinner";
import { useTranslation } from "~/i18n";
import { CheckIcon, CircleAlertIcon, XIcon } from "~/lib/icons";
import { cn } from "~/lib/utils";
import { GroupSettingsNav } from "./GroupSettingsNav";
import { GroupSettingsSectionContent } from "./GroupSettingsSectionContent";
import {
  GROUP_ONBOARDING_SECTIONS,
  GROUP_SETTINGS_SECTIONS,
  GROUP_SETTINGS_SECTION_LABEL_KEYS,
  HUB_TEXT_FIELD_SECTIONS,
  type GroupSettingsDraft,
  type GroupSettingsSection,
} from "./groupSettingsDialog.logic";
import { displayedHubSettings, type HubTextField } from "./hubSettingsEditor";
import { useHubOnboarding } from "./useHubOnboarding";
import { useHubSettingsEditor } from "./useHubSettingsEditor";

const SAVED_INDICATOR_MS = 2400;
const DIALOG_MOTION_CLASS_NAME =
  "duration-[120ms] ease-[cubic-bezier(0.165,0.84,0.44,1)] motion-reduce:transition-none";
const HEADER_LINE_CLASS_NAME = "border-black/12 dark:border-white/12";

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
  readonly saving: boolean;
  readonly recentlySaved: boolean;
  readonly hasError: boolean;
}) {
  const { t } = useTranslation();
  if (props.saving) {
    return (
      <span className="inline-flex items-center gap-1.5">
        <Spinner className="size-3" aria-hidden />
        {t("common:saving")}
      </span>
    );
  }
  if (props.recentlySaved && !props.hasError) {
    return (
      <span className="inline-flex items-center gap-1.5">
        <CheckIcon className="size-3.5" aria-hidden />
        {t("workspace:saved")}
      </span>
    );
  }
  return null;
}

function GroupSettingsDialogHeader({
  titleRef,
  ...props
}: {
  readonly onboarding: boolean;
  readonly titleRef: RefObject<HTMLHeadingElement | null>;
  readonly paused: boolean;
  readonly saving: boolean;
  readonly recentlySaved: boolean;
  readonly hasError: boolean;
  readonly onClose: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div
      className={cn(
        "flex h-11 shrink-0 items-center gap-2.5 border-b ps-4 pe-2",
        HEADER_LINE_CLASS_NAME,
      )}
    >
      <DialogTitle
        ref={titleRef}
        tabIndex={-1}
        className="min-w-0 truncate font-sans text-hub-md font-hub-heading text-hub-ink outline-none"
      >
        {props.onboarding ? t("settings:setUpYourHub") : t("workspace:hubSettings")}
      </DialogTitle>
      {props.paused ? (
        <span className="shrink-0 text-hub-sm font-hub-label text-status-waiting">
          {t("workspace:hubPaused")}
        </span>
      ) : null}
      {props.onboarding ? null : (
        <span aria-live="polite" className="text-hub-sm text-hub-ink-2">
          <GroupSettingsSaveStatus
            saving={props.saving}
            recentlySaved={props.recentlySaved}
            hasError={props.hasError}
          />
        </span>
      )}
      <HubIconButton label={t("common:app_close")} className="ms-auto" onClick={props.onClose}>
        <XIcon />
      </HubIconButton>
    </div>
  );
}

function GroupSettingsSectionTitle(props: {
  readonly section: GroupSettingsSection;
  readonly onboarding: boolean;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex shrink-0 flex-col gap-1 px-4 pt-4">
      <h2 className="text-hub-md font-hub-heading text-hub-ink">
        {t(GROUP_SETTINGS_SECTION_LABEL_KEYS[props.section])}
      </h2>
      {props.section === "general" ? (
        <DialogDescription className="text-hub text-hub-ink-2">
          {props.onboarding
            ? t("settings:chooseHowTheCoordinatorWorksWithThisHub")
            : t("workspace:hubSettingsSaveAsYouGo")}
        </DialogDescription>
      ) : null}
    </div>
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
      className="mx-4 mt-3 flex shrink-0 items-center justify-between gap-3 rounded-[8px] bg-hub-danger-fill px-3 py-2 text-hub text-hub-danger"
    >
      <div className="flex min-w-0 items-center gap-2">
        <CircleAlertIcon className="size-4 shrink-0" aria-hidden />
        <span className="min-w-0 text-pretty">{props.error}</span>
      </div>
      <button
        type="button"
        className="hub-focus shrink-0 cursor-pointer rounded-[8px] px-2 text-hub font-hub-label outline-none hover:underline"
        onClick={props.onDismiss}
      >
        {t("workspace:hubSettingsDismissError")}
      </button>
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
    <div
      className={cn(
        "flex shrink-0 items-center justify-end gap-2 border-t px-4 py-3",
        HEADER_LINE_CLASS_NAME,
      )}
    >
      {props.createError ? (
        <p className="me-auto flex items-center gap-1.5 text-hub text-hub-danger" role="alert">
          <CircleAlertIcon className="size-4 shrink-0" aria-hidden />
          <span>{props.createError}</span>
        </p>
      ) : null}
      <button
        type="button"
        className={HUB_SECONDARY_BUTTON_CLASS}
        disabled={props.creating}
        onClick={props.onCancel}
      >
        {t("common:form_cancel")}
      </button>
      <button
        type="button"
        className={HUB_PRIMARY_BUTTON_CLASS}
        disabled={props.disabled}
        onClick={props.onCreate}
      >
        {t("workspace:createHub")}
      </button>
    </div>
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
  readonly onOpenThread: (threadId: ThreadId) => void;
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
      onOpenThread={props.onOpenThread}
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
  readonly onboardingHub: ReturnType<typeof useHubOnboarding>;
  readonly editor: ReturnType<typeof useHubSettingsEditor>["editor"];
  readonly state: ReturnType<typeof useHubSettingsEditor>["state"];
  readonly textField: ReturnType<typeof useHubSettingsEditor>["textField"];
  readonly instructionsError: string | null;
  readonly flashSaved: () => void;
}) {
  if (input.onboarding) {
    return {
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
  const titleRef = useRef<HTMLHeadingElement>(null);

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
        return false;
      }
      if (editor.getState().error !== null) return false;
    }
    props.onOpenChange(false);
    return true;
  };

  const openThread = async (threadId: ThreadId) => {
    const coordinatorId = config?.coordinatorThreadId ?? threadId;
    const path =
      threadId === coordinatorId ? `/${threadId}` : `/${coordinatorId}?hubWorker=${threadId}`;
    if (await closeEditor()) appHistory.push(path);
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
      <DialogPopup
        className={cn(
          "hub-dialog hub-settings h-[min(800px,calc(100dvh-2rem))] max-w-[960px] overflow-hidden",
          DIALOG_MOTION_CLASS_NAME,
        )}
        backdropClassName={cn("bg-[var(--hub-scrim)]", DIALOG_MOTION_CLASS_NAME)}
        bottomStickOnMobile={false}
        showCloseButton={false}
        initialFocus={titleRef}
      >
        <GroupSettingsDialogHeader
          onboarding={onboarding}
          titleRef={titleRef}
          paused={!onboarding && config?.pausedAt != null}
          saving={state.savesInFlight > 0}
          recentlySaved={recentlySaved}
          hasError={resolved.error !== null}
          onClose={() => handleOpenChange(false)}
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
            <GroupSettingsSectionTitle section={section} onboarding={onboarding} />
            <div
              ref={contentScrollRef}
              className={cn(
                "min-h-0 min-w-0 flex-1",
                section === "memory" ? "flex flex-col overflow-hidden" : "overflow-y-auto p-4",
              )}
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
                onOpenThread={(threadId) => void openThread(threadId)}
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
