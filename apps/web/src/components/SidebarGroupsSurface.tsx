// FILE: SidebarGroupsSurface.tsx
// Purpose: Groups sidebar surface — a "New group" action plus one expandable row per
//          group container (coordinator row first, then the group's chats). Threads in a
//          group are started by its coordinator. Replaces the old flat Studio list.
// Layer: Web component
// Exports: SidebarGroupsSurface

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { MATE_NAME_MAX_LENGTH, MATE_ROLE_MAX_LENGTH, type Mate } from "@synara/contracts";
import { useMatesStore } from "../mates/matesStore";
import {
  blankMateEditorForm,
  mateCreateInput,
  mateEditorIssue,
  type MateEditorForm,
} from "./mates/editor/mateEditor.logic";
import { AutonomyField, MateFieldRows, ProjectsField } from "./mates/editor/MateFields";
import { useMateProjects } from "./mates/editor/useMateProjects";
import { Input } from "./ui/input";
import { Switch } from "./ui/switch";
import { Badge } from "./ui/badge";
import { Textarea } from "./ui/textarea";
import {
  buildGroupConfigureInput,
  buildGroupSettingsBaseline,
  GROUP_NAME_MAX_CHARS,
} from "./chat/group/groupSettingsDialog.logic";
import type { ModelSelection, ProjectId, ThreadId } from "@synara/contracts";

import { createGroupProject, findLegacyStudioContainerForAdoption } from "../lib/groupProjects";
import { AddPlusIcon, SettingsIcon } from "../lib/icons";
import { newCommandId, newProjectId } from "../lib/utils";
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
import {
  useProjectAgentSummaries,
  useProjectAgentSummariesStore,
} from "./chat/project/useProjectAgentSummaries";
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
import { RenameDialog } from "./RenameDialog";
import { toastManager } from "./ui/toast";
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

// The hub row's hover toolbar holds two actions (pin, settings); only the truncating
// name yields to it, so the trailing status fades in place instead of sliding.
const HUB_ROW_TOOLBAR_RESERVE_CLASS_NAME =
  "group-hover/project-header:pr-[3.25rem] project-header-focus:pr-[3.25rem]";

// Rename fires once per project per session; the effect re-runs on every snapshot
// while the server has not yet echoed the new title. `inFlight` only dedupes the
// outstanding call — an id moves into the done set once the dispatch resolves, so a
// transient failure retries on the next snapshot instead of being swallowed.
const studioAdoptionDispatchedIds = new Set<string>();
const studioAdoptionInFlightIds = new Set<string>();

// Browser tests remount the surface inside one test and must start from a clean
// slate — the module-level set otherwise leaks "already dispatched" across mounts.
export function resetStudioAdoptionDispatchedIdsForTests(): void {
  studioAdoptionDispatchedIds.clear();
  studioAdoptionInFlightIds.clear();
}

async function unarchiveGroup(projectId: ProjectId) {
  const api = readNativeApi();
  if (!api?.projectAgent) return;
  const overview = await api.projectAgent
    .unarchiveGroup({ requestId: crypto.randomUUID(), projectId })
    .catch(() => null);
  if (overview) {
    useProjectAgentSummariesStore.getState().applyOverview(overview);
  }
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
  handoffRows,
  onNewCaptain,
  handoffActions,
  adoptLegacy = true,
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
  readonly renderListSectionHeader: (
    label: string,
    toolbar: ReactNode,
    options?: { revealOnHover?: boolean },
  ) => ReactNode;
  readonly handoffRows?: ReactNode;
  readonly onNewCaptain: () => void;
  readonly handoffActions?: ReactNode;
  readonly adoptLegacy?: boolean;
  readonly onOpenThread: (threadId: ThreadId) => void;
  readonly onOpenGroupSettings: (
    projectId: ProjectId,
    mode: "onboarding" | "edit",
    options?: { readonly discardable?: boolean },
  ) => void;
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
  // One shared selector answers "which groups have a thread Waiting on you" for
  // every row — the chat-header Group toggle reads the same result.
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
  const [archivedGroupsOpen, setArchivedGroupsOpen] = useState(false);

  const activeGroups = groupProjects.filter(
    (project) => summariesByProjectId.get(project.id)?.archivedAt == null,
  );
  const archivedGroups = groupProjects.filter(
    (project) => summariesByProjectId.get(project.id)?.archivedAt != null,
  );

  // Adopt the legacy Studio container in place: retitle it "Hubs" once so its
  // existing chats stay under it. Idempotent — the row stops matching once renamed.
  // threadsHydrated doubles as the connected-api signal: the hydrated snapshot only
  // lands after the API negotiated, so gating on it retries adoption once the
  // transport is live instead of silently returning on a null api.
  useEffect(() => {
    if (!adoptLegacy || !threadsHydrated) {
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
    adoptLegacy,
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
      <SidebarGroup className="px-1.5 py-1.5">
        {renderListSectionHeader(
          t("common:hubs"),
          <>
            {handoffActions}
            <ChatSortMenu {...threadSortMenuProps} />
            <SidebarIconButton
              icon={AddPlusIcon}
              label={t("workspace:newHub")}
              tooltip={t("workspace:newHub")}
              tooltipSide="bottom"
              disabled={!groupsWorkspaceRoot}
              onClick={onNewCaptain}
            />
          </>,
          { revealOnHover: false },
        )}
        <SidebarMenu className="gap-1">
          {handoffRows}
          {activeGroups.length > 0 ? (
            activeGroups.map((project) => {
              const projectSidebarData = projectSidebarDataById.get(project.id);
              const coordinatorSummary = summariesByProjectId.get(project.id) ?? null;
              const coordinatorConfigured = coordinatorSummary?.configured === true;
              const coordinatorPinned =
                coordinatorConfigured && pinnedProjectAgentIdSet.has(project.id);
              const coordinatorRowLabel = resolveGroupCoordinatorRowLabel({
                configured: coordinatorConfigured,
                coordinatorName: coordinatorSummary?.coordinatorName,
                groupName: resolveSidebarProjectRowLabel(project),
                remoteName: project.remoteName,
                threadTitle:
                  coordinatorSummary?.coordinatorThreadId != null
                    ? sidebarThreadSummaryById[coordinatorSummary.coordinatorThreadId]?.title
                    : null,
              });
              const coordinatorThreadActive =
                coordinatorConfigured &&
                coordinatorSummary?.coordinatorThreadId === visualActiveThreadId;
              const coordinatorAppearance = resolveCoordinatorAppearance({
                coordinatorIcon: coordinatorSummary?.coordinatorIcon,
                coordinatorColor: coordinatorSummary?.coordinatorColor,
              });
              const CoordinatorGlyph = coordinatorAppearance.Icon;
              const activateCoordinatorRow = () => {
                if (coordinatorConfigured && coordinatorSummary?.coordinatorThreadId) {
                  onOpenThread(coordinatorSummary.coordinatorThreadId);
                  return;
                }
                onOpenGroupSettings(project.id, "onboarding");
              };
              const groupThreadEntries = projectSidebarData?.visibleEntries ?? [];
              const hasGroupThreads = (projectSidebarData?.allProjectThreadCount ?? 0) > 0;
              const groupLabel = resolveSidebarProjectRowLabel(project);
              return (
                <CaptainRow
                  key={project.id}
                  name={coordinatorConfigured ? coordinatorRowLabel : groupLabel}
                  label={
                    coordinatorConfigured
                      ? t("workspace:open", { value0: coordinatorRowLabel })
                      : t("workspace:setUpCoordinatorFor", { value0: groupLabel })
                  }
                  active={coordinatorThreadActive}
                  icon={
                    <CoordinatorGlyph
                      className={cn("size-4", coordinatorAppearance.iconClassName)}
                    />
                  }
                  setup={!coordinatorConfigured}
                  waiting={groupNeedsAttention.has(project.id)}
                  onOpen={activateCoordinatorRow}
                  onMenu={(at) => onProjectContextMenu(project.id, at)}
                  expanded={project.expanded}
                  onToggle={() => toggleProject(project.id)}
                  toolbar={
                    coordinatorConfigured ? (
                      <SidebarSectionToolbar placement="overlay" revealOnHover>
                        <ThreadPinToggleButton
                          pinned={coordinatorPinned}
                          presentation="inline"
                          targetLabel="coordinator"
                          toneClassName="text-[var(--color-text-foreground-tertiary)]"
                          onToggle={(event) => {
                            event.preventDefault();
                            event.stopPropagation();
                            toggleProjectAgentPinned(project.id);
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
                            onOpenGroupSettings(project.id, "edit");
                          }}
                        />
                      </SidebarSectionToolbar>
                    ) : null
                  }
                >
                  {hasGroupThreads ? (
                    <>
                      {" "}
                      {groupThreadEntries.map((entry) =>
                        renderThreadRow(
                          entry.thread,
                          projectSidebarData?.orderedProjectThreadIds ?? [],
                          false,
                          entry.thread.projectId !== project.id
                            ? (projectLabelById.get(entry.thread.projectId) ?? undefined)
                            : undefined,
                        ),
                      )}
                    </>
                  ) : null}
                </CaptainRow>
              );
            })
          ) : !handoffRows && !remoteProjects?.length ? (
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
                        void unarchiveGroup(project.id);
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
    </>
  );
}

export function CaptainRow({
  name,
  label,
  title,
  active,
  icon,
  meta,
  setup,
  waiting,
  toolbar,
  onOpen,
  onMenu,
  expanded = false,
  onToggle,
  children,
}: {
  name: string;
  label: string;
  title?: string | undefined;
  active: boolean;
  icon: ReactNode;
  meta?: ReactNode;
  setup?: boolean;
  waiting: boolean;
  toolbar?: ReactNode;
  onOpen: () => void;
  onMenu: (at: { x: number; y: number }) => void;
  expanded?: boolean;
  onToggle?: () => void;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const toggleLabel = expanded ? t("workspace:hideThreads") : t("workspace:showThreads");
  return (
    <SidebarMenuItem className="rounded-md">
      <div className="group/collapsible">
        <div className="group/project-header relative">
          <SidebarMenuButton
            size="sm"
            isActive={active}
            data-thread-selection-safe
            className={cn(
              SIDEBAR_HEADER_ROW_CLASS_NAME,
              "cursor-pointer hover:bg-[var(--sidebar-accent)] group-hover/project-header:bg-[var(--sidebar-accent)] group-hover/project-header:text-[var(--sidebar-accent-foreground)]",
              active ? "bg-[var(--sidebar-accent)]" : null,
            )}
            aria-label={label}
            title={title}
            onClick={onOpen}
            onContextMenu={(event) => {
              event.preventDefault();
              onMenu({ x: event.clientX, y: event.clientY });
            }}
          >
            <SidebarLeadingIcon
              size="sm"
              tone={SIDEBAR_ROW_LABEL_TEXT_CLASS_NAME}
              className={
                children
                  ? cn("invisible md:visible", sidebarHoverRevealHideClassName("project-header"))
                  : undefined
              }
            >
              {icon}
            </SidebarLeadingIcon>
            <div
              className={cn(
                "flex min-w-0 flex-1 items-center gap-2 overflow-hidden transition-[padding] duration-150 ease-out",
                toolbar ? HUB_ROW_TOOLBAR_RESERVE_CLASS_NAME : null,
              )}
            >
              <span className={SIDEBAR_PROJECT_NAME_CLASS_NAME}>{name}</span>
            </div>
            {!setup ? null : (
              <span className="shrink-0 text-ui-xs text-[var(--color-text-foreground-tertiary)]">
                {t("computer:setUp")}
              </span>
            )}
            {meta ? (
              <span
                className={cn(
                  "flex items-center gap-1",
                  sidebarHoverRevealHideClassName("project-header"),
                )}
              >
                {meta}
              </span>
            ) : null}
            {waiting ? (
              <span
                className={cn(
                  "ml-auto flex shrink-0 items-center",
                  sidebarHoverRevealHideClassName("project-header"),
                )}
              >
                <span
                  className="mr-1 size-1.5 shrink-0 rounded-full bg-amber-500 dark:bg-amber-300/90"
                  aria-hidden
                  title={t("workspace:aThreadNeedsYou")}
                />
                <span className="sr-only">{t("workspace:aThreadNeedsYou")}</span>
              </span>
            ) : null}
          </SidebarMenuButton>
          <button
            type="button"
            className={cn(
              SIDEBAR_HEADER_LEADING_ACTION_CLASS_NAME,
              SIDEBAR_ROW_LABEL_TEXT_CLASS_NAME,
              children
                ? cn(
                    SIDEBAR_HEADER_LEADING_ACTION_REVEAL_CLASS_NAME,
                    "pointer-events-auto opacity-100 md:pointer-events-none md:opacity-0",
                  )
                : "invisible",
            )}
            aria-label={t("workspace:in2", {
              value0: toggleLabel,
              value1: name,
            })}
            aria-expanded={expanded}
            tabIndex={children ? 0 : -1}
            onMouseDown={(event) => {
              event.preventDefault();
              event.stopPropagation();
            }}
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              onToggle?.();
            }}
          >
            <DisclosureChevron open={expanded} className="size-3.5 shrink-0" />
          </button>
          {toolbar}
        </div>
        {children ? (
          <DisclosureRegion open={expanded} className={SIDEBAR_NESTED_LIST_OFFSET_CLASS_NAME}>
            <SidebarMenuSub
              className={cn(
                "mx-0 my-0 w-full translate-x-0 border-l-0 px-0 py-0",
                SIDEBAR_NESTED_LIST_GAP_CLASS_NAME,
              )}
            >
              {children}
            </SidebarMenuSub>
          </DisclosureRegion>
        ) : null}
      </div>
    </SidebarMenuItem>
  );
}

export function NewCaptainDialog({
  defaultModelSelection,
  onCreated,
  onHandoffCreated,
  onSetup,
  onClose,
}: {
  defaultModelSelection: ModelSelection | undefined;
  onCreated: (threadId: ThreadId) => void;
  onHandoffCreated?: (mate: Mate) => void;
  onSetup: (projectId: ProjectId) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const ready = useMatesStore((store) => store.status === "ready");
  const [mascotIndex] = useState(
    () => useMatesStore.getState().data.mates.filter((mate) => mate.kind !== "main").length,
  );
  const [handoffs, setHandoffs] = useState(false);
  const [options, setOptions] = useState<Partial<MateEditorForm>>({ autonomy: "ask" });
  const projects = useMateProjects();
  const form = defaultModelSelection
    ? { ...blankMateEditorForm({ modelSelection: defaultModelSelection, mascotIndex }), ...options }
    : null;
  const handoffAttempt = useRef<{ requestId: string; fingerprint: string } | null>(null);
  const [goal, setGoal] = useState("");
  const [instructions, setInstructions] = useState("");
  const creating = useRef(false);
  const attempt = useRef<{
    title: string;
    projectId: ProjectId;
    requestId: string;
    fingerprint: string;
    created: boolean;
    projectTitle: string | null;
  } | null>(null);
  const createWithHandoffs = async (trimmed: string) => {
    const native = readNativeApi();
    if (!native || !form || !onHandoffCreated || !ready || attempt.current?.created)
      throw new Error(t("mates:unavailable"));
    const fingerprint = JSON.stringify([trimmed, goal, instructions, form]);
    const requestId =
      handoffAttempt.current?.fingerprint === fingerprint
        ? handoffAttempt.current.requestId
        : crypto.randomUUID();
    handoffAttempt.current = { requestId, fingerprint };
    const created = await native.mates.create({
      ...mateCreateInput({ ...form, name: trimmed, instructions }, requestId),
      goal: goal.trim(),
    });
    if (native !== readNativeApi()) return;
    useMatesStore.getState().applyEvent({ type: "mate-upserted", mate: created });
    onHandoffCreated(created);
  };
  const coordinatorAttempt = (trimmed: string) => {
    const fingerprint = JSON.stringify([trimmed, goal, instructions, defaultModelSelection]);
    const previous = attempt.current;
    const projectId =
      previous && (previous.created || previous.title === trimmed)
        ? previous.projectId
        : newProjectId();
    const requestId =
      previous?.projectId === projectId && previous.fingerprint === fingerprint
        ? previous.requestId
        : crypto.randomUUID();
    const created = previous?.projectId === projectId && previous.created;
    return {
      title: trimmed,
      projectId,
      requestId,
      fingerprint,
      created,
      projectTitle: created ? (previous?.projectTitle ?? null) : null,
    };
  };
  const createCoordinator = async (trimmed: string) => {
    const api = readNativeApi()?.projectAgent;
    if (!api || !defaultModelSelection) throw new Error("Missing Hub defaults");
    const currentAttempt = coordinatorAttempt(trimmed);
    attempt.current = currentAttempt;
    const { created, projectId, requestId } = currentAttempt;
    const id = created ? projectId : await createGroupProject({ title: trimmed, projectId });
    if (!id) throw new Error(t("workspace:theHubsWorkspaceIsNotReadyYetTryAgain"));
    if (id !== projectId) throw new Error(t("workspace:hubDuplicate"));
    if (api !== readNativeApi()?.projectAgent) return;
    if (!created) currentAttempt.projectTitle = trimmed;
    currentAttempt.created = true;
    if (currentAttempt.projectTitle !== trimmed) {
      const orchestration = readNativeApi()?.orchestration;
      if (!orchestration) throw new Error(t("workspace:theHubsWorkspaceIsNotReadyYetTryAgain"));
      await orchestration.dispatchCommand({
        type: "project.meta.update",
        commandId: newCommandId(),
        projectId,
        title: trimmed,
      });
      currentAttempt.projectTitle = trimmed;
    }
    const baseline = buildGroupSettingsBaseline({
      config: null,
      projectName: trimmed,
      defaultModelSelection,
    });
    const overview = await api.configure(
      buildGroupConfigureInput({
        projectId,
        mode: "onboarding",
        requestId,
        baseline,
        draft: { ...baseline.draft, goal: goal.trim() },
        expectedRevision: 0,
        importedInstructions: instructions.trim(),
      }),
    );
    if (api !== readNativeApi()?.projectAgent) return;
    useProjectAgentSummariesStore.getState().applyOverview(overview);
    if (attempt.current === currentAttempt) attempt.current = null;
    if (overview.config) onCreated(overview.config.coordinatorThreadId);
    else onSetup(projectId);
  };
  const createGroup = async (title: string) => {
    const trimmed = title.trim();
    if (!trimmed || creating.current) return;
    creating.current = true;
    try {
      if (handoffs) await createWithHandoffs(trimmed);
      else await createCoordinator(trimmed);
    } catch (error) {
      toastManager.add({
        type: "error",
        title: t(
          attempt.current?.created ? "workspace:hubSetupIncomplete" : "workspace:unableToCreateHub",
        ),
        description: error instanceof Error ? error.message : t("common:proposedPlan_unknownError"),
      });
      throw error;
    } finally {
      creating.current = false;
    }
  };

  return (
    <RenameDialog
      open
      title={t("workspace:newHub")}
      description={t("workspace:createAHubContainerForCoordinatedWork")}
      initialValue=""
      placeholder={t("workspace:hubName")}
      saveLabel={t("workspace:createHub")}
      maxLength={handoffs ? MATE_NAME_MAX_LENGTH : GROUP_NAME_MAX_CHARS}
      isValueValid={(name) =>
        handoffs
          ? Boolean(
              ready &&
              form &&
              name.trim().length <= MATE_NAME_MAX_LENGTH &&
              !mateEditorIssue({ ...form, name }),
            )
          : Boolean(defaultModelSelection)
      }
      onOpenChange={(open) => {
        if (creating.current) return;
        if (!open) onClose();
      }}
      onSave={createGroup}
    >
      <div className="mt-3 grid gap-3">
        <label className="grid gap-1 text-ui-sm font-medium">
          {t("workspace:optionalHubGoal")}
          <Textarea
            rows={2}
            maxLength={8000}
            aria-label={t("workspace:optionalHubGoal")}
            placeholder={t("workspace:hubGoalHint")}
            value={goal}
            onChange={(event) => setGoal(event.target.value)}
          />
        </label>
        <label className="grid gap-1 text-ui-sm font-medium">
          {t("workspace:optionalHubInstructions")}
          <Textarea
            rows={3}
            maxLength={16000}
            aria-label={t("workspace:optionalHubInstructions")}
            placeholder={t("workspace:instructionsEveryThreadInThisHubFollows")}
            value={instructions}
            onChange={(event) => setInstructions(event.target.value)}
          />
        </label>
        {onHandoffCreated && (ready || handoffs) && form ? (
          <>
            <div className="flex items-center gap-2">
              <label
                htmlFor="captain-handoffs"
                className="flex flex-1 items-center gap-2 text-ui-sm font-medium"
              >
                {t("mates:handoffs")}{" "}
                <Badge variant="secondary" size="sm">
                  {t("mates:betaBadge")}
                </Badge>
              </label>
              <Switch
                id="captain-handoffs"
                aria-label={t("mates:handoffs")}
                checked={handoffs}
                onCheckedChange={setHandoffs}
                disabled={!!attempt.current?.created || !!handoffAttempt.current}
              />
            </div>
            {handoffs ? (
              <>
                <p className="text-ui-sm text-muted-foreground">
                  {ready ? t("mates:handoffHint") : t("mates:unavailable")}
                </p>
                <Input
                  aria-label={t("mates:roleLabel")}
                  placeholder={t("mates:roleLabel")}
                  value={form.role}
                  maxLength={MATE_ROLE_MAX_LENGTH}
                  onChange={(event) => setOptions({ ...options, role: event.target.value })}
                />
                <div className="hb">
                  <MateFieldRows>
                    <ProjectsField
                      form={form}
                      projects={projects}
                      onChange={(patch) => setOptions({ ...options, ...patch })}
                    />
                    <AutonomyField
                      value={form.autonomy}
                      onChange={(autonomy) => setOptions({ ...options, autonomy })}
                    />
                  </MateFieldRows>
                </div>
              </>
            ) : null}
          </>
        ) : null}
        <p className="text-ui-sm text-muted-foreground">
          {t("workspace:coordinatorModel")} ·{" "}
          {defaultModelSelection?.model ?? t("workspace:missingHubModel")}
        </p>
      </div>
    </RenameDialog>
  );
}
