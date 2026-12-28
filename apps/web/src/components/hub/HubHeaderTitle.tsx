import { useRef, useState } from "react";

import { useTranslation } from "~/i18n";
import { GROUP_NAME_MAX_CHARS } from "../chat/group/groupSettingsDialog.logic";
import { HubTooltip } from "./HubTooltip";

export function HubHeaderTitle({
  name,
  renaming,
  onRenamingChange,
  onRename,
}: {
  readonly name: string;
  readonly renaming: boolean;
  readonly onRenamingChange: (renaming: boolean) => void;
  readonly onRename: (name: string) => void;
}) {
  const { t } = useTranslation();
  const titleRef = useRef<HTMLButtonElement>(null);
  if (renaming) {
    return (
      <HubHeaderTitleInput
        name={name}
        onClose={(next, restoreFocus) => {
          onRenamingChange(false);
          if (next !== null) onRename(next);
          if (restoreFocus) requestAnimationFrame(() => titleRef.current?.focus());
        }}
      />
    );
  }
  return (
    <h2 className="-me-[7.5px] flex min-w-0 [-webkit-app-region:no-drag]">
      <HubTooltip label={t("workspace:rename")}>
        <button
          ref={titleRef}
          type="button"
          className="hub-header-title hub-focus min-w-0 cursor-text truncate outline-none"
          onClick={() => onRenamingChange(true)}
        >
          {name}
        </button>
      </HubTooltip>
    </h2>
  );
}

function HubHeaderTitleInput({
  name,
  onClose,
}: {
  readonly name: string;
  readonly onClose: (next: string | null, restoreFocus: boolean) => void;
}) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState(name);
  const closed = useRef(false);
  const close = (save: boolean, restoreFocus: boolean) => {
    if (closed.current) return;
    closed.current = true;
    const next = draft.trim();
    onClose(save && next !== "" && next !== name ? next : null, restoreFocus);
  };
  return (
    <span className="relative flex min-w-7 [-webkit-app-region:no-drag]">
      <span aria-hidden className="hub-header-title invisible min-w-0 truncate whitespace-pre">
        {draft}
      </span>
      <input
        ref={(input) => {
          input?.select();
        }}
        autoFocus
        value={draft}
        maxLength={GROUP_NAME_MAX_CHARS}
        aria-label={t("workspace:hubName")}
        className="hub-header-title absolute inset-0 w-full bg-transparent outline-none select-text"
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => close(true, false)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key !== "Enter" && event.key !== "Escape") return;
          event.preventDefault();
          event.stopPropagation();
          close(event.key === "Enter", true);
        }}
      />
    </span>
  );
}
