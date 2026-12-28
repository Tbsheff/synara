import type { ComponentProps, ReactElement, ReactNode } from "react";

import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";

export function HubTooltip({
  label,
  side,
  children,
}: {
  readonly label: ReactNode;
  readonly side?: ComponentProps<typeof TooltipPopup>["side"];
  readonly children: ReactElement;
}) {
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipPopup
        side={side ?? "bottom"}
        sideOffset={side === "top" ? 4 : 6}
        className="hub-tooltip"
        viewportClassName="p-0"
      >
        {label}
      </TooltipPopup>
    </Tooltip>
  );
}
