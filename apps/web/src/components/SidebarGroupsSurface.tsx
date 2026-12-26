import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { ModelSelection, ProjectId, ThreadId } from "@synara/contracts";

import { findLegacyStudioContainerForAdoption } from "../lib/groupProjects";
import { runHubLifecycleAction } from "../lib/hubActions";
import { HubIcon, NewThreadIcon, SettingsIcon } from "../lib/icons";
import { newCommandId } from "../lib/utils";
import { readNativeApi } from "../nativeApi";
import { usePinnedProjectAgentsStore } from "../pinnedProjectAgentsStore";
import { useStore } from "../store";
import type { SidebarThreadSummary } from "../types";
import { cn } from "../lib/utils";
import { useWorkspacePathsStore } from "../workspacePathsStore";

import { resolveSidebarProjectRowLabel, type SidebarDerivedProjectData } from "./Sidebar.logic";
import { ChatSortMenu, type ThreadSortMenuProps } from "./Sidebar";
import { SidebarIconButton } from "./SidebarIconButton";
import { SidebarLeadingIcon } from "./SidebarLeadingIcon";
import { SidebarCollapsibleSection } from "./SidebarListSection";
import { SidebarPrimaryAction } from "./SidebarPrimaryAction";
import { SidebarSectionToolbar } from "./SidebarSectionToolbar";
import { ThreadPinToggleButton } from "./ThreadPinToggleButton";
import {
  resolveGroupCoordinatorRowLabel,
  resolveGroupsListEmptyState,
} from "./SidebarGroupsSurface.logic";
import { resolveCoordinatorAppearance } from "./chat/group/coordinatorAppearance";
import {
  createGroupNeedsAttentionSelector,
  type GroupNeedsAttentionGroup,
} from "./chat/project/groupOverview.logic";
import { useProjectAgentSummaries } from "./chat/project/useProjectAgentSummaries";
import { DisclosureChevron } from "./ui/DisclosureChevron";
import {
  SidebarGroup,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
} from "./ui/sidebar";
import { DisclosureRegion } from "./ui/DisclosureRegion";
import { NewHubDialog } from "./NewHubDialog";
import type { Project } from "../types";
import {
  sidebarHoverRevealHideClassName,
  SIDEBAR_HEADER_LEADING_ACTION_CLASS_NAME,
  SIDEBAR_HEADER_LEADING_ACTION_REVEAL_CLASS_NAME,
  SIDEBAR_HEADER_ROW_CLASS_NAME,
  SIDEBAR_NESTED_LIST_GAP_CLASS_NAME,
  SIDEBAR_NESTED_LIST_OFFSET_CLASS_NAME,
  SIDEBAR_PROJECT_NAME_CLASS_NAME,
  SIDEBAR_ROW_LABEL_TEXT_CLASS_NAME,
  SIDEBAR_EMPTY_STATE_CLASS_NAME,
} from "../sidebarRowStyles";
import { useTranslation } from "~/i18n";

const HUB_ROW_TOOLBAR_RESERVE_CLASS_NAME =
  "pr-[3.25rem] md:pr-0 md:group-hover/project-header:pr-[3.25rem] md:project-header-focus:pr-[3.25rem]";

// Rename fires once per project per session; inFlight only dedupes the outstanding call, so a failure retries on the next snapshot.
const studioAdoptionDispatchedIds = new Set<string>();
const studioAdoptionInFlightIds = new Set<string>();

// Browser tests remount the surface inside one test; the module-level set otherwise leaks "already dispatched" across mounts.
export function resetStudioAdoptionDispatchedIdsForTests(): void {
  studioAdoptionDispatchedIds.clear();
  studioAdoptionInFlightIds.clear();
}

function GroupRowStatusDot({
  needsAttention,
  running,
}: {
  readonly needsAttention: boolean;
  readonly running: boolean;
}) {
  const { t } = useTranslation();
  if (needsAttention) {
    return (
      <span className="ml-auto flex shrink-0 items-center">
        <span
          className="mr-0.5 size-1.5 shrink-0 rounded-full bg-status-waiting"
          aria-hidden
          title={t("workspace:aThreadNeedsYou")}
        />
        <span className="sr-only">{t("workspace:aThreadNeedsYou")}</span>
      </span>
    );
  }
  if (!running) {
    return null;
  }
  return (
    <span className="ml-auto flex shrink-0 items-center">
      <span
        className="mr-0.5 size-1.5 shrink-0 animate-pulse rounded-full bg-status-working motion-reduce:animate-none"
        aria-hidden
        title={t("workspace:status_working")}
      />
      <span className="sr-only">{t("workspace:status_working")}</span>
    </span>
  );
}

function GroupRowExpandToggle({
  hasGroupThreads,
  expanded,
  groupLabel,
  onToggle,
}: {
  readonly hasGroupThreads: boolean;
  readonly expanded: boolean;
  readonly groupLabel: string;
  readonly onToggle: () => void;
}) {
  const { t } = useTranslation();
  const toggleLabel = expanded ? t("workspace:hideThreads") : t("workspace:showThreads");
  return (
    <button
      type="button"
      className={cn(
        SIDEBAR_HEADER_LEADING_ACTION_CLASS_NAME,
        SIDEBAR_ROW_LABEL_TEXT_CLASS_NAME,
        hasGroupThreads
          ? cn(
              SIDEBAR_HEADER_LEADING_ACTION_REVEAL_CLASS_NAME,
              "pointer-events-auto opacity-100 md:pointer-events-none md:opacity-0",
            )
          : "invisible",
      )}
      aria-label={t("workspace:in2", {
        value0: toggleLabel,
        value1: groupLabel,
      })}
      aria-expanded={expanded}
      tabIndex={hasGroupThreads ? 0 : -1}
      onMouseDown={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onToggle();
      }}
    >
      <DisclosureChevron open={expanded} className="size-3.5 shrink-0" />
    </button>
  );
}

function GroupRowOverlayToolbar({
  configured,
  pinned,
  groupLabel,
  onTogglePinned,
  onOpenSettings,
}: {
  readonly configured: boolean;
  readonly pinned: boolean;
  readonly groupLabel: string;
  readonly onTogglePinned: () => void;
  readonly onOpenSettings: () => void;
}) {
  const { t } = useTranslation();
  if (!configured) {
    return null;
  }
  return (
    <SidebarSectionToolbar placement="overlay" revealOnHover>
      <ThreadPinToggleButton
        pinned={pinned}
        presentation="inline"
        targetLabel="coordinator"
        toneClassName="text-[var(--color-text-foreground-tertiary)]"
        onToggle={(event) => {
          event.preventDefault();
          event.stopPropagation();
          onTogglePinned();
        }}
      />
      <SidebarIconButton
        icon={SettingsIcon}
        label={t("workspace:hubSettingsFor", { value0: groupLabel })}
        tooltip={t("workspace:hubSettings")}
        tooltipSide="top"
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          onOpenSettings();
        }}
      />
    </SidebarSectionToolbar>
  );
}

function deriveGroupRowViewModel(input: {
  readonly project: Project;
  readonly projectSidebarData: SidebarDerivedProjectData | undefined;
  readonly coordinatorSummary: ReturnType<
    typeof useProjectAgentSummaries
  >["summariesByProjectId"] extends ReadonlyMap<ProjectId, infer S>
    ? S | null
    : never;
  readonly pinnedProjectAgentIdSet: ReadonlySet<ProjectId>;
  readonly sidebarThreadSummaryById: Readonly<Record<string, SidebarThreadSummary | undefined>>;
  readonly visualActiveThreadId: ThreadId | null;
  readonly groupNeedsAttention: ReadonlySet<ProjectId>;
}) {
  const { project, projectSidebarData, coordinatorSummary } = input;
  const groupLabel = resolveSidebarProjectRowLabel(project);
  const coordinatorConfigured = coordinatorSummary?.configured === true;
  const coordinatorThreadId = coordinatorSummary?.coordinatorThreadId ?? null;
  const coordinatorRowLabel = resolveGroupCoordinatorRowLabel({
    configured: coordinatorConfigured,
    coordinatorName: coordinatorSummary?.coordinatorName,
    groupName: groupLabel,
    remoteName: project.remoteName,
    threadTitle:
      coordinatorThreadId != null
        ? input.sidebarThreadSummaryById[coordinatorThreadId]?.title
        : null,
  });
  return {
    groupLabel,
    displayLabel: coordinatorConfigured ? coordinatorRowLabel : groupLabel,
    coordinatorConfigured,
    coordinatorThreadId,
    coordinatorRowLabel,
    coordinatorPinned: coordinatorConfigured && input.pinnedProjectAgentIdSet.has(project.id),
    coordinatorThreadActive:
      coordinatorConfigured && coordinatorThreadId === input.visualActiveThreadId,
    coordinatorAppearance: resolveCoordinatorAppearance({
      coordinatorIcon: coordinatorSummary?.coordinatorIcon,
      coordinatorColor: coordinatorSummary?.coordinatorColor,
    }),
    groupThreadEntries: projectSidebarData?.visibleEntries ?? [],
    orderedProjectThreadIds: projectSidebarData?.orderedProjectThreadIds ?? [],
    hasGroupThreads: (projectSidebarData?.allProjectThreadCount ?? 0) > 0,
    needsAttention: input.groupNeedsAttention.has(project.id),
    coordinatorRunning:
      coordinatorConfigured && coordinatorSummary?.coordinatorStatus === "running",
  };
}

export function SidebarGroupsSurface({
  groupProjects,
  remoteProjects,
  projectSidebarDataById,
  threadsHydrated,
  visualActiveThreadId,
  threadSortMenuProps,
  renderThreadRow,
  renderListSectionHeader,
  renderPinnedThreadsSection,
  onCreated,
  onBrowseHubs,
  browsingHubs,
  defaultModelSelection,
  onOpenThread,
  onOpenGroupSettings,
  onProjectContextMenu,
}: {
  readonly groupProjects: readonly Project[];
  readonly remoteProjects?: readonly ReactNode[];
  readonly projectSidebarDataById: ReadonlyMap<ProjectId, SidebarDerivedProjectData>;
  readonly threadsHydrated: boolean;
  readonly visualActiveThreadId: ThreadId | null;
  readonly threadSortMenuProps: ThreadSortMenuProps;
  readonly renderThreadRow: (
    thread: SidebarThreadSummary,
    orderedProjectThreadIds: readonly ThreadId[],
    topLevel?: boolean,
    projectContextLabel?: string,
  ) => ReactNode;
  readonly renderListSectionHeader: (label: string, toolbar: ReactNode) => ReactNode;
  readonly renderPinnedThreadsSection: () => ReactNode;
  readonly onCreated?: (threadId: ThreadId) => void;
  readonly onBrowseHubs?: () => void;
  readonly browsingHubs?: boolean;
  readonly defaultModelSelection?: ModelSelection;
  readonly onOpenThread: (threadId: ThreadId) => void;
  readonly onOpenGroupSettings: (projectId: ProjectId, mode: "onboarding" | "edit") => void;
  readonly onProjectContextMenu: (projectId: ProjectId, position: { x: number; y: number }) => void;
}) {
  const { t } = useTranslation();

  const homeDir = useWorkspacePathsStore((store) => store.homeDir);
  const chatWorkspaceRoot = useWorkspacePathsStore((store) => store.chatWorkspaceRoot);
  const studioWorkspaceRoot = useWorkspacePathsStore((store) => store.studioWorkspaceRoot);
  const groupsWorkspaceRoot = useWorkspacePathsStore((store) => store.groupsWorkspaceRoot);
  const toggleProject = useStore((store) => store.toggleProject);
  const projects = useStore((store) => store.projects);
  const sidebarThreadSummaryById = useStore((store) => store.sidebarThreadSummaryById);
  const { summariesByProjectId } = useProjectAgentSummaries();
  const projectLabelById = useMemo(() => {
    const map = new Map<ProjectId, string>();
    for (const project of projects) {
      map.set(project.id, resolveSidebarProjectRowLabel(project));
    }
    return map;
  }, [projects]);
  const attentionGroups = useMemo(() => {
    const groups = new Map<ProjectId, GroupNeedsAttentionGroup>();
    for (const project of groupProjects) {
      const summary = summariesByProjectId.get(project.id);
      groups.set(project.id, {
        projectId: project.id,
        coordinatorThreadId: summary?.coordinatorThreadId ?? null,
        memberThreadIds: new Set(summary?.memberThreadIds ?? []),
        needsYouThreadIds: new Set(summary?.needsYouThreadIds ?? []),
      });
    }
    return groups;
  }, [groupProjects, summariesByProjectId]);
  const selectGroupNeedsAttention = useMemo(
    () => createGroupNeedsAttentionSelector({ groups: attentionGroups }),
    [attentionGroups],
  );
  const groupNeedsAttention = useStore(selectGroupNeedsAttention);
  const pinnedProjectAgentIds = usePinnedProjectAgentsStore((store) => store.pinnedProjectAgentIds);
  const pinnedProjectAgentIdSet = new Set(pinnedProjectAgentIds);
  const toggleProjectAgentPinned = usePinnedProjectAgentsStore(
    (store) => store.toggleProjectAgentPinned,
  );
  const [newGroupDialogOpen, setNewGroupDialogOpen] = useState(false);
  const [archivedGroupsOpen, setArchivedGroupsOpen] = useState(false);

  const activeGroups = groupProjects.filter(
    (project) => summariesByProjectId.get(project.id)?.archivedAt == null,
  );
  const archivedGroups = groupProjects.filter(
    (project) => summariesByProjectId.get(project.id)?.archivedAt != null,
  );

  // threadsHydrated doubles as the connected-api signal, so adoption retries once the transport is live instead of returning on a null api.
  useEffect(() => {
    if (!threadsHydrated) {
      return;
    }
    const legacy = findLegacyStudioContainerForAdoption(groupProjects, {
      homeDir,
      chatWorkspaceRoot,
      studioWorkspaceRoot,
      groupsWorkspaceRoot,
    });
    if (
      !legacy ||
      studioAdoptionDispatchedIds.has(legacy.id) ||
      studioAdoptionInFlightIds.has(legacy.id)
    ) {
      return;
    }
    const api = readNativeApi();
    if (!api) {
      return;
    }
    studioAdoptionInFlightIds.add(legacy.id);
    void api.orchestration
      .dispatchCommand({
        type: "project.meta.update",
        commandId: newCommandId(),
        projectId: legacy.id,
        title: t("common:hubs"),
      })
      .then(() => {
        studioAdoptionDispatchedIds.add(legacy.id);
      })
      .catch(() => {
        // Leave unmarked: a transient failure retries on the next snapshot.
      })
      .finally(() => {
        studioAdoptionInFlightIds.delete(legacy.id);
      });
  }, [
    chatWorkspaceRoot,
    groupProjects,
    groupsWorkspaceRoot,
    homeDir,
    studioWorkspaceRoot,
    t,
    threadsHydrated,
  ]);

  const emptyState = resolveGroupsListEmptyState({
    threadsHydrated,
    groupCount: groupProjects.length,
  });

  return (
    <>
      <SidebarGroup className="px-1.5 pt-1 pb-1.5">
        <SidebarMenu className="gap-0.5">
          <SidebarPrimaryAction
            icon={NewThreadIcon}
            iconClassName="size-3.5"
            label={t("workspace:newHub")}
            // The /hubs route gates on the same root; without it createGroupProject can only fail, so hold the action off.
            disabled={!groupsWorkspaceRoot}
            onClick={() => {
              setNewGroupDialogOpen(true);
            }}
          />
          {onBrowseHubs ? (
            <SidebarPrimaryAction
              icon={HubIcon}
              iconClassName="size-3.5"
              label={t("workspace:hubsAll")}
              active={browsingHubs === true}
              onClick={onBrowseHubs}
            />
          ) : null}
        </SidebarMenu>
      </SidebarGroup>
      <SidebarGroup className="px-1.5 py-1.5">
        {renderPinnedThreadsSection()}
        {renderListSectionHeader("Hubs", <ChatSortMenu {...threadSortMenuProps} />)}
        <SidebarMenu className="gap-2">
          {activeGroups.length > 0 ? (
            activeGroups.map((project) => {
              const row = deriveGroupRowViewModel({
                project,
                projectSidebarData: projectSidebarDataById.get(project.id),
                coordinatorSummary: summariesByProjectId.get(project.id) ?? null,
                pinnedProjectAgentIdSet,
                sidebarThreadSummaryById,
                visualActiveThreadId,
                groupNeedsAttention,
              });
              const CoordinatorGlyph = row.coordinatorAppearance.Icon;
              const activateCoordinatorRow = () => {
                if (row.coordinatorConfigured && row.coordinatorThreadId) {
                  onOpenThread(row.coordinatorThreadId);
                  return;
                }
                onOpenGroupSettings(project.id, "onboarding");
              };
              return (
                <SidebarMenuItem key={project.id} className="rounded-md">
                  <div className="group/collapsible">
                    <div className="group/project-header relative">
                      <SidebarMenuButton
                        size="sm"
                        isActive={row.coordinatorThreadActive}
                        data-thread-selection-safe
                        className={cn(
                          SIDEBAR_HEADER_ROW_CLASS_NAME,
                          "cursor-pointer hover:bg-[var(--sidebar-accent)] group-hover/project-header:bg-[var(--sidebar-accent)] group-hover/project-header:text-[var(--sidebar-accent-foreground)]",
                          row.coordinatorThreadActive ? "bg-[var(--sidebar-accent)]" : null,
                        )}
                        aria-label={
                          row.coordinatorConfigured
                            ? t("workspace:open", { value0: row.coordinatorRowLabel })
                            : t("workspace:setUpCoordinatorFor", { value0: row.groupLabel })
                        }
                        onClick={activateCoordinatorRow}
                        onContextMenu={(event) => {
                          event.preventDefault();
                          onProjectContextMenu(project.id, {
                            x: event.clientX,
                            y: event.clientY,
                          });
                        }}
                      >
                        <SidebarLeadingIcon
                          size="sm"
                          tone={SIDEBAR_ROW_LABEL_TEXT_CLASS_NAME}
                          className={
                            row.hasGroupThreads
                              ? cn(
                                  "invisible md:visible",
                                  sidebarHoverRevealHideClassName("project-header"),
                                )
                              : undefined
                          }
                        >
                          <CoordinatorGlyph
                            className={cn("size-4", row.coordinatorAppearance.iconClassName)}
                          />
                        </SidebarLeadingIcon>
                        <div
                          className={cn(
                            "flex min-w-0 flex-1 items-center gap-2 overflow-hidden transition-[padding] duration-150 ease-out",
                            row.coordinatorConfigured ? HUB_ROW_TOOLBAR_RESERVE_CLASS_NAME : null,
                          )}
                        >
                          <span
                            className={cn(
                              SIDEBAR_PROJECT_NAME_CLASS_NAME,
                              row.needsAttention || row.coordinatorThreadActive
                                ? "font-medium"
                                : null,
                            )}
                          >
                            {row.displayLabel}
                          </span>
                          <GroupRowStatusDot
                            needsAttention={row.needsAttention}
                            running={row.coordinatorRunning}
                          />
                        </div>
                        {row.coordinatorConfigured ? null : (
                          <span className="shrink-0 text-ui-xs text-[var(--color-text-foreground-tertiary)]">
                            {t("computer:setUp")}
                          </span>
                        )}
                      </SidebarMenuButton>
                      <GroupRowExpandToggle
                        hasGroupThreads={row.hasGroupThreads}
                        expanded={project.expanded}
                        groupLabel={row.groupLabel}
                        onToggle={() => toggleProject(project.id)}
                      />
                      <GroupRowOverlayToolbar
                        configured={row.coordinatorConfigured}
                        pinned={row.coordinatorPinned}
                        groupLabel={row.groupLabel}
                        onTogglePinned={() => toggleProjectAgentPinned(project.id)}
                        onOpenSettings={() => onOpenGroupSettings(project.id, "edit")}
                      />
                    </div>
                    <DisclosureRegion
                      open={project.expanded}
                      className={SIDEBAR_NESTED_LIST_OFFSET_CLASS_NAME}
                    >
                      <SidebarMenuSub
                        className={cn(
                          "mx-0 my-0 w-full translate-x-0 border-l-0 px-0 py-0",
                          SIDEBAR_NESTED_LIST_GAP_CLASS_NAME,
                        )}
                      >
                        {row.groupThreadEntries.map((entry) =>
                          renderThreadRow(
                            entry.thread,
                            row.orderedProjectThreadIds,
                            false,
                            entry.thread.projectId !== project.id
                              ? (projectLabelById.get(entry.thread.projectId) ?? undefined)
                              : undefined,
                          ),
                        )}
                      </SidebarMenuSub>
                    </DisclosureRegion>
                  </div>
                </SidebarMenuItem>
              );
            })
          ) : !remoteProjects?.length ? (
            <div className={SIDEBAR_EMPTY_STATE_CLASS_NAME}>
              {emptyState === "loading" ? t("workspace:loadingHubs") : t("common:noHubsYet")}
            </div>
          ) : null}
          {remoteProjects}
        </SidebarMenu>
        {archivedGroups.length > 0 ? (
          <SidebarCollapsibleSection
            label={t("workspace:archivedHubs")}
            open={archivedGroupsOpen}
            onToggle={() => setArchivedGroupsOpen((open) => !open)}
            className="pt-3"
          >
            <SidebarMenuSub
              className={cn(
                "mx-0 my-0 w-full translate-x-0 border-l-0 px-0 py-0",
                SIDEBAR_NESTED_LIST_GAP_CLASS_NAME,
              )}
            >
              {archivedGroups.map((project) => {
                const ArchivedGlyph = resolveCoordinatorAppearance({
                  coordinatorIcon: summariesByProjectId.get(project.id)?.coordinatorIcon,
                }).Icon;
                return (
                  <SidebarMenuSubItem
                    key={project.id}
                    className="group/archived-row relative w-full"
                  >
                    <SidebarMenuSubButton
                      render={<div role="button" tabIndex={0} />}
                      size="sm"
                      className={cn("text-muted-foreground", SIDEBAR_ROW_LABEL_TEXT_CLASS_NAME)}
                      aria-label={t("workspace:archivedHub", {
                        value0: resolveSidebarProjectRowLabel(project),
                      })}
                      onContextMenu={(event) => {
                        event.preventDefault();
                        onProjectContextMenu(project.id, {
                          x: event.clientX,
                          y: event.clientY,
                        });
                      }}
                    >
                      <ArchivedGlyph className="size-3.5 shrink-0" />
                      <span className="min-w-0 flex-1 truncate">
                        {resolveSidebarProjectRowLabel(project)}
                      </span>
                    </SidebarMenuSubButton>
                    <button
                      type="button"
                      className={cn(
                        "sidebar-icon-button absolute right-1.5 top-1/2 z-20 -translate-y-1/2 cursor-pointer rounded-sm px-1 text-ui-xs text-muted-foreground transition-opacity hover:text-foreground focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring",
                        "pointer-events-none opacity-0 md:group-hover/archived-row:pointer-events-auto md:group-hover/archived-row:opacity-100 focus-visible:pointer-events-auto focus-visible:opacity-100",
                      )}
                      aria-label={t("workspace:unarchive", {
                        value0: resolveSidebarProjectRowLabel(project),
                      })}
                      onClick={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        void runHubLifecycleAction("unarchive", project);
                      }}
                    >
                      {t("workspace:detail_unarchive")}
                    </button>
                  </SidebarMenuSubItem>
                );
              })}
            </SidebarMenuSub>
          </SidebarCollapsibleSection>
        ) : null}
      </SidebarGroup>
      <NewHubDialog
        open={newGroupDialogOpen}
        modelSelection={defaultModelSelection}
        onOpenChange={setNewGroupDialogOpen}
        onCreated={({ projectId, coordinatorThreadId }) => {
          if (coordinatorThreadId) (onCreated ?? onOpenThread)(coordinatorThreadId);
          else onOpenGroupSettings(projectId, "onboarding");
        }}
      />
    </>
  );
}
