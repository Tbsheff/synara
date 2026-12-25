import type { LibraryEntry, ProjectId } from "@synara/contracts";
import { formatBytes } from "@synara/shared/formatBytes";
import type { DragEvent } from "react";

import { FileEntryIcon } from "~/components/chat/FileEntryIcon";
import { fileRowClassName } from "~/components/chat/fileRowStyles";
import { DisclosureChevron } from "~/components/ui/DisclosureChevron";
import { IconButton } from "~/components/ui/icon-button";
import { Input } from "~/components/ui/input";
import { useTranslation } from "~/i18n";
import { EllipsisIcon } from "~/lib/icons";
import { formatRelativeTime } from "~/lib/relativeTime";
import { cn } from "~/lib/utils";
import { SOFT_SURFACE_FILL_CLASS_NAME } from "~/surfaceStyles";

import type { LibraryEntrySource, LibraryRow } from "./libraryPanel.logic";

const LIBRARY_FILE_DRAG_TYPE = "application/x-synara-library-file";

export const hasLibraryFileDrag = (event: DragEvent) =>
  event.dataTransfer.types.includes(LIBRARY_FILE_DRAG_TYPE);

export function readLibraryFileDrag(event: DragEvent, projectId: ProjectId | null): string | null {
  const [owner, relativePath] = event.dataTransfer.getData(LIBRARY_FILE_DRAG_TYPE).split("\n");
  return owner === projectId && relativePath ? relativePath : null;
}

const ACTIONS_BUTTON_CLASS_NAME =
  "opacity-0 transition-opacity duration-150 motion-reduce:transition-none group-hover/library-entry:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100";

export interface LibraryEntryViewProps {
  readonly row: LibraryRow;
  readonly projectId: ProjectId | null;
  readonly source: LibraryEntrySource | null;
  readonly deliveryTitle: string | undefined;
  readonly renaming: boolean;
  readonly renameDraft: string;
  readonly onRenameDraftChange: (value: string) => void;
  readonly onRenameCommit: () => void;
  readonly onRenameCancel: () => void;
  readonly onOpen: (entry: LibraryEntry) => void;
  readonly onMenu: (entry: LibraryEntry, position: { x: number; y: number }) => void;
}

function useEntryDetails({ row: { entry }, source }: LibraryEntryViewProps) {
  const { t, formatLocale } = useTranslation();
  const sourceLabel =
    source?.kind === "user"
      ? t("workspace:libraryAddedByYou")
      : source
        ? (source.title ?? t("workspace:libraryFromThread"))
        : null;
  const size = entry.kind === "file" ? formatBytes(entry.sizeBytes) : t("workspace:folder");
  return {
    meta: sourceLabel ? t("common:symbol9", { value0: sourceLabel, value1: size }) : size,
    edited: formatRelativeTime(entry.modifiedAt, undefined, formatLocale),
  };
}

function dragProps({ row: { entry }, projectId }: LibraryEntryViewProps) {
  if (entry.kind !== "file" || !projectId) return {};
  return {
    draggable: true,
    onDragStart: (event: DragEvent) => {
      event.dataTransfer.effectAllowed = "link";
      event.dataTransfer.setData(LIBRARY_FILE_DRAG_TYPE, `${projectId}\n${entry.relativePath}`);
    },
  };
}

function EntryActionsButton({
  row: { entry },
  onMenu,
  className,
}: LibraryEntryViewProps & {
  readonly className?: string;
}) {
  const { t } = useTranslation();
  return (
    <IconButton
      type="button"
      label={t("workspace:libraryFileActions")}
      aria-haspopup="menu"
      className={cn(ACTIONS_BUTTON_CLASS_NAME, className)}
      onClick={(event) => {
        const rect = event.currentTarget.getBoundingClientRect();
        onMenu(entry, { x: rect.left, y: rect.bottom });
      }}
    >
      <EllipsisIcon className="size-3.5" />
    </IconButton>
  );
}

function EntryRenameInput(props: LibraryEntryViewProps) {
  const { t } = useTranslation();
  return (
    <div className="col-span-full flex items-center gap-1 px-1 py-0.5">
      <Input
        autoFocus
        value={props.renameDraft}
        aria-label={t("workspace:rename2", { value0: props.row.entry.name })}
        className="h-6 flex-1 text-ui"
        onChange={(event) => props.onRenameDraftChange(event.target.value)}
        onKeyDown={(event) => {
          const imeOwnsEnter = event.nativeEvent.isComposing;
          if (event.key === "Enter" && !imeOwnsEnter) props.onRenameCommit();
          if (event.key === "Escape") props.onRenameCancel();
        }}
        onBlur={props.onRenameCommit}
      />
    </div>
  );
}

export function LibraryListRow(props: LibraryEntryViewProps & { readonly expanded: boolean }) {
  const { entry, depth } = props.row;
  const { meta, edited } = useEntryDetails(props);
  return (
    <div
      className="group/library-entry grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-1 border-b border-[color:var(--color-border-light)] py-0.5 last:border-b-0"
      style={{ paddingLeft: depth * 14 }}
      {...dragProps(props)}
    >
      {props.renaming ? (
        <EntryRenameInput {...props} />
      ) : (
        <>
          <button
            type="button"
            className={fileRowClassName(false, "min-h-10 gap-2.5 px-2 py-1")}
            title={entry.relativePath}
            aria-expanded={entry.kind === "directory" ? props.expanded : undefined}
            onClick={() => props.onOpen(entry)}
            onContextMenu={(event) => {
              event.preventDefault();
              props.onMenu(entry, { x: event.clientX, y: event.clientY });
            }}
          >
            {entry.kind === "directory" ? (
              <DisclosureChevron open={props.expanded} className="size-3 shrink-0 opacity-70" />
            ) : null}
            <FileEntryIcon
              pathValue={entry.name}
              kind={entry.kind}
              expanded={props.expanded}
              className="size-4 shrink-0 opacity-85"
            />
            <span className="flex min-w-0 flex-col">
              <span className="truncate font-medium text-foreground">
                {props.deliveryTitle ?? entry.name}
              </span>
              <span className="truncate text-ui-xs text-[var(--color-text-foreground-tertiary)]">
                {meta}
              </span>
            </span>
          </button>
          <time
            dateTime={entry.modifiedAt}
            className="text-ui-xs tabular-nums text-[var(--color-text-foreground-tertiary)]"
          >
            {edited}
          </time>
          <EntryActionsButton {...props} />
        </>
      )}
    </div>
  );
}

export function LibraryGridTile(props: LibraryEntryViewProps) {
  const { entry } = props.row;
  const { meta, edited } = useEntryDetails(props);
  if (props.renaming) return <EntryRenameInput {...props} />;
  return (
    <div className="group/library-entry relative min-w-0" {...dragProps(props)}>
      <button
        type="button"
        data-interactive="true"
        className={cn(
          "hub-card flex h-full w-full min-w-0 cursor-pointer flex-col items-start gap-1.5 rounded-xl p-2.5 text-left outline-hidden transition-[background-color,box-shadow,transform] duration-150 ease-out motion-reduce:transition-none motion-safe:active:scale-[0.985] focus-visible:ring-2 focus-visible:ring-ring hover:bg-foreground/[0.05]",
          SOFT_SURFACE_FILL_CLASS_NAME,
        )}
        title={entry.relativePath}
        onClick={() => props.onOpen(entry)}
        onContextMenu={(event) => {
          event.preventDefault();
          props.onMenu(entry, { x: event.clientX, y: event.clientY });
        }}
      >
        <span
          className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-foreground/[0.04]"
          aria-hidden
        >
          <FileEntryIcon
            pathValue={entry.name}
            kind={entry.kind}
            className="size-4 shrink-0 opacity-85"
          />
        </span>
        <span className="flex w-full min-w-0 flex-col gap-0.5 overflow-hidden">
          <span className="line-clamp-2 w-full text-ui-sm font-medium leading-snug text-foreground wrap-anywhere">
            {props.deliveryTitle ?? entry.name}
          </span>
          <span className="w-full truncate text-ui-xs text-[var(--color-text-foreground-tertiary)]">
            {meta}
          </span>
          <span className="w-full truncate text-ui-xs tabular-nums text-[var(--color-text-foreground-tertiary)]">
            {edited}
          </span>
        </span>
      </button>
      <EntryActionsButton {...props} className="absolute top-1.5 right-1.5" />
    </div>
  );
}
