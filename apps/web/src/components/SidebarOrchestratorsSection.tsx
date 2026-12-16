import type { ProjectId, ThreadId } from "@synara/contracts";
import { useEffect, useMemo, useRef, useState } from "react";

import { useTranslation } from "~/i18n";
import { AddPlusIcon, BotIcon, HubIcon, SettingsIcon } from "../lib/icons";
import { cn } from "../lib/utils";
import { useMatesStore } from "../mates/matesStore";
import { useThreadDetailPrewarm } from "../threadDetailPrewarm";
import { hasThreadDetailResumeCursor } from "../threadDetailResumeCursors";
import { prefetchProjectAgent } from "./chat/project/useProjectAgent";
import {
  SIDEBAR_HEADER_ROW_CLASS_NAME,
  SIDEBAR_ROW_ACTIVE_CLASS_NAME,
  SIDEBAR_ROW_HOVER_CLASS_NAME,
  SIDEBAR_ROW_IDLE_TEXT_CLASS_NAME,
  SIDEBAR_SECTION_LABEL_CLASS_NAME,
} from "../sidebarRowStyles";
import type { Project } from "../types";
import { MENU_ICON_CLASS_NAME } from "./chat/composerPickerStyles";
import { ComposerPickerMenuPopup } from "./chat/ComposerPickerMenuPopup";
import { useProjectAgentSummaries } from "./chat/project/useProjectAgentSummaries";
import { MateFace, mateMood } from "./mates/MateFace";
import { SidebarIconButton } from "./SidebarIconButton";
import { SidebarLeadingIcon } from "./SidebarLeadingIcon";
import { SidebarSectionToolbar } from "./SidebarSectionToolbar";
import {
  buildSidebarOrchestratorRows,
  type SidebarOrchestratorRow,
} from "./SidebarOrchestratorsSection.logic";
import { Menu, MenuItem, MenuTrigger } from "./ui/menu";

export interface SidebarOrchestratorsSectionProps {
  readonly groupProjects: ReadonlyArray<Pick<Project, "id" | "name">>;
  readonly activeThreadId: ThreadId | null;
  readonly showWhenEmpty?: boolean | undefined;
  readonly onOpenHubCoordinator: (
    projectId: ProjectId,
    coordinatorThreadId: ThreadId | null,
  ) => void;
  readonly onOpenMate: (mateId: ProjectId) => void;
  readonly onCreateMate?: (() => void) | undefined;
  readonly onManageMates?: (() => void) | undefined;
  readonly onCreateHub: () => void;
}

export function SidebarOrchestratorsSection({
  groupProjects,
  activeThreadId,
  showWhenEmpty = false,
  onOpenHubCoordinator,
  onOpenMate,
  onCreateMate,
  onManageMates,
  onCreateHub,
}: SidebarOrchestratorsSectionProps) {
  const { t } = useTranslation();
  const [createMenuOpen, setCreateMenuOpen] = useState(false);
  const mates = useMatesStore((state) => state.data.mates);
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
  };

  const rows = useMemo(
    () =>
      buildSidebarOrchestratorRows({
        mates,
        groupProjects,
        hubSummariesByProjectId: summariesByProjectId,
        activeThreadId,
      }),
    [mates, groupProjects, summariesByProjectId, activeThreadId],
  );

  if (rows.length === 0 && !showWhenEmpty) {
    return null;
  }

  return (
    <div data-testid="sidebar-orchestrators-section" className="mb-3 flex flex-col gap-0.5">
      <div className="group/project-header relative my-1">
        <div
          className={cn(
            "flex h-7 w-full min-w-0 items-center px-2 py-0.5 pe-16",
            SIDEBAR_SECTION_LABEL_CLASS_NAME,
          )}
        >
          <span className="truncate">Orchestrators</span>
        </div>
        <SidebarSectionToolbar
          placement="overlay"
          revealOnHover={rows.length > 0}
          forceVisible={createMenuOpen}
        >
          {onManageMates ? (
            <SidebarIconButton
              icon={SettingsIcon}
              label="Manage mates"
              tooltip="Manage mates"
              tooltipSide="bottom"
              onClick={onManageMates}
            />
          ) : null}
          {onCreateMate ? (
            <Menu open={createMenuOpen} onOpenChange={setCreateMenuOpen}>
              <SidebarIconButton
                render={<MenuTrigger />}
                icon={AddPlusIcon}
                label="New orchestrator"
                tooltip="New orchestrator"
                tooltipSide="bottom"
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
              onClick={onCreateHub}
            />
          )}
        </SidebarSectionToolbar>
      </div>
      {rows.length > 0 ? (
        <div className="flex flex-col gap-0.5">
          {rows.map((row) => (
            <OrchestratorRow
              key={row.id}
              row={row}
              onHover={() => handleHoverRow(row)}
              onPointerDown={() => handlePointerDownRow(row)}
              onClick={() => {
                if (row.coordinatorThreadId) {
                  onOpenHubCoordinator(row.id, row.coordinatorThreadId);
                } else if (row.kind === "mate") {
                  onOpenMate(row.id);
                } else {
                  onOpenHubCoordinator(row.id, null);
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
            SIDEBAR_HEADER_ROW_CLASS_NAME,
            SIDEBAR_ROW_IDLE_TEXT_CLASS_NAME,
            SIDEBAR_ROW_HOVER_CLASS_NAME,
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

function OrchestratorRow({
  row,
  onHover,
  onPointerDown,
  onClick,
}: {
  readonly row: SidebarOrchestratorRow;
  readonly onHover: () => void;
  readonly onPointerDown: () => void;
  readonly onClick: () => void;
}) {
  const { t } = useTranslation();
  const needsYouLabel = t("workspace:needsYou");

  return (
    <button
      type="button"
      data-testid={`sidebar-orchestrator-${row.id}`}
      aria-current={row.active ? "page" : undefined}
      title={row.name}
      onPointerEnter={onHover}
      onFocus={onHover}
      onPointerDown={onPointerDown}
      onClick={onClick}
      className={cn(
        SIDEBAR_HEADER_ROW_CLASS_NAME,
        row.active
          ? SIDEBAR_ROW_ACTIVE_CLASS_NAME
          : cn(SIDEBAR_ROW_IDLE_TEXT_CLASS_NAME, SIDEBAR_ROW_HOVER_CLASS_NAME),
      )}
    >
      <SidebarLeadingIcon size="sm" tone="text-inherit">
        {row.kind === "mate" && row.mate ? (
          <MateFace mate={row.mate} size={16} mood={mateMood(row.mate.status)} still />
        ) : (
          <HubIcon className="size-4" aria-hidden />
        )}
      </SidebarLeadingIcon>
      <span className="min-w-0 flex-1 truncate text-ui text-foreground">{row.name}</span>
      {row.needsYou ? (
        <span
          className="inline-flex h-4 min-w-4 shrink-0 items-center justify-center"
          title={needsYouLabel}
        >
          <span className="size-1.5 rounded-full bg-warning" aria-hidden />
          <span className="sr-only">{needsYouLabel}</span>
        </span>
      ) : row.threadCount > 0 ? (
        <span
          className="inline-flex h-4 min-w-4 shrink-0 items-center justify-end text-ui-xs tabular-nums leading-none text-muted-foreground"
          aria-label={t("chat:delegatedThreads_count", { count: row.threadCount })}
        >
          {row.threadCount}
        </span>
      ) : null}
    </button>
  );
}
