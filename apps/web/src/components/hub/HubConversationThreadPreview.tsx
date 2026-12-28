import type { HubWorkItem, ThreadId } from "@synara/contracts";
import { resolveGroupThreadState } from "@synara/shared/groupThreadState";
import { type ReactElement, type ReactNode, useMemo } from "react";

import {
  collectGroupThreadPullRequests,
  type GroupThreadSectionId,
} from "~/components/chat/project/groupOverview.logic";
import {
  formatHubThreadTimeAgo,
  resolveHubThreadStatusBadge,
} from "~/components/chat/project/hubThreads.logic";
import { PreviewCard, PreviewCardPopup, PreviewCardTrigger } from "~/components/ui/preview-card";
import { useTranslation } from "~/i18n";
import { useStore } from "~/store";
import type { SidebarThreadSummary } from "~/types";

import { HubPrChip, type HubPrState, HubPrStateIcon, openHubPullRequest } from "./HubPrChip";
import { HubStatusIcon } from "./HubStatusIcon";
import { HUB_SECONDARY_BUTTON_CLASS } from "./hubStyles";

const PR_GROUP_KEYS = {
  open: "workspace:hubPrGroup_open",
  merged: "workspace:hubPrGroup_merged",
  closed: "workspace:hubPrGroup_closed",
} as const;

function resolveThreadState(
  thread: SidebarThreadSummary,
  workState?: HubWorkItem["state"],
): GroupThreadSectionId {
  return resolveGroupThreadState({
    thread: {
      ...thread,
      needsYou: workState === "waiting",
      isQueued: workState === "queued" || workState === "starting" || workState === "working",
    },
    task: null,
    indexArchived: false,
    pullRequest: thread.lastKnownPr ?? null,
  });
}

export function useHubThreadState(
  threadId: ThreadId | null,
  workState?: HubWorkItem["state"],
): GroupThreadSectionId | null {
  return useStore((state) => {
    if (threadId === null) return null;
    const thread = state.sidebarThreadSummaryById[threadId];
    if (thread) return resolveThreadState(thread, workState);
    return state.threadShellById?.[threadId]?.archivedAt ? "resolved" : null;
  });
}

export function useHubThreadPreview(threadId: ThreadId) {
  const thread = useStore((state) => state.sidebarThreadSummaryById[threadId]);
  return useMemo(() => {
    if (!thread) return null;
    return {
      thread,
      state: resolveThreadState(thread),
      pullRequests: collectGroupThreadPullRequests(thread, thread.lastKnownPr ?? null),
    };
  }, [thread]);
}

export function HubThreadPreview({
  trigger,
  label,
  children,
}: {
  readonly trigger: ReactElement;
  readonly label: string;
  readonly children: ReactNode;
}) {
  return (
    <PreviewCard>
      <PreviewCardTrigger render={trigger} />
      <PreviewCardPopup
        side="bottom"
        sideOffset={6}
        aria-label={label}
        className="hub-thread-preview"
      >
        {children}
      </PreviewCardPopup>
    </PreviewCard>
  );
}

export function HubThreadStatusSummary({ threadId }: { readonly threadId: ThreadId }) {
  const { t, formatLocale } = useTranslation();
  const preview = useHubThreadPreview(threadId);
  if (!preview) return null;
  const { thread, state, pullRequests } = preview;
  const groups = (["open", "merged", "closed"] as const).flatMap((prState) => {
    const number = pullRequests.filter((entry) => entry.state === prState).length;
    return number > 0 ? [{ prState, number }] : [];
  });
  const updatedAt = thread.updatedAt ?? thread.createdAt;
  return (
    <p className="hub-thread-preview__status">
      <span>
        <HubStatusIcon
          state={state}
          className={state === "review" ? "size-3 text-hub-link" : "size-3"}
        />
        {t(resolveHubThreadStatusBadge(state).labelKey)}
      </span>
      {groups.map(({ prState, number }) => (
        <span key={prState}>
          <HubPrStateIcon
            state={prState}
            className={prState === "closed" ? "size-3 text-hub-danger" : "size-3"}
          />
          {t(PR_GROUP_KEYS[prState], { number })}
        </span>
      ))}
      <span>
        <time dateTime={updatedAt}>
          {formatHubThreadTimeAgo(updatedAt, Date.now(), formatLocale)}
        </time>
      </span>
    </p>
  );
}

const WORK_PREVIEW_PULL_REQUESTS = 1;

const PR_PILL_TONE: Record<HubPrState, string> = {
  open: "text-hub-pr-open",
  merged: "text-hub-pr-merged",
  closed: "text-hub-ink-2",
};

export function HubThreadWorkPreview({
  threadId,
  title,
  state,
  summary,
  onOpenThread,
}: {
  readonly threadId: ThreadId;
  readonly title: string;
  readonly state: GroupThreadSectionId | "failed" | "queued";
  readonly summary: string | null;
  readonly onOpenThread: (threadId: ThreadId) => void;
}) {
  const { t } = useTranslation();
  const pullRequests = useHubThreadPreview(threadId)?.pullRequests ?? [];
  const reviewUrl =
    state === "review" ? pullRequests.find((entry) => entry.state === "open")?.url : undefined;
  const hiddenCount = pullRequests.length - WORK_PREVIEW_PULL_REQUESTS;
  return (
    <div className="hub-thread-preview__work">
      <HubStatusIcon state={state} className="m-0.5" />
      <div className="min-w-0">
        <div className="flex min-w-0 items-center gap-2">
          <span className="min-w-0 truncate font-hub-label">{title}</span>
          {pullRequests.slice(0, WORK_PREVIEW_PULL_REQUESTS).map((pullRequest) => (
            <HubPrChip
              key={pullRequest.url}
              number={pullRequest.number}
              state={pullRequest.state}
              url={pullRequest.url}
              title={pullRequest.title}
              className={`hub-thread-preview__pr ${PR_PILL_TONE[pullRequest.state]}`}
            />
          ))}
          {hiddenCount > 0 ? (
            <span className="hub-thread-preview__more">
              {t("workspace:hubMoreCount", { count: hiddenCount })}
            </span>
          ) : null}
        </div>
        {summary && state !== "resolved" ? (
          <p className="hub-thread-preview__summary">{summary}</p>
        ) : null}
        {state === "resolved" ? null : (
          <div className="mt-3 flex flex-wrap gap-2">
            {reviewUrl ? (
              <a
                href={reviewUrl}
                target="_blank"
                rel="noreferrer"
                className={HUB_SECONDARY_BUTTON_CLASS}
                onClick={(event) => openHubPullRequest(event, reviewUrl)}
              >
                {t("workspace:hubReviewPr")}
              </a>
            ) : null}
            <button
              type="button"
              className={HUB_SECONDARY_BUTTON_CLASS}
              onClick={() => onOpenThread(threadId)}
            >
              {t("workspace:hubViewThread")}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
