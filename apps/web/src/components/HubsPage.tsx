import type { ModelSelection, ProjectId, ThreadId } from "@synara/contracts";
import { useNavigate } from "@tanstack/react-router";
import { lazy, Suspense, useState } from "react";

import { useTranslation } from "~/i18n";
import { readHostSession } from "~/lib/hostSession";
import { runHubLifecycleAction, syncShellSnapshot } from "~/lib/hubActions";
import type { CreatedHub } from "~/lib/hubCreation";
import { EllipsisIcon, PlusIcon } from "~/lib/icons";
import { formatRelativeTimeAgo } from "~/lib/relativeTime";
import { cn } from "~/lib/utils";
import { useStore } from "~/store";
import { FOCUS_RING_CLASS_NAME } from "~/touchTargetStyles";
import type { SidebarThreadSummary } from "~/types";
import { ComposerPickerMenuPopup } from "./chat/ComposerPickerMenuPopup";
import { resolveCoordinatorAppearance } from "./chat/group/coordinatorAppearance";
import { useProjectAgentSummaries } from "./chat/project/useProjectAgentSummaries";
import { FilterPillGroup } from "./FilterPillGroup";
import { HubDeleteDialog } from "./HubDeleteDialog";
import { HubMenuItems, type HubMenuProject } from "./HubMenuItems";
import { HubsEmptyState } from "./HubsEmptyState";
import { buildHubRows, filterHubRows, type HubRow, type HubsPageProject } from "./HubsPage.logic";
import { NewHubDialog } from "./NewHubDialog";
import { RouteInsetSurface } from "./RouteInsetSurface";
import { RouteSurface, RouteSurfaceHeader } from "./RouteSurface";
import { SIDEBAR_CONTEXT_MENU_PANEL_CLASS_NAME } from "./sidebarContextMenuStyles";
import { Button } from "./ui/button";
import { IconButton } from "./ui/icon-button";
import { Menu, MenuTrigger } from "./ui/menu";
import { SearchInput } from "./ui/search-input";
import { StatusChip } from "./ui/status-chip";

const GroupSettingsDialog = lazy(() =>
  import("./chat/group/GroupSettingsDialog").then((module) => ({
    default: module.GroupSettingsDialog,
  })),
);

type HubsFilter = "active" | "archived";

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
  const [filter, setFilter] = useState<HubsFilter>("active");
  const [creating, setCreating] = useState(false);
  const [settings, setSettings] = useState<HubSettingsTarget | null>(null);
  const [deleting, setDeleting] = useState<HubMenuProject | null>(null);

  const rows = buildHubRows({
    hubs,
    summariesByProjectId,
    threads: Object.values(sidebarThreadSummaryById).filter((thread) => thread !== undefined),
  });
  const visibleRows = filterHubRows(rows, { archived: filter === "archived", query });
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

  return (
    <RouteInsetSurface>
      <RouteSurface>
        <RouteSurfaceHeader
          trailing={
            <Button size="sm" onClick={() => setCreating(true)}>
              <PlusIcon />
              {t("workspace:newHub")}
            </Button>
          }
        >
          <h1 className="truncate text-ui font-medium">{t("common:hubs")}</h1>
        </RouteSurfaceHeader>
        {hubs.length === 0 ? (
          <HubsEmptyState onCreate={() => setCreating(true)} />
        ) : (
          <main className="min-h-0 flex-1 overflow-y-auto">
            <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 py-6 sm:px-6">
              <SearchInput
                type="search"
                value={query}
                placeholder={t("workspace:hubsSearch")}
                aria-label={t("workspace:hubsSearch")}
                onChange={(event) => setQuery(event.target.value)}
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <FilterPillGroup
                  value={filter}
                  ariaLabel={t("workspace:hubsFilter")}
                  options={[
                    { value: "active", label: t("workspace:hubsActive") },
                    { value: "archived", label: t("workspace:hubsArchivedTab") },
                  ]}
                  onChange={setFilter}
                />
                {waitingCount > 0 ? (
                  <StatusChip dotClassName="bg-status-waiting" className="text-muted-foreground">
                    {t("workspace:hubWaitingCount", { count: waitingCount })}
                  </StatusChip>
                ) : null}
              </div>
              {visibleRows.length > 0 ? (
                <ul className="divide-y divide-border/60 rounded-xl border border-border">
                  {visibleRows.map((row) => (
                    <HubsPageRow
                      key={row.hub.id}
                      row={row}
                      onOpenHub={openHub}
                      onOpenThread={openThread}
                      onOpenSettings={(projectId, mode) => setSettings({ projectId, mode })}
                      onDelete={setDeleting}
                    />
                  ))}
                </ul>
              ) : (
                <p className="py-10 text-center text-ui text-muted-foreground">
                  {t(emptyListMessageKey(query, filter))}
                </p>
              )}
            </div>
          </main>
        )}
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

function emptyListMessageKey(query: string, filter: HubsFilter) {
  if (query.trim()) return "workspace:hubsNoMatch";
  return filter === "archived" ? "workspace:hubsNoneArchived" : "workspace:hubsNoneActive";
}

function HubsPageRow({
  row,
  onOpenHub,
  onOpenThread,
  onOpenSettings,
  onDelete,
}: {
  readonly row: HubRow;
  readonly onOpenHub: (projectId: ProjectId, coordinatorThreadId: ThreadId | null) => void;
  readonly onOpenThread: (threadId: ThreadId) => void;
  readonly onOpenSettings: (projectId: ProjectId, mode: "onboarding" | "edit") => void;
  readonly onDelete: (hub: HubMenuProject) => void;
}) {
  const { t } = useTranslation();
  const { hub, summary, archived, waiting } = row;
  const appearance = resolveCoordinatorAppearance({
    coordinatorIcon: summary?.coordinatorIcon,
    coordinatorColor: summary?.coordinatorColor,
  });
  return (
    <li className="px-3 py-2.5">
      <div className="flex items-center gap-3">
        <appearance.Icon className={cn("size-4 shrink-0", appearance.iconClassName)} aria-hidden />
        <button
          type="button"
          disabled={archived}
          className={cn(
            "min-w-0 flex-1 rounded-md text-start enabled:cursor-pointer",
            FOCUS_RING_CLASS_NAME,
          )}
          aria-label={t("workspace:open", { value0: hub.name })}
          onClick={() => onOpenHub(hub.id, summary?.coordinatorThreadId ?? null)}
        >
          <span className="block truncate text-ui font-medium">{hub.name}</span>
          <span className="flex flex-wrap items-center gap-x-2 text-ui-sm text-muted-foreground">
            <HubState row={row} />
            <span>{t("workspace:hubThreadCount", { count: row.threadCount })}</span>
            {row.lastActivityAt ? <span>{formatRelativeTimeAgo(row.lastActivityAt)}</span> : null}
          </span>
        </button>
        {archived ? (
          <Button
            size="sm"
            variant="outline"
            aria-label={t("workspace:unarchive", { value0: hub.name })}
            onClick={() => void runHubLifecycleAction("unarchive", hub)}
          >
            {t("workspace:detail_unarchive")}
          </Button>
        ) : null}
        <Menu keepOpenOnSubmenuInteraction>
          <IconButton
            render={<MenuTrigger />}
            label={t("workspace:hubActionsFor", { name: hub.name })}
          >
            <EllipsisIcon />
          </IconButton>
          <ComposerPickerMenuPopup
            align="end"
            side="bottom"
            className={SIDEBAR_CONTEXT_MENU_PANEL_CLASS_NAME}
          >
            <HubMenuItems
              hub={hub}
              summary={summary}
              onOpenSettings={onOpenSettings}
              onDelete={onDelete}
            />
          </ComposerPickerMenuPopup>
        </Menu>
      </div>
      {waiting.length > 0 ? (
        <ul className="mt-1.5 ms-7 grid gap-0.5">
          {waiting.map((thread) => (
            <li key={thread.id}>
              <button
                type="button"
                className={cn(
                  "flex w-full min-w-0 cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-start text-ui-sm hover:bg-[var(--color-background-button-secondary-hover)]",
                  FOCUS_RING_CLASS_NAME,
                )}
                onClick={() => onOpenThread(thread.id)}
              >
                <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-status-waiting" />
                <span className="min-w-0 flex-1 truncate">{thread.title}</span>
                <span className="shrink-0 text-muted-foreground">
                  {t(waitingReasonKey(thread))}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

function waitingReasonKey(thread: SidebarThreadSummary) {
  if (thread.hasPendingApprovals) return "workspace:hubReviewPermission";
  return thread.hasPendingUserInput ? "workspace:hubAnswerQuestion" : "workspace:hubReviewThread";
}

function HubState({ row }: { readonly row: HubRow }) {
  const { t } = useTranslation();
  if (row.archived) return null;
  if (!row.summary?.configured) return <span>{t("workspace:hubNotSetUp")}</span>;
  if (row.summary.pausedAt != null) return <span>{t("workspace:hubPaused")}</span>;
  if (row.summary.coordinatorStatus !== "running") return null;
  return (
    <StatusChip dotClassName="bg-status-working" pulse>
      {t("workspace:status_working")}
    </StatusChip>
  );
}
