import { cn } from "~/lib/utils";

import type { GroupThreadSectionId } from "./groupOverview.logic";
import { resolveHubThreadStatusBadge } from "./hubThreads.logic";

const GLYPH_SHAPES: Record<GroupThreadSectionId, React.ReactNode> = {
  review: (
    <>
      <circle cx="8" cy="8" r="6" />
      <circle cx="8" cy="8" r="2.25" fill="currentColor" stroke="none" />
    </>
  ),
  waiting: (
    <>
      <circle cx="8" cy="8" r="6" />
      <path d="M8 5.1v3.15" strokeWidth="1.65" />
      <circle cx="8" cy="10.75" r="0.95" fill="currentColor" stroke="none" />
    </>
  ),
  working: (
    <>
      <circle cx="8" cy="8" r="6" opacity="0.22" />
      <path d="M8 2a6 6 0 0 1 5.2 9" strokeWidth="1.75" />
    </>
  ),
  landing: (
    <>
      <circle cx="8" cy="8" r="6" />
      <path d="M8 10.75v-5.5M5.75 7.5 8 5.25l2.25 2.25" />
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
  errored,
  className,
}: {
  readonly state: GroupThreadSectionId;
  readonly errored?: boolean | undefined;
  readonly className?: string | undefined;
}) {
  const showError = errored === true && state === "waiting";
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
      data-hub-thread-errored={showError ? "true" : undefined}
      className={cn(
        "size-4 shrink-0",
        showError ? "text-status-failure" : resolveHubThreadStatusBadge(state).toneClassName,
        state === "working" && "motion-safe:animate-spin",
        className,
      )}
    >
      {GLYPH_SHAPES[state]}
    </svg>
  );
}
