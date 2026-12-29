import "./hubIconPicker.css";

import { useRef, useState, type KeyboardEvent, type ReactElement, type RefObject } from "react";

import { useTranslation } from "~/i18n";
import { IssueNotPlannedIcon, SearchIcon } from "~/lib/icons";
import { handleRadioGridKeyDown } from "~/lib/radioGridKeyboard";
import { cn } from "~/lib/utils";
import {
  COORDINATOR_COLOR_OPTIONS,
  COORDINATOR_ICON_OPTIONS,
  DEFAULT_COORDINATOR_COLOR_KEY,
  DEFAULT_COORDINATOR_ICON_KEY,
  type CoordinatorIconOption,
} from "../chat/group/coordinatorAppearance";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { ScrollArea } from "../ui/scroll-area";
import { Tooltip, TooltipCreateHandle, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { HUB_FIELD_CLASS } from "./hubStyles";

const GRID_COLUMNS = 8;
const ICON_CELL_SELECTOR = "[data-hub-icon-option]";

export interface HubIconSelection {
  readonly iconKey: string;
  readonly colorKey: string;
}

export interface HubIconPickerProps extends HubIconSelection {
  readonly onChange: (next: HubIconSelection) => void;
  readonly children: ReactElement;
}

function matches(option: CoordinatorIconOption, name: string, query: string): boolean {
  const words = `${name} ${option.label} ${option.keywords}`.toLowerCase().split(/\s+/);
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((part) => words.some((word) => word.startsWith(part)));
}

export function HubIconPicker({ children, ...panel }: HubIconPickerProps) {
  const { t } = useTranslation();
  const searchRef = useRef<HTMLInputElement>(null);
  return (
    <Popover>
      <PopoverTrigger render={children} />
      <PopoverPopup
        align="start"
        side="bottom"
        sideOffset={6}
        className="hub-icon-picker"
        aria-label={t("workspace:hubIconCustomize")}
        initialFocus={searchRef}
      >
        <HubIconPickerPanel {...panel} searchRef={searchRef} />
      </PopoverPopup>
    </Popover>
  );
}

function HubIconPickerPanel({
  iconKey,
  colorKey,
  onChange,
  searchRef,
}: Omit<HubIconPickerProps, "children"> & {
  readonly searchRef: RefObject<HTMLInputElement | null>;
}) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [tooltip] = useState(() => TooltipCreateHandle<string>());
  const gridRef = useRef<HTMLDivElement>(null);

  const icons = COORDINATOR_ICON_OPTIONS.map((option) => ({
    option,
    name: t(option.labelKey),
  })).filter(({ option, name }) => matches(option, name, query));
  const tabStopKey = icons.some(({ option }) => option.key === iconKey)
    ? iconKey
    : icons[0]?.option.key;

  const onSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      gridRef.current?.querySelector<HTMLElement>(`${ICON_CELL_SELECTOR}[tabindex="0"]`)?.focus();
    } else if (event.key === "Enter" && query.trim() !== "" && icons[0]) {
      event.preventDefault();
      onChange({ iconKey: icons[0].option.key, colorKey });
    }
  };

  const onGridKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const cells = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(ICON_CELL_SELECTOR));
    if (
      event.key === "ArrowUp" &&
      cells.indexOf(document.activeElement as HTMLElement) < GRID_COLUMNS
    ) {
      event.preventDefault();
      searchRef.current?.focus();
      return;
    }
    handleRadioGridKeyDown(event, ICON_CELL_SELECTOR, {
      columns: GRID_COLUMNS,
      selectOnMove: false,
    });
  };

  return (
    <div data-hub-color={colorKey} className="flex flex-col gap-3">
      <label className={cn(HUB_FIELD_CLASS, "flex h-7 cursor-text items-center gap-2 px-2.5")}>
        <SearchIcon className="size-4 shrink-0 text-hub-ink-2" aria-hidden />
        <input
          ref={searchRef}
          type="text"
          value={query}
          autoComplete="off"
          spellCheck={false}
          placeholder={t("workspace:searchIcons")}
          aria-label={t("workspace:searchIcons")}
          className="h-full min-w-0 flex-1 bg-transparent [font-family:inherit] text-hub text-hub-ink outline-none select-text placeholder:text-hub-ink-2"
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={onSearchKeyDown}
        />
      </label>
      <ScrollArea scrollFade className="h-72 [--scroll-edge-fade-size:28px]">
        <div
          ref={gridRef}
          role="radiogroup"
          aria-label={t("workspace:hubIconGrid")}
          className="grid grid-cols-8 gap-1"
          onKeyDown={onGridKeyDown}
        >
          {icons.map(({ option, name }) => (
            <TooltipTrigger
              key={option.key}
              handle={tooltip}
              payload={name}
              render={
                <button
                  type="button"
                  role="radio"
                  data-hub-icon-option=""
                  aria-label={name}
                  aria-checked={option.key === iconKey}
                  tabIndex={option.key === tabStopKey ? 0 : -1}
                  className="hub-icon-picker-cell"
                  onClick={() => onChange({ iconKey: option.key, colorKey })}
                />
              }
            >
              <option.Icon />
            </TooltipTrigger>
          ))}
        </div>
        {icons.length === 0 ? (
          <p role="status" className="py-6 text-center text-hub text-hub-ink-2">
            {t("workspace:hubIconSearchEmpty")}
          </p>
        ) : null}
      </ScrollArea>
      <div role="separator" className="-mx-3 h-px bg-hub-line" />
      <div
        role="radiogroup"
        aria-label={t("workspace:hubColorGrid")}
        className="grid grid-cols-10 gap-1"
        onKeyDown={(event) => handleRadioGridKeyDown(event, "[role=radio]")}
      >
        {COORDINATOR_COLOR_OPTIONS.map((option) => {
          const name = t(option.labelKey);
          return (
            <TooltipTrigger
              key={option.key}
              handle={tooltip}
              payload={name}
              render={
                <button
                  type="button"
                  role="radio"
                  aria-label={name}
                  aria-checked={option.key === colorKey}
                  tabIndex={option.key === colorKey ? 0 : -1}
                  className="hub-icon-picker-color"
                  onClick={() => onChange({ iconKey, colorKey: option.key })}
                />
              }
            >
              <span data-hub-color={option.key} />
            </TooltipTrigger>
          );
        })}
      </div>
      <div className="-mx-3 -mb-3">
        <div role="separator" className="h-px bg-hub-line" />
        <div className="p-1.5">
          <button
            type="button"
            className="hub-focus flex h-7 w-full cursor-pointer items-center justify-center gap-1 rounded-[8px] px-[9px] text-hub font-hub-label text-hub-ink outline-none hover:bg-hub-ghost"
            onClick={() =>
              onChange({
                iconKey: DEFAULT_COORDINATOR_ICON_KEY,
                colorKey: DEFAULT_COORDINATOR_COLOR_KEY,
              })
            }
          >
            <IssueNotPlannedIcon className="size-5 -scale-x-100" aria-hidden />
            {t("workspace:hubIconReset")}
          </button>
        </div>
      </div>
      <Tooltip handle={tooltip}>
        {({ payload }) => (
          <TooltipPopup side="top" className="hub-tooltip" viewportClassName="p-0">
            {payload}
          </TooltipPopup>
        )}
      </Tooltip>
    </div>
  );
}
