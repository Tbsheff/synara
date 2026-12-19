import type { PullRequestComment, PullRequestDetail } from "@synara/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";

import { ArcCopyButton } from "~/components/chat/arc/ArcCopyButton";
import { PanelStateMessage } from "~/components/chat/PanelStateMessage";
import { useContainerSize } from "~/hooks/useContainerSize";
import { useTranslation } from "~/i18n";
import { ChevronDownIcon } from "~/lib/icons";
import { pullRequestCommentMutationOptions } from "~/lib/pullRequestReactQuery";
import { formatRelativeTimeAgo } from "~/lib/relativeTime";
import { cn } from "~/lib/utils";
import { PullRequestCommentCard } from "./PullRequestCommentCard";
import {
  PullRequestCommentComposer,
  type GitHubCommentMutation,
  type GitHubCommentTarget,
} from "./PullRequestCommentComposer";
import { PullRequestDisclosureSection } from "./PullRequestDisclosureSection";
import { PullRequestMarkdown } from "./PullRequestMarkdown";
import { PullRequestWarningNote } from "./PullRequestWarningNote";
import { githubActorName } from "./pullRequestDetail.logic";
import { PR_BODY_TEXT_CLASS_NAME } from "./pullRequestText";

export function GitHubItemPageSummary({
  body,
  workspaceRoot,
  commentCount,
  children,
}: {
  body: string;
  workspaceRoot: string | null;
  commentCount: number;
  children: ReactNode;
}) {
  const { t } = useTranslation();

  return (
    <div>
      <PullRequestMarkdown
        text={body}
        fallback="_No description provided._"
        cwd={workspaceRoot ?? undefined}
        appearance="page"
      />
      <div className="mt-6">
        <PullRequestDisclosureSection flush label={t("git:comments")} count={commentCount}>
          {children}
        </PullRequestDisclosureSection>
      </div>
    </div>
  );
}

type CommentLayout = "page" | "dock-comments";
type DiscussionFilter = "all" | "comments" | "reviews";

export function GitHubItemComments({
  comments,
  itemUrl,
  workspaceRoot,
  warning,
  target,
  mutation,
  layout,
}: {
  layout?: CommentLayout;
  comments: ReadonlyArray<PullRequestComment>;
  itemUrl: string;
  workspaceRoot: string | null;
  warning: string | null;
  target: GitHubCommentTarget | null;
  mutation: GitHubCommentMutation;
}) {
  const { t } = useTranslation();

  const composer = target ? (
    <PullRequestCommentComposer target={target} mutation={mutation} />
  ) : null;
  const thread = (
    <>
      {warning ? <PullRequestWarningNote>{warning}</PullRequestWarningNote> : null}
      {comments.length === 0 ? (
        <p className={cn(PR_BODY_TEXT_CLASS_NAME, "py-4 text-center text-muted-foreground")}>
          {t("git:noComments")}
        </p>
      ) : (
        <div>
          {comments.map((comment, index) => (
            <PullRequestCommentCard
              key={comment.id}
              comment={comment}
              prUrl={itemUrl}
              workspaceRoot={workspaceRoot}
              dock={layout === "dock-comments"}
              defaultOpen={index >= comments.length - 2}
            />
          ))}
        </div>
      )}
    </>
  );

  if (layout !== "dock-comments") {
    return (
      <div className="space-y-2">
        {thread}
        {composer}
      </div>
    );
  }
  return (
    <div className="flex min-h-0 flex-col">
      <div
        role="region"
        aria-label={t("git:comments")}
        className="max-h-[26rem] min-h-0 space-y-2 overflow-y-auto overscroll-contain py-1"
      >
        {thread}
      </div>
      {composer ? (
        <div className="mt-2 shrink-0 border-t border-border/60 pt-3 [&>div:focus-within]:ring-1 [&>div:focus-within]:ring-ring">
          {composer}
        </div>
      ) : null}
    </div>
  );
}

function PullRequestComments({
  detail,
  layout,
  commentsOverride,
}: {
  detail: PullRequestDetail;
  layout?: CommentLayout;
  commentsOverride?: ReadonlyArray<PullRequestComment>;
}) {
  const commentMutation = usePullRequestCommentMutation();
  const commentTarget: GitHubCommentTarget | null = detail.projectId
    ? { projectId: detail.projectId, repository: detail.repository, number: detail.number }
    : null;
  return (
    <GitHubItemComments
      layout={layout ?? "page"}
      comments={commentsOverride ?? detail.comments}
      itemUrl={detail.url}
      workspaceRoot={detail.workspaceRoot}
      warning={
        detail.commentsIncomplete
          ? "Some unresolved review comments could not be loaded. Check GitHub for the complete review."
          : detail.commentsTruncated
            ? "More unresolved review comments may be available on GitHub."
            : null
      }
      target={commentTarget}
      mutation={commentMutation}
    />
  );
}

export function PullRequestPageSummary({ detail }: { detail: PullRequestDetail }) {
  return (
    <GitHubItemPageSummary
      body={detail.body}
      workspaceRoot={detail.workspaceRoot}
      commentCount={detail.comments.length}
    >
      <PullRequestComments detail={detail} />
    </GitHubItemPageSummary>
  );
}

const DESCRIPTION_COLLAPSED_HEIGHT_PX = 176;

export function PullRequestDockSummaryTab({ detail }: { detail: PullRequestDetail }) {
  const [bodyEl, setBodyEl] = useState<HTMLDivElement | null>(null);
  const size = useContainerSize(bodyEl);
  const [expanded, setExpanded] = useState(false);
  const clipped = (size?.height ?? 0) > DESCRIPTION_COLLAPSED_HEIGHT_PX;

  return (
    <div className="flex flex-col gap-2">
      <h2 className="m-0 text-ui-lg font-semibold tracking-tight text-foreground">Description</h2>
      <div
        onFocusCapture={() => setExpanded(true)}
        className={cn(
          !expanded && "max-h-44 overflow-hidden",
          clipped && !expanded && "pr-dock-description-fade",
        )}
      >
        <div ref={setBodyEl} className="flow-root text-pretty">
          <PullRequestMarkdown
            appearance="dock"
            text={detail.body}
            fallback="_No description provided._"
            cwd={detail.workspaceRoot ?? undefined}
          />
        </div>
      </div>
      {clipped ? (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((current) => !current)}
          className="pr-dock-secondary-btn mx-auto mt-1 flex min-h-8 cursor-pointer items-center gap-1 rounded-full px-3 py-1 text-ui-sm font-medium text-foreground/90 transition-[background-color,color,scale] duration-150 ease-out hover:text-foreground motion-safe:active:scale-[0.96] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span>{expanded ? "Read less" : "Read more"}</span>
          <ChevronDownIcon
            aria-hidden="true"
            className={cn("size-3 transition-transform duration-150", expanded && "rotate-180")}
          />
        </button>
      ) : null}
    </div>
  );
}

export function PullRequestDockCommentsTab({ detail }: { detail: PullRequestDetail }) {
  const { t } = useTranslation();
  const [filter, setFilter] = useState<DiscussionFilter>("all");
  const reviewCount = detail.comments.filter((comment) => comment.kind !== "issue-comment").length;
  const issueCount = detail.comments.length - reviewCount;
  const showFilter = reviewCount > 0 && issueCount > 0;
  const filteredComments =
    filter === "all"
      ? detail.comments
      : filter === "reviews"
        ? detail.comments.filter((comment) => comment.kind !== "issue-comment")
        : detail.comments.filter((comment) => comment.kind === "issue-comment");

  if (
    !detail.projectId &&
    !detail.comments.length &&
    !detail.commentsIncomplete &&
    !detail.commentsTruncated
  ) {
    return <PanelStateMessage density="compact">{t("git:noComments")}</PanelStateMessage>;
  }

  return (
    <div className="flex flex-col gap-2">
      {showFilter ? (
        <div
          role="group"
          aria-label="Filter discussion"
          className="flex flex-wrap items-center gap-1"
        >
          {(
            [
              { id: "all", label: `All ${detail.comments.length}` },
              { id: "comments", label: `Comments ${issueCount}` },
              { id: "reviews", label: `Reviews ${reviewCount}` },
            ] as const
          ).map((option) => (
            <button
              key={option.id}
              type="button"
              aria-pressed={filter === option.id}
              onClick={() => setFilter(option.id)}
              className={cn(
                "cursor-pointer rounded-md px-2 py-1 text-ui-xs font-medium tabular-nums transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring",
                filter === option.id
                  ? "bg-foreground/10 text-foreground"
                  : "text-muted-foreground hover:bg-foreground/5 hover:text-foreground",
              )}
            >
              {option.label}
            </button>
          ))}
        </div>
      ) : null}
      <PullRequestComments
        key={filter}
        detail={detail}
        layout="dock-comments"
        commentsOverride={filteredComments}
      />
    </div>
  );
}

export function PullRequestDockCommitsTab({ detail }: { detail: PullRequestDetail }) {
  const { t, formatLocale } = useTranslation();

  if (detail.commits.length === 0) {
    return <PanelStateMessage density="compact">No commits to show.</PanelStateMessage>;
  }

  const latestIndex = detail.commits.length - 1;

  return (
    <ol className="m-0 flex list-none flex-col gap-2 p-0">
      {detail.commits.map((commit, index) => {
        const author = commit.authors.map(githubActorName).find((name) => name !== null);
        const isCurrent = index === latestIndex;
        return (
          <li
            key={commit.oid}
            className="pr-dock-diff-row flex flex-col gap-1 rounded-lg px-3 py-2.5"
          >
            <span className="min-w-0 text-ui font-medium leading-snug text-pretty wrap-anywhere text-foreground">
              {commit.messageHeadline || "No commit message."}
            </span>
            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-ui-xs tabular-nums text-muted-foreground">
              {isCurrent ? (
                <>
                  <span className="font-medium text-status-success">Current</span>
                  <span aria-hidden="true">·</span>
                </>
              ) : null}
              <span title={new Date(commit.committedDate).toLocaleString(formatLocale)}>
                {formatRelativeTimeAgo(commit.committedDate, undefined, formatLocale, t)}
              </span>
              {author ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="truncate">{author}</span>
                </>
              ) : null}
              <span aria-hidden="true">·</span>
              <span
                title={commit.oid}
                className="inline-flex items-center gap-0.5 font-mono text-ui-xs text-muted-foreground"
              >
                {commit.oid.slice(0, 7)}
                <ArcCopyButton value={commit.oid} label="Copy commit SHA" iconOnly size={11} />
              </span>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function usePullRequestCommentMutation() {
  const queryClient = useQueryClient();
  return useMutation(pullRequestCommentMutationOptions(queryClient));
}
