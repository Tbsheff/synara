import type { PullRequestComment, PullRequestDetail, ThreadId } from "@synara/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";

import { PanelStateMessage } from "~/components/chat/PanelStateMessage";
import { useTranslation } from "~/i18n";
import { pullRequestCommentMutationOptions } from "~/lib/pullRequestReactQuery";
import { formatRelativeTimeAgo } from "~/lib/relativeTime";
import { cn } from "~/lib/utils";
import type { GitHubItemInfoThread } from "./GitHubItemInfo";
import { GitHubLabelChips } from "./GitHubLabelChips";
import { PullRequestActorLabel } from "./PullRequestActorLabel";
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
import { PR_BODY_TEXT_CLASS_NAME, PR_META_TEXT_CLASS_NAME } from "./pullRequestText";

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

export function GitHubItemComments({
  comments,
  itemUrl,
  workspaceRoot,
  warning,
  target,
  mutation,
}: {
  comments: ReadonlyArray<PullRequestComment>;
  itemUrl: string;
  workspaceRoot: string | null;
  warning: string | null;
  target: GitHubCommentTarget | null;
  mutation: GitHubCommentMutation;
}) {
  const { t } = useTranslation();

  return (
    <div className="space-y-2">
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
              defaultOpen={index >= comments.length - 2}
            />
          ))}
        </div>
      )}
      {target ? <PullRequestCommentComposer target={target} mutation={mutation} /> : null}
    </div>
  );
}

function PullRequestComments({ detail }: { detail: PullRequestDetail }) {
  const commentMutation = usePullRequestCommentMutation();
  const commentTarget: GitHubCommentTarget | null = detail.projectId
    ? { projectId: detail.projectId, repository: detail.repository, number: detail.number }
    : null;
  return (
    <GitHubItemComments
      comments={detail.comments}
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

export function PullRequestDockSummaryTab({
  detail,
  threads,
  onOpenThread,
}: {
  detail: PullRequestDetail;
  threads: ReadonlyArray<GitHubItemInfoThread>;
  onOpenThread?: ((id: ThreadId) => void) | undefined;
}) {
  const { t } = useTranslation();
  const hasMeta = detail.reviewers.length > 0 || detail.labels.length > 0 || threads.length > 0;

  return (
    <div className="h-full min-h-0 overflow-y-auto overscroll-contain px-4 py-4 @md:px-5">
      <div className="flex flex-col gap-5">
        <div className="text-pretty">
          <PullRequestMarkdown
            text={detail.body}
            fallback="_No description provided._"
            cwd={detail.workspaceRoot ?? undefined}
          />
        </div>
        {hasMeta ? (
          <div className="flex flex-col gap-2 text-ui">
            {detail.reviewers.length > 0 ? (
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <span className="text-ui-sm font-medium text-muted-foreground">
                  {t("git:reviews")}
                </span>
                {detail.reviewers.map((actor) => (
                  <PullRequestActorLabel key={actor.login} actor={actor} className="max-w-full" />
                ))}
              </div>
            ) : null}
            {detail.labels.length > 0 ? (
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <span className="text-ui-sm font-medium text-muted-foreground">
                  {t("git:labels")}
                </span>
                <GitHubLabelChips labels={detail.labels} className="flex-wrap" />
              </div>
            ) : null}
            {threads.length > 0 ? (
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <span className="text-ui-sm font-medium text-muted-foreground">
                  {t("chat:views_threads")}
                </span>
                {threads.map((thread) => (
                  <button
                    key={thread.id}
                    type="button"
                    onClick={() => onOpenThread?.(thread.id)}
                    className="max-w-full cursor-pointer truncate rounded-xs text-left text-foreground hover:underline focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
                  >
                    {thread.title.replace(/^Sidechat:\s*/, "")}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
        {detail.comments.length > 0 ? (
          <PullRequestDisclosureSection
            flush
            label={t("git:comments")}
            count={detail.comments.length}
          >
            <PullRequestComments detail={detail} />
          </PullRequestDisclosureSection>
        ) : null}
      </div>
    </div>
  );
}

export function PullRequestDockCommentsTab({ detail }: { detail: PullRequestDetail }) {
  const { t } = useTranslation();
  if (
    !detail.projectId &&
    !detail.comments.length &&
    !detail.commentsIncomplete &&
    !detail.commentsTruncated
  ) {
    return <PanelStateMessage density="compact">{t("git:noComments")}</PanelStateMessage>;
  }
  return (
    <div className="h-full min-h-0 overflow-y-auto overscroll-contain px-4 py-4 @md:px-5">
      <PullRequestComments detail={detail} />
    </div>
  );
}

export function PullRequestDockCommitsTab({ detail }: { detail: PullRequestDetail }) {
  const { t, formatLocale } = useTranslation();

  if (detail.commits.length === 0) {
    return <PanelStateMessage density="compact">No commits to show.</PanelStateMessage>;
  }

  return (
    <div className="h-full min-h-0 overflow-y-auto overscroll-contain px-4 py-4 @md:px-5">
      <ol className="m-0 flex list-none flex-col divide-y divide-border/60 p-0">
        {detail.commits.map((commit) => {
          const author = commit.authors.map(githubActorName).find((name) => name !== null);
          return (
            <li
              key={commit.oid}
              className="flex items-start justify-between gap-3 py-2.5 first:pt-0"
            >
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="min-w-0 text-ui font-medium leading-normal text-pretty wrap-anywhere text-foreground">
                  {commit.messageHeadline || "No commit message."}
                </span>
                <span className={cn(PR_META_TEXT_CLASS_NAME, "tabular-nums text-muted-foreground")}>
                  {author ? `${author} · ` : ""}
                  {formatRelativeTimeAgo(commit.committedDate, undefined, formatLocale, t)}
                </span>
              </div>
              <span
                title={commit.oid}
                className="shrink-0 font-mono text-ui-sm tabular-nums text-muted-foreground"
              >
                {commit.oid.slice(0, 7)}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function usePullRequestCommentMutation() {
  const queryClient = useQueryClient();
  return useMutation(pullRequestCommentMutationOptions(queryClient));
}
