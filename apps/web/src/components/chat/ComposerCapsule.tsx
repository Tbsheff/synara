// FILE: ComposerCapsule.tsx
// Purpose: Floating capsules above the composer input. Activity that used to stack as
// w-14/15 strips (live changes, tasks, workflow, goal, tips, running agents,
// reconnecting) collapses into one compact pill each, in a wrapping row that floats over
// the transcript. A capsule can act on click, carry trailing actions, or open its full
// panel in a popover above it. Queued follow-ups stay a stacked panel.
// Layer: Chat composer UI
// Exports: ComposerCapsuleRow, ComposerCapsule, ComposerCapsulePopover,
// COMPOSER_CAPSULE_ACTION_CLASS_NAME

import { useState, type CSSProperties, type ReactNode } from "react";

import { cn } from "~/lib/utils";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import {
  COMPOSER_INLINE_ACTION_PILL_CLASS_NAME,
  COMPOSER_SURFACE_SHADOW_CLASS_NAME,
  RAISED_SURFACE_BORDER_CLASS_NAME,
} from "./composerPickerStyles";

/** Pill chrome: the composer's own glass material, so a capsule reads as a chip of the
 *  input below it. The radius goes through `--composer-radius` because
 *  `.chat-composer-surface` sets `border-radius` in unlayered CSS. */
const COMPOSER_CAPSULE_CLASS_NAME = [
  "chat-composer-surface pointer-events-auto inline-flex h-7 min-w-0 max-w-full items-center gap-1.5 border px-2.5 text-ui text-foreground [--composer-radius:9999px]",
  RAISED_SURFACE_BORDER_CLASS_NAME,
  COMPOSER_SURFACE_SHADOW_CLASS_NAME,
].join(" ");

/** Hover/open wash for clickable capsules, drawn on ::after: the glass fill is unlayered
 *  CSS, so a Tailwind `hover:bg-*` on the capsule itself would never win. */
const COMPOSER_CAPSULE_INTERACTIVE_CLASS_NAME =
  "cursor-pointer outline-none transition-transform duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.98] after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] after:transition-colors hover:text-foreground hover:after:bg-[var(--color-background-button-secondary-hover)] focus-visible:ring-1 focus-visible:ring-ring/60 data-popup-open:text-foreground data-popup-open:after:bg-[var(--color-background-button-secondary-hover)]";

/** Text action inside a capsule (tip "Turn on", "Use Medium"). */
export const COMPOSER_CAPSULE_ACTION_CLASS_NAME = cn(
  COMPOSER_INLINE_ACTION_PILL_CLASS_NAME,
  "rounded-full px-2 py-0 text-ui-sm leading-5",
);

const COMPOSER_CAPSULE_ROW_SELECTOR = "[data-composer-capsule-row]";
const COMPOSER_POPOVER_BOUNDARY_SELECTOR =
  "[data-composer-popover-boundary], [data-hub-worker-pane], main, [data-slot='sidebar-inset']";

export const COMPOSER_CAPSULE_POPOVER_COLLISION_AVOIDANCE = {
  side: "flip",
  align: "shift",
  fallbackAxisSide: "none",
} as const;

export function resolveComposerCapsuleAnchor(trigger: Element | null): Element | null {
  if (!trigger) {
    return null;
  }
  return trigger.closest(COMPOSER_CAPSULE_ROW_SELECTOR) ?? trigger;
}

export function resolveComposerCapsuleBoundary(
  trigger: Element | null,
): Element | "clipping-ancestors" {
  return trigger?.closest(COMPOSER_POPOVER_BOUNDARY_SELECTOR) ?? "clipping-ancestors";
}

export function ComposerCapsuleRow({ children }: { children: ReactNode }) {
  return (
    <div
      data-composer-capsule-row=""
      // Clicks between capsules fall through to the transcript under the overlay; the row
      // disappears (with its gap) when every capsule renders null.
      className="pointer-events-none flex min-w-0 flex-wrap items-center gap-1.5 pb-2 empty:hidden"
    >
      {children}
    </div>
  );
}

interface ComposerCapsuleProps {
  icon?: ReactNode;
  children: ReactNode;
  /** Makes the whole capsule a button. Ignored when `actions` are present. */
  onClick?: (() => void) | undefined;
  /** Trailing controls (tip action, dismiss) beside the label. */
  actions?: ReactNode;
  title?: string | undefined;
  /** Accessible name when the visible label is abbreviated (an action-style capsule). */
  ariaLabel?: string | undefined;
  /** Text direction for the label, for user or provider-authored content. */
  contentDir?: "auto" | "ltr" | "rtl" | undefined;
  role?: string;
  testId?: string;
  /** Border and text-tone variants (dashed opt-in, muted unavailable). Never a fill:
   *  the glass background is unlayered CSS that a utility class cannot override. */
  className?: string | undefined;
}

export function ComposerCapsule({
  icon,
  children,
  onClick,
  actions,
  title,
  ariaLabel,
  contentDir,
  role,
  testId,
  className,
}: ComposerCapsuleProps) {
  const label = (
    <>
      {icon}
      {/* User- or provider-authored labels opt into `dir="auto"` so the first-strong
          rule owns their direction and the ellipsis lands on their logical end. */}
      <span className="min-w-0 truncate" dir={contentDir}>
        {children}
      </span>
    </>
  );
  if (onClick && !actions) {
    return (
      <button
        type="button"
        className={cn(
          COMPOSER_CAPSULE_CLASS_NAME,
          COMPOSER_CAPSULE_INTERACTIVE_CLASS_NAME,
          className,
        )}
        title={title}
        aria-label={ariaLabel}
        data-testid={testId}
        onClick={onClick}
      >
        {label}
      </button>
    );
  }
  return (
    <div
      className={cn(COMPOSER_CAPSULE_CLASS_NAME, actions ? "pr-0.5" : null, className)}
      title={title}
      aria-label={ariaLabel}
      role={role}
      data-testid={testId}
    >
      {label}
      {actions ? <span className="flex shrink-0 items-center gap-0.5">{actions}</span> : null}
    </div>
  );
}

interface ComposerCapsulePopoverProps {
  icon?: ReactNode;
  label: ReactNode;
  title?: string | undefined;
  testId?: string;
  popupTestId?: string;
  /** The full panel. A function receives `close` for actions that hand focus back. */
  children: ReactNode | ((close: () => void) => ReactNode);
}

/** Capsule that opens its full panel in a popover above it (tasks, workflow, goal). The
 *  popover anchors to the capsule row, so it spans the composer width wherever the capsule sits. */
export function ComposerCapsulePopover({
  icon,
  label,
  title,
  testId,
  popupTestId,
  children,
}: ComposerCapsulePopoverProps) {
  const [open, setOpen] = useState(false);
  const [triggerElement, setTriggerElement] = useState<HTMLButtonElement | null>(null);
  const [initialAnchorWidthPx, setInitialAnchorWidthPx] = useState<number | null>(null);
  const anchorElement = resolveComposerCapsuleAnchor(triggerElement);
  const collisionBoundary = resolveComposerCapsuleBoundary(triggerElement);
  const hasCapsuleRow = anchorElement !== null && anchorElement !== triggerElement;
  const close = () => setOpen(false);
  const handleOpenChange = (nextOpen: boolean) => {
    if (nextOpen) {
      const measuredWidth =
        resolveComposerCapsuleAnchor(triggerElement)?.getBoundingClientRect().width;
      setInitialAnchorWidthPx(
        measuredWidth && Number.isFinite(measuredWidth) && measuredWidth > 0
          ? Math.round(measuredWidth)
          : null,
      );
    }
    setOpen(nextOpen);
  };
  const positionerStyle =
    hasCapsuleRow && initialAnchorWidthPx !== null
      ? ({ "--composer-capsule-anchor-width": `${initialAnchorWidthPx}px` } as CSSProperties)
      : undefined;
  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger
        ref={setTriggerElement}
        type="button"
        className={cn(COMPOSER_CAPSULE_CLASS_NAME, COMPOSER_CAPSULE_INTERACTIVE_CLASS_NAME)}
        title={title}
        data-testid={testId}
      >
        {icon}
        <span className="min-w-0 truncate">{label}</span>
      </PopoverTrigger>
      <PopoverPopup
        side="top"
        align="start"
        sideOffset={8}
        anchor={anchorElement}
        collisionBoundary={collisionBoundary}
        collisionPadding={8}
        collisionAvoidance={COMPOSER_CAPSULE_POPOVER_COLLISION_AVOIDANCE}
        positionerStyle={positionerStyle}
        positionerClassName={
          hasCapsuleRow
            ? "w-[min(var(--anchor-width,var(--composer-capsule-anchor-width,var(--app-chat-max-width,46rem))),var(--available-width))] max-w-(--available-width)"
            : "w-[min(28rem,var(--available-width))] max-w-(--available-width)"
        }
        className="w-full min-w-0 max-w-full ring-1 ring-border/70 duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] [&_[data-slot=popover-viewport]]:p-1.5"
        data-testid={popupTestId}
      >
        {typeof children === "function" ? children(close) : children}
      </PopoverPopup>
    </Popover>
  );
}
