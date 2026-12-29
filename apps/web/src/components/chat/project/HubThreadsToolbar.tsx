import type { ReactNode } from "react";

import { HubIconButton } from "~/components/hub/HubIconButton";
import { HubMenuPopup, HubMenuSubPopup } from "~/components/hub/HubMenuPopup";
import { HUB_PRIMARY_BUTTON_CLASS, HUB_SECONDARY_BUTTON_CLASS } from "~/components/hub/hubStyles";
import {
  Menu,
  MenuCheckboxItem,
  MenuItem,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuSub,
  MenuSubTrigger,
  MenuTrigger,
} from "~/components/ui/menu";
import { useTranslation } from "~/i18n";
import { FilterIcon, SearchIcon, XIcon } from "~/lib/icons";

import type { HubThreadGroupBy, HubThreadSortBy } from "./hubThreads.logic";

const GROUP_BY_LABELS = {
  none: "workspace:hubGroupByNone",
  status: "workspace:hubGroupByStatus",
  date: "workspace:hubGroupByDate",
} as const satisfies Record<HubThreadGroupBy, string>;

const SORT_BY_LABELS = {
  last_activity: "workspace:hubSortByLastActivity",
  name: "workspace:hubSortByName",
  created: "workspace:hubSortByCreated",
} as const satisfies Record<HubThreadSortBy, string>;

export interface HubThreadsView {
  readonly groupBy: HubThreadGroupBy;
  readonly sortBy: HubThreadSortBy;
  readonly showThumbnails: boolean;
}

export const DEFAULT_HUB_THREADS_VIEW: HubThreadsView = {
  groupBy: "status",
  sortBy: "last_activity",
  showThumbnails: true,
};

function ToolbarRow({ children }: { readonly children: ReactNode }) {
  return (
    <div className="mb-1 flex h-[37px] shrink-0 items-center gap-2 border-b border-hub-line px-2 pt-1 pb-1">
      {children}
    </div>
  );
}

export function HubThreadsToolbar({
  query,
  onQueryChange,
  view,
  onViewChange,
}: {
  readonly query: string;
  readonly onQueryChange: (query: string) => void;
  readonly view: HubThreadsView;
  readonly onViewChange: (view: HubThreadsView) => void;
}) {
  const { t } = useTranslation();
  return (
    <ToolbarRow>
      <label className="hub-threads-search flex h-7 min-w-0 flex-1 cursor-text items-center gap-2 rounded-[8px] bg-hub-field px-2.5">
        <SearchIcon className="size-5 shrink-0 text-hub-ink-2" aria-hidden />
        <input
          type="search"
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          placeholder={t("workspace:hubSearchThreads")}
          aria-label={t("workspace:hubSearchThreads")}
          data-testid="hub-threads-search"
          className="h-full min-w-0 flex-1 bg-transparent font-sans! text-hub text-hub-ink outline-none placeholder:text-hub-ink-3 [&::-webkit-search-cancel-button]:hidden"
        />
        {query.length > 0 ? (
          <button
            type="button"
            aria-label={t("workspace:hubClearSearch")}
            onClick={() => onQueryChange("")}
            className="hub-focus -me-1.5 grid size-5 shrink-0 cursor-pointer place-items-center rounded-[6px] text-hub-ink-2 hover:text-hub-ink"
          >
            <XIcon className="size-4" aria-hidden />
          </button>
        ) : null}
      </label>
      <HubThreadsViewMenu view={view} onViewChange={onViewChange} />
    </ToolbarRow>
  );
}

function HubThreadsViewMenu({
  view,
  onViewChange,
}: {
  readonly view: HubThreadsView;
  readonly onViewChange: (view: HubThreadsView) => void;
}) {
  const { t } = useTranslation();
  const isDefault =
    view.groupBy === DEFAULT_HUB_THREADS_VIEW.groupBy &&
    view.sortBy === DEFAULT_HUB_THREADS_VIEW.sortBy &&
    view.showThumbnails;
  return (
    <Menu>
      <MenuTrigger
        render={
          <HubIconButton
            label={t("workspace:hubDisplayOptions")}
            data-testid="hub-threads-display-menu"
            className="hub-threads-view-button"
          >
            <FilterIcon className="size-[17px]!" aria-hidden />
          </HubIconButton>
        }
      />
      <HubMenuPopup align="end" sideOffset={4} className="hub-threads-menu hub-threads-view-menu">
        <MenuSub>
          <MenuSubTrigger>
            <span>{t("workspace:groupBy")}</span>
            <span className="hub-threads-menu-value">{t(GROUP_BY_LABELS[view.groupBy])}</span>
          </MenuSubTrigger>
          <HubMenuSubPopup
            side="inline-start"
            sideOffset={8}
            alignOffset={-6}
            className="hub-threads-menu hub-threads-view-submenu"
          >
            <MenuRadioGroup
              value={view.groupBy}
              onValueChange={(groupBy: HubThreadGroupBy) => onViewChange({ ...view, groupBy })}
            >
              {Object.entries(GROUP_BY_LABELS).map(([id, labelKey]) => (
                <MenuRadioItem key={id} value={id} closeOnClick>
                  {t(labelKey)}
                </MenuRadioItem>
              ))}
            </MenuRadioGroup>
          </HubMenuSubPopup>
        </MenuSub>
        <MenuSub>
          <MenuSubTrigger>
            <span>{t("workspace:hubSortBy")}</span>
            <span className="hub-threads-menu-value">{t(SORT_BY_LABELS[view.sortBy])}</span>
          </MenuSubTrigger>
          <HubMenuSubPopup
            side="inline-start"
            sideOffset={8}
            alignOffset={-6}
            className="hub-threads-menu hub-threads-view-submenu"
          >
            <MenuRadioGroup
              value={view.sortBy}
              onValueChange={(sortBy: HubThreadSortBy) => onViewChange({ ...view, sortBy })}
            >
              {Object.entries(SORT_BY_LABELS).map(([id, labelKey]) => (
                <MenuRadioItem key={id} value={id} closeOnClick>
                  {t(labelKey)}
                </MenuRadioItem>
              ))}
            </MenuRadioGroup>
          </HubMenuSubPopup>
        </MenuSub>
        <MenuSub>
          <MenuSubTrigger>
            <span className="me-auto">{t("workspace:hubViewShow")}</span>
          </MenuSubTrigger>
          <HubMenuSubPopup
            side="inline-start"
            sideOffset={8}
            alignOffset={-6}
            className="hub-threads-menu hub-threads-view-submenu"
          >
            <MenuCheckboxItem
              checked={view.showThumbnails}
              onCheckedChange={(showThumbnails) => onViewChange({ ...view, showThumbnails })}
            >
              {t("workspace:hubThumbnails")}
            </MenuCheckboxItem>
          </HubMenuSubPopup>
        </MenuSub>
        <MenuSeparator />
        <MenuItem disabled={isDefault} onClick={() => onViewChange(DEFAULT_HUB_THREADS_VIEW)}>
          {t("workspace:hubResetView")}
        </MenuItem>
      </HubMenuPopup>
    </Menu>
  );
}

export function HubThreadsSelectionBar({
  count,
  onResolve,
  onCancel,
}: {
  readonly count: number;
  readonly onResolve: () => void;
  readonly onCancel: () => void;
}) {
  const { t } = useTranslation();
  return (
    <ToolbarRow>
      <span role="status" className="me-auto ps-3 text-hub font-hub-label text-hub-ink">
        {t("workspace:hubSelectedCount", { count })}
      </span>
      <button type="button" className={HUB_SECONDARY_BUTTON_CLASS} onClick={onCancel}>
        {t("common:cancel")}
      </button>
      <button type="button" className={HUB_PRIMARY_BUTTON_CLASS} onClick={onResolve}>
        {t("workspace:hubRowResolve")}
      </button>
    </ToolbarRow>
  );
}
