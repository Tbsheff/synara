import type { ComponentProps, ReactNode } from "react";

import { cn } from "~/lib/utils";
import { HubTooltip } from "./HubTooltip";

export function HubHeaderButton({
  label,
  tooltip,
  className,
  ...props
}: Omit<ComponentProps<"button">, "aria-label" | "type"> & {
  readonly label: string;
  readonly tooltip?: ReactNode;
}) {
  return (
    <HubTooltip label={tooltip ?? label}>
      <button
        {...props}
        type="button"
        aria-label={label}
        className={cn("hub-header-button hub-focus outline-none", className)}
      />
    </HubTooltip>
  );
}
