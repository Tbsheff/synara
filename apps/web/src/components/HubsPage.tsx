import type { ModelSelection, ProjectId, ThreadId } from "@synara/contracts";
import { useNavigate } from "@tanstack/react-router";
import { lazy, Suspense, useRef, useState } from "react";

import { useLocalStorage } from "~/hooks/useLocalStorage";
import { useNowMs } from "~/hooks/useNowMs";
import { useTranslation } from "~/i18n";
import { readHostSession } from "~/lib/hostSession";
import { syncShellSnapshot } from "~/lib/hubActions";
import type { CreatedHub } from "~/lib/hubCreation";
import { SortIcon } from "~/lib/icons";
import { useStore } from "~/store";
import { useProjectAgentSummaries } from "./chat/project/useProjectAgentSummaries";
import "./hub/list.css";
import { HubMenuPopup } from "./hub/HubMenuPopup";
import { HubTooltip } from "./hub/HubTooltip";
import { HUB_PRIMARY_BUTTON_CLASS, HUB_SECONDARY_BUTTON_CLASS } from "./hub/hubStyles";
import { HubDeleteDialog } from "./HubDeleteDialog";
import type { HubMenuProject } from "./HubMenuItems";
import { HubsEmptyState } from "./HubsEmptyState";
import {
  buildHubRows,
  filterHubRows,
  HUBS_PAGE_ICON_BUTTON_CLASS,
  HubsSort,
  sortHubRows,
  type HubsPageProject,
} from "./HubsPage.logic";
import { HubsPageCard } from "./HubsPageCard";
import { HubsPageSearch } from "./HubsPageSearch";
import { NewHubDialog } from "./NewHubDialog";
import { RouteInsetSurface } from "./RouteInsetSurface";
import { RouteSurface, RouteSurfaceHeader } from "./RouteSurface";
import {
  Menu,
  MenuCheckboxItem,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
} from "./ui/menu";

const GroupSettingsDialog = lazy(() =>
  import("./chat/group/GroupSettingsDialog").then((module) => ({
    default: module.GroupSettingsDialog,
  })),
);

const SORT_STORAGE_KEY = "synara:hubs-page-sort:v1";

interface HubSettingsTarget {
  readonly projectId: ProjectId;
  readonly mode: "onboarding" | "edit";
}

export function HubsPage({
  hubs,
  modelSelection,
}: {
  readonly hubs: readonly HubsPageProject[];
  readonly modelSelection: ModelSelection | undefined;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { summariesByProjectId } = useProjectAgentSummaries();
  const sidebarThreadSummaryById = useStore((state) => state.sidebarThreadSummaryById);
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [sort, setSort] = useLocalStorage<HubsSort, HubsSort>(
    SORT_STORAGE_KEY,
    "updated",
    HubsSort,
  );
  const [archivedShown, setArchivedShown] = useState(false);
  const nowMs = useNowMs(true, 60_000);
  const listRef = useRef<HTMLUListElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [creating, setCreating] = useState(false);
  const [settings, setSettings] = useState<HubSettingsTarget | null>(null);
  const [deleting, setDeleting] = useState<HubMenuProject | null>(null);

  const rows = buildHubRows({
    hubs,
    summariesByProjectId,
    threads: Object.values(sidebarThreadSummaryById).filter((thread) => thread !== undefined),
  });
  const visibleRows = sortHubRows(
    filterHubRows(rows, { includeArchived: archivedShown, query }),
    sort,
  );
  const trimmedQuery = query.trim();
  const waitingCount = rows.reduce((total, row) => total + row.waiting.length, 0);
  const settingsHub = settings ? hubs.find((hub) => hub.id === settings.projectId) : undefined;

  const openThread = (threadId: ThreadId) => {
    void navigate({ to: "/$threadId", params: { threadId } });
  };
  const openHub = (projectId: ProjectId, coordinatorThreadId: ThreadId | null) => {
    if (coordinatorThreadId) openThread(coordinatorThreadId);
    else setSettings({ projectId, mode: "onboarding" });
  };
  const openCreatedHub = (hub: CreatedHub) => {
    const session = readHostSession();
    if (!session) return;
    void syncShellSnapshot(session)
      .catch(() => undefined)
      .then(() => {
        if (session.isCurrent()) openHub(hub.projectId, hub.coordinatorThreadId);
      });
  };

  const newHubButton = (
    <button type="button" className={HUB_PRIMARY_BUTTON_CLASS} onClick={() => setCreating(true)}>
      {t("workspace:newHub")}
    </button>
  );

  return (
    <RouteInsetSurface>
      <RouteSurface>
        <div className="flex min-h-0 flex-1 flex-col bg-hub-bg">
          <RouteSurfaceHeader divider={false} />
          <header className="shrink-0 overflow-hidden px-3 [scrollbar-gutter:stable_both-edges] md:px-[22px]">
            <div className="mx-auto flex h-28 w-full max-w-[960px] items-center gap-4 pt-8 pb-12">
              <h1 className="shrink-0 text-hub-xl font-semibold text-hub-ink [font-family:ui-serif,Georgia,serif]">
                {t("common:hubs")}
              </h1>
              {hubs.length > 0 ? (
                <div className="flex min-w-0 flex-1 items-center justify-end">
                  {waitingCount > 0 && !searchOpen ? (
                    <span className="me-3 truncate text-hub-sm font-hub-label text-status-waiting tabular-nums">
                      {t("workspace:hubWaitingCount", { count: waitingCount })}
                    </span>
                  ) : null}
                  <HubsPageSearch
                    inputRef={searchInputRef}
                    query={query}
                    open={searchOpen}
                    onQueryChange={setQuery}
                    onOpenChange={setSearchOpen}
                    onGoToResults={() =>
                      listRef.current?.querySelector<HTMLElement>(".hub-list-open")?.focus()
                    }
                  />
                  <div className="ms-1 me-3 flex">
                    <HubsSortMenu
                      sort={sort}
                      archivedShown={archivedShown}
                      onSortChange={setSort}
                      onArchivedShownChange={setArchivedShown}
                    />
                  </div>
                  {newHubButton}
                </div>
              ) : null}
            </div>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto px-3 pt-1 [scrollbar-gutter:stable_both-edges] md:px-[22px]">
            <div className="mx-auto w-full max-w-[960px]">
              <p role="status" className="sr-only">
                {trimmedQuery
                  ? visibleRows.length > 0
                    ? t("workspace:hubsMatching", {
                        count: visibleRows.length,
                        query: trimmedQuery,
                      })
                    : t("workspace:hubsNoneMatching", { query: trimmedQuery })
                  : null}
              </p>
              {hubs.length === 0 ? (
                <HubsEmptyState action={newHubButton} />
              ) : visibleRows.length > 0 ? (
                <ul
                  ref={listRef}
                  aria-label={t("common:hubs")}
                  className="mb-6 grid grid-cols-[repeat(auto-fill,minmax(min(100%,max(20rem,40%)),1fr))] gap-3"
                  onKeyDown={(event) => {
                    const inMenu = !event.currentTarget.contains(event.target as Node);
                    if (event.key !== "Escape" || !searchOpen || inMenu) return;
                    searchInputRef.current?.focus();
                  }}
                >
                  {visibleRows.map((row) => (
                    <HubsPageCard
                      key={row.hub.id}
                      row={row}
                      nowMs={nowMs}
                      onOpenThread={openThread}
                      onOpenSettings={(projectId, mode) => setSettings({ projectId, mode })}
                      onDelete={setDeleting}
                    />
                  ))}
                </ul>
              ) : (
                <div className="flex flex-col items-center gap-4 px-3 py-12 text-center">
                  <p
                    aria-hidden={trimmedQuery ? true : undefined}
                    className="max-w-80 text-hub font-hub-label text-hub-ink [overflow-wrap:anywhere]"
                  >
                    {trimmedQuery
                      ? t("workspace:hubsNoneMatching", { query: trimmedQuery })
                      : t("workspace:hubsNoneActive")}
                  </p>
                  {trimmedQuery ? null : (
                    <button
                      type="button"
                      className={HUB_SECONDARY_BUTTON_CLASS}
                      onClick={() => setArchivedShown(true)}
                    >
                      {t("workspace:hubsShowArchivedHubs")}
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </RouteSurface>
      <NewHubDialog
        open={creating}
        modelSelection={modelSelection}
        onOpenChange={setCreating}
        onCreated={openCreatedHub}
      />
      <HubDeleteDialog hub={deleting} onClose={() => setDeleting(null)} />
      {settings && settingsHub ? (
        <Suspense fallback={null}>
          <GroupSettingsDialog
            key={settingsHub.id}
            open
            mode={settings.mode}
            projectId={settingsHub.id}
            projectName={settingsHub.name}
            workspacePath={settingsHub.cwd}
            defaultModelSelection={settingsHub.defaultModelSelection ?? null}
            onOpenChange={(open) => {
              if (!open) setSettings(null);
            }}
            onSaved={(overview) => {
              const coordinatorThreadId = overview.config?.coordinatorThreadId;
              if (settings.mode !== "onboarding" || !coordinatorThreadId) return;
              openCreatedHub({ projectId: settingsHub.id, coordinatorThreadId });
            }}
          />
        </Suspense>
      ) : null}
    </RouteInsetSurface>
  );
}

function HubsSortMenu({
  sort,
  archivedShown,
  onSortChange,
  onArchivedShownChange,
}: {
  readonly sort: HubsSort;
  readonly archivedShown: boolean;
  readonly onSortChange: (sort: HubsSort) => void;
  readonly onArchivedShownChange: (shown: boolean) => void;
}) {
  const { t } = useTranslation();
  return (
    <Menu>
      <HubTooltip label={t("workspace:hubsSort")} side="bottom">
        <MenuTrigger className={HUBS_PAGE_ICON_BUTTON_CLASS} aria-label={t("workspace:hubsSort")}>
          <SortIcon />
        </MenuTrigger>
      </HubTooltip>
      <HubMenuPopup align="end" side="bottom" className="hub-check-menu">
        <MenuRadioGroup value={sort} onValueChange={onSortChange}>
          <MenuRadioItem value="updated" closeOnClick>
            {t("workspace:hubsSortUpdated")}
          </MenuRadioItem>
          <MenuRadioItem value="created" closeOnClick>
            {t("workspace:hubSortByCreated")}
          </MenuRadioItem>
          <MenuRadioItem value="name" closeOnClick>
            {t("workspace:hubsSortName")}
          </MenuRadioItem>
        </MenuRadioGroup>
        <MenuSeparator />
        <MenuCheckboxItem
          checked={archivedShown}
          closeOnClick
          onCheckedChange={onArchivedShownChange}
        >
          {t("workspace:hubsShowArchived")}
        </MenuCheckboxItem>
      </HubMenuPopup>
    </Menu>
  );
}
