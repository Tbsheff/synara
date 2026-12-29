import type { ResolvedKeybindingsConfig } from "@synara/contracts";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useEffectEvent, useId, useState, type RefObject } from "react";

import { useTranslation } from "~/i18n";
import { resolveShortcutCommand, shortcutLabelForCommand } from "~/keybindings";
import { SearchIcon, XIcon } from "~/lib/icons";
import { serverConfigQueryOptions } from "~/lib/serverReactQuery";
import { HubTooltip } from "./hub/HubTooltip";
import { HUBS_PAGE_ICON_BUTTON_CLASS } from "./HubsPage.logic";

const NO_KEYBINDINGS: ResolvedKeybindingsConfig = [];
const OPEN_OVERLAY_SELECTOR = '[role="dialog"], [role="alertdialog"], [role="menu"]';

export function HubsPageSearch({
  inputRef,
  query,
  open,
  onQueryChange,
  onOpenChange,
  onGoToResults,
}: {
  readonly inputRef: RefObject<HTMLInputElement | null>;
  readonly query: string;
  readonly open: boolean;
  readonly onQueryChange: (query: string) => void;
  readonly onOpenChange: (open: boolean) => void;
  readonly onGoToResults: () => void;
}) {
  const { t } = useTranslation();
  const helpId = useId();
  const [returnFocus, setReturnFocus] = useState(false);
  const { data } = useQuery({
    ...serverConfigQueryOptions(),
    select: (config) => config.keybindings,
  });
  const keybindings = data ?? NO_KEYBINDINGS;

  const onWindowKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || document.querySelector(OPEN_OVERLAY_SELECTOR)) return;
    if (resolveShortcutCommand(event, keybindings) !== "chat.find") return;
    event.preventDefault();
    if (!open) onOpenChange(true);
    inputRef.current?.select();
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onWindowKeyDown(event);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);

  if (!open) {
    return (
      <HubTooltip
        side="bottom"
        label={
          <>
            {t("workspace:hubsSearchLabel")}
            <kbd className="ms-2 [font-family:inherit] text-hub-xs opacity-57">
              {shortcutLabelForCommand(keybindings, "chat.find")}
            </kbd>
          </>
        }
      >
        <button
          type="button"
          autoFocus={returnFocus}
          aria-label={t("workspace:hubsSearchLabel")}
          className={HUBS_PAGE_ICON_BUTTON_CLASS}
          onClick={() => onOpenChange(true)}
        >
          <SearchIcon />
        </button>
      </HubTooltip>
    );
  }

  const close = () => {
    setReturnFocus(true);
    onQueryChange("");
    onOpenChange(false);
  };

  return (
    <div className="hub-field flex h-7 w-96 min-w-0 items-center gap-2 rounded-[8px] bg-hub-field ps-3 pe-[3px]">
      <SearchIcon aria-hidden className="size-4 shrink-0 text-hub-ink-2" />
      <input
        ref={inputRef}
        autoFocus
        type="search"
        value={query}
        placeholder={t("workspace:hubsSearch")}
        aria-label={t("workspace:hubsSearchLabel")}
        aria-describedby={helpId}
        className="h-full min-w-0 flex-1 appearance-none bg-transparent text-hub text-hub-ink outline-none placeholder:text-hub-ink-3"
        onChange={(event) => onQueryChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "ArrowDown") {
            event.preventDefault();
            onGoToResults();
          } else if (event.key === "Escape") {
            event.preventDefault();
            if (query) onQueryChange("");
            else close();
          }
        }}
      />
      <span id={helpId} className="sr-only">
        {t("workspace:hubsSearchHelp")}
      </span>
      <button
        type="button"
        aria-label={t("workspace:hubClearSearch")}
        className="hub-focus flex size-[22px] shrink-0 cursor-pointer items-center justify-center rounded-[5px] text-hub-ink-2 hover:bg-hub-ghost"
        onClick={() => {
          if (!query) {
            close();
            return;
          }
          onQueryChange("");
          inputRef.current?.focus();
        }}
      >
        <XIcon className="size-4" />
      </button>
    </div>
  );
}
