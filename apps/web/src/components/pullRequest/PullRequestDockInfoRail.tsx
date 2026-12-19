import type {
  ProjectId,
  PullRequestDetail,
  PullRequestReviewerDetail,
  PullRequestReviewState,
  ThreadId,
} from "@synara/contracts";
import { useState } from "react";

import {
  PULL_REQUEST_CHECK_STATUS_LABELS,
  withStableCheckKeys,
} from "~/components/chat/environment/environmentPullRequest.logic";
import { DisclosureChevron } from "~/components/ui/DisclosureChevron";
import { DisclosureRegion } from "~/components/ui/DisclosureRegion";
import { useTranslation } from "~/i18n";
import { CentralIcon } from "~/lib/central-icons";
import {
  BotIcon,
  ChatBubbleIcon,
  ClockIcon,
  HammerIcon,
  MessageCircleIcon,
  MinusIcon,
  PlusIcon,
  UsersIcon,
} from "~/lib/icons";
import { cn } from "~/lib/utils";
import { ensureNativeApi } from "~/nativeApi";
import type { GitHubItemSendTarget } from "./GitHubItemAgentActions";
import type { GitHubItemInfoThread } from "./GitHubItemInfo";
import { GitHubLabelChips } from "./GitHubLabelChips";
import type { PreparingThreadAction } from "./PullRequestActions";
import { PullRequestActorLabel } from "./PullRequestActorLabel";
import { PullRequestAvatar } from "./PullRequestAvatar";
import { PullRequestCheckStatusIcon } from "./PullRequestCheckStatusIcon";
import {
  resolvePullRequestReviewerDetails,
  summarizePullRequestCheckCounts,
  type PullRequestCheckCountBreakdown,
} from "./pullRequestDetail.logic";
import { PullRequestConflictIcon } from "./pullRequestStatePresentation";

const RAIL_SECTION_CLASS_NAME = "flex flex-col gap-2 py-3 first:pt-0";
const RAIL_ACTION_BTN_CLASS_NAME =
  "inline-visual-hit-target inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-[background-color,color,scale] duration-150 ease-out hover:bg-foreground/6 hover:text-foreground motion-safe:active:scale-[0.96] focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring";

function reviewStateMeta(state: PullRequestReviewState): { label: string; className: string } {
  switch (state) {
    case "APPROVED":
      return { label: "Approved", className: "text-status-success" };
    case "CHANGES_REQUESTED":
      return { label: "Changes requested", className: "text-status-failure" };
    case "COMMENTED":
      return { label: "Commented", className: "text-muted-foreground" };
    case "DISMISSED":
      return { label: "Dismissed", className: "text-muted-foreground" };
    default:
      return { label: "Review pending", className: "text-status-waiting" };
  }
}

export function PullRequestReviewerStatusIcon({ state }: { state: PullRequestReviewState }) {
  const meta = reviewStateMeta(state);
  if (state === "APPROVED") {
    return (
      <span title={meta.label} aria-label={meta.label} className={cn("shrink-0", meta.className)}>
        <CentralIcon name="circle-check" variant="fill" className="size-3.5" />
      </span>
    );
  }
  if (state === "CHANGES_REQUESTED") {
    return (
      <span title={meta.label} aria-label={meta.label} className={cn("shrink-0", meta.className)}>
        <CentralIcon name="circle-x" variant="fill" className="size-3.5" />
      </span>
    );
  }
  if (state === "COMMENTED") {
    return (
      <span title={meta.label} aria-label={meta.label} className={cn("shrink-0", meta.className)}>
        <MessageCircleIcon aria-hidden="true" className="size-3.5" />
      </span>
    );
  }
  if (state === "DISMISSED") {
    return (
      <span title={meta.label} aria-label={meta.label} className={cn("shrink-0", meta.className)}>
        <MinusIcon aria-hidden="true" className="size-3.5" />
      </span>
    );
  }
  return (
    <span title={meta.label} aria-label={meta.label} className={cn("shrink-0", meta.className)}>
      <ClockIcon aria-hidden="true" className="size-3.5" />
    </span>
  );
}

export function PullRequestReviewerRows({
  reviewers,
}: {
  reviewers: ReadonlyArray<PullRequestReviewerDetail>;
}) {
  return (
    <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
      {reviewers.map((entry) => {
        const displayName = entry.isTeam
          ? `@${entry.actor.login}`
          : entry.actor.login || entry.actor.name || "reviewer";
        return (
          <li
            key={entry.actor.login.toLowerCase()}
            className="flex min-w-0 items-center justify-between gap-2 text-ui-sm"
          >
            <span
              className="flex min-w-0 items-center gap-2"
              title={entry.actor.name ?? displayName}
            >
              {entry.isTeam ? (
                <span className="flex size-4 shrink-0 items-center justify-center text-muted-foreground">
                  <UsersIcon aria-hidden="true" className="size-3.5" />
                </span>
              ) : (
                <PullRequestAvatar actor={entry.actor} size="sm" />
              )}
              <span className="min-w-0 truncate text-foreground/90">{displayName}</span>
            </span>
            <PullRequestReviewerStatusIcon state={entry.state} />
          </li>
        );
      })}
    </ul>
  );
}

export function PullRequestChecksProgressBar({
  counts,
  className,
}: {
  counts: PullRequestCheckCountBreakdown;
  className?: string;
}) {
  if (counts.total === 0) return null;
  const pct = (value: number) => `${(value / counts.total) * 100}%`;
  return (
    <div
      role="img"
      aria-label={`${counts.passing} of ${counts.total} checks passing`}
      className={cn(
        "flex h-1.5 w-full min-w-12 overflow-hidden rounded-full bg-foreground/10",
        className,
      )}
    >
      {counts.passing > 0 ? (
        <span style={{ width: pct(counts.passing) }} className="h-full bg-status-success" />
      ) : null}
      {counts.failing > 0 ? (
        <span style={{ width: pct(counts.failing) }} className="h-full bg-status-failure" />
      ) : null}
      {counts.pending > 0 ? (
        <span style={{ width: pct(counts.pending) }} className="h-full bg-status-waiting" />
      ) : null}
      {counts.skipped > 0 ? (
        <span style={{ width: pct(counts.skipped) }} className="h-full bg-muted-foreground/35" />
      ) : null}
    </div>
  );
}

function RailSectionHeader({
  title,
  count,
  subtitle,
  actionLabel,
  actionUrl,
}: {
  title: string;
  count?: number | undefined;
  subtitle?: string | null | undefined;
  actionLabel?: string | undefined;
  actionUrl?: string | undefined;
}) {
  return (
    <div className="flex min-w-0 items-center justify-between gap-2">
      <div className="flex min-w-0 items-center gap-1.5">
        <span className="shrink-0 whitespace-nowrap text-ui-sm font-medium text-muted-foreground">
          {title}
        </span>
        {count !== undefined && count > 0 ? (
          <span className="shrink-0 rounded-sm bg-foreground/8 px-1.5 py-0.5 text-ui-xs font-medium tabular-nums text-muted-foreground">
            {count}
          </span>
        ) : null}
        {subtitle ? (
          <span className="min-w-0 truncate text-ui-xs text-muted-foreground/80" title={subtitle}>
            ({subtitle})
          </span>
        ) : null}
      </div>
      {actionLabel && actionUrl ? (
        <button
          type="button"
          aria-label={actionLabel}
          title={actionLabel}
          onClick={() => void ensureNativeApi().shell.openExternal(actionUrl)}
          className={RAIL_ACTION_BTN_CLASS_NAME}
        >
          <PlusIcon aria-hidden="true" className="size-3.5" />
        </button>
      ) : null}
    </div>
  );
}

function reviewDecisionHint(decision: string | null): string | null {
  if (decision === "REVIEW_REQUIRED") return "review required";
  if (decision === "APPROVED") return "approved";
  if (decision === "CHANGES_REQUESTED") return "changes requested";
  return null;
}

function RailChecksSection({ detail }: { detail: PullRequestDetail }) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const counts = summarizePullRequestCheckCounts(detail.checks);
  const checkRows = detail.checks.length > 0 ? withStableCheckKeys(detail.checks) : [];

  return (
    <section aria-label={t("git:checks")} className={RAIL_SECTION_CLASS_NAME}>
      {counts.total === 0 ? (
        <div className="flex items-center justify-between gap-2">
          <span className="text-ui-sm font-medium text-muted-foreground">{t("git:checks")}</span>
          <span className="text-ui-sm text-muted-foreground/70">{t("git:noChecks")}</span>
        </div>
      ) : (
        <>
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded((current) => !current)}
            className="flex min-h-7 w-full min-w-0 cursor-pointer items-center gap-2 rounded-md text-start transition-colors hover:text-foreground focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
          >
            <span className="shrink-0 text-ui-sm font-medium text-muted-foreground">
              {t("git:checks")}
            </span>
            <span className="shrink-0 rounded-sm bg-foreground/8 px-1.5 py-0.5 font-mono text-ui-xs tabular-nums text-muted-foreground">
              {counts.passing}/{counts.total}
            </span>
            <PullRequestChecksProgressBar counts={counts} className="flex-1" />
            <DisclosureChevron open={expanded} className="shrink-0 text-muted-foreground" />
          </button>
          <DisclosureRegion open={expanded}>
            <div className="mt-1 flex max-h-56 flex-col gap-0.5 overflow-y-auto overscroll-contain">
              {checkRows.map(({ key, check }) => (
                <button
                  key={key}
                  type="button"
                  disabled={!check.url}
                  onClick={() => check.url && void ensureNativeApi().shell.openExternal(check.url)}
                  className="flex min-h-8 w-full min-w-0 cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 text-start text-ui-sm text-foreground transition-colors hover:bg-foreground/5 disabled:cursor-default disabled:hover:bg-transparent focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
                >
                  <PullRequestCheckStatusIcon status={check.status} />
                  <span className="min-w-0 flex-1 truncate" title={check.name}>
                    {check.name}
                  </span>
                  <span className="shrink-0 text-ui-xs text-muted-foreground">
                    {PULL_REQUEST_CHECK_STATUS_LABELS[check.status]}
                  </span>
                </button>
              ))}
            </div>
          </DisclosureRegion>
        </>
      )}
    </section>
  );
}

function RailInfoBody({
  detail,
  threads,
  onOpenThread,
}: {
  detail: PullRequestDetail;
  threads: ReadonlyArray<GitHubItemInfoThread>;
  onOpenThread?: ((id: ThreadId) => void) | undefined;
}) {
  const { t } = useTranslation();
  const reviewers = resolvePullRequestReviewerDetails(detail);
  const assignees = detail.assignees ?? [];

  return (
    <div className="flex flex-col divide-y divide-border/60">
      <section aria-label={t("git:reviews")} className={RAIL_SECTION_CLASS_NAME}>
        <RailSectionHeader
          title="Reviewers"
          count={reviewers.length}
          subtitle={reviewDecisionHint(detail.reviewDecision)}
          actionLabel={t("git:requestReview")}
          actionUrl={detail.url}
        />
        {reviewers.length > 0 ? (
          <PullRequestReviewerRows reviewers={reviewers} />
        ) : (
          <p className="m-0 text-ui-sm text-muted-foreground/80">No reviewers</p>
        )}
      </section>

      <RailChecksSection detail={detail} />

      <section aria-label={t("git:assignees")} className={RAIL_SECTION_CLASS_NAME}>
        <RailSectionHeader
          title={t("git:assignees")}
          count={assignees.length}
          actionLabel="Manage assignees on GitHub"
          actionUrl={detail.url}
        />
        {assignees.length > 0 ? (
          <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
            {assignees.map((actor) => (
              <li key={actor.login} className="min-w-0 text-ui-sm text-foreground/90">
                <PullRequestActorLabel actor={actor} className="max-w-full" />
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-0 text-ui-sm text-muted-foreground/80">No assignees</p>
        )}
      </section>

      <section aria-label={t("git:labels")} className={RAIL_SECTION_CLASS_NAME}>
        <RailSectionHeader
          title={t("git:labels")}
          count={detail.labels.length}
          actionLabel={t("git:addLabelsOnGitHub")}
          actionUrl={detail.url}
        />
        {detail.labels.length > 0 ? (
          <GitHubLabelChips labels={detail.labels} wrap />
        ) : (
          <p className="m-0 text-ui-sm text-muted-foreground/80">{t("git:noLabels")}</p>
        )}
      </section>

      {threads.length > 0 ? (
        <section aria-label={t("chat:views_threads")} className={RAIL_SECTION_CLASS_NAME}>
          <RailSectionHeader title={t("chat:views_threads")} count={threads.length} />
          <div className="flex flex-col gap-1">
            {threads.map((thread) => (
              <button
                key={thread.id}
                type="button"
                onClick={() => onOpenThread?.(thread.id)}
                className="flex min-w-0 cursor-pointer items-center gap-1.5 rounded-md py-1 text-start text-ui-sm text-foreground/90 hover:text-foreground hover:underline focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
              >
                <BotIcon aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="min-w-0 truncate">
                  {thread.title.replace(/^Sidechat:\s*/, "")}
                </span>
              </button>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}

function RailChatBody({
  detail,
  threads,
  onOpenThread,
  onAsk,
  askPending,
  onFixFindings,
  onResolveConflicts,
  sendTargets,
  preparingThread,
  onSendToAgent,
}: {
  detail: PullRequestDetail;
  threads: ReadonlyArray<GitHubItemInfoThread>;
  onOpenThread?: ((id: ThreadId) => void) | undefined;
  onAsk?: (() => void) | undefined;
  askPending: boolean;
  onFixFindings: () => void;
  onResolveConflicts: () => void;
  sendTargets: ReadonlyArray<GitHubItemSendTarget>;
  preparingThread: PreparingThreadAction;
  onSendToAgent: (projectId: ProjectId) => void;
}) {
  const { t } = useTranslation();
  const canMutate = detail.projectId !== null;
  const actionBtnClass =
    "pr-dock-secondary-btn flex min-h-9 w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-start text-ui-sm font-medium text-foreground/90 transition-[background-color,color,scale] duration-150 ease-out hover:text-foreground motion-safe:active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50 focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring";

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        {onAsk ? (
          <button type="button" disabled={askPending} onClick={onAsk} className={actionBtnClass}>
            <ChatBubbleIcon
              aria-hidden="true"
              className="size-3.5 shrink-0 text-muted-foreground"
            />
            <span className="truncate">{t("git:askInASideChat")}</span>
          </button>
        ) : null}
        {canMutate ? (
          <button
            type="button"
            disabled={preparingThread !== null}
            onClick={onFixFindings}
            className={actionBtnClass}
          >
            <HammerIcon aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="truncate">
              {preparingThread === "findings" ? t("git:preparingFindings") : t("git:fixFindings")}
            </span>
          </button>
        ) : null}
        {canMutate && detail.state === "open" && detail.mergeability === "conflicting" ? (
          <button
            type="button"
            disabled={preparingThread !== null}
            onClick={onResolveConflicts}
            className={actionBtnClass}
          >
            <PullRequestConflictIcon className="size-3.5" />
            <span className="truncate">
              {preparingThread === "conflicts"
                ? t("git:preparingConflicts")
                : t("git:resolveConflicts")}
            </span>
          </button>
        ) : null}
        {sendTargets.map((target) => (
          <button
            key={target.projectId}
            type="button"
            disabled={preparingThread !== null}
            onClick={() => onSendToAgent(target.projectId)}
            className={actionBtnClass}
          >
            <BotIcon aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="truncate">Send to {target.projectTitle}</span>
          </button>
        ))}
      </div>

      {threads.length > 0 ? (
        <div className="flex flex-col gap-1.5 border-t border-border/60 pt-3">
          <span className="text-ui-sm font-medium text-muted-foreground">
            {t("chat:views_threads")}
          </span>
          {threads.map((thread) => (
            <button
              key={thread.id}
              type="button"
              onClick={() => onOpenThread?.(thread.id)}
              className="flex min-w-0 cursor-pointer items-center gap-1.5 rounded-md py-1 text-start text-ui-sm text-foreground/90 hover:text-foreground hover:underline focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
            >
              <BotIcon aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="min-w-0 truncate">{thread.title.replace(/^Sidechat:\s*/, "")}</span>
            </button>
          ))}
        </div>
      ) : !onAsk && !canMutate && sendTargets.length === 0 ? (
        <p className="m-0 text-ui-sm text-muted-foreground">
          Link a local repository to dispatch agent tasks for this pull request.
        </p>
      ) : null}
    </div>
  );
}

export function PullRequestDockInfoRail({
  detail,
  threads,
  onOpenThread,
  onAsk,
  askPending,
  onFixFindings,
  onResolveConflicts,
  sendTargets,
  preparingThread,
  onSendToAgent,
  activeTab,
  onTabChange,
  className,
}: {
  detail: PullRequestDetail;
  threads: ReadonlyArray<GitHubItemInfoThread>;
  onOpenThread?: ((id: ThreadId) => void) | undefined;
  onAsk?: (() => void) | undefined;
  askPending: boolean;
  onFixFindings: () => void;
  onResolveConflicts: () => void;
  sendTargets: ReadonlyArray<GitHubItemSendTarget>;
  preparingThread: PreparingThreadAction;
  onSendToAgent: (projectId: ProjectId) => void;
  activeTab?: "info" | "chat";
  onTabChange?: (tab: "info" | "chat") => void;
  className?: string;
}) {
  const [uncontrolledTab, setUncontrolledTab] = useState<"info" | "chat">("info");
  const railTab = activeTab ?? uncontrolledTab;
  const setRailTab = onTabChange ?? setUncontrolledTab;
  const hasChatSurface =
    Boolean(onAsk) || detail.projectId !== null || sendTargets.length > 0 || threads.length > 0;

  return (
    <aside
      aria-label="Pull request details"
      data-testid="pr-dock-info-rail"
      className={cn("flex min-w-0 flex-col gap-3", className)}
    >
      {hasChatSurface ? (
        <div
          role="tablist"
          aria-label="Pull request sidebar sections"
          className="flex items-center gap-1"
        >
          {(
            [
              { id: "info", label: "Info" },
              { id: "chat", label: "Chat" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={railTab === tab.id}
              onClick={() => setRailTab(tab.id)}
              className="pr-dock-tab inline-flex min-h-8 cursor-pointer items-center rounded-md px-2.5 py-1 text-ui-sm font-medium text-muted-foreground transition-colors duration-150 hover:text-foreground focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
            >
              {tab.label}
            </button>
          ))}
        </div>
      ) : null}

      {railTab === "info" ? (
        <RailInfoBody detail={detail} threads={threads} onOpenThread={onOpenThread} />
      ) : (
        <RailChatBody
          detail={detail}
          threads={threads}
          onOpenThread={onOpenThread}
          onAsk={onAsk}
          askPending={askPending}
          onFixFindings={onFixFindings}
          onResolveConflicts={onResolveConflicts}
          sendTargets={sendTargets}
          preparingThread={preparingThread}
          onSendToAgent={onSendToAgent}
        />
      )}
    </aside>
  );
}
