import type { ThreadId } from "@synara/contracts";
import { useQuery } from "@tanstack/react-query";
import type { ComponentPropsWithoutRef, KeyboardEvent, ReactNode } from "react";

import {
  PR_STATE_LABEL_KEYS,
  resolvePrStatePresentation,
} from "~/components/pullRequest/pullRequestStatePresentation";
import { useTranslation } from "~/i18n";
import { CentralIcon } from "~/lib/central-icons";
import { CircleCheckIcon } from "~/lib/icons";
import {
  resolveGitHubItemClickOpener,
  showLinkContextMenu,
  type ChatLinkActions,
} from "~/lib/linkContextMenu";
import { pullRequestDetailQueryOptions } from "~/lib/pullRequestReactQuery";
import { useStore, type AppState } from "~/store";

import {
  HubThreadPreview,
  HubThreadStatusSummary,
  useHubThreadState,
} from "./HubConversationThreadPreview";
import { type HubPrState, HubPrStateIcon } from "./HubPrChip";

export function HubThreadLink({
  threadId,
  onOpen,
  children,
}: {
  readonly threadId: ThreadId;
  readonly onOpen: () => void;
  readonly children: ReactNode;
}) {
  const { t } = useTranslation();
  const isKnown = useStore((state) => state.sidebarThreadSummaryById[threadId] !== undefined);
  const resolved = useHubThreadState(threadId) === "resolved";
  const handleKeyDown = (event: KeyboardEvent<HTMLSpanElement>) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    onOpen();
  };
  const link = (
    <span
      role="button"
      tabIndex={0}
      data-resolved={resolved || undefined}
      className="hub-inline-link hub-thread-link"
      onClick={onOpen}
      onKeyDown={handleKeyDown}
    >
      {resolved ? (
        <CircleCheckIcon aria-hidden className="hub-inline-link__icon" />
      ) : (
        <CentralIcon name="bubble-5" className="hub-inline-link__icon" />
      )}
      <span className="hub-inline-link__label">{children}</span>
      {resolved ? <span className="sr-only">{t("workspace:hubStateResolved")}</span> : null}
    </span>
  );
  return isKnown ? (
    <HubThreadPreview trigger={link} label={t("workspace:hubThreadStatus")}>
      <HubThreadStatusSummary threadId={threadId} />
    </HubThreadPreview>
  ) : (
    link
  );
}

export function HubPullRequestLink({
  href,
  pullRequestTarget,
  isStreaming,
  linkActions,
  children,
  ...props
}: ComponentPropsWithoutRef<"a"> & {
  readonly href: string;
  readonly pullRequestTarget: { readonly repository: string; readonly number: number } | null;
  readonly isStreaming: boolean;
  readonly linkActions: ChatLinkActions | null;
}) {
  const { t } = useTranslation();
  const detailInput = pullRequestTarget
    ? { repository: pullRequestTarget.repository, number: pullRequestTarget.number }
    : null;
  const { data: detailState } = useQuery({
    ...pullRequestDetailQueryOptions(detailInput, { pollingEnabled: false }),
    enabled: detailInput !== null && !isStreaming,
    retry: false,
    select: (detail) => detail.state,
  });
  const knownState = useStore((state) => (detailState ? null : knownPullRequestState(state, href)));
  const prState = detailState ?? knownState;
  return (
    <a
      {...props}
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      data-pr-state={prState ?? "unknown"}
      className="hub-inline-link hub-pr-link"
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey) return;
        const openGitHubItem = resolveGitHubItemClickOpener(href, linkActions);
        if (!openGitHubItem) return;
        event.preventDefault();
        openGitHubItem(href);
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
        void showLinkContextMenu({
          url: href,
          position: { x: event.clientX, y: event.clientY },
          actions: linkActions,
        });
      }}
    >
      {prState ? (
        <HubPrStateIcon state={prState} className="hub-inline-link__icon" />
      ) : (
        <CentralIcon name="branch-simple" className="hub-inline-link__icon text-hub-ink-2" />
      )}
      <span className="hub-inline-link__label">{children}</span>
      {prState ? (
        <span className="sr-only">
          {t(PR_STATE_LABEL_KEYS[resolvePrStatePresentation({ state: prState }).label])}
        </span>
      ) : null}
    </a>
  );
}

function knownPullRequestState(state: AppState, url: string): HubPrState | null {
  for (const thread of Object.values(state.sidebarThreadSummaryById)) {
    if (thread.lastKnownPr?.url === url) return thread.lastKnownPr.state;
    const linked = thread.pullRequests?.find((entry) => entry.pullRequest.url === url);
    if (linked) return linked.pullRequest.state;
  }
  return null;
}
