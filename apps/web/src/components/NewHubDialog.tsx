import type { ModelSelection } from "@synara/contracts";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type ComponentProps,
  type DragEvent,
  type ReactNode,
  type RefObject,
} from "react";

import { t, useTranslation } from "~/i18n";
import type { MovableChat } from "~/lib/chatHubMove";
import { errorText } from "~/lib/hubActions";
import {
  addHubFiles,
  HubCreation,
  hubRepositoryItem,
  mergeHubContext,
  type CreatedHub,
  type HubContextItem,
} from "~/lib/hubCreation";
import { resolveCoordinatorAppearance } from "./chat/group/coordinatorAppearance";
import { GROUP_NAME_MAX_CHARS } from "./chat/group/groupSettingsDialog.logic";
import "./hub/list.css";
import { HubIconPicker, type HubIconSelection } from "./hub/HubIconPicker";
import { HubIconTile } from "./hub/HubIconTile";
import { HUB_PRIMARY_BUTTON_CLASS, HUB_SECONDARY_BUTTON_CLASS } from "./hub/hubStyles";
import { readDroppedFiles } from "./NewHubDialog.logic";
import { HubDialogHeader, NewHubDialogContext, OptionalHint } from "./NewHubDialogContext";
import { Dialog, DialogDescription, DialogPopup } from "./ui/dialog";
import { toastManager } from "./ui/toast";

const GOAL_MAX_CHARS = 8_000;
const INSTRUCTIONS_MAX_CHARS = 16_000;
const GOAL_EXAMPLES = [
  "workspace:hubGoalExampleLaunch",
  "workspace:hubGoalExampleNumbers",
  "workspace:hubGoalExampleResearch",
] as const;
const FIELD_LABEL_CLASS_NAME = "text-hub leading-none font-hub-label text-hub-ink";
const NO_FAILURES: ReadonlyMap<string, string> = new Map();

export interface NewHubDialogProps {
  readonly open: boolean;
  readonly modelSelection: ModelSelection | undefined;
  readonly sourceChat?: MovableChat | null | undefined;
  readonly onOpenChange: (open: boolean) => void;
  readonly onCreated: (hub: CreatedHub) => void;
}

export function NewHubDialog(props: NewHubDialogProps) {
  const [busy, setBusy] = useState(false);
  const [creation, setCreation] = useState(() => new HubCreation());
  const [hub, setHub] = useState<CreatedHub | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const openHub = (createdHub: CreatedHub) => {
    props.onOpenChange(false);
    props.onCreated(createdHub);
  };
  return (
    <Dialog
      open={props.open}
      onOpenChange={(open) => {
        if (busy) return;
        if (!open && hub && props.sourceChat && creation.isOnCurrentHost) openHub(hub);
        else props.onOpenChange(open);
      }}
      onOpenChangeComplete={(open) => {
        if (open) return;
        setHub(null);
        setCreation(new HubCreation());
      }}
    >
      <DialogPopup
        className="hub-dialog hub-new-dialog max-w-[520px]"
        backdropClassName="hub-new-dialog-scrim"
        showCloseButton={false}
        bottomStickOnMobile={false}
        initialFocus={nameRef}
      >
        <NewHubForm
          key={props.sourceChat?.id ?? "blank"}
          {...props}
          nameRef={nameRef}
          creation={creation}
          hub={hub}
          onHubChange={setHub}
          onOpenHub={openHub}
          busy={busy}
          onBusyChange={setBusy}
        />
      </DialogPopup>
    </Dialog>
  );
}

function NewHubForm({
  modelSelection,
  sourceChat,
  nameRef,
  creation,
  hub,
  onHubChange,
  onOpenHub,
  busy,
  onBusyChange,
  onOpenChange,
}: NewHubDialogProps & {
  readonly nameRef: RefObject<HTMLInputElement | null>;
  readonly creation: HubCreation;
  readonly hub: CreatedHub | null;
  readonly onHubChange: (hub: CreatedHub) => void;
  readonly onOpenHub: (hub: CreatedHub) => void;
  readonly busy: boolean;
  readonly onBusyChange: (busy: boolean) => void;
}) {
  const { t } = useTranslation();
  const formId = useId();
  const nameId = useId();
  const alertId = useId();
  const [name, setName] = useState(sourceChat?.title.slice(0, GROUP_NAME_MAX_CHARS) ?? "");
  const [goal, setGoal] = useState("");
  const [goalExample] = useState(
    () => GOAL_EXAMPLES[Math.floor(Math.random() * GOAL_EXAMPLES.length)]!,
  );
  const [instructions, setInstructions] = useState("");
  const [instructionsShown, setInstructionsShown] = useState(false);
  const [icon, setIcon] = useState<HubIconSelection | null>(null);
  const [context, setContext] = useState<readonly HubContextItem[]>(() =>
    sourceChat?.repository
      ? [hubRepositoryItem(sourceChat.repository.id, sourceChat.repository.name)]
      : [],
  );
  const [failures, setFailures] = useState(NO_FAILURES);
  const [error, setError] = useState<string | null>(null);
  const [nameMissing, setNameMissing] = useState(false);
  const title = name.trim();
  const appearance = resolveCoordinatorAppearance({
    coordinatorIcon: icon?.iconKey,
    coordinatorColor: icon?.colorKey,
  });

  const openHub = (createdHub: CreatedHub) => {
    if (creation.isOnCurrentHost) onOpenHub(createdHub);
    else setError(t("workspace:hubHostChanged"));
  };
  const submit = async () => {
    if (busy || !modelSelection) return;
    if (!title) {
      setNameMissing(true);
      nameRef.current?.focus();
      return;
    }
    onBusyChange(true);
    setError(null);
    const draft = {
      title,
      goal,
      instructions,
      modelSelection,
      coordinatorIcon: icon?.iconKey ?? "",
      coordinatorColor: icon?.colorKey ?? "",
      context,
    };
    const attempt = await creation.run(draft).then(
      (result) => ({ result, cause: null }),
      (cause: unknown) => ({ result: null, cause }),
    );
    onBusyChange(false);
    if (!attempt.result) {
      const heading = creation.containerExists
        ? t("workspace:hubSetupUnfinished")
        : t("workspace:unableToCreateHub");
      setError(`${heading} ${errorText(attempt.cause)}`);
      return;
    }
    onHubChange(attempt.result.hub);
    setFailures(attempt.result.failures);
    if (attempt.result.failures.size === 0) openHub(attempt.result.hub);
  };

  const latestContext = useRef(context);
  useEffect(() => {
    latestContext.current = context;
  }, [context]);
  const addFiles = (files: Iterable<File>) => {
    const added = addHubFiles(latestContext.current, files);
    setContext(added.context);
    setError(added.message);
  };

  const removeItem = (id: string) => {
    setContext((items) => items.filter((item) => item.id !== id));
    setFailures((current) => new Map([...current].filter(([failedId]) => failedId !== id)));
  };

  const locked = busy || hub !== null;
  const alert =
    error ??
    (failures.size > 0 ? t("workspace:hubContextNotAdded", { count: failures.size }) : null);

  return (
    <NewHubDropArea disabled={busy} onFiles={addFiles}>
      {(draggingFiles) => (
        <>
          <HubDialogHeader title={t("workspace:newHub")} />
          <form
            id={formId}
            noValidate
            className="flex min-h-0 flex-col gap-7 overflow-y-auto px-6 py-2"
            onKeyDown={(event) => {
              const inPopup = !event.currentTarget.contains(event.target as Node);
              if ((event.metaKey || event.ctrlKey) && event.key === "Enter" && !inPopup) {
                event.preventDefault();
                void submit();
              }
            }}
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
          >
            <DialogDescription
              className={sourceChat ? "text-hub leading-[calc(20/14)] text-hub-ink-2" : "sr-only"}
            >
              {sourceChat
                ? t("workspace:newHubFromChatDescription", { chat: sourceChat.title })
                : t("workspace:newHubDescription")}
            </DialogDescription>
            <div className="flex flex-col gap-3">
              <label htmlFor={nameId} className={FIELD_LABEL_CLASS_NAME}>
                {t("common:name")}
              </label>
              <div className="hub-field flex h-10 items-center gap-3 rounded-[10px] bg-hub-field ps-1.5 pe-4">
                <HubIconPicker
                  iconKey={appearance.iconKey}
                  colorKey={appearance.colorKey}
                  onChange={setIcon}
                >
                  <button
                    type="button"
                    disabled={locked}
                    aria-label={t("workspace:hubCustomizeIcon")}
                    className="hub-focus shrink-0 cursor-pointer rounded-[4px] transition-opacity duration-150 hover:opacity-80 disabled:cursor-default"
                  >
                    <HubIconTile
                      appearance={appearance}
                      size="md"
                      className="rounded-[4px] [&>*]:size-4"
                    />
                  </button>
                </HubIconPicker>
                <input
                  ref={nameRef}
                  id={nameId}
                  value={name}
                  maxLength={GROUP_NAME_MAX_CHARS}
                  placeholder={t("workspace:hubNamePlaceholder")}
                  aria-invalid={nameMissing ? true : undefined}
                  aria-describedby={nameMissing ? alertId : undefined}
                  disabled={locked}
                  className="h-full min-w-0 flex-1 bg-transparent text-hub-md text-hub-ink outline-none placeholder:text-hub-ink-3"
                  onChange={(event) => {
                    setName(event.target.value);
                    setNameMissing(false);
                  }}
                />
              </div>
            </div>
            <NewHubTextField
              label={t("workspace:hubWorkOnQuestion")}
              value={goal}
              maxLength={GOAL_MAX_CHARS}
              placeholder={t(goalExample)}
              disabled={locked}
              onChange={setGoal}
            />
            {instructionsShown ? (
              <NewHubTextField
                autoFocus
                label={t("workspace:hubInstructionsLabel")}
                value={instructions}
                maxLength={INSTRUCTIONS_MAX_CHARS}
                placeholder={t("workspace:instructionsEveryThreadInThisHubFollows")}
                disabled={locked}
                onChange={setInstructions}
              />
            ) : null}
            <NewHubDialogContext
              sourceThreadId={sourceChat?.id ?? null}
              items={context}
              failures={failures}
              disabled={busy}
              dragging={draggingFiles}
              removable={(item) => hub === null || failures.has(item.id)}
              onAdd={(items) => setContext((current) => mergeHubContext(current, items))}
              onAddFiles={addFiles}
              onAddInstructions={
                instructionsShown || locked ? null : () => setInstructionsShown(true)
              }
              onRemove={removeItem}
            />
            <p id={alertId} role="alert" className="text-hub-sm text-hub-danger empty:hidden">
              {nameMissing ? t("workspace:hubNameRequired") : alert}
            </p>
          </form>
          <div className="flex shrink-0 items-center gap-2 px-6 pt-5 pb-6">
            <p className="me-auto flex min-w-0 items-center gap-1.5 text-hub-xs text-hub-ink-2">
              {modelSelection ? null : (
                <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-status-waiting" />
              )}
              <span className={modelSelection ? "truncate" : "text-hub-ink"}>
                {modelSelection
                  ? `${t("workspace:coordinatorModel")} · ${modelSelection.model}`
                  : t("workspace:missingHubModel")}
              </span>
            </p>
            <button
              type="button"
              className={HUB_SECONDARY_BUTTON_CLASS}
              disabled={busy}
              onClick={() => (hub ? openHub(hub) : onOpenChange(false))}
            >
              {hub ? t("workspace:openHub") : t("common:form_cancel")}
            </button>
            <button
              type="submit"
              form={formId}
              className={HUB_PRIMARY_BUTTON_CLASS}
              disabled={busy || !modelSelection}
            >
              {submitLabel(t, busy, hub !== null)}
            </button>
          </div>
        </>
      )}
    </NewHubDropArea>
  );
}

function NewHubTextField({
  label,
  onChange,
  ...props
}: Omit<ComponentProps<"textarea">, "onChange"> & {
  readonly label: string;
  readonly onChange: (value: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <label className="flex flex-col gap-3">
      <span className={`${FIELD_LABEL_CLASS_NAME} flex items-center gap-1.5`}>
        {label}
        <OptionalHint>{t("workspace:hubFieldOptional")}</OptionalHint>
      </span>
      <textarea
        {...props}
        rows={3}
        className="hub-field min-h-20 w-full shrink-0 resize-y rounded-[8px] bg-hub-field px-3 py-2 text-hub text-hub-ink outline-none placeholder:text-hub-ink-3"
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}

const carriesFiles = (event: DragEvent) => event.dataTransfer.types.includes("Files");

function NewHubDropArea({
  disabled,
  onFiles,
  children,
}: {
  readonly disabled: boolean;
  readonly onFiles: (files: Iterable<File>) => void;
  readonly children: (dragging: boolean) => ReactNode;
}) {
  const [dragging, setDragging] = useState(false);
  return (
    <div
      className="flex min-h-0 flex-col"
      onDragOver={(event) => {
        if (!carriesFiles(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = disabled ? "none" : "copy";
        setDragging(!disabled);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={(event) => {
        if (!carriesFiles(event)) return;
        event.preventDefault();
        setDragging(false);
        if (disabled) return;
        void readDroppedFiles(event.dataTransfer).then(onFiles, (error: unknown) =>
          toastManager.add({
            type: "error",
            title: t("workspace:hubDropFailed"),
            description: errorText(error),
          }),
        );
      }}
    >
      {children(dragging)}
    </div>
  );
}

function submitLabel(t: ReturnType<typeof useTranslation>["t"], busy: boolean, hubExists: boolean) {
  if (busy) return hubExists ? t("workspace:hubAddingContext") : t("workspace:hubCreating");
  return hubExists ? t("workspace:hubRetry") : t("workspace:createHub");
}
