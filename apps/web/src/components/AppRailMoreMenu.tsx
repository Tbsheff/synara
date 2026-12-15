import { CustomizeIcon, PinIcon } from "~/lib/icons";
import { useEditorRailStore } from "~/editorRailStore";
import { ComposerPickerMenuPopup } from "./chat/ComposerPickerMenuPopup";
import { AppRailButton, RAIL_MORE_GLYPHS, type AppRailItem } from "./AppRail";
import {
  Menu,
  MenuCheckboxItem,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
  MenuSub,
  MenuSubTrigger,
  MenuSubPopup,
} from "./ui/menu";
import { useTranslation } from "~/i18n";

export type AppRailMoreMenuEntry = {
  /** Shortcut key ("space:…" / "project:…"). */
  readonly key: string;
  readonly label: string;
};

export function AppRailMoreMenu({
  spaces,
  projects,
  pinnedKeys,
  onToggleShortcut,
  items,
  onCustomize,
}: {
  readonly spaces: ReadonlyArray<AppRailMoreMenuEntry>;
  readonly projects: ReadonlyArray<AppRailMoreMenuEntry>;
  readonly pinnedKeys: ReadonlySet<string>;
  readonly onToggleShortcut: (key: string) => void;
  readonly items: readonly AppRailItem[];
  readonly onCustomize?: (() => void) | undefined;
}) {
  const { t } = useTranslation();
  const editing = useEditorRailStore((state) => state.items !== null);
  const alerts = items.flatMap((item) =>
    item.badge && item.id !== "automations" ? [item.badge.accessibleLabel] : [],
  );
  return (
    <Menu>
      <AppRailButton
        trigger={<MenuTrigger />}
        item={{
          id: "more",
          label: t("common:more"),
          glyphs: RAIL_MORE_GLYPHS,
          active: !editing && items.some((item) => item.active),
          badge: alerts.length ? { text: "", accessibleLabel: alerts.join(", ") } : null,
        }}
      />
      <ComposerPickerMenuPopup
        align="start"
        side="right"
        className="max-h-[min(36rem,80vh)] w-64 min-w-64 overflow-y-auto"
      >
        {items.map((item) => {
          const Glyph = item.active ? item.glyphs.active : item.glyphs.idle;
          return (
            <MenuItem
              key={item.id}
              onClick={item.onSelect}
              onMouseEnter={item.onMouseEnter}
              onFocus={item.onFocus}
              aria-current={!editing && item.active ? "page" : undefined}
              className="aria-[current=page]:bg-sidebar-accent"
            >
              <Glyph className="size-4" />
              <span className="min-w-0 flex-1 truncate">{item.label}</span>
              {item.badge ? (
                <span
                  className="text-ui-sm tabular-nums text-muted-foreground"
                  aria-label={item.badge.accessibleLabel}
                >
                  {item.badge.text}
                </span>
              ) : null}
            </MenuItem>
          );
        })}
        {items.length ? <MenuSeparator /> : null}
        <MenuSub>
          <MenuSubTrigger>
            <PinIcon className="size-4" />
            <span className="flex-1">{t("workspace:shortcuts")}</span>
          </MenuSubTrigger>
          <MenuSubPopup className="max-h-[min(36rem,80vh)] w-56 overflow-y-auto">
            <MenuGroup>
              <MenuGroupLabel>{t("common:spaces")}</MenuGroupLabel>
              {spaces.map((entry) => (
                <MenuCheckboxItem
                  key={entry.key}
                  checked={pinnedKeys.has(entry.key)}
                  onCheckedChange={() => onToggleShortcut(entry.key)}
                >
                  <span className="min-w-0 truncate">{entry.label}</span>
                </MenuCheckboxItem>
              ))}
            </MenuGroup>
            <MenuSeparator />
            <MenuGroup>
              <MenuGroupLabel>{t("workspace:sections_projects")}</MenuGroupLabel>
              {projects.length === 0 ? (
                <div className="px-2.5 py-1 text-ui text-muted-foreground">
                  {t("common:emptyStates_noProjects")}
                </div>
              ) : (
                projects.map((entry) => (
                  <MenuCheckboxItem
                    key={entry.key}
                    checked={pinnedKeys.has(entry.key)}
                    onCheckedChange={() => onToggleShortcut(entry.key)}
                  >
                    <span className="min-w-0 truncate">{entry.label}</span>
                  </MenuCheckboxItem>
                ))
              )}
            </MenuGroup>
          </MenuSubPopup>
        </MenuSub>
        {onCustomize ? (
          <MenuGroup>
            <MenuItem onClick={onCustomize}>
              <CustomizeIcon className="size-4" />
              {t("common:customize")}
            </MenuItem>
          </MenuGroup>
        ) : null}
      </ComposerPickerMenuPopup>
    </Menu>
  );
}
