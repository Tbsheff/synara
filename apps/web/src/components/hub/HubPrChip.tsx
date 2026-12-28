import type { MouseEvent, ReactNode } from "react";

import {
  PR_STATE_LABEL_KEYS,
  resolvePrStatePresentation,
} from "~/components/pullRequest/pullRequestStatePresentation";
import { useTranslation } from "~/i18n";
import { cn } from "~/lib/utils";
import { readNativeApi } from "~/nativeApi";

export type HubPrState = "open" | "closed" | "merged";

const STATE_TONE: Record<HubPrState, string> = {
  open: "text-hub-pr-open",
  merged: "text-hub-pr-merged",
  closed: "text-hub-ink-2",
};

const STATE_GLYPH: Record<HubPrState, ReactNode> = {
  open: (
    <>
      <circle cx="4.25" cy="4" r="1.5" />
      <circle cx="4.25" cy="11.75" r="1.5" />
      <circle cx="11.75" cy="11.75" r="1.5" />
      <path d="M4.25 5.5v4.75M11.75 10.25V6a2 2 0 0 0-2-2H8.25M10 2.25 8.25 4 10 5.75" />
    </>
  ),
  merged: (
    <>
      <circle cx="4.25" cy="4" r="1.5" />
      <circle cx="11.75" cy="10.25" r="1.5" />
      <path d="M4.25 5.5v7.75M4.25 5.75c0 2.75 2 4.5 6 4.5" />
    </>
  ),
  closed: (
    <>
      <circle cx="4.25" cy="4" r="1.5" />
      <circle cx="4.25" cy="11.75" r="1.5" />
      <circle cx="11.75" cy="11.75" r="1.5" />
      <path d="M4.25 5.5v4.75M11.75 10.25V7.75M10.25 2.5l3 3M13.25 2.5l-3 3" />
    </>
  ),
};

export function HubPrStateIcon({
  state,
  className,
}: {
  readonly state: HubPrState;
  readonly className?: string | undefined;
}) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.25}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className={cn("size-4 shrink-0", STATE_TONE[state], className)}
    >
      {STATE_GLYPH[state]}
    </svg>
  );
}

export function openHubPullRequest(
  event: MouseEvent<HTMLAnchorElement>,
  url: string,
  onOpen?: (url: string) => void,
) {
  event.stopPropagation();
  if (onOpen && !event.metaKey && !event.ctrlKey && !event.shiftKey) {
    event.preventDefault();
    onOpen(url);
    return;
  }
  const api = readNativeApi();
  if (!api) return;
  event.preventDefault();
  void api.shell.openExternal(url);
}

export function HubPrChip({
  number,
  state,
  url,
  label,
  title,
  underline,
  onOpen,
  className,
}: {
  readonly number: number;
  readonly state: HubPrState;
  readonly url?: string | undefined;
  readonly label?: ReactNode;
  readonly title?: string | undefined;
  readonly underline?: boolean | undefined;
  readonly onOpen?: ((url: string) => void) | undefined;
  readonly className?: string | undefined;
}) {
  const { t } = useTranslation();
  const chipClassName = cn(
    "group/hub-pr inline-flex h-5 items-center gap-1 align-text-bottom whitespace-nowrap rounded-[4px] text-hub",
    state === "closed" ? "text-hub-ink-2" : "text-hub-ink",
    url && "hub-focus cursor-pointer",
    className,
  );
  const content = (
    <>
      <HubPrStateIcon state={state} />
      <span
        className={cn(
          state === "closed" &&
            (underline ? "[text-decoration-line:line-through_underline]" : "line-through"),
          state === "closed" &&
            !underline &&
            url &&
            "group-hover/hub-pr:[text-decoration-line:line-through_underline]",
          state !== "closed" && (underline ? "underline" : url && "group-hover/hub-pr:underline"),
          "underline-offset-[3px]",
        )}
      >
        {label ?? t("workspace:hubPrNumber", { number })}
      </span>
      <span className="sr-only">
        {t(PR_STATE_LABEL_KEYS[resolvePrStatePresentation({ state }).label])}
      </span>
    </>
  );
  if (!url) {
    return (
      <span className={chipClassName} title={title}>
        {content}
      </span>
    );
  }
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      title={title}
      className={chipClassName}
      onClick={(event) => openHubPullRequest(event, url, onOpen)}
    >
      {content}
    </a>
  );
}
