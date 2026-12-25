import type { ProjectAgentSummary, ProjectId } from "@synara/contracts";
import { useNavigate } from "@tanstack/react-router";

import { useCopyPathToClipboard } from "~/hooks/useCopyToClipboard";
import { useTranslation } from "~/i18n";
import { errorText, runHubLifecycleAction } from "~/lib/hubActions";
import {
  ArchiveIcon,
  CopyIcon,
  FolderOpenIcon,
  KanbanIcon,
  PauseIcon,
  PinIcon,
  PlayIcon,
  SettingsIcon,
  Trash2,
  type LucideIcon,
} from "~/lib/icons";
import { readNativeApi } from "~/nativeApi";
import { usePinnedProjectAgentsStore } from "~/pinnedProjectAgentsStore";
import type { Project } from "~/types";
import { ComposerPickerMenuSubPopup } from "./chat/ComposerPickerMenuPopup";
import {
  SIDEBAR_CONTEXT_MENU_ITEM_CLASS_NAME,
  SIDEBAR_CONTEXT_MENU_PANEL_CLASS_NAME,
  SidebarContextMenuIcon,
} from "./sidebarContextMenuStyles";
import { MenuItem, MenuSeparator, MenuSub, MenuSubTrigger } from "./ui/menu";
import { toastManager } from "./ui/toast";

export type HubMenuProject = Pick<Project, "id" | "name" | "cwd">;

function HubMenuItem({
  icon,
  label,
  destructive,
  onClick,
}: {
  readonly icon: LucideIcon;
  readonly label: string;
  readonly destructive?: boolean;
  readonly onClick: () => void;
}) {
  return (
    <MenuItem
      variant={destructive ? "destructive" : "default"}
      className={destructive ? undefined : SIDEBAR_CONTEXT_MENU_ITEM_CLASS_NAME}
      onClick={onClick}
    >
      <SidebarContextMenuIcon icon={icon} />
      <span>{label}</span>
    </MenuItem>
  );
}

export function HubMenuItems({
  hub,
  summary,
  onOpenSettings,
  onDelete,
}: {
  readonly hub: HubMenuProject;
  readonly summary: ProjectAgentSummary | null;
  readonly onOpenSettings: (projectId: ProjectId, mode: "onboarding" | "edit") => void;
  readonly onDelete: (hub: HubMenuProject) => void;
}) {
  const { t } = useTranslation();
  const configured = summary?.configured === true;
  const archived = summary?.archivedAt != null;
  const paused = summary?.pausedAt != null;
  const pinned = usePinnedProjectAgentsStore((store) =>
    store.pinnedProjectAgentIds.includes(hub.id),
  );
  const togglePinned = usePinnedProjectAgentsStore((store) => store.toggleProjectAgentPinned);

  return (
    <>
      <HubMenuItem
        icon={SettingsIcon}
        label={configured ? t("common:settings") : t("computer:setUp")}
        onClick={() => onOpenSettings(hub.id, configured ? "edit" : "onboarding")}
      />
      {configured && !archived ? (
        <>
          <HubMenuItem
            icon={PinIcon}
            label={pinned ? t("chat:pinned_unpin") : t("common:pin")}
            onClick={() => togglePinned(hub.id)}
          />
          <HubMenuItem
            icon={paused ? PlayIcon : PauseIcon}
            label={paused ? t("chat:detail_resume") : t("workspace:detail_pause")}
            onClick={() => void runHubLifecycleAction(paused ? "resume" : "pause", hub)}
          />
        </>
      ) : null}
      <HubFolderMenu hub={hub} />
      <MenuSeparator />
      {configured ? (
        <HubMenuItem
          icon={ArchiveIcon}
          label={archived ? t("workspace:detail_unarchive") : t("workspace:detail_archive")}
          onClick={() => void runHubLifecycleAction(archived ? "unarchive" : "archive", hub)}
        />
      ) : null}
      <HubMenuItem
        icon={Trash2}
        label={t("workspace:deleteHub2")}
        destructive
        onClick={() => onDelete(hub)}
      />
    </>
  );
}

function HubFolderMenu({ hub }: { readonly hub: HubMenuProject }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const copyPath = useCopyPathToClipboard();
  const openInFinder = () => {
    void readNativeApi()
      ?.shell.showInFolder(hub.cwd)
      .catch((error: unknown) => {
        toastManager.add({
          type: "error",
          title: t("workspace:toast_unableToOpenInFinder"),
          description: errorText(error),
        });
      });
  };
  return (
    <MenuSub keepOpenOnFocusOut>
      <MenuSubTrigger className={SIDEBAR_CONTEXT_MENU_ITEM_CLASS_NAME}>
        <SidebarContextMenuIcon icon={FolderOpenIcon} />
        <span>{t("workspace:hubFolder")}</span>
      </MenuSubTrigger>
      <ComposerPickerMenuSubPopup className={SIDEBAR_CONTEXT_MENU_PANEL_CLASS_NAME}>
        <HubMenuItem
          icon={FolderOpenIcon}
          label={t("workspace:project_openInFinder")}
          onClick={openInFinder}
        />
        <HubMenuItem
          icon={KanbanIcon}
          label={t("workspace:project_openInKanban")}
          onClick={() => void navigate({ to: "/kanban/$projectId", params: { projectId: hub.id } })}
        />
        <HubMenuItem
          icon={CopyIcon}
          label={t("workspace:copyPath")}
          onClick={() => copyPath(hub.cwd)}
        />
      </ComposerPickerMenuSubPopup>
    </MenuSub>
  );
}
