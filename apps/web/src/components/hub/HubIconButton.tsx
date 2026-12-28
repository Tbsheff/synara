import type { ComponentProps } from "react";

import { cn } from "~/lib/utils";
import { IconButton } from "../ui/icon-button";

export function HubIconButton({
  className,
  tooltip,
  label,
  ...props
}: Omit<ComponentProps<typeof IconButton>, "size" | "variant">) {
  return (
    <IconButton
      {...props}
      label={label}
      tooltip={tooltip ?? label}
      size="icon-xs"
      variant="ghost"
      className={cn(
        "hub-focus relative !size-7 shrink-0 cursor-pointer rounded-[8px] border-0 text-hub-ink shadow-none [&_svg]:opacity-100! hover:bg-hub-ghost aria-expanded:bg-[var(--hub-pressed)] [&_svg:not([class*='size-'])]:size-[18px]! [&_[data-slot=central-icon]:not([class*='size-'])]:size-[18px]!",
        className,
      )}
    />
  );
}
