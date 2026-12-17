import type { PullRequestComment } from "@synara/contracts";
import { useState } from "react";

import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "~/components/ui/collapsible";
import { DisclosureChevron } from "~/components/ui/DisclosureChevron";
import { formatRelativeTime, formatRelativeTimeAgo } from "~/lib/relativeTime";
import { cn } from "~/lib/utils";
import {
  PR_BODY_TEXT_CLASS_NAME,
  PR_FINE_TEXT_CLASS_NAME,
  PR_META_TEXT_CLASS_NAME,
} from "./pullRequestText";
import { ensureNativeApi } from "~/nativeApi";
import { PullRequestActorLabel } from "./PullRequestActorLabel";
import { PullRequestMarkdown } from "./PullRequestMarkdown";
import { parseFindingComment, type PullRequestCommentSeverity } from "./pullRequestComment.logic";
import { useTranslation } from "~/i18n";

function severityToneClassName(severity: PullRequestCommentSeverity): string {
  if (severity === "High") return "text-destructive";
  if (severity === "Medium") return "text-warning";
  return "text-muted-foreground";
}

function CommentHeader({
  comment,
  dock,
  open,
}: {
  comment: PullRequestComment;
  dock: boolean | undefined;
  open: boolean;
}) {
  const { t, formatLocale } = useTranslation();
  return (
    <CollapsibleTrigger
      className={cn(
        "flex w-full items-center gap-2 py-2.5 text-left",
        dock &&
          "min-h-11 cursor-pointer rounded-sm hover:underline focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring",
      )}
    >
      <PullRequestActorLabel
        actor={comment.author}
        className={cn(
          "flex-1 text-foreground",
          dock ? "gap-2 text-ui-lg font-semibold" : "text-ui font-medium",
        )}
        avatarClassName={dock ? "size-5 text-ui-sm" : ""}
      />
      <time
        dateTime={comment.createdAt}
        title={dock ? new Date(comment.createdAt).toLocaleString(formatLocale) : undefined}
        className={cn(
          dock ? PR_META_TEXT_CLASS_NAME : PR_FINE_TEXT_CLASS_NAME,
          "shrink-0 tabular-nums text-muted-foreground",
        )}
      >
        {dock
          ? formatRelativeTimeAgo(comment.createdAt, undefined, formatLocale, t)
          : formatRelativeTime(comment.createdAt, undefined, formatLocale)}
      </time>
      <DisclosureChevron open={open} />
    </CollapsibleTrigger>
  );
}

export function PullRequestCommentCard({
  comment,
  prUrl,
  workspaceRoot,
  defaultOpen: defaultOpenProp,
  dock,
}: {
  comment: PullRequestComment;
  prUrl: string;
  workspaceRoot: string | null;
  defaultOpen?: boolean;
  dock?: boolean;
}) {
  const { t } = useTranslation();

  const defaultOpen = defaultOpenProp ?? true;
  const [open, setOpen] = useState(defaultOpen);
  const finding = parseFindingComment(comment.body);
  const replyUrl = comment.url ?? prUrl;

  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className="border-t border-[color:var(--color-border-light)] first:border-t-0"
    >
      <CommentHeader comment={comment} dock={dock} open={open} />
      <CollapsiblePanel>
        <div className="pb-3">
          {comment.path ? (
            <span
              className={cn(
                PR_FINE_TEXT_CLASS_NAME,
                "mb-2 block max-w-full text-muted-foreground",
                dock ? "font-mono wrap-anywhere" : "truncate",
              )}
            >
              {comment.path}
            </span>
          ) : null}
          {finding ? (
            <div className="mb-2">
              <p className={cn(PR_BODY_TEXT_CLASS_NAME, "font-semibold text-foreground")}>
                {finding.title}
              </p>
              <p
                className={cn(
                  PR_META_TEXT_CLASS_NAME,
                  "font-medium",
                  severityToneClassName(finding.severity),
                )}
              >
                {finding.severity} {t("git:severity")}
              </p>
            </div>
          ) : null}
          <PullRequestMarkdown
            appearance={dock ? "dock" : "default"}
            text={finding ? finding.body : comment.body}
            fallback="_No review body._"
            cwd={workspaceRoot ?? undefined}
          />
          <div className="mt-2 flex justify-end">
            <button
              type="button"
              onClick={() => void ensureNativeApi().shell.openExternal(replyUrl)}
              className={cn(
                PR_META_TEXT_CLASS_NAME,
                dock &&
                  "min-h-8 cursor-pointer focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring",
                "rounded px-1.5 py-0.5 font-medium text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground",
              )}
            >
              {t("git:reply")}
            </button>
          </div>
        </div>
      </CollapsiblePanel>
    </Collapsible>
  );
}
