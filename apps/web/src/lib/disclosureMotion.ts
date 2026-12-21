import { cn } from "~/lib/utils";

export const DISCLOSURE_TRANSITION_MS = 180;
export const DISCLOSURE_CLEANUP_BUFFER_MS = 40;

export const MOTION_EASE_OUT_CLASS = "ease-[cubic-bezier(0.23,1,0.32,1)]";

export const DISCLOSURE_SHELL_MOTION_CLASS =
  "grid transition-[grid-template-rows,opacity] duration-180 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none";

export const DISCLOSURE_SHELL_OPEN_CLASS = "grid-rows-[1fr] opacity-100";
export const DISCLOSURE_SHELL_CLOSED_CLASS = "grid-rows-[0fr] opacity-0";

export const DISCLOSURE_INNER_CLASS = "min-h-0 overflow-hidden";

export const DISCLOSURE_CONTENT_MOTION_CLASS =
  "transition-[opacity,translate] duration-180 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none";

export const DISCLOSURE_CONTENT_OPEN_CLASS = "translate-none opacity-100";
export const DISCLOSURE_CONTENT_CLOSED_CLASS =
  "-translate-y-1 opacity-0 pointer-events-none motion-reduce:translate-none";

export const DISCLOSURE_FADE_MOTION_CLASS =
  "transition-opacity duration-180 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none";

export function disclosureFadeClassName(open: boolean, className?: string) {
  return cn(DISCLOSURE_FADE_MOTION_CLASS, open ? "opacity-100" : "opacity-0", className);
}

export const DISCLOSURE_CHEVRON_MOTION_CLASS =
  "size-3.5 shrink-0 text-muted-foreground transition-transform duration-180 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none";

export const DISCLOSURE_COLLAPSIBLE_PANEL_CLASS =
  "h-(--collapsible-panel-height) overflow-hidden transition-[height] duration-180 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none data-ending-style:h-0 data-starting-style:h-0 data-open:data-ending-style:[height:var(--collapsible-panel-height)]";

export const DISCLOSURE_WIDTH_MOTION_CLASS =
  "overflow-hidden transition-[width] duration-180 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none";

export function disclosureWidthClassName(
  open: boolean,
  openWidthClassName: string,
  className?: string,
) {
  return cn(DISCLOSURE_WIDTH_MOTION_CLASS, open ? openWidthClassName : "w-0", className);
}

export function disclosureShellClassName(open: boolean, className?: string) {
  return cn(
    DISCLOSURE_SHELL_MOTION_CLASS,
    open ? DISCLOSURE_SHELL_OPEN_CLASS : DISCLOSURE_SHELL_CLOSED_CLASS,
    className,
  );
}

export function disclosureContentClassName(open: boolean, className?: string) {
  return cn(
    DISCLOSURE_CONTENT_MOTION_CLASS,
    open ? DISCLOSURE_CONTENT_OPEN_CLASS : DISCLOSURE_CONTENT_CLOSED_CLASS,
    className,
  );
}

export function disclosureChevronClassName(open: boolean, className?: string) {
  return cn(DISCLOSURE_CHEVRON_MOTION_CLASS, open && "rotate-90", className);
}

export const POPOVER_ENTER_MOTION_CLASS =
  "transition-[scale,opacity] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none starting:scale-98 starting:opacity-0 motion-reduce:starting:scale-100 motion-reduce:starting:opacity-100";

export const DISCLOSURE_POP_OPEN_MS = 220;
export const DISCLOSURE_POP_CLOSE_MS = 150;

export const DISCLOSURE_POP_MOTION_CLASS =
  "origin-top-right transition-[opacity,translate,scale] duration-220 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none";

export const DISCLOSURE_POP_OPEN_CLASS = "translate-none scale-100 opacity-100";
export const DISCLOSURE_POP_CLOSED_CLASS =
  "translate-y-1.5 scale-[0.97] opacity-0 pointer-events-none duration-150 motion-reduce:translate-none motion-reduce:scale-100";

export function disclosurePopClassName(open: boolean, className?: string) {
  return cn(
    DISCLOSURE_POP_MOTION_CLASS,
    open ? DISCLOSURE_POP_OPEN_CLASS : DISCLOSURE_POP_CLOSED_CLASS,
    className,
  );
}

export const THREAD_SWITCH_MOTION_CLASS =
  "transition-opacity duration-140 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none";

export const THREAD_SWITCH_ENTER_CLASS =
  "opacity-100 starting:opacity-0 motion-reduce:starting:opacity-100";

export const PANE_REVEAL_MOTION_CLASS =
  "transition-[translate,opacity] duration-180 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none";

export const PANE_REVEAL_FROM_RIGHT_CLASS =
  "translate-none opacity-100 starting:translate-x-2 starting:opacity-0 motion-reduce:starting:translate-x-0 motion-reduce:starting:opacity-100";

export const PANE_REVEAL_FROM_LEFT_CLASS =
  "translate-none opacity-100 starting:-translate-x-1.5 starting:opacity-0 motion-reduce:starting:translate-x-0 motion-reduce:starting:opacity-100";

export const SPLIT_PANE_ENTER_CLASS =
  "transition-opacity duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] starting:opacity-0 motion-reduce:transition-none motion-reduce:starting:opacity-100";

export function paneSwitchLayerClassName(
  active: boolean,
  direction: "forward" | "back",
  options?: { readonly slideOnMount?: boolean },
) {
  const slideOnMount = options?.slideOnMount ?? true;
  if (!active) {
    return cn(
      "pointer-events-none invisible -z-10 [contain:strict] [content-visibility:hidden] opacity-0",
      direction === "forward" ? "translate-x-2" : "-translate-x-1.5",
      "motion-reduce:translate-none",
    );
  }
  return cn(
    "visible z-0 [content-visibility:visible]",
    PANE_REVEAL_MOTION_CLASS,
    slideOnMount
      ? direction === "forward"
        ? PANE_REVEAL_FROM_RIGHT_CLASS
        : PANE_REVEAL_FROM_LEFT_CLASS
      : cn("translate-none", THREAD_SWITCH_ENTER_CLASS),
  );
}
