import { useRef, type KeyboardEvent } from "react";

import { useTranslation } from "~/i18n";
import { CentralIcon } from "~/lib/central-icons";
import { LineChartIcon, PluginIcon, SettingsIcon } from "~/lib/icons";
import { cn } from "~/lib/utils";

import {
  GROUP_SETTINGS_NAV_GROUPS,
  GROUP_SETTINGS_SECTION_LABEL_KEYS,
  type GroupSettingsSection,
} from "./groupSettingsDialog.logic";

const NAV_ICON_CLASS_NAME = "size-5 shrink-0";

function NavIcon({ section }: { readonly section: GroupSettingsSection }) {
  switch (section) {
    case "general":
      return <SettingsIcon className={NAV_ICON_CLASS_NAME} aria-hidden />;
    case "notifications":
      return <CentralIcon name="bell" className={NAV_ICON_CLASS_NAME} />;
    case "memory":
      return <CentralIcon name="brain" className={NAV_ICON_CLASS_NAME} />;
    case "environment":
      return <CentralIcon name="cloud" className={NAV_ICON_CLASS_NAME} />;
    case "plugins":
      return <PluginIcon className={NAV_ICON_CLASS_NAME} aria-hidden />;
    case "usage":
      return <LineChartIcon className={NAV_ICON_CLASS_NAME} aria-hidden />;
    case "advanced":
      return <CentralIcon name="maintenance" className={NAV_ICON_CLASS_NAME} />;
  }
}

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

  const groups = GROUP_SETTINGS_NAV_GROUPS.map((group) =>
    group.filter((id) => props.sections.includes(id)),
  ).filter((group) => group.length > 0);

  return (
    <nav
      aria-label={t("settings:hubSettingsSections")}
      className="hub-settings-nav flex shrink-0 flex-col gap-4 overflow-y-auto border-hub-line p-4 max-sm:flex-row max-sm:flex-wrap max-sm:gap-1 max-sm:border-b max-sm:p-2 sm:w-48 sm:border-r"
    >
      {groups.map((group) => (
        <ul key={group[0]} className="flex flex-col gap-px max-sm:flex-row max-sm:flex-wrap">
          {group.map((id) => {
            const isActive = id === props.active;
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
                    "hub-focus flex h-8 w-full cursor-pointer items-center gap-3 whitespace-nowrap rounded-[8px] px-2 text-hub font-hub-label text-hub-ink outline-none",
                    isActive
                      ? "bg-hub-selected hover:bg-[image:linear-gradient(var(--hub-line-soft),var(--hub-line-soft))]"
                      : "hover:bg-hub-line-soft",
                  )}
                  onKeyDown={(event) => handleKeyDown(event, id)}
                  onClick={() => props.onSelect(id)}
                >
                  <NavIcon section={id} />
                  <span className="min-w-0 truncate">
                    {t(GROUP_SETTINGS_SECTION_LABEL_KEYS[id])}
                  </span>
                  {props.unsaved.has(id) ? (
                    <span
                      aria-label={t("workspace:unsavedChanges")}
                      title={t("workspace:unsavedChanges")}
                      className="ms-auto size-1.5 shrink-0 rounded-full bg-hub-ink-2"
                    />
                  ) : null}
                </button>
              </li>
            );
          })}
        </ul>
      ))}
    </nav>
  );
}
