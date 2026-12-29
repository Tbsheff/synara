import { cn } from "~/lib/utils";
import type { CoordinatorAppearance } from "../chat/group/coordinatorAppearance";

const SIZE_CLASS = {
  sm: "size-[22px] rounded-[5px] [&>*]:size-4",
  md: "size-7 rounded-[8px] [&>*]:size-5",
  lg: "size-8 rounded-[8px] [&>*]:size-5",
} as const;

export function HubIconTile({
  appearance,
  size,
  className,
}: {
  readonly appearance: CoordinatorAppearance;
  readonly size: keyof typeof SIZE_CLASS;
  readonly className?: string | undefined;
}) {
  return (
    <span
      aria-hidden
      data-hub-color={appearance.colorKey}
      className={cn(
        "flex shrink-0 items-center justify-center bg-[color-mix(in_srgb,var(--hub-tint)_10%,transparent)] text-hub-tint",
        SIZE_CLASS[size],
        className,
      )}
    >
      <appearance.Icon />
    </span>
  );
}
