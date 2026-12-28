import type { ProjectAgentSummary } from "@synara/contracts";
import { useRef } from "react";

import { useFeedbackDialogStore } from "~/feedbackDialogStore";
import { useTranslation } from "~/i18n";
import { runHubLifecycleAction } from "~/lib/hubActions";
import { EllipsisIcon } from "~/lib/icons";
import { useStore } from "~/store";
import { HubPanelMenuItems } from "../chat/HubHeaderActions";
import type { SurfacePanelToggleState } from "../chat/chatHeaderControls";
import {
  DELETE_KEY,
  HubCardMenuItem,
  hubMenuState,
  runMenuShortcut,
  useHubFolderActions,
  useHubPin,
  type HubMenuProject,
} from "../HubMenuItems";
import { hasUnseenCompletion } from "../Sidebar.logic";
import { Menu, MenuSeparator, MenuSub, MenuSubTrigger, MenuTrigger } from "../ui/menu";
import { HubHeaderButton } from "./HubHeaderButton";
import { HubMenuPopup, HubMenuSubPopup } from "./HubMenuPopup";

export interface HubHeaderPanels {
  readonly environment: SurfacePanelToggleState | null;
  readonly project: SurfacePanelToggleState | null;
  readonly library: SurfacePanelToggleState | null;
}

export function HubHeaderMenu({
  hub,
  summary,
  panels,
  extraAction,
  onOpenSettings,
  onRename,
  onDelete,
}: {
  readonly hub: HubMenuProject;
  readonly summary: ProjectAgentSummary | null;
  readonly panels: HubHeaderPanels;
  readonly extraAction?: { readonly label: string; readonly onSelect: () => void } | undefined;
  readonly onOpenSettings?: (() => void) | undefined;
  readonly onRename: () => void;
  readonly onDelete: () => void;
}) {
  const { t } = useTranslation();
  const { archived, paused } = hubMenuState(summary);
  const { pinned, togglePinned } = useHubPin(hub.id);
  const folderActions = useHubFolderActions(hub);
  const openFeedback = useFeedbackDialogStore((state) => state.openDialog);
  const markThreadUnread = useStore((state) => state.markThreadUnread);
  const coordinatorThreadId = summary?.coordinatorThreadId ?? null;
  const coordinator = useStore((state) =>
    coordinatorThreadId ? state.sidebarThreadSummaryById[coordinatorThreadId] : undefined,
  );
  const renameAfterClose = useRef(false);
  const attention = panels.environment?.attention === true;
  const label = t("common:moreOptions");

  return (
    <Menu
      modal={false}
      onOpenChangeComplete={(open) => {
        if (open || !renameAfterClose.current) return;
        const afterMenuReturnsFocus = requestAnimationFrame;
        afterMenuReturnsFocus(() => {
          renameAfterClose.current = false;
          onRename();
        });
      }}
    >
      <MenuTrigger
        render={
          <HubHeaderButton
            label={attention ? t("chat:needsAttention", { value0: label }) : label}
            tooltip={label}
          />
        }
      >
        <EllipsisIcon className="size-5" aria-hidden />
        {attention ? (
          <span
            aria-hidden
            className="absolute top-1 right-1 size-1.5 rounded-full bg-hub-waiting"
          />
        ) : null}
      </MenuTrigger>
      <HubMenuPopup
        align="start"
        side="bottom"
        finalFocus={() => !renameAfterClose.current}
        onKeyDownCapture={runMenuShortcut}
      >
        {archived ? null : (
          <HubCardMenuItem
            label={pinned ? t("chat:pinned_unpin") : t("common:pin")}
            shortcut="P"
            onClick={togglePinned}
          />
        )}
        {coordinator?.latestTurn?.completedAt ? (
          <HubCardMenuItem
            label={t("workspace:hubMarkAsUnread")}
            shortcut="U"
            disabled={hasUnseenCompletion(coordinator)}
            onClick={() => markThreadUnread(coordinator.id)}
          />
        ) : null}
        <HubCardMenuItem
          label={t("workspace:rename")}
          shortcut="R"
          onClick={() => {
            renameAfterClose.current = true;
          }}
        />
        <MenuSeparator />
        {onOpenSettings ? (
          <HubCardMenuItem label={t("workspace:hubSettings")} onClick={onOpenSettings} />
        ) : null}
        {archived ? null : (
          <HubCardMenuItem
            label={paused ? t("chat:detail_resume") : t("workspace:detail_pause")}
            onClick={() => void runHubLifecycleAction(paused ? "resume" : "pause", hub)}
          />
        )}
        {panels.environment || panels.project || panels.library ? (
          <MenuSub keepOpenOnFocusOut>
            <MenuSubTrigger>
              <span className="min-w-0 flex-1 truncate">{t("workspace:hubActivity")}</span>
              {attention ? (
                <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-hub-waiting" />
              ) : null}
            </MenuSubTrigger>
            <HubMenuSubPopup>
              <HubPanelMenuItems {...panels} />
            </HubMenuSubPopup>
          </MenuSub>
        ) : null}
        <MenuSub keepOpenOnFocusOut>
          <MenuSubTrigger>
            <span className="min-w-0 flex-1 truncate">{t("workspace:hubFolder")}</span>
          </MenuSubTrigger>
          <HubMenuSubPopup>
            {folderActions.map(({ label: name, run }) => (
              <HubCardMenuItem key={name} label={name} onClick={run} />
            ))}
          </HubMenuSubPopup>
        </MenuSub>
        {extraAction ? (
          <HubCardMenuItem label={extraAction.label} onClick={extraAction.onSelect} />
        ) : null}
        <MenuSeparator />
        <HubCardMenuItem label={t("workspace:sendFeedback")} onClick={openFeedback} />
        <MenuSeparator />
        <HubCardMenuItem
          label={archived ? t("workspace:detail_unarchive") : t("workspace:detail_archive")}
          shortcut="A"
          onClick={() => void runHubLifecycleAction(archived ? "unarchive" : "archive", hub)}
        />
        <HubCardMenuItem
          label={t("computer:detail_delete")}
          shortcut={DELETE_KEY}
          destructive
          onClick={onDelete}
        />
      </HubMenuPopup>
    </Menu>
  );
}
