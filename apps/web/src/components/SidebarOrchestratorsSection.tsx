import type { ProjectId, ThreadId } from "@synara/contracts";
import { useMemo } from "react";

import { useTranslation } from "~/i18n";
import { AddPlusIcon, BotIcon, HubIcon, SettingsIcon } from "../lib/icons";
import { cn } from "../lib/utils";
import { useMatesStore } from "../mates/matesStore";
import {
  SIDEBAR_HEADER_ROW_CLASS_NAME,
  SIDEBAR_ROW_ACTIVE_CLASS_NAME,
  SIDEBAR_ROW_HOVER_CLASS_NAME,
  SIDEBAR_SECTION_LABEL_CLASS_NAME,
} from "../sidebarRowStyles";
import type { Project } from "../types";
import { ComposerPickerMenuPopup } from "./chat/ComposerPickerMenuPopup";
import { useProjectAgentSummaries } from "./chat/project/useProjectAgentSummaries";
import { MateFace, mateMood } from "./mates/MateFace";
import { SidebarIconButton } from "./SidebarIconButton";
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
  const mates = useMatesStore((state) => state.data.mates);
  const { summariesByProjectId } = useProjectAgentSummaries();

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
            "flex h-7 w-full min-w-0 items-center px-2 py-0.5 pr-[3.5rem]",
            SIDEBAR_SECTION_LABEL_CLASS_NAME,
          )}
        >
          <span className="truncate">Orchestrators</span>
        </div>
        <SidebarSectionToolbar placement="overlay" revealOnHover>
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
            <Menu>
              <MenuTrigger
                render={
                  <SidebarIconButton
                    icon={AddPlusIcon}
                    label="New orchestrator"
                    tooltip="New orchestrator"
                    tooltipSide="bottom"
                  />
                }
              />
              <ComposerPickerMenuPopup align="end" side="bottom" className="w-44">
                <MenuItem onClick={onCreateMate} className="flex items-center gap-2">
                  <BotIcon className="size-3.5 text-muted-foreground" />
                  <span className="text-ui">{t("mates:newMate")}</span>
                </MenuItem>
                <MenuItem onClick={onCreateHub} className="flex items-center gap-2">
                  <HubIcon className="size-3.5 text-muted-foreground" />
                  <span className="text-ui">{t("workspace:newHub")}</span>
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
      ) : null}
    </div>
  );
}

function OrchestratorRow({
  row,
  onClick,
}: {
  readonly row: SidebarOrchestratorRow;
  readonly onClick: () => void;
}) {
  return (
    <button
      type="button"
      data-testid={`sidebar-orchestrator-${row.id}`}
      onClick={onClick}
      className={cn(
        SIDEBAR_HEADER_ROW_CLASS_NAME,
        row.active ? SIDEBAR_ROW_ACTIVE_CLASS_NAME : SIDEBAR_ROW_HOVER_CLASS_NAME,
      )}
    >
      <span className="flex size-4 shrink-0 items-center justify-center">
        {row.kind === "mate" && row.mate ? (
          <MateFace mate={row.mate} size={16} mood={mateMood(row.mate.status)} still />
        ) : (
          <HubIcon className="size-3.5 text-muted-foreground" />
        )}
      </span>
      <span className="min-w-0 flex-1 truncate text-ui text-foreground">{row.name}</span>
      {row.needsYou ? (
        <span
          className="size-1.5 shrink-0 rounded-full bg-amber-500 dark:bg-amber-300/90"
          aria-label="Needs you"
        />
      ) : row.threadCount > 0 ? (
        <span className="shrink-0 text-ui-xs tabular-nums text-muted-foreground">
          {row.threadCount}
        </span>
      ) : null}
    </button>
  );
}
