import type { ComponentType } from "react";

import { SidebarLeadingIcon } from "~/components/SidebarLeadingIcon";
import { useTranslation } from "~/i18n";
import { createCentralIconComponent } from "~/lib/central-icons";
import { FolderOpenIcon, UsageGaugeIcon } from "~/lib/icons";
import { cn } from "~/lib/utils";
import {
  SETTINGS_SIDEBAR_ICON_CLASS_NAME,
  SETTINGS_SIDEBAR_ITEM_CLASS_NAME,
  SETTINGS_SIDEBAR_ITEM_LABEL_CLASS_NAME,
  SETTINGS_SIDEBAR_LIST_GAP_CLASS_NAME,
  SETTINGS_SIDEBAR_ROW_FILL_ACTIVE_CLASS_NAME,
  SETTINGS_SIDEBAR_ROW_FILL_HOVER_CLASS_NAME,
} from "~/settingsSidebarNavStyles";

import {
  GROUP_SETTINGS_SECTION_LABEL_KEYS,
  type GroupSettingsSection,
} from "./groupSettingsDialog.logic";

const GROUP_SETTINGS_SECTION_ICONS: Record<
  GroupSettingsSection,
  ComponentType<{ className?: string }>
> = {
  general: createCentralIconComponent("settings-gear-4"),
  memory: createCentralIconComponent("brain"),
  environment: FolderOpenIcon,
  usage: UsageGaugeIcon,
  plugins: createCentralIconComponent("plugin-1"),
  advanced: createCentralIconComponent("toolbox"),
};

export function GroupSettingsNav(props: {
  readonly sections: ReadonlyArray<GroupSettingsSection>;
  readonly active: GroupSettingsSection;
  readonly unsaved: ReadonlySet<GroupSettingsSection>;
  readonly onSelect: (section: GroupSettingsSection) => void;
}) {
  const { t } = useTranslation();
  return (
    <nav
      aria-label={t("settings:hubSettingsSections")}
      className="shrink-0 overflow-x-auto border-b border-[color:var(--color-border-light)] px-1.5 py-2 sm:w-[220px] sm:overflow-x-visible sm:overflow-y-auto sm:border-b-0 sm:border-r"
    >
      <ul className={cn("flex flex-row sm:flex-col", SETTINGS_SIDEBAR_LIST_GAP_CLASS_NAME)}>
        {props.sections.map((id) => {
          const isActive = id === props.active;
          const SectionIcon = GROUP_SETTINGS_SECTION_ICONS[id];
          return (
            <li key={id} className="shrink-0">
              <button
                type="button"
                aria-current={isActive ? "page" : undefined}
                className={cn(
                  SETTINGS_SIDEBAR_ITEM_CLASS_NAME,
                  "whitespace-nowrap",
                  isActive
                    ? SETTINGS_SIDEBAR_ROW_FILL_ACTIVE_CLASS_NAME
                    : SETTINGS_SIDEBAR_ROW_FILL_HOVER_CLASS_NAME,
                )}
                onClick={() => props.onSelect(id)}
              >
                <SidebarLeadingIcon size="sm" tone="text-inherit">
                  <SectionIcon className={SETTINGS_SIDEBAR_ICON_CLASS_NAME} />
                </SidebarLeadingIcon>
                <span className={SETTINGS_SIDEBAR_ITEM_LABEL_CLASS_NAME}>
                  {t(GROUP_SETTINGS_SECTION_LABEL_KEYS[id])}
                </span>
                {props.unsaved.has(id) ? (
                  <span
                    aria-label={t("workspace:unsavedChanges")}
                    className="ms-auto size-1.5 rounded-full bg-muted-foreground/60"
                  />
                ) : null}
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
