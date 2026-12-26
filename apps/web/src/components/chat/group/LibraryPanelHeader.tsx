import { useRef } from "react";
import { ComposerPickerMenuPopup } from "~/components/chat/ComposerPickerMenuPopup";
import { IconButton } from "~/components/ui/icon-button";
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
import { SearchInput } from "~/components/ui/search-input";
import { useTranslation } from "~/i18n";
import {
  AddPlusIcon,
  ArrowLeftIcon,
  FilterIcon,
  PanelCollapseIcon,
  PanelExpandIcon,
  SearchIcon,
  XIcon,
} from "~/lib/icons";
import { cn } from "~/lib/utils";

import type { LibraryTypeFilter, LibraryViewMode } from "./libraryPanel.logic";

const TYPE_FILTER_OPTIONS: ReadonlyArray<{
  readonly value: LibraryTypeFilter;
  readonly labelKey: string;
}> = [
  { value: "all", labelKey: "workspace:all" },
  { value: "documents", labelKey: "workspace:documents" },
  { value: "images", labelKey: "workspace:images" },
  { value: "code", labelKey: "common:code" },
  { value: "other", labelKey: "chat:other" },
];

const TYPE_FILTER_LABEL_KEY_BY_VALUE = new Map(
  TYPE_FILTER_OPTIONS.map((option) => [option.value, option.labelKey]),
);

const VIEW_MODE_OPTIONS = [
  { value: "list" as const, labelKey: "workspace:list" },
  { value: "grid" as const, labelKey: "workspace:grid" },
];

export interface LibraryHeaderBack {
  readonly label: string;
  readonly ariaLabel: string;
  readonly title: string;
  readonly pathTooltip: string;
  readonly onBack: () => void;
}

function LibraryHeaderBrowseActions(props: {
  readonly typeFilter: LibraryTypeFilter;
  readonly onTypeFilterChange: (filter: LibraryTypeFilter) => void;
  readonly viewMode: LibraryViewMode;
  readonly onViewModeChange: (mode: LibraryViewMode) => void;
  readonly addDisabled: boolean;
  readonly onAdd: (kind: "files" | "folder") => void;
  readonly searchOpen: boolean;
  readonly onToggleSearch: () => void;
  readonly onShowHistory: () => void;
}) {
  const { t } = useTranslation();
  const filterActive = props.typeFilter !== "all";
  return (
    <>
      <Menu>
        <MenuTrigger
          render={
            <IconButton
              type="button"
              label={t("workspace:libraryAdd")}
              title={t("workspace:libraryAdd")}
              disabled={props.addDisabled}
            >
              <AddPlusIcon className="size-3.5" />
            </IconButton>
          }
        />
        <ComposerPickerMenuPopup align="end">
          <MenuItem onClick={() => props.onAdd("files")}>{t("workspace:addFiles")}</MenuItem>
          <MenuItem onClick={() => props.onAdd("folder")}>
            {t("workspace:libraryAddFolder")}
          </MenuItem>
        </ComposerPickerMenuPopup>
      </Menu>
      <IconButton
        type="button"
        label={t("workspace:searchLibrary")}
        tooltip={t("workspace:searchLibrary")}
        aria-expanded={props.searchOpen}
        className={cn(
          props.searchOpen && "bg-[var(--color-background-button-secondary)] text-foreground",
        )}
        onClick={props.onToggleSearch}
      >
        <SearchIcon className="size-3.5" />
      </IconButton>
      <Menu>
        <MenuTrigger
          render={
            <IconButton
              type="button"
              label={t("workspace:libraryFilter")}
              title={t("workspace:libraryFilter")}
              className={cn(
                filterActive && "bg-[var(--color-background-button-secondary)] text-foreground",
              )}
            >
              <FilterIcon className="size-3.5" />
              {filterActive ? (
                <span
                  aria-hidden
                  className="absolute top-1 right-1 size-1.5 rounded-full bg-foreground"
                />
              ) : null}
            </IconButton>
          }
        />
        <ComposerPickerMenuPopup align="end">
          <MenuGroup>
            <MenuGroupLabel>{t("workspace:type")}</MenuGroupLabel>
            <MenuRadioGroup
              value={props.typeFilter}
              onValueChange={(next) => props.onTypeFilterChange(next as LibraryTypeFilter)}
            >
              {TYPE_FILTER_OPTIONS.map((option) => (
                <MenuRadioItem key={option.value} value={option.value}>
                  {t(option.labelKey)}
                </MenuRadioItem>
              ))}
            </MenuRadioGroup>
          </MenuGroup>
          <MenuSeparator />
          <MenuGroup>
            <MenuGroupLabel>{t("workspace:viewMode")}</MenuGroupLabel>
            <MenuRadioGroup
              value={props.viewMode}
              onValueChange={(next) => props.onViewModeChange(next as LibraryViewMode)}
            >
              {VIEW_MODE_OPTIONS.map((option) => (
                <MenuRadioItem key={option.value} value={option.value}>
                  {t(option.labelKey)}
                </MenuRadioItem>
              ))}
            </MenuRadioGroup>
          </MenuGroup>
          <MenuSeparator />
          <MenuItem onClick={props.onShowHistory}>{t("workspace:libraryHistory")}</MenuItem>
        </ComposerPickerMenuPopup>
      </Menu>
    </>
  );
}

function LibraryHeaderSearchBar(props: {
  readonly query: string;
  readonly onQueryChange: (query: string) => void;
  readonly onClose: () => void;
}) {
  const { t } = useTranslation();
  const searchInputRef = useRef<HTMLInputElement>(null);
  return (
    <div className="px-3 pb-2.5">
      <div className="relative">
        <SearchInput
          ref={searchInputRef}
          autoFocus
          value={props.query}
          onChange={(event) => props.onQueryChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Escape" || event.defaultPrevented || event.nativeEvent.isComposing) {
              return;
            }
            event.preventDefault();
            event.stopPropagation();
            event.nativeEvent.stopPropagation();
            props.onClose();
          }}
          maxLength={256}
          placeholder={t("workspace:searchLibrary2")}
          aria-label={t("workspace:searchLibrary")}
          className={cn(props.query.length > 0 && "[&>[data-slot=input]]:pr-7")}
        />
        {props.query.length > 0 ? (
          <button
            type="button"
            aria-label={t("chat:clear")}
            className="absolute top-1/2 right-1.5 flex size-5 -translate-y-1/2 cursor-pointer items-center justify-center rounded-sm text-muted-foreground outline-hidden transition-colors hover:bg-[var(--color-background-button-secondary-hover)] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none"
            onClick={() => {
              props.onQueryChange("");
              searchInputRef.current?.focus();
            }}
          >
            <XIcon className="size-3" />
          </button>
        ) : null}
      </div>
    </div>
  );
}

export function LibraryPanelHeader(props: {
  readonly back?: LibraryHeaderBack | undefined;
  readonly typeFilter: LibraryTypeFilter;
  readonly onTypeFilterChange: (filter: LibraryTypeFilter) => void;
  readonly viewMode: LibraryViewMode;
  readonly onViewModeChange: (mode: LibraryViewMode) => void;
  readonly addDisabled: boolean;
  readonly onAdd: (kind: "files" | "folder") => void;
  readonly query: string;
  readonly onQueryChange: (query: string) => void;
  readonly searchOpen: boolean;
  readonly onSearchOpenChange: (open: boolean) => void;
  readonly onShowHistory: () => void;
  readonly fullHeight: boolean;
  readonly onFullHeightChange: ((fullHeight: boolean) => void) | undefined;
  readonly onClose: () => void;
}) {
  const { t } = useTranslation();
  const { typeFilter, back } = props;
  const closeSearch = () => {
    props.onSearchOpenChange(false);
    props.onQueryChange("");
  };
  return (
    <div className="shrink-0">
      <div className="flex items-center gap-1.5 px-3 pt-2.5 pb-2">
        {back ? (
          <button
            type="button"
            aria-label={back.ariaLabel}
            title={back.title}
            className="-ml-1 flex min-w-0 flex-1 items-center gap-1.5 rounded-md px-1.5 py-0.5 text-left text-ui font-medium text-foreground outline-hidden transition-colors hover:bg-[var(--color-background-button-secondary-hover)] focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none"
            onClick={back.onBack}
          >
            <ArrowLeftIcon className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="min-w-0 truncate" title={back.pathTooltip}>
              {back.label}
            </span>
          </button>
        ) : (
          <p className="min-w-0 flex-1 truncate text-ui font-medium text-foreground">
            {typeFilter === "all"
              ? t("workspace:libraryAllFiles")
              : t(TYPE_FILTER_LABEL_KEY_BY_VALUE.get(typeFilter) ?? "workspace:libraryAllFiles")}
          </p>
        )}
        <div className="ml-auto flex shrink-0 items-center gap-0.5">
          {!back ? (
            <LibraryHeaderBrowseActions
              typeFilter={typeFilter}
              onTypeFilterChange={props.onTypeFilterChange}
              viewMode={props.viewMode}
              onViewModeChange={props.onViewModeChange}
              addDisabled={props.addDisabled}
              onAdd={props.onAdd}
              searchOpen={props.searchOpen}
              onToggleSearch={() =>
                props.searchOpen ? closeSearch() : props.onSearchOpenChange(true)
              }
              onShowHistory={props.onShowHistory}
            />
          ) : null}
          {props.onFullHeightChange ? (
            <IconButton
              type="button"
              label={
                props.fullHeight ? t("workspace:collapseLibrary") : t("workspace:expandLibrary")
              }
              tooltip={props.fullHeight ? t("workspace:collapse") : t("chat:generatedImage_expand")}
              onClick={() => props.onFullHeightChange?.(!props.fullHeight)}
            >
              {props.fullHeight ? (
                <PanelCollapseIcon className="size-3.5" />
              ) : (
                <PanelExpandIcon className="size-3.5" />
              )}
            </IconButton>
          ) : null}
          <IconButton
            type="button"
            label={t("workspace:closeLibrary")}
            tooltip={t("common:app_close")}
            onClick={props.onClose}
          >
            <XIcon className="size-3.5" />
          </IconButton>
        </div>
      </div>
      {!back && props.searchOpen ? (
        <LibraryHeaderSearchBar
          query={props.query}
          onQueryChange={props.onQueryChange}
          onClose={closeSearch}
        />
      ) : null}
    </div>
  );
}
