import type { ComponentProps } from "react";

import { cn } from "~/lib/utils";

import { formatCharacterCount } from "./groupSettingsDialog.logic";

export function CharacterCountTextarea({
  maxChars,
  className,
  ...props
}: ComponentProps<"textarea"> & {
  readonly maxChars: number;
}) {
  const value = typeof props.value === "string" ? props.value : "";
  const overLimit = value.length > maxChars;
  return (
    <div className="flex flex-col gap-3">
      <textarea
        aria-invalid={overLimit || undefined}
        maxLength={maxChars}
        className={cn(
          "hub-focus block h-24 min-h-24 w-full resize-y rounded-[8px] bg-hub-field px-3 py-2 text-hub text-hub-ink outline-none placeholder:text-hub-ink-3 hover:bg-hub-field-hover disabled:opacity-60",
          className,
        )}
        {...props}
      />
      <p
        className={cn(
          "flex h-7 items-center justify-end text-hub-sm tabular-nums",
          overLimit ? "text-hub-danger" : "text-hub-ink-2",
        )}
      >
        {formatCharacterCount(value, maxChars)}
      </p>
    </div>
  );
}
