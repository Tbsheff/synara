import { Fragment, useRef, type ReactNode } from "react";

import { HubIconButton } from "~/components/hub/HubIconButton";
import { HubMenuPopup } from "~/components/hub/HubMenuPopup";
import {
  Menu,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
} from "~/components/ui/menu";
import { useTranslation } from "~/i18n";
import {
  ChevronRightIcon,
  FileIcon,
  FilterIcon,
  FolderAddIcon,
  FolderIcon,
  LinkIcon,
  PlusIcon,
  SearchIcon,
  XIcon,
} from "~/lib/icons";

import type { LibrarySortKey, LibraryTypeFilter, LibraryViewMode } from "./libraryPanel.logic";

const TYPE_FILTER_OPTIONS = [
  { value: "all", labelKey: "workspace:libraryAllTypes" },
  { value: "images", labelKey: "workspace:images" },
  { value: "documents", labelKey: "workspace:documents" },
  { value: "code", labelKey: "common:code" },
  { value: "other", labelKey: "chat:other" },
] as const;

const SORT_OPTIONS = [
  { value: "name", labelKey: "common:scripts_name" },
  { value: "modifiedAt", labelKey: "workspace:libraryDateModified" },
] as const;

const VIEW_MODE_OPTIONS = [
  { value: "list", labelKey: "workspace:list" },
  { value: "grid", labelKey: "workspace:grid" },
] as const;

const RADIO_CLASS = "[&_svg]:size-4 [&_svg]:text-hub-accent";
const GROUP_LABEL_CLASS = "flex h-7 items-center px-2.5 py-0 text-hub font-normal text-hub-ink-2";
const NEW_ITEM_ICON_CLASS = "-ml-px mr-[5px] size-[18px] shrink-0";

export interface LibraryCrumb {
  readonly key: string;
  readonly label: string;
  readonly ariaLabel?: string | undefined;
  readonly onSelect?: (() => void) | undefined;
}

export interface LibraryNewMenu {
  readonly disabled: boolean;
  readonly onUpload: (kind: "files" | "folder") => void;
  readonly onNewFolder: () => void;
  readonly onLinkRepository?: (() => void) | undefined;
}

export interface LibraryViewMenu {
  readonly typeFilter: LibraryTypeFilter;
  readonly typeCounts: Readonly<Record<LibraryTypeFilter, number>> | null;
  readonly onTypeFilterChange: (filter: LibraryTypeFilter) => void;
  readonly sortKey: LibrarySortKey;
  readonly onSortKeyChange: (key: LibrarySortKey) => void;
  readonly viewMode: LibraryViewMode;
  readonly onViewModeChange: (mode: LibraryViewMode) => void;
  readonly onShowHistory: () => void;
  readonly onOpenSettings?: (() => void) | undefined;
}

export interface LibrarySearchField {
  readonly open: boolean;
  readonly query: string;
  readonly onOpen: () => void;
  readonly onQueryChange: (query: string) => void;
  readonly onClose: () => void;
}

function NewMenu({ disabled, onUpload, onNewFolder, onLinkRepository }: LibraryNewMenu) {
  const { t } = useTranslation();
  return (
    <Menu>
      <MenuTrigger
        render={
          <HubIconButton label={t("workspace:libraryNew")} disabled={disabled}>
            <PlusIcon />
          </HubIconButton>
        }
      />
      <HubMenuPopup align="end">
        <MenuItem onClick={() => onUpload("files")}>
          <FileIcon aria-hidden className={NEW_ITEM_ICON_CLASS} />
          {t("workspace:libraryUploadFiles")}
        </MenuItem>
        <MenuItem onClick={() => onUpload("folder")}>
          <FolderIcon aria-hidden className={NEW_ITEM_ICON_CLASS} />
          {t("workspace:libraryUploadFolder")}
        </MenuItem>
        <MenuItem onClick={onNewFolder}>
          <FolderAddIcon aria-hidden className={NEW_ITEM_ICON_CLASS} />
          {t("workspace:libraryNewFolder")}
        </MenuItem>
        {onLinkRepository ? (
          <MenuItem onClick={onLinkRepository}>
            <LinkIcon aria-hidden className={NEW_ITEM_ICON_CLASS} />
            {t("workspace:libraryLinkRepository")}
          </MenuItem>
        ) : null}
      </HubMenuPopup>
    </Menu>
  );
}

function ViewMenu(props: LibraryViewMenu) {
  const { t } = useTranslation();
  const filtered = props.typeFilter !== "all";
  return (
    <Menu>
      <MenuTrigger
        render={
          <HubIconButton label={t("workspace:libraryViewOptions")}>
            <FilterIcon />
            {filtered ? (
              <span
                aria-hidden
                className="absolute top-1 right-1 size-1.5 rounded-full bg-hub-accent"
              />
            ) : null}
          </HubIconButton>
        }
      />
      <HubMenuPopup align="end" sideOffset={4} className="hub-view-menu">
        <MenuGroup>
          <MenuGroupLabel className={GROUP_LABEL_CLASS}>{t("workspace:type")}</MenuGroupLabel>
          <MenuRadioGroup
            value={props.typeFilter}
            onValueChange={(next) => props.onTypeFilterChange(next as LibraryTypeFilter)}
          >
            {TYPE_FILTER_OPTIONS.map((option) => {
              const count = option.value === "all" ? null : props.typeCounts?.[option.value];
              return (
                <MenuRadioItem
                  key={option.value}
                  value={option.value}
                  className={RADIO_CLASS}
                  disabled={count === 0 && props.typeFilter !== option.value}
                >
                  {t(option.labelKey)}
                  {typeof count === "number" && props.typeFilter !== option.value ? (
                    <span className="ml-auto pl-4 text-hub-ink-2 tabular-nums">{count}</span>
                  ) : null}
                </MenuRadioItem>
              );
            })}
          </MenuRadioGroup>
        </MenuGroup>
        <MenuSeparator />
        <MenuGroup>
          <MenuGroupLabel className={GROUP_LABEL_CLASS}>
            {t("workspace:librarySortByLabel")}
          </MenuGroupLabel>
          <MenuRadioGroup
            value={props.sortKey}
            onValueChange={(next) => props.onSortKeyChange(next as LibrarySortKey)}
          >
            {SORT_OPTIONS.map((option) => (
              <MenuRadioItem key={option.value} value={option.value} className={RADIO_CLASS}>
                {t(option.labelKey)}
              </MenuRadioItem>
            ))}
          </MenuRadioGroup>
        </MenuGroup>
        <MenuSeparator />
        <MenuGroup>
          <MenuGroupLabel className={GROUP_LABEL_CLASS}>{t("workspace:viewMode")}</MenuGroupLabel>
          <MenuRadioGroup
            value={props.viewMode}
            onValueChange={(next) => props.onViewModeChange(next as LibraryViewMode)}
          >
            {VIEW_MODE_OPTIONS.map((option) => (
              <MenuRadioItem key={option.value} value={option.value} className={RADIO_CLASS}>
                {t(option.labelKey)}
              </MenuRadioItem>
            ))}
          </MenuRadioGroup>
        </MenuGroup>
        <MenuSeparator />
        <MenuItem onClick={props.onShowHistory}>{t("workspace:libraryHistory")}</MenuItem>
        {props.onOpenSettings ? (
          <MenuItem onClick={props.onOpenSettings}>{t("workspace:libraryHubSettings")}</MenuItem>
        ) : null}
      </HubMenuPopup>
    </Menu>
  );
}

function SearchField({ query, onQueryChange, onClose }: LibrarySearchField) {
  const { t } = useTranslation();
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <div
      role="search"
      className="flex h-7 w-64 min-w-0 shrink items-center gap-2 rounded-[8px] bg-hub-field pr-1 pl-2.5 focus-within:shadow-[0_0_0_1px_var(--hub-accent),0_0_0_4px_rgb(37_125_224/0.08)]"
    >
      <SearchIcon aria-hidden className="size-4 shrink-0 text-hub-ink-2" />
      <input
        ref={inputRef}
        autoFocus
        type="text"
        value={query}
        maxLength={256}
        placeholder={t("workspace:librarySearchContext")}
        aria-label={t("workspace:librarySearchContext")}
        className="h-full min-w-0 flex-1 bg-transparent text-hub text-hub-ink outline-hidden placeholder:text-hub-ink-3"
        onChange={(event) => onQueryChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Escape" || event.defaultPrevented || event.nativeEvent.isComposing) {
            return;
          }
          event.preventDefault();
          event.stopPropagation();
          event.nativeEvent.stopPropagation();
          onClose();
        }}
      />
      <button
        type="button"
        aria-label={t("chat:clear")}
        className="hub-focus flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-[4px] text-hub-ink outline-hidden hover:bg-hub-ghost"
        onClick={() => {
          if (query === "") {
            onClose();
            return;
          }
          onQueryChange("");
          inputRef.current?.focus();
        }}
      >
        <XIcon aria-hidden className="size-4" />
      </button>
    </div>
  );
}

export function LibraryPanelHeader({
  crumbs,
  newMenu,
  search,
  viewMenu,
  trailing,
}: {
  readonly crumbs: readonly LibraryCrumb[];
  readonly newMenu?: LibraryNewMenu | undefined;
  readonly search?: LibrarySearchField | undefined;
  readonly viewMenu?: LibraryViewMenu | undefined;
  readonly trailing?: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <div
      data-library-subheader
      className="mb-0.5 flex h-[37px] shrink-0 items-center gap-1 border-b border-hub-line px-2"
    >
      <div
        className={
          search?.open
            ? "flex shrink-0 items-center text-hub font-hub-label"
            : "flex min-w-0 items-center text-hub font-hub-label"
        }
      >
        {crumbs.map((crumb, index) => (
          <Fragment key={crumb.key}>
            {index > 0 ? (
              <ChevronRightIcon
                aria-hidden
                className="size-3 shrink-0 text-hub-ink-2 rtl:-scale-x-100"
              />
            ) : null}
            {crumb.onSelect ? (
              <button
                type="button"
                aria-label={crumb.ariaLabel}
                className="hub-focus h-7 min-w-0 max-w-40 shrink cursor-pointer truncate rounded-[8px] px-[9px] text-hub-ink-2 outline-hidden hover:bg-hub-ghost hover:text-hub-ink"
                onClick={crumb.onSelect}
              >
                {crumb.label}
              </button>
            ) : (
              <span className="min-w-0 truncate px-[9px] text-hub-ink" title={crumb.label}>
                {crumb.label}
              </span>
            )}
          </Fragment>
        ))}
      </div>
      <div className="min-w-0 flex-1" />
      {newMenu ? <NewMenu {...newMenu} /> : null}
      {search ? (
        search.open ? (
          <SearchField {...search} />
        ) : (
          <HubIconButton label={t("workspace:librarySearchContext")} onClick={search.onOpen}>
            <SearchIcon />
          </HubIconButton>
        )
      ) : null}
      {viewMenu ? <ViewMenu {...viewMenu} /> : null}
      {trailing}
    </div>
  );
}
