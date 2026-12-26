import type { ContextMenuItem, Mate, ProjectId, ThreadId } from "@synara/contracts";
import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react";

import { useTranslation } from "~/i18n";
import { THREAD_CONTEXT_MENU_ICONS } from "../lib/contextMenuIcons";
import { AddPlusIcon, BotIcon, HubIcon, SettingsIcon } from "../lib/icons";
import { cn } from "../lib/utils";
import { isMateUnread, latestMateReplyAt } from "../mates/mateUnread.logic";
import { stopMates } from "../mates/matesActions";
import { useMatesStore } from "../mates/matesStore";
import { readNativeApi } from "../nativeApi";
import {
  SIDEBAR_ROW_FOCUS_CLASS_NAME,
  SIDEBAR_SECTION_LABEL_CLASS_NAME,
} from "../sidebarRowStyles";
import { useStore } from "../store";
import { useHubViewStateStore } from "../hubViewStateStore";
import { useThreadDetailPrewarm } from "../threadDetailPrewarm";
import { hasThreadDetailResumeCursor } from "../threadDetailResumeCursors";
import type { Project } from "../types";
import { MENU_ICON_CLASS_NAME } from "./chat/composerPickerStyles";
import { ComposerPickerMenuPopup } from "./chat/ComposerPickerMenuPopup";
import { resolveCoordinatorAppearance } from "./chat/group/coordinatorAppearance";
import { prefetchProjectAgent } from "./chat/project/useProjectAgent";
import { useProjectAgentSummaries } from "./chat/project/useProjectAgentSummaries";
import { describeMatesError } from "./mates/matesErrors";
import { MateFace, mateMood } from "./mates/MateFace";
import { SidebarIconButton } from "./SidebarIconButton";
import { SidebarLeadingIcon } from "./SidebarLeadingIcon";
import {
  buildSidebarOrchestratorRows,
  type SidebarOrchestratorRow,
} from "./SidebarOrchestratorsSection.logic";
import { SidebarSectionToolbar } from "./SidebarSectionToolbar";
import { Menu, MenuItem, MenuTrigger } from "./ui/menu";
import { toastManager } from "./ui/toast";
import { Tooltip, TooltipPopup, TooltipTrigger } from "./ui/tooltip";

type OrchestratorMateContextAction = "open" | "edit" | "stop" | "manage";

function contextMenuPosition(event: MouseEvent<HTMLButtonElement>): { x: number; y: number } {
  if (event.clientX !== 0 || event.clientY !== 0) {
    return { x: event.clientX, y: event.clientY };
  }
  const rect = event.currentTarget.getBoundingClientRect();
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}

function openMateContextMenu(input: {
  readonly row: SidebarOrchestratorRow;
  readonly mate: Mate;
  readonly position: { x: number; y: number };
  readonly labels: {
    readonly open: string;
    readonly edit: string;
    readonly stop: string;
    readonly manage: string;
  };
  readonly onOpen: () => void;
  readonly onEdit?: (() => void) | undefined;
  readonly onManage?: (() => void) | undefined;
}): void {
  const api = readNativeApi();
  if (!api?.contextMenu) return;
  const items: ContextMenuItem<OrchestratorMateContextAction>[] = [
    { id: "open", label: input.labels.open },
    ...(input.onEdit
      ? [
          {
            id: "edit" as const,
            label: input.labels.edit,
            icon: THREAD_CONTEXT_MENU_ICONS.rename,
          },
        ]
      : []),
    ...(input.mate.status === "working" || input.mate.status === "waiting"
      ? [{ id: "stop" as const, label: input.labels.stop }]
      : []),
    ...(input.onManage
      ? [
          {
            id: "manage" as const,
            label: input.labels.manage,
            separatorBefore: true,
          },
        ]
      : []),
  ];
  void (async () => {
    const clicked = await api.contextMenu.show(items, input.position);
    try {
      switch (clicked) {
        case "open":
          input.onOpen();
          return;
        case "edit":
          input.onEdit?.();
          return;
        case "stop":
          await stopMates(input.mate);
          return;
        case "manage":
          input.onManage?.();
          return;
        default:
          return;
      }
    } catch (error) {
      toastManager.add({ type: "error", title: describeMatesError(error) });
    }
  })();
}

export interface SidebarOrchestratorsSectionProps {
  readonly groupProjects: ReadonlyArray<Pick<Project, "id" | "name">>;
  readonly activeThreadId: ThreadId | null;
  readonly showWhenEmpty?: boolean | undefined;
  readonly onOpenHubCoordinator: (
    projectId: ProjectId,
    coordinatorThreadId: ThreadId | null,
  ) => void;
  readonly onOpenMate: (mateId: ProjectId) => void;
  readonly onEditMate?: ((mateId: ProjectId) => void) | undefined;
  readonly onCreateMate?: (() => void) | undefined;
  readonly onManageMates?: (() => void) | undefined;
  readonly onCreateHub: () => void;
  readonly onProjectContextMenu?:
    | ((projectId: ProjectId, position: { x: number; y: number }) => void)
    | undefined;
}

export function SidebarOrchestratorsSection({
  groupProjects,
  activeThreadId,
  showWhenEmpty: showWhenEmptyProp,
  onOpenHubCoordinator,
  onOpenMate,
  onEditMate,
  onCreateMate,
  onManageMates,
  onCreateHub,
  onProjectContextMenu,
}: SidebarOrchestratorsSectionProps) {
  const showWhenEmpty = showWhenEmptyProp ?? false;
  const { t } = useTranslation();
  const [createMenuOpen, setCreateMenuOpen] = useState(false);
  const mates = useMatesStore((state) => state.data.mates);
  const sidebarThreadSummaryById = useStore((state) => state.sidebarThreadSummaryById);
  const { summariesByProjectId } = useProjectAgentSummaries();
  const { prewarmThreadDetail, prewarmThreadDetailForActivation } = useThreadDetailPrewarm();
  const hoverPrewarmTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelHoverPrewarm = () => {
    if (hoverPrewarmTimerRef.current !== null) {
      clearTimeout(hoverPrewarmTimerRef.current);
      hoverPrewarmTimerRef.current = null;
    }
  };
  useEffect(() => cancelHoverPrewarm, []);
  const handleHoverRow = (row: SidebarOrchestratorRow) => {
    cancelHoverPrewarm();
    if (row.active) return;
    prefetchProjectAgent(row.id);
    const rememberedWorkerId =
      useHubViewStateStore.getState().viewStateByProjectId[row.id]?.openWorkerThreadId ?? null;
    if (rememberedWorkerId && hasThreadDetailResumeCursor(rememberedWorkerId)) {
      prewarmThreadDetail(rememberedWorkerId);
    }
    if (!row.coordinatorThreadId) return;
    if (hasThreadDetailResumeCursor(row.coordinatorThreadId)) {
      prewarmThreadDetail(row.coordinatorThreadId);
      return;
    }
    const targetThreadId = row.coordinatorThreadId;
    hoverPrewarmTimerRef.current = setTimeout(() => {
      hoverPrewarmTimerRef.current = null;
      prewarmThreadDetailForActivation(targetThreadId);
    }, 80);
  };
  const handlePointerDownRow = (row: SidebarOrchestratorRow) => {
    cancelHoverPrewarm();
    prefetchProjectAgent(row.id);
    if (row.coordinatorThreadId && !row.active) {
      prewarmThreadDetailForActivation(row.coordinatorThreadId);
    }
    const rememberedWorkerId =
      useHubViewStateStore.getState().viewStateByProjectId[row.id]?.openWorkerThreadId ?? null;
    if (rememberedWorkerId && !row.active) {
      prewarmThreadDetailForActivation(rememberedWorkerId);
    }
  };

  const openRow = (row: SidebarOrchestratorRow) => {
    if (row.coordinatorThreadId) {
      onOpenHubCoordinator(row.id, row.coordinatorThreadId);
    } else if (row.kind === "mate") {
      onOpenMate(row.id);
    } else {
      onOpenHubCoordinator(row.id, null);
    }
  };

  const showMateContextMenu = (
    row: SidebarOrchestratorRow,
    mate: Mate,
    position: { x: number; y: number },
  ) => {
    openMateContextMenu({
      row,
      mate,
      position,
      labels: {
        open: t("mates:open"),
        edit: t("matesEditor:edit"),
        stop: t("mates:stop"),
        manage: t("workspace:manageMates"),
      },
      onOpen: () => openRow(row),
      onEdit: onEditMate ? () => onEditMate(row.id) : undefined,
      onManage: onManageMates,
    });
  };

  const rows = useMemo(
    () =>
      buildSidebarOrchestratorRows({
        mates,
        groupProjects,
        hubSummariesByProjectId: summariesByProjectId,
        activeThreadId,
        threadsById: sidebarThreadSummaryById,
      }),
    [mates, groupProjects, summariesByProjectId, activeThreadId, sidebarThreadSummaryById],
  );

  if (rows.length === 0 && !showWhenEmpty) {
    return null;
  }

  return (
    <div data-testid="sidebar-orchestrators-section" className="mb-3 flex flex-col gap-1">
      <div className="group/project-header relative my-1">
        <div
          className={cn(
            "flex h-7 w-full min-w-0 items-center px-2 py-0.5 pe-16",
            SIDEBAR_SECTION_LABEL_CLASS_NAME,
          )}
        >
          <span className="truncate">{t("workspace:sidebarOrchestrators")}</span>
        </div>
        <SidebarSectionToolbar placement="overlay" forceVisible={createMenuOpen}>
          {onManageMates ? (
            <SidebarIconButton
              icon={SettingsIcon}
              label={t("workspace:manageMates")}
              tooltip={t("workspace:manageMates")}
              tooltipSide="bottom"
              className={cn(
                rows.length > 0 &&
                  !createMenuOpen &&
                  "opacity-100 transition-opacity duration-150 ease-out motion-reduce:transition-none md:pointer-events-none md:opacity-0 md:group-hover/project-header:pointer-events-auto md:group-hover/project-header:opacity-100 md:project-header-focus:pointer-events-auto md:project-header-focus:opacity-100",
              )}
              onClick={onManageMates}
            />
          ) : null}
          {onCreateMate ? (
            <Menu open={createMenuOpen} onOpenChange={setCreateMenuOpen}>
              <SidebarIconButton
                render={<MenuTrigger />}
                icon={AddPlusIcon}
                label={t("workspace:newOrchestrator")}
                tooltip={t("workspace:newOrchestrator")}
                tooltipSide="bottom"
                className="text-muted-foreground hover:text-foreground"
              />
              <ComposerPickerMenuPopup align="end" side="bottom" className="w-44">
                <MenuItem onClick={onCreateMate}>
                  <BotIcon className={MENU_ICON_CLASS_NAME} aria-hidden />
                  <span>{t("mates:newMate")}</span>
                </MenuItem>
                <MenuItem onClick={onCreateHub}>
                  <HubIcon className={MENU_ICON_CLASS_NAME} aria-hidden />
                  <span>{t("workspace:newHub")}</span>
                </MenuItem>
              </ComposerPickerMenuPopup>
            </Menu>
          ) : (
            <SidebarIconButton
              icon={AddPlusIcon}
              label={t("workspace:newHub")}
              tooltip={t("workspace:newHub")}
              tooltipSide="bottom"
              className="text-muted-foreground hover:text-foreground"
              onClick={onCreateHub}
            />
          )}
        </SidebarSectionToolbar>
      </div>
      {rows.length > 0 ? (
        <div
          data-testid="sidebar-orchestrators-grid"
          className={cn(
            "grid px-0.5 pt-0.5",
            rows.length === 1
              ? "grid-cols-1"
              : "grid-cols-[repeat(auto-fill,minmax(70px,1fr))] gap-1.5",
          )}
        >
          {rows.map((row) => (
            <OrchestratorTile
              key={row.id}
              row={row}
              layout={rows.length === 1 ? "single" : "grid"}
              onHover={() => handleHoverRow(row)}
              onPointerDown={() => handlePointerDownRow(row)}
              onClick={() => openRow(row)}
              onContextMenu={(event) => {
                if (row.kind === "hub" && onProjectContextMenu) {
                  event.preventDefault();
                  event.stopPropagation();
                  onProjectContextMenu(row.id, contextMenuPosition(event));
                  return;
                }
                if (row.kind === "mate" && row.mate) {
                  event.preventDefault();
                  event.stopPropagation();
                  showMateContextMenu(row, row.mate, contextMenuPosition(event));
                }
              }}
            />
          ))}
        </div>
      ) : (
        <button
          type="button"
          onClick={onCreateMate ?? onCreateHub}
          className={cn(
            "flex w-full min-w-0 cursor-pointer items-center gap-2 rounded-xl border border-dashed border-border/90 px-2.5 py-2 text-left text-ui text-muted-foreground transition-colors duration-150 hover:border-border-subtle hover:bg-[var(--sidebar-accent)] hover:text-foreground",
            SIDEBAR_ROW_FOCUS_CLASS_NAME,
          )}
        >
          <SidebarLeadingIcon size="sm" tone="text-inherit">
            <AddPlusIcon className="size-3.5" aria-hidden />
          </SidebarLeadingIcon>
          <span className="min-w-0 flex-1 truncate text-ui">
            {onCreateMate ? t("mates:newMate") : t("workspace:newHub")}
          </span>
        </button>
      )}
    </div>
  );
}

type OrchestratorTileStatus = "needsYou" | "working" | "unread" | null;

const TILE_STATUS_DOT_CLASS_NAME: Record<Exclude<OrchestratorTileStatus, null>, string> = {
  needsYou: "bg-[var(--status-waiting)]",
  working: "animate-pulse bg-[var(--status-working)] motion-reduce:animate-none",
  unread: "bg-[var(--project-blue)]",
};

function resolveOrchestratorTileStatus(
  row: SidebarOrchestratorRow,
  unread: boolean,
): OrchestratorTileStatus {
  if (row.needsYou) return "needsYou";
  if (row.working) return "working";
  if (unread) return "unread";
  return null;
}

function OrchestratorTileCountBadge({
  id,
  count,
  active,
  status,
  inline,
}: {
  readonly id: ProjectId;
  readonly count: number;
  readonly active: boolean;
  readonly status: OrchestratorTileStatus;
  readonly inline?: boolean;
}) {
  if (count <= 0) return null;
  const isInline = inline === true;
  const toneClassName =
    status === "needsYou"
      ? "bg-[color-mix(in_srgb,var(--status-waiting)_22%,var(--sidebar))] text-foreground shadow-[0_0_0_1px_color-mix(in_srgb,var(--status-waiting)_52%,transparent)]"
      : status === "working"
        ? "bg-[color-mix(in_srgb,var(--status-working)_16%,var(--sidebar))] text-foreground shadow-[0_0_0_1px_color-mix(in_srgb,var(--status-working)_36%,transparent)]"
        : active
          ? "bg-[color-mix(in_srgb,var(--foreground)_9%,var(--sidebar))] text-foreground shadow-[0_0_0_1px_var(--border-subtle)]"
          : "bg-[color-mix(in_srgb,var(--foreground)_4%,var(--sidebar))] text-muted-foreground shadow-[0_0_0_1px_var(--border)]";
  return (
    <span
      data-testid={`sidebar-orchestrator-count-${id}`}
      aria-hidden
      className={cn(
        "pointer-events-none inline-flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full px-1 text-ui-2xs font-medium tabular-nums leading-none whitespace-nowrap",
        !isInline && "absolute top-1.5 right-1.5 z-10",
        toneClassName,
      )}
    >
      {count}
    </span>
  );
}

function OrchestratorTileAvatar({
  row,
  status,
}: {
  readonly row: SidebarOrchestratorRow;
  readonly status: OrchestratorTileStatus;
}) {
  const hubAppearance =
    row.kind === "hub"
      ? resolveCoordinatorAppearance({
          coordinatorIcon: row.coordinatorIcon,
          coordinatorColor: row.coordinatorColor,
        })
      : null;
  const HubCoordinatorIcon = hubAppearance?.Icon ?? HubIcon;
  const fallbackHubTone = row.active ? "text-foreground" : "text-foreground/80";

  return (
    <span className="relative flex size-11 shrink-0 items-center justify-center">
      {row.kind === "mate" && row.mate ? (
        <MateFace mate={row.mate} size={44} mood={mateMood(row.mate.status)} />
      ) : (
        <span
          className={cn(
            "flex size-9.5 items-center justify-center rounded-full",
            row.active
              ? "bg-[color-mix(in_srgb,var(--foreground)_7%,transparent)] shadow-[inset_0_0_0_1px_var(--border-subtle)]"
              : "bg-[color-mix(in_srgb,var(--foreground)_4.5%,transparent)] shadow-[inset_0_0_0_1px_var(--border)]",
          )}
          aria-hidden
        >
          <HubCoordinatorIcon
            className={cn("size-[18px]", hubAppearance?.iconClassName || fallbackHubTone)}
            aria-hidden
          />
        </span>
      )}
      {status !== null ? (
        <span
          data-testid={`sidebar-orchestrator-status-${row.id}`}
          data-status={status}
          aria-hidden
          className={cn(
            "pointer-events-none absolute right-0.5 bottom-0.5 z-10 size-2 rounded-full ring-2 ring-[var(--sidebar)]",
            TILE_STATUS_DOT_CLASS_NAME[status],
          )}
        />
      ) : null}
    </span>
  );
}

function buildOrchestratorMetaParts(input: {
  readonly row: SidebarOrchestratorRow;
  readonly statusLabel: string | null;
  readonly needsYouThreadsLabel: string | null;
  readonly runningThreadsLabel: string | null;
  readonly totalThreadsLabel: string | null;
}): string[] {
  const parts: string[] = [];
  if (input.needsYouThreadsLabel) {
    parts.push(input.needsYouThreadsLabel);
  } else if (input.statusLabel && input.row.needsYou) {
    parts.push(input.statusLabel);
  }
  if (input.runningThreadsLabel) {
    parts.push(input.runningThreadsLabel);
  } else if (input.statusLabel && !input.row.needsYou) {
    parts.push(input.statusLabel);
  }
  if (input.totalThreadsLabel) {
    parts.push(input.totalThreadsLabel);
  }
  return parts;
}

function resolveOrchestratorTileSurfaceClassName(
  active: boolean,
  status: OrchestratorTileStatus,
): string {
  if (active) {
    return "bg-card text-foreground shadow-[0_0_0_1px_color-mix(in_srgb,var(--foreground)_14%,transparent),0_1px_2px_rgba(0,0,0,0.06)] dark:bg-[color-mix(in_srgb,var(--foreground)_8%,var(--sidebar))] dark:shadow-[0_0_0_1px_color-mix(in_srgb,var(--foreground)_18%,transparent)]";
  }
  if (status === "needsYou") {
    return "bg-[color-mix(in_srgb,var(--status-waiting)_6%,var(--sidebar))] text-foreground shadow-[0_0_0_1px_color-mix(in_srgb,var(--status-waiting)_36%,transparent)] hover:bg-[color-mix(in_srgb,var(--status-waiting)_10%,var(--sidebar))] hover:shadow-[0_0_0_1px_color-mix(in_srgb,var(--status-waiting)_52%,transparent)]";
  }
  return "bg-[color-mix(in_srgb,var(--foreground)_2.5%,transparent)] text-foreground/85 shadow-[0_0_0_1px_var(--border)] hover:bg-[color-mix(in_srgb,var(--foreground)_5.5%,transparent)] hover:text-foreground hover:shadow-[0_0_0_1px_var(--border-subtle)]";
}

function OrchestratorTileLabel({
  name,
  isSingle,
  emphasized,
  tooltipMeta,
}: {
  readonly name: string;
  readonly isSingle: boolean;
  readonly emphasized: boolean;
  readonly tooltipMeta: string;
}) {
  if (isSingle) {
    return (
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span
          className={cn(
            "truncate text-ui leading-tight whitespace-nowrap",
            emphasized ? "font-medium text-foreground" : "font-normal",
          )}
        >
          {name}
        </span>
        {tooltipMeta ? (
          <span className="truncate text-ui-xs leading-tight text-muted-foreground">
            {tooltipMeta}
          </span>
        ) : null}
      </span>
    );
  }
  return (
    <span
      className={cn(
        "w-full min-w-0 truncate text-center text-ui-xs leading-tight whitespace-nowrap",
        emphasized ? "font-medium text-foreground" : "font-normal",
      )}
    >
      {name}
    </span>
  );
}

function OrchestratorTile({
  row,
  layout,
  onHover,
  onPointerDown,
  onClick,
  onContextMenu,
}: {
  readonly row: SidebarOrchestratorRow;
  readonly layout: "grid" | "single";
  readonly onHover: () => void;
  readonly onPointerDown: () => void;
  readonly onClick: () => void;
  readonly onContextMenu: (event: MouseEvent<HTMLButtonElement>) => void;
}) {
  const { t } = useTranslation();
  const messageState = useMatesStore((state) => state.data.messageState);
  const lastReplyAt = useStore((state) => (row.mate ? latestMateReplyAt(state, row.mate) : null));
  const unread = Boolean(row.mate && messageState && isMateUnread(row.mate, lastReplyAt));

  const status = resolveOrchestratorTileStatus(row, unread);
  const statusLabels: Record<Exclude<OrchestratorTileStatus, null>, string> = {
    needsYou: t("workspace:needsYou"),
    working: t("mates:isWorking", { name: row.name }),
    unread: t("mates:unread"),
  };
  const compactStatusLabels: Record<Exclude<OrchestratorTileStatus, null>, string> = {
    needsYou: t("workspace:needsYou"),
    working: t("workspace:status_working"),
    unread: t("mates:unread"),
  };
  const needsYouThreadsLabel =
    row.needsYouThreadCount > 0
      ? t("chat:delegatedThreads_needsYou", { count: row.needsYouThreadCount })
      : null;
  const runningThreadsLabel =
    row.runningThreadCount > 0
      ? t("chat:delegatedThreads_running", { count: row.runningThreadCount })
      : null;
  const totalThreadsLabel =
    row.threadCount > 0 ? t("chat:delegatedThreads_count", { count: row.threadCount }) : null;
  const metaParts = buildOrchestratorMetaParts({
    row,
    statusLabel: status ? statusLabels[status] : null,
    needsYouThreadsLabel,
    runningThreadsLabel,
    totalThreadsLabel,
  });
  const compactMetaParts = buildOrchestratorMetaParts({
    row,
    statusLabel: status ? compactStatusLabels[status] : null,
    needsYouThreadsLabel,
    runningThreadsLabel,
    totalThreadsLabel,
  });
  const accessibleLabel = [row.name, ...metaParts].join(", ");
  const tooltipMeta = compactMetaParts.join(" · ");
  const isSingle = layout === "single";
  const surfaceClassName = resolveOrchestratorTileSurfaceClassName(row.active, status);

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            data-testid={`sidebar-orchestrator-${row.id}`}
            data-orchestrator-kind={row.kind}
            data-active={row.active ? "true" : undefined}
            aria-current={row.active ? "page" : undefined}
            aria-label={accessibleLabel}
            onPointerEnter={onHover}
            onFocus={onHover}
            onPointerDown={onPointerDown}
            onClick={onClick}
            onContextMenu={onContextMenu}
            className={cn(
              "group/orchestrator-tile relative flex min-w-0 cursor-pointer select-none",
              isSingle
                ? "min-h-14 flex-row items-center gap-2.5 rounded-xl px-2.5 py-2 text-left"
                : "min-h-20 flex-col items-center justify-center gap-1.5 rounded-xl px-1 pt-2.5 pb-2 text-center",
              "transition-[background-color,box-shadow,color,scale] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.96] motion-reduce:transition-none motion-reduce:active:scale-100",
              SIDEBAR_ROW_FOCUS_CLASS_NAME,
              surfaceClassName,
            )}
          />
        }
      >
        {!isSingle ? (
          <OrchestratorTileCountBadge
            id={row.id}
            count={row.activeThreadCount}
            active={row.active}
            status={status}
          />
        ) : null}
        <OrchestratorTileAvatar row={row} status={status} />
        <OrchestratorTileLabel
          name={row.name}
          isSingle={isSingle}
          emphasized={row.active || status === "needsYou"}
          tooltipMeta={tooltipMeta}
        />
        {isSingle ? (
          <OrchestratorTileCountBadge
            id={row.id}
            count={row.activeThreadCount}
            active={row.active}
            status={status}
            inline
          />
        ) : null}
      </TooltipTrigger>
      <TooltipPopup side="bottom">
        <span className="flex flex-col items-center gap-0.5 text-center">
          <span className="font-medium text-foreground">{row.name}</span>
          {tooltipMeta ? (
            <span className="text-ui-xs text-muted-foreground">{tooltipMeta}</span>
          ) : null}
        </span>
      </TooltipPopup>
    </Tooltip>
  );
}
