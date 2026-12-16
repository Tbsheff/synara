import type { ReactNode } from "react";

import { cn } from "~/lib/utils";

export interface ThreadAttributionHeaderProps {
  readonly title: string;
  readonly onOpen?: (() => void) | undefined;
  readonly trailing?: ReactNode;
  readonly className?: string | undefined;
}

export function ThreadAttributionHeader({
  title,
  onOpen,
  trailing,
  className,
}: ThreadAttributionHeaderProps) {
  const stem = (
    <svg
      viewBox="0 0 14 12"
      fill="none"
      aria-hidden="true"
      className="size-3.5 shrink-0 translate-y-[2px] text-[var(--border-strong,var(--color-border-heavy))] transition-colors duration-150 group-hover/threadattr:text-foreground rtl:-scale-x-100"
    >
      <path
        d="M1.5 11.5V7.5C1.5 4.74 3.74 2.5 6.5 2.5H12.5"
        stroke="currentColor"
        strokeWidth="1.25"
        strokeLinecap="round"
      />
    </svg>
  );

  return (
    <div
      data-thread-attribution-header=""
      className={cn(
        "group/threadattr flex min-w-0 max-w-full items-center gap-1.5 text-ui-sm leading-snug text-muted-foreground",
        className,
      )}
    >
      {onOpen ? (
        <button
          type="button"
          title={title}
          onClick={onOpen}
          className="inline-flex min-w-0 max-w-full cursor-pointer items-center gap-1.5 rounded-xs text-left text-muted-foreground transition-[color,transform] duration-150 ease-out hover:text-foreground motion-safe:active:scale-[0.985] focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
        >
          {stem}
          <span className="min-w-0 truncate underline decoration-[var(--border-strong,var(--color-border-heavy))] decoration-from-font underline-offset-[3px] [text-decoration-skip-ink:auto] transition-[text-decoration-color] duration-150 group-hover/threadattr:decoration-foreground">
            {title}
          </span>
        </button>
      ) : (
        <span className="inline-flex min-w-0 max-w-full items-center gap-1.5" title={title}>
          {stem}
          <span className="min-w-0 truncate">{title}</span>
        </span>
      )}
      {trailing ? (
        <span className="inline-flex shrink-0 items-center gap-1.5 text-ui-xs">{trailing}</span>
      ) : null}
    </div>
  );
}
