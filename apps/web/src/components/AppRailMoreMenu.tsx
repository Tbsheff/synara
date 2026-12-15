import { CheckIcon, CustomizeIcon, PinIcon } from "~/lib/icons";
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
  placement = "rail",
}: {
  readonly spaces: ReadonlyArray<AppRailMoreMenuEntry>;
  readonly projects: ReadonlyArray<AppRailMoreMenuEntry>;
  readonly pinnedKeys: ReadonlySet<string>;
  readonly onToggleShortcut: (key: string) => void;
  readonly items: readonly AppRailItem[];
  readonly onCustomize?: (() => void) | undefined;
  readonly placement?: "rail" | "footer" | undefined;
}) {
  const { t } = useTranslation();
  const editing = useEditorRailStore((state) => state.items !== null);
  const alerts = items.flatMap((item) =>
    item.badge && item.id !== "automations" ? [item.badge.accessibleLabel] : [],
  );
  const inFooter = placement === "footer";
  return (
    <Menu>
      <AppRailButton
        compact={inFooter}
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
        align={inFooter ? "end" : "start"}
        side={inFooter ? "top" : "right"}
        className="w-64 min-w-64 [&_[data-slot=menu-popup-body]]:max-h-[min(36rem,75vh)]"
      >
        {items.map((item) => {
          const isCurrent = !editing && item.active;
          const Glyph = isCurrent ? item.glyphs.active : item.glyphs.idle;
          return (
            <MenuItem
              key={item.id}
              onClick={item.onSelect}
              onMouseEnter={item.onMouseEnter}
              onFocus={item.onFocus}
              aria-current={isCurrent ? "page" : undefined}
              className="aria-[current=page]:bg-sidebar-accent"
            >
              <Glyph className="size-4 shrink-0" aria-hidden />
              <span className="min-w-0 flex-1 truncate">{item.label}</span>
              {item.badge ? (
                <span
                  className="text-ui-sm tabular-nums text-muted-foreground"
                  aria-label={item.badge.accessibleLabel}
                >
                  {item.badge.text}
                </span>
              ) : null}
              {isCurrent ? (
                <CheckIcon className="size-3.5 shrink-0 text-foreground" aria-hidden />
              ) : null}
            </MenuItem>
          );
        })}
        {items.length ? <MenuSeparator /> : null}
        <MenuSub>
          <MenuSubTrigger>
            <PinIcon className="size-4 shrink-0" aria-hidden />
            <span className="flex-1">{t("workspace:shortcuts")}</span>
          </MenuSubTrigger>
          <MenuSubPopup className="max-h-[min(36rem,75vh)] w-56 overflow-y-auto overscroll-contain">
            <MenuGroup>
              <MenuGroupLabel>{t("common:spaces")}</MenuGroupLabel>
              {spaces.map((entry) => (
                <MenuCheckboxItem
                  key={entry.key}
                  checked={pinnedKeys.has(entry.key)}
                  onCheckedChange={() => onToggleShortcut(entry.key)}
                >
                  <span className="block min-w-0 truncate" title={entry.label}>
                    {entry.label}
                  </span>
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
                    <span className="block min-w-0 truncate" title={entry.label}>
                      {entry.label}
                    </span>
                  </MenuCheckboxItem>
                ))
              )}
            </MenuGroup>
          </MenuSubPopup>
        </MenuSub>
        {onCustomize ? (
          <MenuGroup>
            <MenuItem onClick={onCustomize}>
              <CustomizeIcon className="size-4 shrink-0" aria-hidden />
              {t("common:customize")}
            </MenuItem>
          </MenuGroup>
        ) : null}
      </ComposerPickerMenuPopup>
    </Menu>
  );
}
