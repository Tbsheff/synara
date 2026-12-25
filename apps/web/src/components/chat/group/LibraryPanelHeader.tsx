import { ComposerPickerMenuPopup } from "~/components/chat/ComposerPickerMenuPopup";
import { EnvironmentPanelTitle } from "~/components/chat/environment/EnvironmentRow";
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
  FilterIcon,
  PanelCollapseIcon,
  PanelExpandIcon,
  SearchIcon,
  XIcon,
} from "~/lib/icons";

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

export function LibraryPanelHeader(props: {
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
  const { typeFilter } = props;
  const closeSearch = () => {
    props.onSearchOpenChange(false);
    props.onQueryChange("");
  };
  return (
    <>
      <div className="flex items-center gap-1 px-3 pb-1 pt-0.5">
        <EnvironmentPanelTitle className="min-w-0 truncate">
          {typeFilter === "all"
            ? t("workspace:libraryAllFiles")
            : t(TYPE_FILTER_LABEL_KEY_BY_VALUE.get(typeFilter) ?? "workspace:libraryAllFiles")}
        </EnvironmentPanelTitle>
        <div className="ml-auto flex items-center gap-0.5">
          <Menu>
            <MenuTrigger
              render={
                <IconButton
                  type="button"
                  label={t("workspace:libraryAdd")}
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
            onClick={() => (props.searchOpen ? closeSearch() : props.onSearchOpenChange(true))}
          >
            <SearchIcon className="size-3.5" />
          </IconButton>
          <Menu>
            <MenuTrigger
              render={
                <IconButton type="button" label={t("workspace:libraryFilter")}>
                  <FilterIcon className="size-3.5" />
                </IconButton>
              }
            />
            <ComposerPickerMenuPopup align="end">
              <MenuGroup>
                <MenuGroupLabel>{t("workspace:type")}</MenuGroupLabel>
                <MenuRadioGroup
                  value={typeFilter}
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
      {props.searchOpen ? (
        <div className="px-3 pb-2">
          <SearchInput
            autoFocus
            value={props.query}
            onChange={(event) => props.onQueryChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
              event.stopPropagation();
              closeSearch();
            }}
            maxLength={256}
            placeholder={t("workspace:searchLibrary2")}
            aria-label={t("workspace:searchLibrary")}
          />
        </div>
      ) : null}
    </>
  );
}
