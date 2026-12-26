import { useTranslation } from "~/i18n";
import {
  BellIcon,
  FoldersIcon,
  LayoutAlignRightIcon,
  LayoutRightIcon,
  PanelTopOpenIcon,
  WorkflowIcon,
} from "~/lib/icons";
import { Menu, MenuCheckboxItem, MenuTrigger } from "../ui/menu";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { ComposerPickerMenuPopup } from "./ComposerPickerMenuPopup";
import {
  ChatHeaderIconButton,
  PanelAttentionBadge,
  SurfacePanelToggle,
  type SurfacePanelToggleState,
} from "./chatHeaderControls";

export function HubHeaderActions({
  environment,
  project,
  library,
  rightDockOpen,
  onToggleRightDock,
}: {
  environment: SurfacePanelToggleState;
  project: SurfacePanelToggleState;
  library: SurfacePanelToggleState;
  rightDockOpen: boolean;
  onToggleRightDock: () => void;
}) {
  const { t } = useTranslation();
  const activity = t("workspace:hubActivity");
  const attention = project.attentionCount || project.attention ? project : environment;
  const label = project.attentionCount
    ? `${activity}, ${t("workspace:hubAttentionCount", { count: project.attentionCount })}`
    : attention.attention
      ? t("chat:needsAttention", { value0: activity })
      : activity;
  const items = [
    {
      state: environment,
      icon: PanelTopOpenIcon,
      name: t("workspace:inbox"),
      action: t("chat:environment_togglePanel"),
    },
    {
      state: project,
      icon: WorkflowIcon,
      name: t("chat:activityControls"),
      action: t("chat:toggleHubPanel"),
    },
    {
      state: library,
      icon: FoldersIcon,
      name: t("chat:activityCollection"),
      action: t("chat:toggleLibraryPanel"),
    },
  ];
  return (
    <>
      <Menu modal={false}>
        <Tooltip>
          <TooltipTrigger
            render={
              <MenuTrigger
                render={<ChatHeaderIconButton tone="surface" label={label} className="relative" />}
              >
                <BellIcon className="size-4" aria-hidden />
                <PanelAttentionBadge state={attention} />
              </MenuTrigger>
            }
          />
          <TooltipPopup side="bottom">{activity}</TooltipPopup>
        </Tooltip>
        <ComposerPickerMenuPopup
          align="end"
          side="bottom"
          className="w-52 min-w-48"
          aria-label={activity}
        >
          {items.map(({ state, icon: Icon, name, action }) => {
            const hasAttention = state.attention === true || Boolean(state.attentionCount);
            return (
              <MenuCheckboxItem
                key={name}
                checked={state.open}
                onCheckedChange={state.onOpenChange}
                closeOnClick
                aria-label={`${name}, ${hasAttention ? t("chat:needsAttention", { value0: action }) : action}`}
              >
                <span className="flex min-w-0 flex-1 items-center gap-2">
                  <Icon className="size-4 shrink-0" aria-hidden />
                  <span className="min-w-0 flex-1 truncate">{name}</span>
                  {state.attentionCount ? (
                    <span
                      aria-hidden
                      data-testid="hub-header-menu-attention-count"
                      className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center gap-1 rounded-full bg-status-waiting/12 px-1.5 text-ui-xs font-medium leading-none text-status-waiting tabular-nums"
                    >
                      <span className="size-1.5 shrink-0 rounded-full bg-status-waiting" />
                      <span>{state.attentionCount}</span>
                    </span>
                  ) : state.attention ? (
                    <span
                      aria-hidden
                      className="size-1.5 shrink-0 rounded-full bg-status-waiting"
                    />
                  ) : null}
                </span>
              </MenuCheckboxItem>
            );
          })}
        </ComposerPickerMenuPopup>
      </Menu>
      <SurfacePanelToggle
        state={{
          open: rightDockOpen,
          onOpenChange: onToggleRightDock,
          attention: !rightDockOpen && (project.attention === true || !!project.attentionCount),
        }}
        icon={rightDockOpen ? LayoutRightIcon : LayoutAlignRightIcon}
        ariaLabel={t("chat:toggleRightSidebar")}
        tooltip={rightDockOpen ? t("chat:closeRightSidebar") : t("chat:openRightSidebar")}
      />
    </>
  );
}
