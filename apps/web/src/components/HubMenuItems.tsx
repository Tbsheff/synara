import type { ProjectAgentSummary, ProjectId, ThreadId } from "@synara/contracts";
import { useNavigate, useRouter } from "@tanstack/react-router";
import type { KeyboardEvent } from "react";

import { copyTextToClipboard, useCopyPathToClipboard } from "~/hooks/useCopyToClipboard";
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
import { isDesktopPresentation } from "~/lib/hosts/workspacePresentation";
import { popOutThreadInMiniChat } from "~/miniChat/miniChatRequests";
import { isMiniChatAvailable } from "~/miniChat/miniChatWindow";
import { readNativeApi } from "~/nativeApi";
import { usePinnedProjectAgentsStore } from "~/pinnedProjectAgentsStore";
import { useStore } from "~/store";
import type { Project, SidebarThreadSummary } from "~/types";
import { ComposerPickerMenuSubPopup } from "./chat/ComposerPickerMenuPopup";
import { HubMenuPopup, HubMenuSubPopup } from "./hub/HubMenuPopup";
import { hasUnseenCompletion } from "./Sidebar.logic";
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

interface HubMenuProps {
  readonly hub: HubMenuProject;
  readonly summary: ProjectAgentSummary | null;
  readonly onOpenSettings: (projectId: ProjectId, mode: "onboarding" | "edit") => void;
  readonly onDelete: (hub: HubMenuProject) => void;
}

export function useHubPin(projectId: ProjectId) {
  const pinned = usePinnedProjectAgentsStore((store) =>
    store.pinnedProjectAgentIds.includes(projectId),
  );
  const togglePinned = usePinnedProjectAgentsStore((store) => store.toggleProjectAgentPinned);
  return { pinned, togglePinned: () => togglePinned(projectId) };
}

export const hubMenuState = (summary: ProjectAgentSummary | null) => ({
  configured: summary?.configured === true,
  archived: summary?.archivedAt != null,
  paused: summary?.pausedAt != null,
});

export function HubMenuItems({ hub, summary, onOpenSettings, onDelete }: HubMenuProps) {
  const { t } = useTranslation();
  const { configured, archived, paused } = hubMenuState(summary);
  const { pinned, togglePinned } = useHubPin(hub.id);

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
            onClick={togglePinned}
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

export function useHubFolderActions(hub: HubMenuProject) {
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
  return [
    { icon: FolderOpenIcon, label: t("workspace:project_openInFinder"), run: openInFinder },
    {
      icon: KanbanIcon,
      label: t("workspace:project_openInKanban"),
      run: () => void navigate({ to: "/kanban/$projectId", params: { projectId: hub.id } }),
    },
    { icon: CopyIcon, label: t("workspace:copyPath"), run: () => copyPath(hub.cwd) },
  ];
}

function HubFolderMenu({ hub }: { readonly hub: HubMenuProject }) {
  const { t } = useTranslation();
  const actions = useHubFolderActions(hub);
  return (
    <MenuSub keepOpenOnFocusOut>
      <MenuSubTrigger className={SIDEBAR_CONTEXT_MENU_ITEM_CLASS_NAME}>
        <SidebarContextMenuIcon icon={FolderOpenIcon} />
        <span>{t("workspace:hubFolder")}</span>
      </MenuSubTrigger>
      <ComposerPickerMenuSubPopup className={SIDEBAR_CONTEXT_MENU_PANEL_CLASS_NAME}>
        {actions.map(({ icon, label, run }) => (
          <HubMenuItem key={label} icon={icon} label={label} onClick={run} />
        ))}
      </ComposerPickerMenuSubPopup>
    </MenuSub>
  );
}

export function HubCardMenuItem({
  label,
  shortcut,
  destructive,
  disabled,
  onClick,
}: {
  readonly label: string;
  readonly shortcut?: string;
  readonly destructive?: boolean;
  readonly disabled?: boolean;
  readonly onClick: () => void;
}) {
  return (
    <MenuItem
      variant={destructive ? "destructive" : "default"}
      disabled={disabled ?? false}
      aria-keyshortcuts={shortcut}
      onClick={onClick}
    >
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {shortcut ? (
        <kbd
          aria-hidden
          className="ms-4 text-hub-sm font-hub-label leading-[calc(17/13)] text-hub-ink-2 [font-family:inherit]"
        >
          {shortcut === DELETE_KEY ? "⌫" : shortcut}
        </kbd>
      ) : null}
    </MenuItem>
  );
}

export const DELETE_KEY = "Backspace";

export function runMenuShortcut(event: KeyboardEvent<HTMLDivElement>) {
  const inSubmenu = !event.currentTarget.contains(event.target as Node);
  if (inSubmenu || event.metaKey || event.ctrlKey || event.altKey) return;
  const key = event.key === "Delete" ? DELETE_KEY : event.key;
  const item = [
    ...event.currentTarget.querySelectorAll<HTMLElement>(
      "[aria-keyshortcuts]:not([data-disabled])",
    ),
  ].find((entry) => entry.getAttribute("aria-keyshortcuts")?.toLowerCase() === key.toLowerCase());
  if (!item) return;
  event.preventDefault();
  event.stopPropagation();
  item.click();
}

export function HubCardMenu({
  hub,
  summary,
  coordinator,
  onOpenSettings,
  onDelete,
}: HubMenuProps & { readonly coordinator: SidebarThreadSummary | null }) {
  const { t } = useTranslation();
  const router = useRouter();
  const markThreadUnread = useStore((state) => state.markThreadUnread);
  const { configured, archived, paused } = hubMenuState(summary);
  const { pinned, togglePinned } = useHubPin(hub.id);
  const folderActions = useHubFolderActions(hub);
  const coordinatorThreadId = archived ? null : (summary?.coordinatorThreadId ?? null);

  const threadUrl = (threadId: ThreadId) =>
    new URL(
      router.buildLocation({ to: "/$threadId", params: { threadId } }).href,
      window.location.origin,
    ).toString();
  const copyLink = (threadId: ThreadId) => {
    void copyTextToClipboard(threadUrl(threadId)).then(
      () => toastManager.add({ type: "success", title: t("git:linkCopied") }),
      (error: unknown) =>
        toastManager.add({
          type: "error",
          title: t("workspace:hubCopyLinkFailed"),
          description: errorText(error),
        }),
    );
  };

  return (
    <HubMenuPopup align="end" side="bottom" onKeyDownCapture={runMenuShortcut}>
      {coordinatorThreadId && !isDesktopPresentation ? (
        <>
          <HubCardMenuItem
            label={t("workspace:hubOpenInNewTab")}
            onClick={() =>
              void window.open(threadUrl(coordinatorThreadId), "_blank", "noopener,noreferrer")
            }
          />
          <MenuSeparator />
        </>
      ) : null}
      {coordinatorThreadId && isMiniChatAvailable() ? (
        <>
          <HubCardMenuItem
            label={t("workspace:popOutInNewWindow")}
            onClick={() => popOutThreadInMiniChat(coordinatorThreadId)}
          />
          <MenuSeparator />
        </>
      ) : null}
      {configured && !archived ? (
        <>
          <HubCardMenuItem
            label={pinned ? t("chat:pinned_unpin") : t("common:pin")}
            shortcut="P"
            onClick={togglePinned}
          />
          {coordinator?.latestTurn?.completedAt ? (
            <HubCardMenuItem
              label={t("workspace:hubMarkAsUnread")}
              shortcut="U"
              disabled={hasUnseenCompletion(coordinator)}
              onClick={() => markThreadUnread(coordinator.id)}
            />
          ) : null}
          {coordinatorThreadId && !isDesktopPresentation ? (
            <HubCardMenuItem
              label={t("computer:panel_copyLink")}
              shortcut="C"
              onClick={() => copyLink(coordinatorThreadId)}
            />
          ) : null}
          <MenuSeparator />
        </>
      ) : null}
      <HubCardMenuItem
        label={configured ? t("common:settings") : t("computer:setUp")}
        shortcut="S"
        onClick={() => onOpenSettings(hub.id, configured ? "edit" : "onboarding")}
      />
      {configured && !archived ? (
        <HubCardMenuItem
          label={paused ? t("chat:detail_resume") : t("workspace:detail_pause")}
          onClick={() => void runHubLifecycleAction(paused ? "resume" : "pause", hub)}
        />
      ) : null}
      <MenuSub keepOpenOnFocusOut>
        <MenuSubTrigger>
          <span className="min-w-0 flex-1 truncate">{t("workspace:hubFolder")}</span>
        </MenuSubTrigger>
        <HubMenuSubPopup>
          {folderActions.map(({ label, run }) => (
            <HubCardMenuItem key={label} label={label} onClick={run} />
          ))}
        </HubMenuSubPopup>
      </MenuSub>
      <MenuSeparator />
      {configured ? (
        <HubCardMenuItem
          label={archived ? t("workspace:detail_unarchive") : t("workspace:detail_archive")}
          shortcut="A"
          onClick={() => void runHubLifecycleAction(archived ? "unarchive" : "archive", hub)}
        />
      ) : null}
      <HubCardMenuItem
        label={t("computer:detail_delete")}
        shortcut={DELETE_KEY}
        destructive
        onClick={() => onDelete(hub)}
      />
    </HubMenuPopup>
  );
}
