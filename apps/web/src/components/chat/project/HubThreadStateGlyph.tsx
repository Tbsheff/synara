import { cn } from "~/lib/utils";

import type { GroupThreadSectionId } from "./groupOverview.logic";
import { resolveHubThreadStatusBadge } from "./hubThreads.logic";

const GLYPH_SHAPES: Record<GroupThreadSectionId, React.ReactNode> = {
  review: (
    <>
      <circle cx="8" cy="8" r="6" />
      <circle cx="8" cy="8" r="2.5" fill="currentColor" stroke="none" />
    </>
  ),
  waiting: (
    <>
      <circle cx="8" cy="8" r="6" />
      <path d="M8 4.75a3.25 3.25 0 0 1 0 6.5z" fill="currentColor" stroke="none" />
    </>
  ),
  working: (
    <>
      <circle cx="8" cy="8" r="6" opacity="0.25" />
      <path d="M8 2a6 6 0 0 1 6 6" />
    </>
  ),
  landing: (
    <>
      <circle cx="8" cy="8" r="6" />
      <path d="M8 5v6M5.75 8.75 8 11l2.25-2.25" />
    </>
  ),
  idle: <circle cx="8" cy="8" r="6" strokeDasharray="0.01 3.13" />,
  resolved: (
    <>
      <circle cx="8" cy="8" r="6" />
      <path d="m5.5 8.25 1.75 1.75 3.25-3.75" />
    </>
  ),
};

export function HubThreadStateGlyph({
  state,
  className,
}: {
  readonly state: GroupThreadSectionId;
  readonly className?: string | undefined;
}) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      data-hub-thread-state={state}
      className={cn(
        "size-4 shrink-0",
        resolveHubThreadStatusBadge(state).toneClassName,
        state === "working" && "motion-safe:animate-spin",
        className,
      )}
    >
      {GLYPH_SHAPES[state]}
    </svg>
  );
}
