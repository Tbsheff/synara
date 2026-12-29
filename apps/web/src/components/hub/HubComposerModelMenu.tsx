import type { KeyboardEvent, ReactNode } from "react";

import { useTranslation } from "~/i18n";
import { CheckIcon } from "~/lib/icons";
import {
  composerModelDisplayName,
  MODEL_PICKER_POPUP_ATTRIBUTE,
  type ComposerModelPickerRow,
} from "../chat/ComposerModelPicker.logic";
import { MenuItem, MenuSeparator, MenuSub, MenuSubTrigger } from "../ui/menu";
import { HubMenuPopup, HubMenuSubPopup } from "./HubMenuPopup";
import "./hubComposer.css";

export const HUB_COMPOSER_MODEL_LIMIT = 4;

export interface HubComposerEffort {
  readonly label: string;
  readonly value: string;
  readonly valueLabel: string;
  readonly disabled: boolean;
  readonly options: ReadonlyArray<{
    readonly value: string;
    readonly label: string;
    readonly isDefault: boolean;
  }>;
  readonly onChange: (value: string) => void;
}

function SelectedCheck() {
  return <CheckIcon aria-hidden="true" className="hub-composer-check" />;
}

export function HubComposerModelMenu({
  rows,
  effort,
  morePanel,
  moreOpen,
  onMoreOpenChange,
  onSelect,
  onTabKey,
}: {
  readonly rows: ReadonlyArray<ComposerModelPickerRow>;
  readonly effort: HubComposerEffort | null;
  readonly morePanel: ReactNode;
  readonly moreOpen: boolean;
  readonly onMoreOpenChange: (open: boolean) => void;
  readonly onSelect: (row: ComposerModelPickerRow) => void;
  readonly onTabKey: (event: KeyboardEvent<HTMLElement>) => void;
}) {
  const { t } = useTranslation();
  return (
    <HubMenuPopup
      {...{ [MODEL_PICKER_POPUP_ATTRIBUTE]: "" }}
      align="end"
      side="top"
      className="hub-composer-model-menu"
      onKeyDownCapture={(event) => {
        const bubbledFromSubmenu =
          !(event.target instanceof Node) || !event.currentTarget.contains(event.target);
        if (bubbledFromSubmenu) return;
        if (moreOpen || event.metaKey || event.ctrlKey || event.altKey) return;
        const row = /^[1-9]$/.test(event.key) ? rows[Number(event.key) - 1] : undefined;
        if (!row) return;
        event.preventDefault();
        event.stopPropagation();
        onSelect(row);
      }}
    >
      {rows.map((row, index) => (
        <MenuItem
          key={row.key}
          aria-current={row.selected ? "true" : undefined}
          closeOnClick={false}
          onClick={() => onSelect(row)}
        >
          <span className="min-w-0 flex-1 truncate">
            {composerModelDisplayName(row.provider, row.name)}
          </span>
          {row.selected ? (
            <SelectedCheck />
          ) : (
            <span aria-hidden="true" className="hub-composer-shortcut">
              {index + 1}
            </span>
          )}
        </MenuItem>
      ))}
      {rows.length > 0 ? <MenuSeparator /> : null}
      {effort ? (
        <>
          <MenuSub>
            <MenuSubTrigger disabled={effort.disabled}>
              <span className="min-w-0 flex-1 truncate">{effort.label}</span>
              <span className="hub-composer-effort-value">{effort.valueLabel}</span>
            </MenuSubTrigger>
            <HubMenuSubPopup className="hub-composer-effort-menu">
              <p className="hub-composer-effort-help">{t("workspace:hubComposerEffortHelp")}</p>
              {effort.options.map((option) => (
                <MenuItem
                  key={option.value}
                  aria-current={option.value === effort.value ? "true" : undefined}
                  onClick={() => effort.onChange(option.value)}
                >
                  <span className="min-w-0 flex-1 truncate">
                    {option.isDefault
                      ? t("workspace:hubComposerEffortRecommended", { effort: option.label })
                      : option.label}
                  </span>
                  {option.value === effort.value ? <SelectedCheck /> : null}
                </MenuItem>
              ))}
            </HubMenuSubPopup>
          </MenuSub>
          <MenuSeparator />
        </>
      ) : null}
      <MenuSub open={moreOpen} onOpenChange={onMoreOpenChange}>
        <MenuSubTrigger>
          <span className="min-w-0 flex-1 truncate">{t("workspace:hubComposerMoreModels")}</span>
        </MenuSubTrigger>
        <HubMenuSubPopup
          {...{ [MODEL_PICKER_POPUP_ATTRIBUTE]: "" }}
          className="hub-composer-more-models"
          onKeyDownCapture={onTabKey}
        >
          {morePanel}
        </HubMenuSubPopup>
      </MenuSub>
    </HubMenuPopup>
  );
}
