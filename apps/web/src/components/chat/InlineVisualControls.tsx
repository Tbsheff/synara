import { NumberField } from "@base-ui/react/number-field";
import type {
  InlineVisualBlock,
  InlineVisualControlItem,
  InlineVisualStateValue,
} from "@synara/contracts";
import { LayoutGroup, motion, useReducedMotion } from "motion/react";
import { useId, type KeyboardEvent } from "react";

import { ChevronLeftIcon, ChevronRightIcon, MinusIcon, PlusIcon } from "~/lib/icons";
import { cn } from "~/lib/utils";
import { Button } from "../ui/button";
import { Switch } from "../ui/switch";
import { ArcRulerSlider } from "./arc/ArcScrubInput";
import type { InlineVisualReactiveScope } from "./inlineVisualReactive.logic";
import { InlineVisualReset, InlineVisualSurface } from "./InlineVisualSurface";

type ControlsBlock = Extract<InlineVisualBlock, { type: "controls" }>;
type SliderItem = Extract<InlineVisualControlItem, { kind: "slider" }>;
type SegmentedItem = Extract<InlineVisualControlItem, { kind: "segmented" }>;
type ToggleItem = Extract<InlineVisualControlItem, { kind: "toggle" }>;
type StepperItem = Extract<InlineVisualControlItem, { kind: "stepper" }>;

function defaultSliderStep(min: number, max: number): number {
  const rough = (max - min) / 100;
  if (!(rough > 0)) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  return [1, 2, 5, 10].map((factor) => factor * magnitude).find((step) => step >= rough) ?? 1;
}

function SliderControl({
  item,
  value,
  onChange,
}: {
  readonly item: SliderItem;
  readonly value: InlineVisualStateValue | undefined;
  readonly onChange: (next: number) => void;
}) {
  const numericValue =
    typeof value === "number" && Number.isFinite(value) ? value : (item.min ?? 0);
  const ariaLabel = item.unit ? `${item.label} (${item.unit})` : item.label;
  if (item.min !== undefined && item.max !== undefined) {
    return (
      <ArcRulerSlider
        label={item.label}
        ariaLabel={ariaLabel}
        value={numericValue}
        min={item.min}
        max={item.max}
        step={item.step ?? defaultSliderStep(item.min, item.max)}
        unit={item.unit}
        onChange={onChange}
      />
    );
  }
  const buttonClass =
    "inline-visual-press grid size-9 shrink-0 cursor-pointer place-items-center rounded-full text-foreground hover:bg-[var(--visual-surface-hover)] focus-visible:outline-2 focus-visible:outline-ring aria-disabled:cursor-default aria-disabled:opacity-35";
  return (
    <NumberField.Root
      value={typeof value === "number" && !Number.isFinite(value) ? null : numericValue}
      min={item.min}
      max={item.max}
      step={item.step ?? 1}
      onValueChange={(next) => onChange(next ?? Number.NaN)}
      className="flex min-w-0 flex-wrap items-center justify-between gap-2"
    >
      <span className="min-w-0 text-chat font-medium wrap-anywhere">{item.label}</span>
      <NumberField.Group className="flex min-w-0 items-center rounded-full border border-[var(--rule)]">
        <NumberField.Decrement aria-label={`Decrease ${item.label}`} className={buttonClass}>
          <MinusIcon aria-hidden className="size-4" />
        </NumberField.Decrement>
        <NumberField.Input
          aria-label={ariaLabel}
          className="h-9 w-[6ch] min-w-0 rounded-sm bg-transparent text-center text-chat font-medium tabular-nums focus-visible:outline-2 focus-visible:outline-ring"
        />
        {item.unit ? <span className="text-chat-sm text-muted-foreground">{item.unit}</span> : null}
        <NumberField.Increment aria-label={`Increase ${item.label}`} className={buttonClass}>
          <PlusIcon aria-hidden className="size-4" />
        </NumberField.Increment>
      </NumberField.Group>
    </NumberField.Root>
  );
}

function SegmentedControl({
  item,
  value,
  onChange,
}: {
  readonly item: SegmentedItem;
  readonly value: InlineVisualStateValue | undefined;
  readonly onChange: (next: string | number) => void;
}) {
  const reduced = useReducedMotion() ?? false;
  const groupId = useId();
  const activeIndex = Math.max(
    0,
    item.options.findIndex((option) => option.value === value),
  );

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const count = item.options.length;
    let nextIndex = -1;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      nextIndex = (index + 1) % count;
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      nextIndex = (index - 1 + count) % count;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = count - 1;
    }
    if (nextIndex === -1) return;
    event.preventDefault();
    const targetOption = item.options[nextIndex];
    if (targetOption) onChange(targetOption.value);
    const parent = event.currentTarget.parentElement;
    parent?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[nextIndex]?.focus();
  };

  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      {item.label ? (
        <span className="text-ui-xs font-medium text-muted-foreground">{item.label}</span>
      ) : null}
      <LayoutGroup id={groupId}>
        <div
          role="radiogroup"
          aria-label={item.label ?? item.bind}
          className="inline-flex min-h-8 max-w-full flex-wrap items-center gap-0.5 rounded-lg border border-[var(--rule)] bg-[color:color-mix(in_srgb,var(--foreground)_4%,var(--background))] p-[3px]"
        >
          {item.options.map((option, index) => {
            const active = index === activeIndex;
            return (
              <button
                key={`${String(option.value)}:${option.label}`}
                type="button"
                role="radio"
                aria-checked={active}
                tabIndex={active ? 0 : -1}
                onClick={() => onChange(option.value)}
                onKeyDown={(event) => handleKeyDown(event, index)}
                className={cn(
                  "inline-visual-press relative inline-flex h-[26px] cursor-pointer items-center justify-center rounded-[5px] px-3 text-ui-xs font-medium whitespace-nowrap transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-[var(--ring)]",
                  active ? "text-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {active ? (
                  <motion.span
                    layoutId="inline-visual-segmented-pill"
                    aria-hidden="true"
                    transition={
                      reduced ? { duration: 0 } : { duration: 0.16, ease: [0.2, 0, 0, 1] }
                    }
                    className="absolute inset-0 rounded-[5px] bg-[var(--background)] shadow-[0_1px_2px_rgb(0_0_0/0.08),0_0_0_1px_var(--rule)]"
                  />
                ) : null}
                <span className="relative z-10">{option.label}</span>
              </button>
            );
          })}
        </div>
      </LayoutGroup>
    </div>
  );
}

function ToggleControl({
  item,
  value,
  onChange,
}: {
  readonly item: ToggleItem;
  readonly value: InlineVisualStateValue | undefined;
  readonly onChange: (next: boolean) => void;
}) {
  const checked = Boolean(value);
  return (
    <label className="flex min-h-9 min-w-0 cursor-pointer items-center justify-between gap-3">
      <span className="min-w-0">
        <span className="block text-chat font-medium wrap-anywhere text-foreground">
          {item.label}
        </span>
        {item.detail ? (
          <span className="mt-0.5 block text-ui-2xs text-pretty text-muted-foreground">
            {item.detail}
          </span>
        ) : null}
      </span>
      <Switch
        className="motion-reduce:transition-none motion-reduce:[&>span]:transition-none"
        checked={checked}
        onCheckedChange={onChange}
        aria-label={item.label}
      />
    </label>
  );
}

function StepperControl({
  item,
  value,
  onChange,
}: {
  readonly item: StepperItem;
  readonly value: InlineVisualStateValue | undefined;
  readonly onChange: (next: number) => void;
}) {
  const min = item.min ?? 0;
  const max = item.max ?? (item.labels ? Math.max(min, min + item.labels.length - 1) : min + 10);
  const step = item.step ?? 1;
  const current = typeof value === "number" && Number.isFinite(value) ? value : min;
  const clamped = Math.min(max, Math.max(min, current));
  const labelIndex = Math.round(clamped - min);
  const activeLabel = item.labels?.[labelIndex];
  const totalSteps = item.labels ? item.labels.length : Math.floor((max - min) / step) + 1;
  const displayStep = Math.round((clamped - min) / step) + 1;

  return (
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--rule)] bg-[var(--surface)] px-2.5 py-1.5">
      <div className="flex min-w-0 items-baseline gap-2">
        {item.label ? (
          <span className="text-ui-xs font-medium text-muted-foreground">{item.label}</span>
        ) : null}
        <span className="min-w-0 truncate text-ui-xs font-medium text-foreground tabular-nums">
          {activeLabel
            ? `${displayStep}/${totalSteps} · ${activeLabel}`
            : `${displayStep} / ${totalSteps}`}
        </span>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <Button
          type="button"
          size="xs"
          variant="outline"
          disabled={clamped <= min}
          aria-label={item.label ? `Previous ${item.label}` : "Previous step"}
          onClick={() => onChange(Math.max(min, clamped - step))}
          className="inline-visual-press gap-0.5 px-2 text-ui-xs"
        >
          <ChevronLeftIcon className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
          <span>Prev</span>
        </Button>
        <Button
          type="button"
          size="xs"
          variant="outline"
          disabled={clamped >= max}
          aria-label={item.label ? `Next ${item.label}` : "Next step"}
          onClick={() => onChange(Math.min(max, clamped + step))}
          className="inline-visual-press gap-0.5 px-2 text-ui-xs"
        >
          <span>Next</span>
          <ChevronRightIcon className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}

export function InlineVisualControls({
  block,
  state,
  defaults,
  onSetValue,
  onResetKeys,
}: {
  readonly block: ControlsBlock;
  readonly state: InlineVisualReactiveScope;
  readonly defaults: Readonly<Record<string, InlineVisualStateValue>> | undefined;
  readonly onSetValue: (key: string, value: InlineVisualStateValue) => void;
  readonly onResetKeys: (keys: ReadonlyArray<string>) => void;
}) {
  const boundKeys = block.items.map((item) => item.bind);
  const isModified = boundKeys.some((key) => {
    if (!defaults || !Object.hasOwn(defaults, key)) return false;
    return state[key] !== defaults[key];
  });

  const renderItem = (item: InlineVisualControlItem) => {
    const current = state[item.bind];
    switch (item.kind) {
      case "slider":
        return (
          <SliderControl
            key={`${item.kind}:${item.bind}:${item.label}`}
            item={item}
            value={current}
            onChange={(next) => onSetValue(item.bind, next)}
          />
        );
      case "segmented":
        return (
          <SegmentedControl
            key={`${item.kind}:${item.bind}:${item.label ?? ""}`}
            item={item}
            value={current}
            onChange={(next) => onSetValue(item.bind, next)}
          />
        );
      case "toggle":
        return (
          <ToggleControl
            key={`${item.kind}:${item.bind}:${item.label}`}
            item={item}
            value={current}
            onChange={(next) => onSetValue(item.bind, next)}
          />
        );
      case "stepper":
        return (
          <StepperControl
            key={`${item.kind}:${item.bind}:${item.label ?? ""}`}
            item={item}
            value={current}
            onChange={(next) => onSetValue(item.bind, next)}
          />
        );
    }
  };

  return (
    <InlineVisualSurface title={block.title}>
      <div className="flex min-w-0 items-center gap-2">
        <div className="flex min-w-0 flex-1 flex-wrap items-end gap-x-5 gap-y-3">
          {block.items.map((item) => (
            <div
              key={`${item.kind}:${item.bind}`}
              className={cn(
                "min-w-0",
                item.kind === "slider" || item.kind === "toggle"
                  ? "flex-[1_1_13rem]"
                  : item.kind === "stepper"
                    ? "flex-[1_1_16rem]"
                    : "flex-initial",
              )}
            >
              {renderItem(item)}
            </div>
          ))}
        </div>
        <InlineVisualReset
          label={block.items.length === 1 ? block.items[0]?.label : block.title}
          modified={isModified}
          onReset={() => onResetKeys(boundKeys)}
        />
      </div>
    </InlineVisualSurface>
  );
}
