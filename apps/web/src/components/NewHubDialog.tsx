import type { ModelSelection } from "@synara/contracts";
import { useId, useRef, useState } from "react";

import { useTranslation } from "~/i18n";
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
import { FileIcon, FolderAddIcon, FolderIcon, PlusIcon, XIcon } from "~/lib/icons";
import { useStore } from "~/store";
import { ComposerPickerMenuPopup } from "./chat/ComposerPickerMenuPopup";
import { GroupLinkProjectDialog } from "./chat/group/GroupLinkProjectDialog";
import { GROUP_NAME_MAX_CHARS } from "./chat/group/groupSettingsDialog.logic";
import { Button } from "./ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "./ui/dialog";
import { IconButton } from "./ui/icon-button";
import { Input } from "./ui/input";
import { Menu, MenuItem, MenuTrigger } from "./ui/menu";
import { Textarea } from "./ui/textarea";

const GOAL_MAX_CHARS = 8_000;
const INSTRUCTIONS_MAX_CHARS = 16_000;
const FIELD_LABEL_CLASS_NAME = "text-ui-sm font-medium text-foreground";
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
      <DialogPopup className="max-w-lg">
        <NewHubForm
          key={props.sourceChat?.id ?? "blank"}
          {...props}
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
  creation,
  hub,
  onHubChange,
  onOpenHub,
  busy,
  onBusyChange,
  onOpenChange,
}: NewHubDialogProps & {
  readonly creation: HubCreation;
  readonly hub: CreatedHub | null;
  readonly onHubChange: (hub: CreatedHub) => void;
  readonly onOpenHub: (hub: CreatedHub) => void;
  readonly busy: boolean;
  readonly onBusyChange: (busy: boolean) => void;
}) {
  const { t } = useTranslation();
  const formId = useId();
  const projects = useStore((state) => state.projects);
  const [name, setName] = useState(sourceChat?.title.slice(0, GROUP_NAME_MAX_CHARS) ?? "");
  const [goal, setGoal] = useState("");
  const [instructions, setInstructions] = useState("");
  const [context, setContext] = useState<readonly HubContextItem[]>(() =>
    sourceChat?.repository
      ? [hubRepositoryItem(sourceChat.repository.id, sourceChat.repository.name)]
      : [],
  );
  const [failures, setFailures] = useState(NO_FAILURES);
  const [error, setError] = useState<string | null>(null);
  const title = name.trim();

  const openHub = (createdHub: CreatedHub) => {
    if (creation.isOnCurrentHost) onOpenHub(createdHub);
    else setError(t("workspace:hubHostChanged"));
  };
  const submit = async () => {
    if (busy || !title || !modelSelection) return;
    onBusyChange(true);
    setError(null);
    const attempt = await creation.run({ title, goal, instructions, modelSelection, context }).then(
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

  const addFiles = (files: Iterable<File>) => {
    const added = addHubFiles(context, files);
    setContext(added.context);
    setError(added.message);
  };

  const removeItem = (id: string) => {
    setContext((items) => items.filter((item) => item.id !== id));
    setFailures((current) => new Map([...current].filter(([failedId]) => failedId !== id)));
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t("workspace:newHub")}</DialogTitle>
        <DialogDescription>
          {sourceChat
            ? t("workspace:newHubFromChatDescription", { chat: sourceChat.title })
            : t("workspace:newHubDescription")}
        </DialogDescription>
      </DialogHeader>
      <DialogPanel>
        <form
          id={formId}
          className="grid gap-4 pt-2"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <label className="grid gap-1.5">
            <span className={FIELD_LABEL_CLASS_NAME}>{t("common:name")}</span>
            <Input
              autoFocus
              size="lg"
              value={name}
              maxLength={GROUP_NAME_MAX_CHARS}
              placeholder={t("workspace:hubName")}
              disabled={busy || hub !== null}
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <label className="grid gap-1.5">
            <span className={FIELD_LABEL_CLASS_NAME}>
              {t("workspace:hubWorkOnQuestion")}{" "}
              <span className="font-normal text-muted-foreground">
                {t("workspace:hubFieldOptional")}
              </span>
            </span>
            <Textarea
              rows={2}
              value={goal}
              maxLength={GOAL_MAX_CHARS}
              placeholder={t("workspace:hubWorkOnExample")}
              disabled={busy || hub !== null}
              onChange={(event) => setGoal(event.target.value)}
            />
          </label>
          <NewHubContextField
            items={context}
            failures={failures}
            projects={projects}
            disabled={busy}
            onAddRepository={(repository) =>
              setContext((items) => mergeHubContext(items, [repository]))
            }
            onAddFiles={addFiles}
            onRemove={removeItem}
            removable={(item) => hub === null || failures.has(item.id)}
          />
          <div className="grid gap-2 border-t border-border/60 pt-3">
            <label className="grid gap-1.5">
              <span className="text-ui-sm text-muted-foreground">
                {t("workspace:optionalHubInstructions")}
              </span>
              <Textarea
                rows={1}
                className="min-h-14!"
                value={instructions}
                maxLength={INSTRUCTIONS_MAX_CHARS}
                placeholder={t("workspace:instructionsEveryThreadInThisHubFollows")}
                disabled={busy || hub !== null}
                onChange={(event) => setInstructions(event.target.value)}
              />
            </label>
            <p className="text-ui-sm text-muted-foreground">
              {t("workspace:coordinatorModel")} ·{" "}
              {modelSelection?.model ?? t("workspace:missingHubModel")}
            </p>
          </div>
          <p role="alert" className="text-ui-sm text-destructive empty:hidden">
            {error ??
              (failures.size > 0
                ? t("workspace:hubContextNotAdded", { count: failures.size })
                : null)}
          </p>
        </form>
      </DialogPanel>
      <DialogFooter>
        {hub ? (
          <Button size="sm" variant="outline" disabled={busy} onClick={() => openHub(hub)}>
            {t("workspace:openHub")}
          </Button>
        ) : (
          <Button size="sm" variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>
            {t("common:form_cancel")}
          </Button>
        )}
        <Button size="sm" type="submit" form={formId} disabled={busy || !title || !modelSelection}>
          {submitLabel(t, busy, hub !== null)}
        </Button>
      </DialogFooter>
    </>
  );
}

function submitLabel(t: ReturnType<typeof useTranslation>["t"], busy: boolean, hubExists: boolean) {
  if (busy) return hubExists ? t("workspace:hubAddingContext") : t("workspace:hubCreating");
  return hubExists ? t("workspace:hubRetry") : t("workspace:createHub");
}

function NewHubContextField({
  items,
  failures,
  projects,
  disabled,
  removable,
  onAddRepository,
  onAddFiles,
  onRemove,
}: {
  readonly items: readonly HubContextItem[];
  readonly failures: ReadonlyMap<string, string>;
  readonly projects: React.ComponentProps<typeof GroupLinkProjectDialog>["projects"];
  readonly disabled: boolean;
  readonly removable: (item: HubContextItem) => boolean;
  readonly onAddRepository: (repository: HubContextItem) => void;
  readonly onAddFiles: (files: Iterable<File>) => void;
  readonly onRemove: (id: string) => void;
}) {
  const { t } = useTranslation();
  const labelId = useId();
  const [pickingRepository, setPickingRepository] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const addSelectedFiles = (event: React.ChangeEvent<HTMLInputElement>) => {
    onAddFiles(event.target.files ?? []);
    event.target.value = "";
  };

  return (
    <div role="group" aria-labelledby={labelId} className="grid gap-1.5">
      <div className="flex items-center justify-between">
        <span id={labelId} className={FIELD_LABEL_CLASS_NAME}>
          {t("workspace:hubContext")}{" "}
          <span className="font-normal text-muted-foreground">
            {t("workspace:hubFieldOptional")}
          </span>
        </span>
        <Menu>
          <IconButton
            render={<MenuTrigger />}
            type="button"
            size="icon-xs"
            variant="ghost"
            label={t("workspace:hubAddContext")}
            tooltip={t("workspace:hubAddContext")}
            disabled={disabled}
          >
            <PlusIcon />
          </IconButton>
          <ComposerPickerMenuPopup align="end" side="bottom" className="w-44">
            <MenuItem onClick={() => setPickingRepository(true)}>
              <FolderIcon aria-hidden />
              <span>{t("workspace:addRepository")}</span>
            </MenuItem>
            <MenuItem onClick={() => fileInputRef.current?.click()}>
              <FileIcon aria-hidden />
              <span>{t("workspace:addFiles")}</span>
            </MenuItem>
            <MenuItem onClick={() => folderInputRef.current?.click()}>
              <FolderAddIcon aria-hidden />
              <span>{t("workspace:addFolder")}</span>
            </MenuItem>
          </ComposerPickerMenuPopup>
        </Menu>
      </div>
      {items.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border px-3 py-3 text-ui-sm text-muted-foreground">
          {t("workspace:hubContextHint")}
        </p>
      ) : (
        <ul className="max-h-40 divide-y divide-border/60 overflow-y-auto rounded-lg border border-border">
          {items.map((item) => (
            <ContextRow
              key={item.id}
              item={item}
              failure={failures.get(item.id)}
              onRemove={!disabled && removable(item) ? () => onRemove(item.id) : null}
            />
          ))}
        </ul>
      )}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        hidden
        aria-label={t("workspace:addFiles")}
        onChange={addSelectedFiles}
      />
      <input
        ref={folderInputRef}
        type="file"
        multiple
        hidden
        aria-label={t("workspace:addFolder")}
        onChange={addSelectedFiles}
        {...{ webkitdirectory: "" }}
      />
      <GroupLinkProjectDialog
        open={pickingRepository}
        projects={projects}
        linkedProjectIds={items.flatMap((item) =>
          item.kind === "repository" ? [item.projectId] : [],
        )}
        onOpenChange={setPickingRepository}
        onPick={(projectId) => {
          setPickingRepository(false);
          const project = projects.find((candidate) => candidate.id === projectId);
          if (project) onAddRepository(hubRepositoryItem(projectId, project.name));
        }}
      />
    </div>
  );
}

function ContextRow({
  item,
  failure,
  onRemove,
}: {
  readonly item: HubContextItem;
  readonly failure: string | undefined;
  readonly onRemove: (() => void) | null;
}) {
  const { t } = useTranslation();
  const Icon = item.kind === "repository" ? FolderIcon : FileIcon;
  return (
    <li className="flex min-h-9 items-center gap-2 px-3 py-1.5 text-ui">
      <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block truncate" title={item.label}>
          {item.label}
        </span>
        {failure ? (
          <span className="block text-ui-sm text-destructive [overflow-wrap:anywhere]">
            {failure}
          </span>
        ) : null}
      </span>
      {onRemove ? (
        <IconButton
          type="button"
          size="icon-xs"
          variant="ghost"
          label={t("workspace:remove", { value0: item.label })}
          onClick={onRemove}
        >
          <XIcon />
        </IconButton>
      ) : null}
    </li>
  );
}
