import type { ThreadId } from "@synara/contracts";
import { type KeyboardEvent, useRef, useState } from "react";

import { useTranslation } from "~/i18n";
import { ChevronLeftIcon } from "~/lib/icons";
import { cn } from "~/lib/utils";
import { HubIconButton } from "./HubIconButton";
import { HubThreadMenu, type HubThreadMenuProps } from "./HubThreadMenu";
import { HubTooltip } from "./HubTooltip";

const TITLE_CLASS =
  "-ms-[9px] flex h-7 min-w-0 max-w-full items-center rounded-[8px] px-[9px] text-hub font-hub-label";

function TitleInput({
  title,
  onCommit,
  onClose,
}: {
  readonly title: string;
  readonly onCommit: (title: string) => void;
  readonly onClose: () => void;
}) {
  const { t } = useTranslation();
  const settledRef = useRef(false);
  const settle = (value: string | null) => {
    if (settledRef.current) return;
    settledRef.current = true;
    if (value !== null) onCommit(value);
    onClose();
  };
  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key !== "Enter" && event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    settle(event.key === "Enter" ? event.currentTarget.value : null);
  };
  return (
    <input
      autoFocus
      defaultValue={title}
      aria-label={t("workspace:hubThreadTitle")}
      data-testid="hub-thread-title-input"
      onFocus={(event) => event.currentTarget.select()}
      onBlur={(event) => settle(event.currentTarget.value)}
      onKeyDown={handleKeyDown}
      className={cn(
        TITLE_CLASS,
        "w-full flex-1 border-0 bg-hub-field text-hub-ink outline-none ring-1 ring-hub-accent",
      )}
    />
  );
}

export function HubThreadHeader({
  threadId,
  title,
  loading,
  onBack,
  onRename,
  menu,
}: {
  readonly threadId: ThreadId;
  readonly title: string;
  readonly loading: boolean;
  readonly onBack?: (() => void) | undefined;
  readonly onRename?: ((title: string) => void) | undefined;
  readonly menu: Omit<HubThreadMenuProps, "onRename" | "keepFocusOnClose">;
}) {
  const { t } = useTranslation();
  const [renamingThreadId, setRenamingThreadId] = useState<ThreadId | null>(null);
  const renaming = renamingThreadId === threadId && onRename !== undefined;
  const renameRequestedRef = useRef(false);

  return (
    <div className="hub-thread-header flex h-[37px] shrink-0 items-start gap-1 border-b border-transparent px-2 pt-1">
      {onBack ? (
        <HubIconButton label={t("workspace:hubThreadBack")} tooltipSide="bottom" onClick={onBack}>
          <ChevronLeftIcon aria-hidden className="size-[18px]! rtl:-scale-x-100" />
        </HubIconButton>
      ) : null}
      <div className="ms-1.5 flex min-w-0 flex-1">
        {loading ? (
          <span
            role="status"
            aria-label={title}
            className="my-2 h-3 w-28 max-w-full rounded-[4px] bg-hub-field motion-safe:animate-pulse"
          />
        ) : renaming ? (
          <TitleInput
            key={threadId}
            title={title}
            onCommit={onRename}
            onClose={() => setRenamingThreadId(null)}
          />
        ) : onRename ? (
          <HubTooltip label={t("workspace:rename")}>
            <button
              type="button"
              data-testid="hub-thread-title"
              aria-label={t("workspace:hubThreadRenameNamed", { title })}
              onClick={() => setRenamingThreadId(threadId)}
              className={cn(TITLE_CLASS, "hub-focus cursor-text text-hub-ink-2")}
            >
              <span className="truncate">{title}</span>
            </button>
          </HubTooltip>
        ) : (
          <span data-testid="hub-thread-title" className={cn(TITLE_CLASS, "text-hub-ink-2")}>
            <span className="truncate">{title}</span>
          </span>
        )}
      </div>
      <HubThreadMenu
        {...menu}
        onRename={
          onRename
            ? () => {
                renameRequestedRef.current = true;
                setRenamingThreadId(threadId);
              }
            : undefined
        }
        keepFocusOnClose={() => {
          const requested = renameRequestedRef.current;
          renameRequestedRef.current = false;
          return requested;
        }}
      />
    </div>
  );
}
