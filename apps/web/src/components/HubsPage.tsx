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
                  <StatusChip
                    dotClassName="bg-status-waiting"
                    className="whitespace-nowrap font-medium tabular-nums text-foreground/85"
                  >
                    {t("workspace:hubWaitingCount", { count: waitingCount })}
                  </StatusChip>
                ) : null}
              </div>
              {visibleRows.length > 0 ? (
                <ul className="divide-y divide-border/70 overflow-hidden rounded-xl border border-border bg-card/40">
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
  const hasWaiting = waiting.length > 0 && !archived;
  const configured = summary?.configured === true;
  const hasStateChip =
    !archived &&
    (!configured || summary.pausedAt != null || summary.coordinatorStatus === "running");

  return (
    <li
      className={cn(
        "px-2 py-2 transition-colors duration-150",
        hasWaiting && "bg-[color-mix(in_srgb,var(--status-waiting)_4.5%,transparent)]",
      )}
    >
      <div className="flex min-w-0 items-center gap-2">
        <button
          type="button"
          disabled={archived}
          className={cn(
            "flex min-w-0 flex-1 items-center gap-3 rounded-lg px-2 py-1.5 text-start transition-colors duration-150 enabled:cursor-pointer enabled:hover:bg-[var(--color-background-button-secondary-hover)]",
            FOCUS_RING_CLASS_NAME,
          )}
          aria-label={t("workspace:open", { value0: hub.name })}
          onClick={() => onOpenHub(hub.id, summary?.coordinatorThreadId ?? null)}
        >
          <span
            aria-hidden
            className={cn(
              "relative flex size-8 shrink-0 items-center justify-center rounded-lg",
              hasWaiting
                ? "bg-[color-mix(in_srgb,var(--status-waiting)_12%,transparent)] shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--status-waiting)_30%,transparent)]"
                : "bg-[color-mix(in_srgb,var(--foreground)_4%,transparent)] shadow-[inset_0_0_0_1px_var(--border)]",
            )}
          >
            <appearance.Icon
              className={cn("size-4 shrink-0", appearance.iconClassName || "text-foreground/80")}
              aria-hidden
            />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-ui font-medium text-foreground">{hub.name}</span>
            <span className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-ui-sm tabular-nums text-muted-foreground">
              <HubState row={row} />
              {configured ? (
                <>
                  {hasStateChip ? (
                    <span aria-hidden className="text-muted-foreground/50">
                      ·
                    </span>
                  ) : null}
                  <span>{t("workspace:hubThreadCount", { count: row.threadCount })}</span>
                </>
              ) : null}
              {row.lastActivityAt ? (
                <>
                  <span aria-hidden className="text-muted-foreground/50">
                    ·
                  </span>
                  <span>{formatRelativeTimeAgo(row.lastActivityAt)}</span>
                </>
              ) : null}
            </span>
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
        <ul className="mt-1 ms-11 flex min-w-0 flex-col gap-0.5 pe-1">
          {waiting.map((thread) => (
            <li key={thread.id} className="min-w-0">
              <button
                type="button"
                className={cn(
                  "flex w-full min-w-0 cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-start text-ui-sm transition-colors duration-150 hover:bg-[var(--color-background-button-secondary-hover)]",
                  FOCUS_RING_CLASS_NAME,
                )}
                onClick={() => onOpenThread(thread.id)}
              >
                <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-status-waiting" />
                <span className="min-w-0 flex-1 truncate text-foreground">{thread.title}</span>
                <span className="shrink-0 whitespace-nowrap text-ui-xs font-medium text-muted-foreground">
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
