import { useRef, type ComponentType, type KeyboardEvent } from "react";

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
  const buttonRefs = useRef(new Map<GroupSettingsSection, HTMLButtonElement>());

  const handleKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    currentId: GroupSettingsSection,
  ) => {
    const count = props.sections.length;
    if (count === 0) return;
    const index = props.sections.indexOf(currentId);
    if (index === -1) return;

    let nextIndex: number | null = null;
    if (event.key === "ArrowDown" || event.key === "ArrowRight") {
      nextIndex = (index + 1) % count;
    } else if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
      nextIndex = (index - 1 + count) % count;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = count - 1;
    }
    if (nextIndex === null) return;

    event.preventDefault();
    const nextId = props.sections[nextIndex];
    if (!nextId) return;
    props.onSelect(nextId);
    buttonRefs.current.get(nextId)?.focus();
  };

  return (
    <nav
      aria-label={t("settings:hubSettingsSections")}
      className="shrink-0 border-b border-[color:var(--color-border-light)] px-3 py-2 sm:w-[216px] sm:overflow-y-auto sm:border-b-0 sm:border-r sm:px-2 sm:py-2.5"
    >
      <ul
        className={cn(
          "flex flex-row flex-wrap gap-1 sm:flex-col sm:flex-nowrap",
          SETTINGS_SIDEBAR_LIST_GAP_CLASS_NAME,
        )}
      >
        {props.sections.map((id) => {
          const isActive = id === props.active;
          const SectionIcon = GROUP_SETTINGS_SECTION_ICONS[id];
          return (
            <li key={id} className="shrink-0">
              <button
                ref={(node) => {
                  if (node) buttonRefs.current.set(id, node);
                  else buttonRefs.current.delete(id);
                }}
                type="button"
                tabIndex={isActive ? 0 : -1}
                aria-current={isActive ? "page" : undefined}
                className={cn(
                  SETTINGS_SIDEBAR_ITEM_CLASS_NAME,
                  "w-auto whitespace-nowrap px-2.5 sm:w-full sm:px-2",
                  isActive
                    ? SETTINGS_SIDEBAR_ROW_FILL_ACTIVE_CLASS_NAME
                    : SETTINGS_SIDEBAR_ROW_FILL_HOVER_CLASS_NAME,
                )}
                onKeyDown={(event) => handleKeyDown(event, id)}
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
                    title={t("workspace:unsavedChanges")}
                    className="ms-1 size-1.5 shrink-0 rounded-full bg-foreground/65 sm:ms-auto"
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
