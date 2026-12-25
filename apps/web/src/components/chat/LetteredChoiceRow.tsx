import type { ReactNode } from "react";

import { cn } from "~/lib/utils";

export function LetteredChoiceRow({
  letter,
  label,
  description,
  badge,
  selected,
  disabled,
  onSelect,
}: {
  readonly letter: string;
  readonly label: string;
  readonly description: string;
  readonly badge: ReactNode;
  readonly selected: boolean;
  readonly disabled: boolean;
  readonly onSelect: () => void;
}) {
  return (
    <button
      type="button"
      dir="auto"
      aria-pressed={selected}
      disabled={disabled}
      onClick={onSelect}
      className={cn(
        "group/choice flex w-full items-start gap-3 rounded-lg px-2.5 py-2 text-start transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--color-border-focus)]",
        selected
          ? "bg-[var(--color-background-button-secondary)]"
          : "hover:bg-[var(--color-background-button-secondary-hover)]",
        disabled && "cursor-not-allowed opacity-50",
      )}
    >
      <span
        className={cn(
          "flex size-7 shrink-0 items-center justify-center rounded-lg text-ui-sm transition-colors duration-150",
          selected
            ? "bg-[var(--color-text-foreground)] text-[var(--color-background-surface)]"
            : "bg-[var(--color-background-button-secondary)] text-muted-foreground group-hover/choice:text-foreground",
        )}
      >
        {letter}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 flex-wrap items-center gap-x-2">
          <span className="min-w-0 text-ui font-medium leading-5 wrap-anywhere text-foreground">
            {label}
          </span>
          {badge}
        </span>
        {description !== label ? (
          <span className="block text-ui-sm leading-5 text-pretty wrap-anywhere text-muted-foreground">
            {description}
          </span>
        ) : null}
      </span>
    </button>
  );
}
