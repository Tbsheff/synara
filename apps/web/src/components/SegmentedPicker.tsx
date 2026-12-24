import type { CSSProperties, ReactNode } from "react";

import { useRadioGroupKeyboardNav } from "~/hooks/useRadioGroupKeyboardNav";
import { cn } from "~/lib/utils";
import { Tooltip, TooltipPopup, TooltipTrigger } from "./ui/tooltip";

export interface SegmentedPickerOption<T extends string> {
  readonly value: T;
  readonly label: string;
  readonly icon?: ReactNode;
  readonly trailing?: ReactNode;
  readonly disabled?: boolean;
  readonly title?: string;
  readonly tooltip?: ReactNode;
}

function pillGeometry(index: number, count: number, inset: string): CSSProperties {
  const cell = `(100% - 2 * ${inset}) / ${count}`;
  return {
    left: inset,
    width: `calc(${cell})`,
    transform: `translateX(${index * 100}%)`,
  };
}

function segmentedOptionClassName({
  variant,
  small,
  field,
  active,
}: {
  variant: "capsule" | "buttons" | "inline" | "underline";
  small: boolean;
  field: boolean;
  active: boolean;
}): string {
  const tone = active ? "text-foreground" : "text-muted-foreground hover:text-foreground";
  if (variant === "inline") {
    return cn(
      "focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-50 inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full px-3 text-ui whitespace-nowrap transition-colors",
      active &&
        "bg-white shadow-[0_1px_2px_rgba(0,0,0,0.12)] dark:bg-foreground/7 dark:shadow-none",
      tone,
    );
  }
  const capsule = variant === "capsule";
  const underline = variant === "underline";
  return cn(
    "focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-50 relative z-10 flex min-w-0 items-center justify-center gap-1.5 text-ui font-medium transition-colors duration-200",
    capsule
      ? cn("h-8 px-3", field ? "rounded-[calc(var(--radius-sm)-2px)]" : "rounded-full")
      : "h-8 rounded-lg px-3",
    small && cn("h-6 px-2 text-ui-sm", !capsule && "rounded-md"),
    underline
      ? cn(
          "rounded-sm px-0",
          active &&
            "after:absolute after:inset-x-0 after:bottom-0 after:h-[1.5px] after:rounded-full after:bg-current",
        )
      : !capsule && (active ? "bg-foreground/[0.07]" : "hover:bg-foreground/[0.03]"),
    tone,
  );
}

function SegmentedPickerOptionButton<T extends string>({
  option,
  active,
  disabled,
  variant,
  small,
  field,
  iconOnly,
  onSelect,
  radioProps,
}: {
  option: SegmentedPickerOption<T>;
  active: boolean;
  disabled: boolean;
  variant: "capsule" | "buttons" | "inline" | "underline";
  small: boolean;
  field: boolean;
  iconOnly: boolean;
  onSelect: (value: T) => void;
  radioProps: ReturnType<ReturnType<typeof useRadioGroupKeyboardNav<T>>>;
}) {
  const button = (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      aria-label={iconOnly ? option.label : undefined}
      disabled={disabled || option.disabled}
      title={iconOnly ? undefined : option.title}
      className={segmentedOptionClassName({ variant, small, field, active })}
      onClick={() => onSelect(option.value)}
      {...radioProps}
    >
      {option.icon}
      {iconOnly ? null : variant === "inline" ? (
        option.label
      ) : (
        <span className="truncate">{option.label}</span>
      )}
      {iconOnly ? null : option.trailing}
    </button>
  );
  if (!iconOnly) return button;
  return (
    <Tooltip>
      <TooltipTrigger render={button} />
      <TooltipPopup>{option.tooltip ?? option.title ?? option.label}</TooltipPopup>
    </Tooltip>
  );
}

function segmentedContainerClassName({
  variant,
  small,
  field,
  className,
}: {
  variant: "capsule" | "buttons" | "inline" | "underline";
  small: boolean;
  field: boolean;
  className?: string | undefined;
}): string {
  if (variant === "capsule") {
    return cn(
      "relative isolate grid w-full",
      field
        ? "rounded-sm bg-[var(--color-background-button-secondary)]"
        : "rounded-full bg-black/[0.05] dark:bg-white/[0.07]",
      small ? "p-0.5" : "p-1",
      className,
    );
  }
  if (variant === "inline") {
    return cn(
      "flex min-w-0 items-center gap-0.5 rounded-full bg-[var(--color-background-button-secondary)] p-0.5",
      className,
    );
  }
  return cn(
    "flex flex-wrap items-center",
    variant === "underline" ? "gap-x-6 gap-y-1" : "gap-1",
    className,
  );
}

function SegmentedPickerActivePill({
  activeIndex,
  count,
  small,
  field,
}: {
  activeIndex: number;
  count: number;
  small: boolean;
  field: boolean;
}) {
  return (
    <div
      aria-hidden
      className={cn(
        "pointer-events-none absolute z-0 bg-white shadow-[0_1px_2px_rgba(0,0,0,0.12)] transition-transform duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none dark:shadow-none",
        field
          ? "rounded-[calc(var(--radius-sm)-2px)] dark:bg-white/[0.12]"
          : "rounded-full dark:bg-background",
        small ? "inset-y-0.5" : "inset-y-1",
      )}
      style={pillGeometry(activeIndex, count, small ? "0.125rem" : "0.25rem")}
    />
  );
}

export function SegmentedPicker<T extends string>({
  value,
  options,
  onValueChange,
  ariaLabel,
  disabled: disabledProp,
  variant: variantProp,
  size: sizeProp,
  iconOnly: iconOnlyProp,
  shape: shapeProp,
  className,
}: {
  value: T | null;
  options: ReadonlyArray<SegmentedPickerOption<T>>;
  onValueChange: (value: T) => void;
  ariaLabel: string;
  disabled?: boolean;
  variant?: "capsule" | "buttons" | "inline" | "underline";
  size?: "default" | "sm";
  iconOnly?: boolean;
  shape?: "pill" | "field";
  className?: string;
}) {
  const disabled = disabledProp ?? false;
  const variant = variantProp ?? "capsule";
  const small = (sizeProp ?? "default") === "sm";
  const iconOnly = iconOnlyProp ?? false;
  const enabledValues = options.filter((option) => !option.disabled).map((option) => option.value);
  const tabStop = value ?? enabledValues[0] ?? null;
  const radioItemProps = useRadioGroupKeyboardNav({
    values: enabledValues,
    value: tabStop as T,
    onValueChange,
  });
  const activeIndex = options.findIndex((option) => option.value === value);
  const capsule = variant === "capsule";
  const field = capsule && shapeProp === "field";

  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={segmentedContainerClassName({ variant, small, field, className })}
      style={
        capsule ? { gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` } : undefined
      }
    >
      {capsule && activeIndex >= 0 ? (
        <SegmentedPickerActivePill
          activeIndex={activeIndex}
          count={options.length}
          small={small}
          field={field}
        />
      ) : null}
      {options.map((option) => (
        <SegmentedPickerOptionButton
          key={option.value}
          option={option}
          active={option.value === value}
          disabled={disabled}
          variant={variant}
          small={small}
          field={field}
          iconOnly={iconOnly}
          onSelect={onValueChange}
          radioProps={radioItemProps(option.value)}
        />
      ))}
    </div>
  );
}
