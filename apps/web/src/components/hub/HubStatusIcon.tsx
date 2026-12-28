import type { ReactNode } from "react";

import { cn } from "~/lib/utils";
import type { GroupThreadSectionId } from "../chat/project/groupOverview.logic";

export type HubStatus = GroupThreadSectionId | "queued" | "failed";

const RING = <circle cx="8" cy="8" r="6.35" />;

const DOT_RING = [0, 45, 90, 135, 180, 225, 270, 315].map((angle) => (
  <circle
    key={angle}
    cx="8"
    cy="2"
    r="1"
    fill="currentColor"
    stroke="none"
    transform={`rotate(${angle} 8 8)`}
  />
));

const STATUS: Record<HubStatus, { readonly tone: string; readonly shape: ReactNode }> = {
  waiting: {
    tone: "text-hub-waiting",
    shape: (
      <>
        {RING}
        <path d="M8 4.75a3.25 3.25 0 0 1 0 6.5z" fill="currentColor" stroke="none" />
      </>
    ),
  },
  review: {
    tone: "text-hub-review",
    shape: (
      <>
        {RING}
        <path d="M8 8V4.75A3.25 3.25 0 1 1 4.75 8z" fill="currentColor" stroke="none" />
      </>
    ),
  },
  working: {
    tone: "text-hub-ink-2",
    shape: (
      <>
        <circle cx="8" cy="8" r="6.35" opacity="0.25" />
        <path d="M8 1.65A6.35 6.35 0 0 1 14.35 8" />
      </>
    ),
  },
  landing: {
    tone: "text-hub-pr-merged",
    shape: (
      <>
        {RING}
        <path d="M8 10.75v-5.5M5.75 7.5 8 5.25l2.25 2.25" />
      </>
    ),
  },
  queued: {
    tone: "text-hub-ink-2",
    shape: (
      <>
        {RING}
        <path d="M8 4.75V8l2.25 1.5" />
      </>
    ),
  },
  idle: { tone: "text-hub-ink-2", shape: DOT_RING },
  resolved: {
    tone: "text-hub-ink-2",
    shape: (
      <path
        fill="currentColor"
        stroke="none"
        fillRule="evenodd"
        d="M8 1a7 7 0 1 0 0 14A7 7 0 0 0 8 1Zm3.35 5.3a.65.65 0 0 0-1-.83L7.2 9.27 5.6 7.65a.65.65 0 1 0-.92.92l2.1 2.12c.27.27.71.25.96-.04l3.6-4.35Z"
      />
    ),
  },
  failed: {
    tone: "text-hub-danger",
    shape: (
      <>
        {RING}
        <path d="M8 4.9v3.4" />
        <circle cx="8" cy="10.9" r="0.9" fill="currentColor" stroke="none" />
      </>
    ),
  },
};

export function HubStatusIcon({
  state,
  className,
}: {
  readonly state: HubStatus;
  readonly className?: string | undefined;
}) {
  const { tone, shape } = STATUS[state];
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      data-hub-thread-state={state}
      className={cn(
        "size-4 shrink-0",
        tone,
        state === "working" && "motion-safe:animate-spin",
        className,
      )}
    >
      {shape}
    </svg>
  );
}
