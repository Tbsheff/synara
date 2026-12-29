import type { OrchestrationThreadPullRequest } from "@synara/contracts";
import { type CSSProperties, type MouseEvent, useContext, useRef, useState } from "react";

import {
  PR_STATE_LABEL_KEYS,
  PR_STATE_PRESENTATION_ICONS,
  type PrStatePresentation,
  resolvePrStatePresentation,
} from "~/components/pullRequest/pullRequestStatePresentation";
import { Popover, PopoverPopup, PopoverTrigger } from "~/components/ui/popover";
import { useTranslation } from "~/i18n";
import { ArrowDownIcon, XIcon } from "~/lib/icons";
import { cn } from "~/lib/utils";
import { readNativeApi } from "~/nativeApi";
import "./HubThread.css";
import { HubIconButton } from "./HubIconButton";
import {
  type HubThreadPullRequests,
  HubThreadPullRequestsContext,
} from "./HubThreadTranscriptContext";

const POPOVER_MAX_WIDTH_PX = 388;
const POPOVER_SIDE_GAP_PX = 20;

const TONE: Record<PrStatePresentation["iconKind"], string> = {
  "pull-request": "text-hub-pr-open",
  draft: "text-hub-ink-2",
  "pull-request-closed": "text-hub-ink-2",
  "merged-simple": "text-hub-pr-merged",
  "merge-conflict": "text-hub-danger",
};

const STATE_WORD_KEYS: Record<PrStatePresentation["iconKind"], string> = {
  "pull-request": "workspace:hubThreadPrOpen",
  draft: "workspace:hubThreadPrDraft",
  "pull-request-closed": "workspace:hubThreadPrClosed",
  "merged-simple": "workspace:hubThreadPrMerged",
  "merge-conflict": "workspace:hubThreadPrConflicts",
};

function PullRequestRow({
  pullRequest,
  dismissible,
  onOpen,
  onDismiss,
}: {
  readonly pullRequest: OrchestrationThreadPullRequest;
  readonly dismissible: boolean;
  readonly onOpen: HubThreadPullRequests["onOpen"];
  readonly onDismiss: () => void;
}) {
  const { t } = useTranslation();
  const presentation = resolvePrStatePresentation(pullRequest);
  const Icon = PR_STATE_PRESENTATION_ICONS[presentation.iconKind];
  const tone = TONE[presentation.iconKind];
  const struck = pullRequest.state === "closed" && "hub-thread-struck";
  const open = (event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    if (onOpen && !event.metaKey && !event.ctrlKey) {
      onOpen(pullRequest.url);
      return;
    }
    void readNativeApi()?.shell.openExternal(pullRequest.url);
  };
  return (
    <li className="relative flex h-8 items-center gap-[5px] rounded-[8px] py-0.5 ps-2 pe-0.5">
      <a
        href={pullRequest.url}
        title={pullRequest.title}
        onClick={open}
        onAuxClick={(event) => {
          if (event.button === 1) open(event);
        }}
        className="group/pr hub-focus flex min-w-0 flex-1 items-center rounded-[8px] text-hub-ink-2 after:absolute after:inset-0"
      >
        <Icon aria-hidden className={cn("size-4 shrink-0", tone)} />
        <span className={cn("ms-[5px] shrink-0 tabular-nums", tone, struck)}>
          {t("workspace:hubPrNumber", { number: pullRequest.number })}
        </span>
        <span
          className={cn(
            "ms-2.5 min-w-0 flex-1 truncate underline-offset-[3px]",
            struck || "group-hover/pr:underline",
          )}
        >
          {pullRequest.title}
        </span>
        <span aria-hidden className={cn("ms-3 shrink-0", tone)}>
          {t(STATE_WORD_KEYS[presentation.iconKind])}
        </span>
        <span className="sr-only">{t(PR_STATE_LABEL_KEYS[presentation.label])}</span>
      </a>
      {dismissible ? (
        <HubIconButton
          label={t("workspace:hubThreadPrDismiss", { number: pullRequest.number })}
          tooltip={t("workspace:hubThreadDismiss")}
          onClick={onDismiss}
          className={cn("z-1", tone)}
        >
          <XIcon aria-hidden className="size-[18px]!" />
        </HubIconButton>
      ) : (
        <span aria-hidden className="size-7 shrink-0" />
      )}
    </li>
  );
}

function leadingPullRequest(pullRequests: readonly OrchestrationThreadPullRequest[]) {
  return (
    pullRequests.find((pullRequest) => pullRequest.state === "open") ??
    pullRequests.find((pullRequest) => pullRequest.state === "merged") ??
    pullRequests[0]!
  );
}

function PullRequestPill({ value }: { readonly value: HubThreadPullRequests }) {
  const { t } = useTranslation();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [width, setWidth] = useState(POPOVER_MAX_WIDTH_PX);
  const { pullRequests, dismissibleUrls, onOpen, onDismiss } = value;
  const leading = resolvePrStatePresentation(leadingPullRequest(pullRequests));
  const LeadingIcon = PR_STATE_PRESENTATION_ICONS[leading.iconKind];
  const countLabel = t("git:pullRequestCount", { count: pullRequests.length });
  return (
    <Popover
      onOpenChange={(open) => {
        const pane = triggerRef.current?.closest<HTMLElement>("[data-hub-thread-pane]");
        if (open && pane) {
          setWidth(Math.min(POPOVER_MAX_WIDTH_PX, pane.clientWidth - 2 * POPOVER_SIDE_GAP_PX));
        }
      }}
    >
      <PopoverTrigger
        ref={triggerRef}
        data-testid="hub-thread-pr-pill"
        aria-label={countLabel}
        className="hub-thread-pill hub-focus pointer-events-auto flex h-[34px] cursor-pointer items-center gap-1.5 px-2.5 text-hub text-hub-ink"
      >
        <LeadingIcon aria-hidden className={cn("size-4 shrink-0", TONE[leading.iconKind])} />
        <span>{t("workspace:hubThreadPrCount", { count: pullRequests.length })}</span>
      </PopoverTrigger>
      <PopoverPopup
        side="top"
        sideOffset={7}
        aria-label={countLabel}
        className="hub-thread-popover"
        style={{ width }}
      >
        <ul ref={listRef} tabIndex={-1} className="m-0 list-none text-hub outline-none">
          {pullRequests.map((pullRequest) => (
            <PullRequestRow
              key={pullRequest.url}
              pullRequest={pullRequest}
              dismissible={dismissibleUrls.has(pullRequest.url)}
              onOpen={onOpen}
              onDismiss={() => {
                listRef.current?.focus();
                onDismiss(pullRequest.url);
              }}
            />
          ))}
        </ul>
      </PopoverPopup>
    </Popover>
  );
}

export function HubThreadFloatingRow({
  visible,
  onScrollToBottom,
  frameStyle,
}: {
  readonly visible: boolean;
  readonly onScrollToBottom: () => void;
  readonly frameStyle?: CSSProperties | undefined;
}) {
  const { t } = useTranslation();
  const pullRequests = useContext(HubThreadPullRequestsContext);
  const hasPullRequests = (pullRequests?.pullRequests.length ?? 0) > 0;
  if (!hasPullRequests && !visible) return null;
  return (
    <div
      role="group"
      aria-label={t("workspace:hubThreadLatest")}
      data-testid="hub-thread-floating-row"
      className="hub-thread-floating-row pointer-events-none absolute inset-x-0 bottom-6 z-30 flex items-center justify-center gap-2"
      style={frameStyle}
    >
      {pullRequests && hasPullRequests ? <PullRequestPill value={pullRequests} /> : null}
      {visible ? (
        <button
          type="button"
          onClick={onScrollToBottom}
          data-scroll-anchor-ignore
          aria-label={t("common:terminal_scrollToBottom")}
          className="hub-thread-scroll hub-focus pointer-events-auto flex size-9 shrink-0 cursor-pointer items-center justify-center text-hub-ink"
        >
          <ArrowDownIcon aria-hidden className="size-5" />
        </button>
      ) : null}
    </div>
  );
}
