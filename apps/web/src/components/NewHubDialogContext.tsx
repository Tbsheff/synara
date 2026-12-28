import type { ThreadId } from "@synara/contracts";
import { useRef, useState, useId, type ChangeEvent, type ReactNode } from "react";

import { useTranslation } from "~/i18n";
import { hubRepositoryItem, type HubContextItem } from "~/lib/hubCreation";
import {
  ChatBubbleIcon,
  FileIcon,
  FolderIcon,
  GitForkIcon,
  PlusIcon,
  TextWrapIcon,
  XIcon,
} from "~/lib/icons";
import { useStore } from "~/store";
import { GroupLinkProjectPopover } from "./chat/group/GroupLinkProjectDialog";
import { HubMenuPopup } from "./hub/HubMenuPopup";
import { HubTooltip } from "./hub/HubTooltip";
import { HUBS_PAGE_ICON_BUTTON_CLASS } from "./HubsPage.logic";
import { NewHubDialogChats } from "./NewHubDialogChats";
import { DialogClose, DialogTitle } from "./ui/dialog";
import { Menu, MenuItem, MenuTrigger } from "./ui/menu";
import { cn } from "~/lib/utils";

const ITEM_ICONS = { repository: GitForkIcon, chat: ChatBubbleIcon, file: FileIcon } as const;

export function HubDialogHeader({ title }: { readonly title: string }) {
  const { t } = useTranslation();
  return (
    <div className="flex h-15 shrink-0 items-start gap-1 ps-6 pe-[18px] pt-[18px]">
      <DialogTitle className="min-w-0 flex-1 text-hub-lg leading-[calc(28/20)] font-hub-heading text-hub-ink [font-family:inherit]">
        {title}
      </DialogTitle>
      <DialogClose className={HUBS_PAGE_ICON_BUTTON_CLASS} aria-label={t("common:app_close")}>
        <XIcon />
      </DialogClose>
    </div>
  );
}

export function OptionalHint({ children }: { readonly children: ReactNode }) {
  return (
    <span className="text-hub-sm leading-[calc(17/13)] font-normal text-hub-ink-2">{children}</span>
  );
}

export function NewHubDialogContext({
  items,
  failures,
  disabled,
  dragging,
  removable,
  onAdd,
  onAddFiles,
  onAddInstructions,
  onRemove,
  sourceThreadId,
}: {
  readonly sourceThreadId: ThreadId | null;
  readonly items: readonly HubContextItem[];
  readonly failures: ReadonlyMap<string, string>;
  readonly disabled: boolean;
  readonly dragging: boolean;
  readonly removable: (item: HubContextItem) => boolean;
  readonly onAdd: (items: readonly HubContextItem[]) => void;
  readonly onAddFiles: (files: Iterable<File>) => void;
  readonly onAddInstructions: (() => void) | null;
  readonly onRemove: (id: string) => void;
}) {
  const { t } = useTranslation();
  const labelId = useId();
  const projects = useStore((state) => state.projects);
  const [menuOpen, setMenuOpen] = useState(false);
  const [picking, setPicking] = useState<"repository" | "chats" | null>(null);
  const addButtonRef = useRef<HTMLButtonElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const addSelectedFiles = (event: ChangeEvent<HTMLInputElement>) => {
    onAddFiles(event.target.files ?? []);
    event.target.value = "";
  };
  const closePicker = () => {
    setPicking(null);
    addButtonRef.current?.focus();
  };

  return (
    <div
      role="group"
      aria-labelledby={labelId}
      className="hub-context-card flex shrink-0 flex-col gap-3 rounded-[12px] p-3.5"
    >
      <div className="flex h-3.5 items-center justify-between">
        <span
          id={labelId}
          className="flex items-center gap-1.5 text-hub leading-none font-hub-label text-hub-ink"
        >
          {t("workspace:hubContext")}
          <OptionalHint>{t("workspace:hubFieldOptional")}</OptionalHint>
        </span>
        <div className="relative flex">
          <Menu open={menuOpen} onOpenChange={setMenuOpen}>
            <HubTooltip label={t("workspace:hubAddContext")} side="top">
              <MenuTrigger
                ref={addButtonRef}
                type="button"
                className={cn(
                  HUBS_PAGE_ICON_BUTTON_CLASS,
                  picking === "repository" && "bg-hub-ghost",
                )}
                aria-label={t("workspace:hubAddContext")}
                disabled={disabled}
              >
                <PlusIcon />
              </MenuTrigger>
            </HubTooltip>
            <HubMenuPopup align="end" side="bottom" className="hub-icon-menu">
              <MenuItem onClick={() => setPicking("repository")}>
                <GitForkIcon aria-hidden />
                <span>{t("workspace:addRepository")}</span>
              </MenuItem>
              <MenuItem onClick={() => setPicking("chats")}>
                <ChatBubbleIcon aria-hidden />
                <span>{t("workspace:hubAddChats")}</span>
              </MenuItem>
              <MenuItem onClick={() => fileInputRef.current?.click()}>
                <FileIcon aria-hidden />
                <span>{t("workspace:hubUploadFiles")}</span>
              </MenuItem>
              <MenuItem onClick={() => folderInputRef.current?.click()}>
                <FolderIcon aria-hidden />
                <span>{t("workspace:hubUploadFolder")}</span>
              </MenuItem>
              {onAddInstructions ? (
                <MenuItem onClick={onAddInstructions}>
                  <TextWrapIcon aria-hidden />
                  <span>{t("workspace:hubAddInstructions")}</span>
                </MenuItem>
              ) : null}
            </HubMenuPopup>
          </Menu>
          <GroupLinkProjectPopover
            open={picking === "repository"}
            projects={projects}
            linkedProjectIds={items.flatMap((item) =>
              item.kind === "repository" ? [item.projectId] : [],
            )}
            trigger={null}
            triggerClassName="invisible absolute inset-0"
            triggerLabel={t("workspace:addRepository")}
            onOpenChange={(open) => {
              if (!open) closePicker();
            }}
            onPick={(projectId) => {
              const project = projects.find((candidate) => candidate.id === projectId);
              if (project) onAdd([hubRepositoryItem(projectId, project.name)]);
              closePicker();
            }}
            onUnpick={(projectId) => {
              const item = items.find(
                (entry) => entry.kind === "repository" && entry.projectId === projectId,
              );
              if (item && removable(item)) onRemove(item.id);
            }}
          />
        </div>
      </div>
      {items.length === 0 ? (
        <button
          type="button"
          disabled={disabled}
          data-dragging={dragging ? "" : undefined}
          onClick={() => setMenuOpen(true)}
          className="hub-focus flex min-h-[41px] w-full cursor-pointer items-center justify-center rounded-[8px] border border-dashed border-hub-line px-2.5 text-center text-hub text-hub-ink-2 disabled:cursor-default data-dragging:border-hub-accent data-dragging:bg-hub-fill data-dragging:text-hub-ink"
        >
          {t("workspace:hubContextDrop")}
        </button>
      ) : (
        <ul
          data-dragging={dragging ? "" : undefined}
          className="flex flex-col rounded-[8px] outline-dashed outline-1 outline-transparent data-dragging:outline-hub-accent"
        >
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
        aria-label={t("workspace:hubUploadFiles")}
        onChange={addSelectedFiles}
      />
      <input
        ref={folderInputRef}
        type="file"
        multiple
        hidden
        aria-label={t("workspace:hubUploadFolder")}
        onChange={addSelectedFiles}
        {...{ webkitdirectory: "" }}
      />
      <NewHubDialogChats
        open={picking === "chats"}
        addedThreadIds={items.flatMap((item) => (item.kind === "chat" ? [item.threadId] : []))}
        sourceThreadId={sourceThreadId}
        onClose={closePicker}
        onAdd={(chats) => {
          onAdd(chats);
          closePicker();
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
  const Icon = ITEM_ICONS[item.kind];
  return (
    <li className="flex min-h-8 items-center gap-2 text-hub text-hub-ink">
      <Icon className="size-5 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block truncate" title={item.label}>
          {item.label}
        </span>
        {failure ? (
          <span className="block text-hub-sm text-hub-danger [overflow-wrap:anywhere]">
            {failure}
          </span>
        ) : null}
      </span>
      {onRemove ? (
        <button
          type="button"
          aria-label={t("workspace:remove", { value0: item.label })}
          className="hub-focus flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-[8px] text-hub-ink-2 hover:bg-hub-ghost"
          onClick={onRemove}
        >
          <XIcon className="size-4" />
        </button>
      ) : null}
    </li>
  );
}
