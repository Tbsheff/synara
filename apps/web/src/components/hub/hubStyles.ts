const HUB_BUTTON_BASE =
  "hub-focus inline-flex h-7 shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-[8px] px-[9px] text-hub font-hub-label outline-none disabled:cursor-default";

export const HUB_PRIMARY_BUTTON_CLASS = `${HUB_BUTTON_BASE} bg-hub-primary text-hub-primary-ink hover:bg-hub-primary-hover disabled:opacity-40`;

export const HUB_SECONDARY_BUTTON_CLASS = `${HUB_BUTTON_BASE} bg-[var(--hub-button)] text-hub-ink hover:bg-[var(--hub-button-hover)] disabled:text-hub-ink-3`;

export const HUB_DANGER_BUTTON_CLASS = `${HUB_BUTTON_BASE} bg-hub-danger-fill text-hub-danger enabled:hover:shadow-[inset_0_0_0_100px_rgb(220_40_40/6%)] disabled:opacity-40`;

export const HUB_FIELD_CLASS =
  "rounded-[8px] bg-hub-field text-hub text-hub-ink outline-none placeholder:text-hub-ink-3 hover:bg-hub-field-hover focus-within:shadow-[0_0_0_1px_var(--hub-accent),var(--hub-focus-halo)]";

export const HUB_HEADING_CLASS = "text-hub-md font-hub-heading text-hub-ink";
