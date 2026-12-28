import type { ReactNode } from "react";

import { cn } from "~/lib/utils";

import { ComposerPickerSelectPopup } from "../ComposerPickerMenuPopup";
import { Select, SelectTrigger, SelectValue } from "../../ui/select";

export const HUB_SELECT_TRIGGER_CLASS =
  "hub-focus flex h-7 min-h-7 w-[256px] min-w-0 shrink-0 cursor-pointer items-center justify-between gap-1.5 rounded-[8px] border-0 bg-hub-field px-2 text-left text-hub font-hub-label text-hub-ink shadow-none outline-none hover:bg-hub-field-hover data-popup-open:bg-hub-field-hover disabled:cursor-default data-disabled:cursor-default sm:min-h-7 sm:text-hub";

export function HubSettingsRow({
  label,
  description,
  children,
  htmlFor,
  descriptionId,
  className,
}: {
  readonly label: ReactNode;
  readonly description?: ReactNode;
  readonly children?: ReactNode;
  readonly htmlFor?: string | undefined;
  readonly descriptionId?: string | undefined;
  readonly className?: string | undefined;
}) {
  const Label = htmlFor ? "label" : "div";
  return (
    <div className={cn("flex items-center gap-7 py-3", className)}>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <Label htmlFor={htmlFor} className="text-hub text-hub-ink">
          {label}
        </Label>
        {description ? (
          <div id={descriptionId} className="text-hub text-hub-ink-2">
            {description}
          </div>
        ) : null}
      </div>
      {children ? <div className="flex shrink-0 items-center gap-2">{children}</div> : null}
    </div>
  );
}

export function HubSettingsHeading({
  children,
  description,
  action,
  id,
  className,
  titleClassName,
}: {
  readonly children: ReactNode;
  readonly description?: ReactNode;
  readonly action?: ReactNode;
  readonly id?: string | undefined;
  readonly className?: string | undefined;
  readonly titleClassName?: string | undefined;
}) {
  return (
    <div className={cn("flex items-center gap-7 pt-4", className)}>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <h3 id={id} className={cn("text-hub font-hub-heading text-hub-ink", titleClassName)}>
          {children}
        </h3>
        {description ? <p className="text-hub text-hub-ink-2">{description}</p> : null}
      </div>
      {action ? <div className="flex shrink-0 items-center gap-2">{action}</div> : null}
    </div>
  );
}

export function HubSettingsDivider({ className }: { readonly className?: string | undefined }) {
  return <div role="separator" className={cn("my-4 h-px shrink-0 bg-hub-line", className)} />;
}

export function HubSelect({
  value,
  onValueChange,
  ariaLabel,
  valueContent,
  children,
  disabled,
  className,
}: {
  readonly value: string;
  readonly onValueChange: (value: string) => void;
  readonly ariaLabel: string;
  readonly valueContent: ReactNode;
  readonly children: ReactNode;
  readonly disabled?: boolean | undefined;
  readonly className?: string | undefined;
}) {
  return (
    <Select
      value={value}
      disabled={disabled ?? false}
      onValueChange={(next) => {
        if (next !== null) onValueChange(next);
      }}
    >
      <SelectTrigger
        aria-label={ariaLabel}
        variant="ghost"
        className={cn(
          HUB_SELECT_TRIGGER_CLASS,
          "focus-visible:ring-0 data-pressed:bg-hub-field-hover [:hover,[data-pressed]]:bg-hub-field-hover [:hover,[data-pressed]]:text-hub-ink",
          "[&_[data-slot=select-icon]]:grid [&_[data-slot=select-icon]]:size-5 [&_[data-slot=select-icon]]:place-items-center [&_[data-slot=select-icon]_svg]:size-4 [&_[data-slot=select-icon]_svg]:opacity-60",
          className,
        )}
      >
        <SelectValue>{valueContent}</SelectValue>
      </SelectTrigger>
      <ComposerPickerSelectPopup shellClassName="hub-menu" className="p-1.5">
        {children}
      </ComposerPickerSelectPopup>
    </Select>
  );
}
