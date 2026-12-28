import type { ComponentProps } from "react";

import { cn } from "~/lib/utils";
import {
  ComposerPickerMenuPopup,
  ComposerPickerMenuSubPopup,
} from "../chat/ComposerPickerMenuPopup";

export function HubMenuPopup({
  className,
  sideOffset,
  ...props
}: ComponentProps<typeof ComposerPickerMenuPopup>) {
  return (
    <ComposerPickerMenuPopup
      sideOffset={sideOffset ?? 6}
      className={cn("hub-menu", className)}
      {...props}
    />
  );
}

export function HubMenuSubPopup({
  className,
  ...props
}: ComponentProps<typeof ComposerPickerMenuSubPopup>) {
  return <ComposerPickerMenuSubPopup className={cn("hub-menu", className)} {...props} />;
}
