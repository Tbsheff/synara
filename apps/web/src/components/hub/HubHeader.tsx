import "./hubHeader.css";

import type { ModelSelection } from "@synara/contracts";
import { useNavigate } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";

import { useTranslation } from "~/i18n";
import { useFeedbackDialogStore } from "~/feedbackDialogStore";
import { MegaphoneIcon, SettingsIcon, XIcon } from "~/lib/icons";
import { cn } from "~/lib/utils";
import type { ChatPaneChrome } from "../chat/ChatHeader";
import type { SurfacePanelToggleState } from "../chat/chatHeaderControls";
import { useProjectAgentSummariesStore } from "../chat/project/useProjectAgentSummaries";
import { HubDeleteDialog } from "../HubDeleteDialog";
import type { HubMenuProject } from "../HubMenuItems";
import { ChatComputerLabel } from "../hosts/ComputerPicker";
import { RenameDialog } from "../RenameDialog";
import { SidebarHeaderNavigationControls } from "../SidebarHeaderNavigationControls";
import { HubHeaderButton } from "./HubHeaderButton";
import { HubHeaderTabsContext } from "./HubHeaderContext";
import { HubHeaderMenu, type HubHeaderPanels } from "./HubHeaderMenu";
import { HubHeaderTitle } from "./HubHeaderTitle";
import { HubIconPicker } from "./HubIconPicker";
import { HubIconTile } from "./HubIconTile";
import { HubSidePanelToggle } from "./HubPanelControls";
import { useHubHeaderEditor } from "./useHubHeaderEditor";

export interface HubHeaderHub extends HubMenuProject {
  readonly defaultModelSelection: ModelSelection | null;
  readonly onOpenSettings: () => void;
}

export function HubHeader({
  hub,
  threadTabs,
  panels,
  actions,
  panelToggle,
  hideSidebarControls,
  paneChrome,
  onClosePane,
}: {
  readonly hub: HubHeaderHub;
  readonly threadTabs: ReactNode;
  readonly panels: HubHeaderPanels;
  readonly actions: ReactNode;
  readonly panelToggle: ReactNode;
  readonly hideSidebarControls: boolean;
  readonly paneChrome: ChatPaneChrome | null;
  readonly onClosePane?: (() => void) | undefined;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const summary = useProjectAgentSummariesStore(
    (state) => state.summariesByProjectId.get(hub.id) ?? null,
  );
  const { name, appearance, save } = useHubHeaderEditor({
    projectId: hub.id,
    projectName: hub.name,
    defaultModelSelection: hub.defaultModelSelection,
    summary,
  });
  const openFeedback = useFeedbackDialogStore((state) => state.openDialog);
  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const collapsed = paneChrome?.collapseActions === true;

  const menu = (
    <HubHeaderMenu
      hub={hub}
      summary={summary}
      panels={panels}
      extraAction={collapsed ? paneChrome?.overflowAction : undefined}
      onOpenSettings={collapsed ? hub.onOpenSettings : undefined}
      onRename={() => setRenaming(true)}
      onDelete={() => setDeleting(true)}
    />
  );
  const tabActions = (
    <>
      {menu}
      <RenameDialog
        open={renaming}
        title={t("workspace:hubRename")}
        description={t("workspace:hubRenameDescription")}
        initialValue={name}
        onOpenChange={setRenaming}
        onSave={(next) => save({ name: next })}
      />
    </>
  );
  const identity = (
    <div className="flex min-w-0 items-center gap-1">
      <HubIconPicker
        iconKey={appearance.iconKey}
        colorKey={appearance.colorKey}
        onChange={({ iconKey, colorKey }) =>
          save({ coordinatorIcon: iconKey, coordinatorColor: colorKey })
        }
      >
        <button
          type="button"
          aria-label={t("workspace:hubIconCustomize")}
          className="hub-focus shrink-0 cursor-pointer rounded-[8px] outline-none transition-opacity duration-150 [-webkit-app-region:no-drag] hover:opacity-80 motion-reduce:transition-none"
        >
          <HubIconTile appearance={appearance} size="md" />
        </button>
      </HubIconPicker>
      <div className="flex min-w-0 items-center gap-[3px] [-webkit-app-region:no-drag]">
        <HubHeaderTitle
          name={name}
          renaming={renaming}
          onRenamingChange={setRenaming}
          onRename={(next) => save({ name: next })}
        />
        {renaming ? null : menu}
      </div>
    </div>
  );

  return (
    <div className="flex h-7 min-w-0 flex-1 items-center gap-1">
      <div
        className={cn(
          "flex min-w-0 flex-1 items-center gap-1",
          paneChrome === null && "drag-region",
        )}
      >
        {hideSidebarControls ? null : (
          <SidebarHeaderNavigationControls className="md:pe-1" collapsedGapClassName="-me-1" />
        )}
        {paneChrome?.leading ?? null}
        <HubHeaderTabsContext.Provider
          value={{ identity, tabActions, onRename: () => setRenaming(true) }}
        >
          {threadTabs ?? identity}
        </HubHeaderTabsContext.Provider>
        {paneChrome?.titleTrailing ?? null}
        <ChatComputerLabel />
      </div>
      <div className="flex shrink-0 items-center gap-1 [-webkit-app-region:no-drag]">
        {actions}
        {collapsed ? null : (
          <>
            <HubHeaderButton label={t("workspace:sendFeedback")} onClick={() => openFeedback()}>
              <MegaphoneIcon className="size-5" aria-hidden />
            </HubHeaderButton>
            <HubHeaderButton
              label={t("workspace:hubSettings")}
              data-testid="hub-settings-button"
              onClick={hub.onOpenSettings}
            >
              <SettingsIcon className="size-5" aria-hidden />
            </HubHeaderButton>
          </>
        )}
        {panelToggle}
        {paneChrome?.trailing ?? null}
        {onClosePane ? (
          <HubHeaderButton
            label={t("chat:closeChat")}
            onMouseDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation();
              onClosePane();
            }}
          >
            <XIcon className="size-4" aria-hidden />
          </HubHeaderButton>
        ) : null}
      </div>
      <HubDeleteDialog
        hub={deleting ? { id: hub.id, name: hub.name } : null}
        onClose={() => setDeleting(false)}
        onDeleted={() => void navigate({ to: "/hubs" })}
      />
    </div>
  );
}

export function HubHeaderPanelToggle({
  attention,
  shortcut,
  onToggle,
}: {
  readonly attention: Pick<SurfacePanelToggleState, "attentionCount" | "unreadCount"> | null;
  readonly shortcut: string | null;
  readonly onToggle: () => void;
}) {
  return (
    <HubSidePanelToggle
      open={false}
      showUnreadDot
      unreadCount={attention?.unreadCount ?? 0}
      waitingCount={attention?.attentionCount ?? 0}
      shortcut={shortcut}
      onClick={() => {
        const fromKeyboard = document.activeElement?.matches(
          "[data-chat-dock-toggle]:focus-visible",
        );
        onToggle();
        if (!fromKeyboard) return;
        requestAnimationFrame(() =>
          document
            .querySelector<HTMLElement>("[data-hub-side-panel-toggle]")
            ?.focus({ preventScroll: true }),
        );
      }}
    />
  );
}
