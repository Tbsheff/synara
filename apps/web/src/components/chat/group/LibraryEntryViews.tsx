import type { LibraryEntry, ProjectId } from "@synara/contracts";
import { formatBytes } from "@synara/shared/formatBytes";
import { isSupportedLocalImagePath } from "@synara/shared/localPreviewFiles";
import { useState, type DragEvent, type ReactNode } from "react";

import { HubMenuPopup, HubMenuSubPopup } from "~/components/hub/HubMenuPopup";
import { Input } from "~/components/ui/input";
import {
  Menu,
  MenuItem,
  MenuSeparator,
  MenuSub,
  MenuSubTrigger,
  MenuTrigger,
} from "~/components/ui/menu";
import { useTranslation } from "~/i18n";
import { EllipsisIcon, FileIcon, FolderIcon, LinkIcon } from "~/lib/icons";
import { buildLocalImageUrl } from "~/lib/localImageUrls";
import { formatRelativeTimeAgo } from "~/lib/relativeTime";
import { cn } from "~/lib/utils";

import type { LibraryEntrySource } from "./libraryPanel.logic";

const LIBRARY_FILE_DRAG_TYPE = "application/x-synara-library-file";
const RELATIVE_DATE_WINDOW_MS = 7 * 24 * 60 * 60_000;
const MIDDLE_TRUNCATE_FROM = 26;
const MIDDLE_TRUNCATE_TAIL = 12;

export const hasLibraryFileDrag = (event: DragEvent) =>
  event.dataTransfer.types.includes(LIBRARY_FILE_DRAG_TYPE);

export function readLibraryFileDrag(event: DragEvent, projectId: ProjectId | null): string | null {
  const [owner, relativePath] = event.dataTransfer.getData(LIBRARY_FILE_DRAG_TYPE).split("\n");
  return owner === projectId && relativePath ? relativePath : null;
}

export function libraryFileDragProps(entry: LibraryEntry, projectId: ProjectId | null) {
  if (entry.kind !== "file" || !projectId) return {};
  return {
    draggable: true,
    onDragStart: (event: DragEvent) => {
      event.dataTransfer.effectAllowed = "link";
      event.dataTransfer.setData(LIBRARY_FILE_DRAG_TYPE, `${projectId}\n${entry.relativePath}`);
    },
  };
}

export function libraryTypeLabel(name: string, fallback: string): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 && dot < name.length - 1 ? name.slice(dot + 1).toUpperCase() : fallback;
}

export function libraryEditedLabel(iso: string, locale: string): string {
  const now = Date.now();
  const at = new Date(iso);
  if (now - at.getTime() < RELATIVE_DATE_WINDOW_MS) return formatRelativeTimeAgo(iso, now, locale);
  return new Intl.DateTimeFormat(
    locale,
    at.getFullYear() === new Date(now).getFullYear()
      ? { month: "short", day: "numeric" }
      : { month: "short", year: "numeric" },
  ).format(at);
}

export interface LibraryRowAction {
  readonly id: string;
  readonly label: string;
  readonly onSelect?: (() => void) | undefined;
  readonly destructive?: boolean;
  readonly separatorBefore?: boolean;
  readonly children?: readonly LibraryRowAction[];
}

type MenuState = { readonly point: { readonly x: number; readonly y: number } | null } | null;

function RowActionItems({ actions }: { readonly actions: readonly LibraryRowAction[] }) {
  return actions.map((action) => (
    <div key={action.id} role="none">
      {action.separatorBefore ? <MenuSeparator /> : null}
      {action.children ? (
        <MenuSub>
          <MenuSubTrigger>{action.label}</MenuSubTrigger>
          <HubMenuSubPopup>
            <RowActionItems actions={action.children} />
          </HubMenuSubPopup>
        </MenuSub>
      ) : (
        <MenuItem
          variant={action.destructive ? "destructive" : "default"}
          onClick={action.onSelect}
        >
          {action.label}
        </MenuItem>
      )}
    </div>
  ));
}

function RowActionsMenu({
  label,
  actions,
  state,
  onStateChange,
  className,
}: {
  readonly label: string;
  readonly actions: readonly LibraryRowAction[];
  readonly state: MenuState;
  readonly onStateChange: (state: MenuState) => void;
  readonly className: string;
}) {
  const point = state?.point ?? null;
  return (
    <Menu
      open={state !== null}
      onOpenChange={(open) => onStateChange(open ? { point: null } : null)}
    >
      <MenuTrigger
        render={
          <button
            type="button"
            aria-label={label}
            className={cn(
              "hub-focus absolute z-1 flex size-6 cursor-pointer items-center justify-center rounded-[6px] text-hub-ink opacity-0 outline-hidden group-focus-within/library-entry:opacity-100 group-hover/library-entry:opacity-100 hover:bg-hub-ghost focus-visible:opacity-100 data-popup-open:bg-hub-ghost data-popup-open:opacity-100 pointer-coarse:opacity-100",
              className,
            )}
          >
            <EllipsisIcon aria-hidden className="size-4" />
          </button>
        }
      />
      <HubMenuPopup
        align={point ? "start" : "end"}
        sideOffset={point ? 0 : 6}
        {...(point
          ? { anchor: { getBoundingClientRect: () => new DOMRect(point.x, point.y, 0, 0) } }
          : {})}
      >
        <RowActionItems actions={actions} />
      </HubMenuPopup>
    </Menu>
  );
}

const contextMenuOpener =
  (onStateChange: (state: MenuState) => void) => (event: React.MouseEvent) => {
    event.preventDefault();
    onStateChange({ point: { x: event.clientX, y: event.clientY } });
  };

function MiddleTruncatedName({ name }: { readonly name: string }) {
  if (name.length < MIDDLE_TRUNCATE_FROM) return <span className="truncate">{name}</span>;
  return (
    <span className="flex min-w-0">
      <span className="truncate">{name.slice(0, -MIDDLE_TRUNCATE_TAIL)}</span>
      <span className="shrink-0 whitespace-pre">{name.slice(-MIDDLE_TRUNCATE_TAIL)}</span>
    </span>
  );
}

export function LibraryFolderGlyph({ linked }: { readonly linked?: boolean }) {
  return (
    <span
      aria-hidden
      className="relative flex size-6 items-center justify-center text-[var(--hub-info-ink)]"
    >
      <FolderIcon className="size-[22px]" />
      {linked ? (
        <span className="absolute -right-0.5 -bottom-0.5 flex size-3.5 items-center justify-center rounded-full bg-hub-bg">
          <LinkIcon className="size-3" />
        </span>
      ) : null}
    </span>
  );
}

export function LibraryFileSheet({
  entry,
  root,
}: {
  readonly entry?: LibraryEntry | undefined;
  readonly root?: string | null | undefined;
}) {
  const [failed, setFailed] = useState(false);
  const preview =
    entry && root && isSupportedLocalImagePath(entry.relativePath) && !failed
      ? buildLocalImageUrl({
          src: entry.relativePath,
          canonicalPath: entry.relativePath,
          cwd: root,
          cacheKey: entry.modifiedAt,
        })
      : null;
  return (
    <span
      aria-hidden
      className="flex h-10 w-8 items-center justify-center overflow-hidden rounded-[4px] bg-hub-popup text-hub-ink-2 shadow-[0_0_0_1px_rgb(0_0_0/0.08),0_1px_2px_rgb(11_11_11/0.06),0_2px_8px_rgb(11_11_11/0.08)] dark:shadow-[0_0_0_1px_rgb(255_255_255/0.135)]"
    >
      {preview ? (
        <img
          src={preview}
          alt=""
          loading="lazy"
          draggable={false}
          className="size-full object-cover"
          onError={() => setFailed(true)}
        />
      ) : (
        <FileIcon className="size-4" />
      )}
    </span>
  );
}

export function LibraryRenameInput({
  icon,
  label,
  value,
  onChange,
  onCommit,
  onCancel,
}: {
  readonly icon: ReactNode;
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly onCommit: () => void;
  readonly onCancel: () => void;
}) {
  return (
    <div className="col-span-full flex h-[59px] items-center gap-3.5 px-2 pb-px">
      <span className="flex h-10 w-8 shrink-0 items-center justify-center">{icon}</span>
      <Input
        autoFocus
        value={value}
        aria-label={label}
        className="h-7 min-w-0 flex-1 text-hub"
        onFocus={(event) => event.currentTarget.select()}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          const imeOwnsEnter = event.nativeEvent.isComposing;
          if (event.key === "Enter" && !imeOwnsEnter) onCommit();
          if (event.key === "Escape" && !event.defaultPrevented && !imeOwnsEnter) {
            event.preventDefault();
            event.stopPropagation();
            event.nativeEvent.stopPropagation();
            onCancel();
          }
        }}
        onBlur={onCommit}
      />
    </div>
  );
}

export function LibraryTableRow({
  icon,
  name,
  suffix,
  kind,
  edited,
  title,
  actionsLabel,
  actions,
  onOpen,
  dragProps,
}: {
  readonly icon: ReactNode;
  readonly name: string;
  readonly suffix?: string | undefined;
  readonly kind: string;
  readonly edited?: { readonly iso: string; readonly label: string } | undefined;
  readonly title?: string | undefined;
  readonly actionsLabel: string;
  readonly actions: readonly LibraryRowAction[];
  readonly onOpen: () => void;
  readonly dragProps?: ReturnType<typeof libraryFileDragProps>;
}) {
  const [menu, setMenu] = useState<MenuState>(null);
  return (
    <div
      data-library-row
      className="group/library-entry relative h-[59px] shrink-0 after:absolute after:inset-x-2 after:bottom-0 after:h-px after:bg-black/8 last:after:hidden dark:after:bg-white/4"
      {...dragProps}
    >
      <span
        aria-hidden
        className={cn(
          "pointer-events-none absolute inset-x-0 top-0 h-[58px] rounded-[8px] group-hover/library-entry:bg-hub-fill",
          menu !== null && "bg-hub-fill",
        )}
      />
      <button
        type="button"
        data-interactive="true"
        className="hub-focus relative flex h-[58px] w-full min-w-0 cursor-pointer items-center rounded-[8px] pr-9 pl-2 text-left outline-hidden"
        title={title}
        onClick={onOpen}
        onContextMenu={contextMenuOpener(setMenu)}
      >
        <span className="flex h-10 w-8 shrink-0 items-center justify-center">{icon}</span>
        <span className="ml-3.5 flex min-w-0 flex-1 flex-col">
          <span className="flex min-w-0 items-baseline text-hub font-hub-heading text-hub-ink">
            <MiddleTruncatedName name={name} />
            {suffix ? (
              <span className="ml-3 min-w-0 flex-1 truncate text-hub-xs font-normal text-hub-ink-2">
                {suffix}
              </span>
            ) : null}
          </span>
          <span className="truncate text-hub-sm leading-[1.31] text-hub-ink-2">{kind}</span>
        </span>
        <span className="ml-3 w-16 shrink-0 text-hub-sm leading-[1.27] whitespace-nowrap text-hub-ink-2 tabular-nums">
          {edited ? <time dateTime={edited.iso}>{edited.label}</time> : null}
        </span>
      </button>
      <RowActionsMenu
        label={actionsLabel}
        actions={actions}
        state={menu}
        onStateChange={setMenu}
        className="top-[17px] right-2"
      />
    </div>
  );
}

export interface LibraryEntryViewProps {
  readonly entry: LibraryEntry;
  readonly root: string | null;
  readonly projectId: ProjectId | null;
  readonly source: LibraryEntrySource | null;
  readonly deliveryTitle: string | undefined;
  readonly renaming: boolean;
  readonly renameDraft: string;
  readonly actions: readonly LibraryRowAction[];
  readonly onRenameDraftChange: (value: string) => void;
  readonly onRenameCommit: () => void;
  readonly onRenameCancel: () => void;
  readonly onOpen: (entry: LibraryEntry) => void;
}

function useEntryDetails({ entry, source, deliveryTitle, root }: LibraryEntryViewProps) {
  const { t, formatLocale } = useTranslation();
  const sourceLabel =
    source?.kind === "user"
      ? t("workspace:libraryAddedByYou")
      : source
        ? (source.title ?? t("workspace:libraryFromThread"))
        : null;
  const type =
    entry.kind === "directory"
      ? t("workspace:folder")
      : `${libraryTypeLabel(entry.name, t("common:file"))} · ${formatBytes(entry.sizeBytes)}`;
  return {
    name: deliveryTitle ?? entry.name,
    meta: sourceLabel ? `${type} · ${sourceLabel}` : type,
    edited: { iso: entry.modifiedAt, label: libraryEditedLabel(entry.modifiedAt, formatLocale) },
    icon:
      entry.kind === "directory" ? (
        <LibraryFolderGlyph />
      ) : (
        <LibraryFileSheet entry={entry} root={root} />
      ),
    actionsLabel: t("workspace:libraryActionsFor", { value0: deliveryTitle ?? entry.name }),
    renameLabel: t("workspace:rename2", { value0: entry.name }),
  };
}

function EntryRename(props: LibraryEntryViewProps) {
  const { icon, renameLabel } = useEntryDetails(props);
  return (
    <LibraryRenameInput
      icon={icon}
      label={renameLabel}
      value={props.renameDraft}
      onChange={props.onRenameDraftChange}
      onCommit={props.onRenameCommit}
      onCancel={props.onRenameCancel}
    />
  );
}

export function LibraryListRow(props: LibraryEntryViewProps) {
  const { entry } = props;
  const details = useEntryDetails(props);
  if (props.renaming) return <EntryRename {...props} />;
  return (
    <LibraryTableRow
      icon={details.icon}
      name={details.name}
      kind={details.meta}
      edited={details.edited}
      title={entry.relativePath}
      actionsLabel={details.actionsLabel}
      actions={props.actions}
      onOpen={() => props.onOpen(entry)}
      dragProps={libraryFileDragProps(entry, props.projectId)}
    />
  );
}

export function LibraryGridTile(props: LibraryEntryViewProps) {
  const { entry } = props;
  const details = useEntryDetails(props);
  const [menu, setMenu] = useState<MenuState>(null);
  if (props.renaming) return <EntryRename {...props} />;
  return (
    <div
      className="group/library-entry relative min-w-0"
      {...libraryFileDragProps(entry, props.projectId)}
    >
      <button
        type="button"
        data-interactive="true"
        className="hub-focus flex h-full w-full min-w-0 cursor-pointer flex-col items-start gap-2 rounded-[12px] bg-hub-fill p-3 text-left outline-hidden hover:bg-hub-fill-hover"
        title={entry.relativePath}
        onClick={() => props.onOpen(entry)}
        onContextMenu={contextMenuOpener(setMenu)}
      >
        <span className="flex h-10 w-8 shrink-0 items-center justify-center">{details.icon}</span>
        <span className="line-clamp-2 w-full text-hub font-hub-heading text-hub-ink wrap-anywhere">
          {details.name}
        </span>
        <span className="mt-auto flex w-full min-w-0 items-center justify-between gap-2 text-hub-xs text-hub-ink-2">
          <span className="min-w-0 truncate">{details.meta}</span>
          <time dateTime={details.edited.iso} className="shrink-0 tabular-nums">
            {details.edited.label}
          </time>
        </span>
      </button>
      <RowActionsMenu
        label={details.actionsLabel}
        actions={props.actions}
        state={menu}
        onStateChange={setMenu}
        className="top-2 right-2"
      />
    </div>
  );
}
