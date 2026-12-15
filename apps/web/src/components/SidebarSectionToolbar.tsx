// FILE: SidebarSectionToolbar.tsx
// Purpose: Cluster of header actions beside a sidebar section or project title.
// Layer: Sidebar UI primitive
// Exports: SidebarSectionToolbar

import type { ReactNode } from "react";
import { cn } from "~/lib/utils";

export function SidebarSectionToolbar({
  placement: placementProp,
  revealOnHover: revealOnHoverProp,
  forceVisible: forceVisibleProp,
  className,
  children,
}: {
  /** `inline` = Threads section header; `overlay` = Chats/project collapsible headers. */
  placement?: "inline" | "overlay";
  /** Fade in on `group/project-header` hover/focus (project rows only). */
  revealOnHover?: boolean;
  forceVisible?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const placement = placementProp ?? "inline";
  const revealOnHover = revealOnHoverProp ?? false;
  const forceVisible = forceVisibleProp ?? false;
  return (
    <div
      className={cn(
        "flex items-center gap-1.5",
        placement === "inline" ? "-mr-1" : "absolute top-1 right-1.5",
        revealOnHover &&
          "opacity-100 transition-opacity duration-150 ease-out motion-reduce:transition-none md:pointer-events-none md:opacity-0 md:group-hover/project-header:pointer-events-auto md:group-hover/project-header:opacity-100 md:project-header-focus:pointer-events-auto md:project-header-focus:opacity-100 md:has-[[data-state=open]]:pointer-events-auto md:has-[[data-state=open]]:opacity-100",
        revealOnHover && forceVisible && "md:pointer-events-auto md:opacity-100",
        className,
      )}
    >
      {children}
    </div>
  );
}
