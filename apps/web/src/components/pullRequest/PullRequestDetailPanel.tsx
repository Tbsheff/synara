import { Tabs } from "@base-ui/react/tabs";
import type {
  PullRequestAction,
  PullRequestDetail,
  PullRequestDetailInput,
  PullRequestMergeMethod,
  ThreadId,
} from "@synara/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { lazy, Suspense, useRef, useState, type ReactNode } from "react";

import {
  CHAT_HEADER_SPLIT_LEADING_CLASS_NAME,
  CHAT_HEADER_SPLIT_TRAILING_CLASS_NAME,
  ChatHeaderSplitGroup,
} from "~/components/chat/chatHeaderControls";
import { ComposerPickerMenuPopup } from "~/components/chat/ComposerPickerMenuPopup";
import { MENU_ICON_CLASS_NAME } from "~/components/chat/composerPickerStyles";
import {
  buildFixFindingsPrompt,
  buildResolveConflictsPrompt,
  createGitHubItemContextDraft,
  createPullRequestContextDraft,
  PULL_REQUEST_CHECK_STATUS_LABELS,
  withStableCheckKeys,
} from "~/components/chat/environment/environmentPullRequest.logic";
import { DiffPanelLoadingState } from "~/components/DiffPanelShell";
import { DisclosureChevron } from "~/components/ui/DisclosureChevron";
import { Button } from "~/components/ui/button";
import { DisclosureRegion } from "~/components/ui/DisclosureRegion";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "~/components/ui/empty";
import { IconButton } from "~/components/ui/icon-button";
import { Menu, MenuItem, MenuSeparator, MenuTrigger } from "~/components/ui/menu";
import { Skeleton } from "~/components/ui/skeleton";
import { toastManager } from "~/components/ui/toast";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import { useStartGitHubItemThread } from "~/hooks/useStartGitHubItemThread";
import { useTranslation } from "~/i18n";
import {
  ChatBubbleIcon,
  CheckIcon,
  ChevronDownIcon,
  Columns2Icon,
  EllipsisIcon,
  GitHubMarkIcon,
  LinkIcon,
  LoaderIcon,
  XIcon,
} from "~/lib/icons";
import {
  pullRequestActionMutationOptions,
  pullRequestDetailQueryOptions,
  pullRequestEditTitleMutationOptions,
  pullRequestQueryErrorState,
} from "~/lib/pullRequestReactQuery";
import { cn } from "~/lib/utils";
import { ensureNativeApi } from "~/nativeApi";
import {
  GitHubItemAgentActions,
  TOP_BAR_COMPACT_LABEL_CLASS_NAME,
  TOP_BAR_NARROW_LABEL_CLASS_NAME,
  TOP_BAR_PILL_CLASS_NAME,
  type GitHubItemSendTarget,
} from "./GitHubItemAgentActions";
import { GitHubItemHeader } from "./GitHubItemHeader";
import { PullRequestInfo } from "./GitHubItemInfo";
import {
  DETACHED_GITHUB_ITEM_PAGE_HOST,
  GitHubItemAskComposer,
  GitHubItemDetailPage,
  GitHubItemPageBody,
  GitHubItemPageIconActions,
  GitHubItemTabBody,
  GitHubItemTabs,
  PullRequestDetailSkeleton,
  type GitHubItemPageHost,
  type GitHubItemTabOption,
} from "./GitHubItemPageLayout";
import {
  githubItemCardSourceFromPullRequest,
  type GitHubItemAgentTarget,
} from "./githubItemAgentContext";
import {
  isPullRequestPrimaryActionBlocked,
  PullRequestActionMenuItems,
  PullRequestDraftStateItems,
  PullRequestPrimaryButton,
  resolvePullRequestPrimaryAction,
  type PreparingThreadAction,
  type PullRequestPrimaryAction,
} from "./PullRequestActions";
import { PullRequestCheckStatusIcon } from "./PullRequestCheckStatusIcon";
import type { PullRequestHunkAskTarget } from "./PullRequestCodeTab";
import {
  copyPullRequestLink,
  PullRequestConfirmActionDialog,
} from "./PullRequestConfirmActionDialog";
import { PullRequestDiffStat } from "./PullRequestDiffStat";
import { PullRequestStackPopover } from "./PullRequestStackPopover";
import { PullRequestStateGlyph } from "./PullRequestStateGlyph";
import {
  PullRequestDockCommentsTab,
  PullRequestDockCommitsTab,
  PullRequestDockSummaryTab,
  PullRequestPageSummary,
} from "./PullRequestSummaryTab";
import { PullRequestTimelineTab } from "./PullRequestTimelineTab";
import { PullRequestWarningNote } from "./PullRequestWarningNote";
import { PullRequestsUnavailableState } from "./PullRequestsUnavailableState";
import {
  buildPullRequestReadinessSummary,
  type PullRequestReadinessSummary,
} from "./pullRequestDetail.logic";
import { assessPullRequestStack, pullRequestMergeBlocker } from "./pullRequestStack.logic";

type DetailTab = "summary" | "timeline" | "code";
type DockTab = "code" | "summary" | "comments" | "commits";

const ACTION_SUCCESS_LABELS: Record<PullRequestAction, string> = {
  merge: "Pull request merged",
  ready: "Marked ready for review",
  draft: "Converted to draft",
  close: "Pull request closed",
  reopen: "Pull request reopened",
  approve: "Pull request approved",
};

const PAGE_SPLIT_CHEVRON_CLASS_NAME = "h-8 border-s px-2 sm:h-8";

const DOCK_SECONDARY_BUTTON_CLASS_NAME =
  "pr-dock-secondary-btn inline-visual-hit-target-y inline-flex cursor-pointer items-center justify-center gap-1 min-h-8 rounded-md px-2.5 py-1 text-ui font-medium text-foreground/90 transition-[background-color,color,scale] duration-150 ease-out hover:text-foreground motion-safe:active:scale-[0.96] focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring";

const DOCK_PRIMARY_BUTTON_CLASS_NAME =
  "inline-visual-hit-target-y inline-flex cursor-pointer items-center justify-center gap-1.5 min-h-8 rounded-md bg-primary px-3 py-1 text-ui font-semibold text-primary-foreground transition-[background-color,opacity,scale] duration-150 ease-out hover:bg-primary/90 motion-safe:active:scale-[0.96] disabled:pointer-events-none disabled:opacity-50 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background";

const DOCK_PRIMARY_BLOCKED_CLASS_NAME =
  "inline-visual-hit-target-y inline-flex cursor-not-allowed items-center justify-center gap-1.5 min-h-8 rounded-md bg-foreground/8 px-3 py-1 text-ui font-medium text-muted-foreground focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring";

const PullRequestCodeTab = lazy(() => import("./PullRequestCodeTab"));

function resolveInitialDockTab(initialTab: DetailTab): DockTab {
  if (initialTab === "summary") return "summary";
  if (initialTab === "timeline") return "commits";
  return "code";
}

function readinessDotClassName(tone: PullRequestReadinessSummary["tone"]): string {
  if (tone === "success") return "bg-status-success";
  if (tone === "failure") return "bg-status-failure";
  if (tone === "warning") return "bg-status-waiting";
  return "bg-status-neutral";
}

function resolveActionSuccessTitle(
  action: PullRequestAction,
  mergeOutcome: string | null | undefined,
  hasStack: boolean,
  t: ReturnType<typeof useTranslation>["t"],
): string {
  if (action !== "merge") return ACTION_SUCCESS_LABELS[action];
  if (mergeOutcome === "enqueued") {
    return hasStack ? t("git:stackAddedToMergeQueue") : t("git:pullRequestAddedToMergeQueue");
  }
  return hasStack ? t("git:stackMerged") : ACTION_SUCCESS_LABELS[action];
}

function PullRequestDockSkeleton() {
  const { t } = useTranslation();
  return (
    <div
      className="flex flex-col gap-4 overflow-hidden px-4 py-4 @md:px-5"
      role="status"
      aria-label={t("chat:loadingPullRequest")}
      aria-busy="true"
    >
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-3.5 w-36" />
        </div>
        <Skeleton className="h-6 w-11/12" />
        <Skeleton className="h-4 w-3/4" />
      </div>
      <div className="pr-dock-strip flex flex-wrap items-center justify-between gap-3 rounded-xl px-3 py-2.5">
        <div className="flex flex-col gap-1">
          <Skeleton className="h-4 w-44" />
          <Skeleton className="h-3.5 w-32" />
        </div>
        <div className="ms-auto flex items-center gap-2">
          <Skeleton className="h-7 w-16 rounded-[6px]" />
          <Skeleton className="h-7 w-20 rounded-[6px]" />
        </div>
      </div>
      <div className="flex items-center gap-5 border-b border-border pb-2.5">
        <Skeleton className="h-4 w-16" />
        <Skeleton className="h-4 w-14" />
        <Skeleton className="h-4 w-20" />
        <Skeleton className="h-4 w-16" />
      </div>
      <div className="flex flex-col gap-2.5">
        <Skeleton className="h-44 w-full rounded-[10px]" />
        <Skeleton className="h-9 w-full rounded-[8px]" />
        <Skeleton className="h-9 w-full rounded-[8px]" />
      </div>
    </div>
  );
}

function DockMergePrimaryControl({
  primaryAction,
  detailState,
  canMutate,
  actionPending,
  pendingAction,
  onReady,
  onMerge,
  onReopen,
}: {
  primaryAction: PullRequestPrimaryAction | null;
  detailState: PullRequestDetail["state"];
  canMutate: boolean;
  actionPending: boolean;
  pendingAction: PullRequestAction | null;
  onReady: () => void;
  onMerge: () => void;
  onReopen: () => void;
}) {
  const { t } = useTranslation();

  if (primaryAction?.kind === "ready") {
    return (
      <button
        type="button"
        disabled={actionPending}
        onClick={onReady}
        className={DOCK_PRIMARY_BUTTON_CLASS_NAME}
      >
        {pendingAction === "ready" ? (
          <LoaderIcon aria-hidden="true" className="size-3.5 animate-spin" />
        ) : null}
        <span>{t("git:readyForReview")}</span>
      </button>
    );
  }
  if (primaryAction?.kind === "merge") {
    const merging = pendingAction === "merge";
    const label = merging
      ? primaryAction.stackCount !== null
        ? t("git:mergingStack")
        : t("git:merging")
      : primaryAction.stackCount !== null
        ? `${t("git:mergeStack")} (${primaryAction.stackCount})`
        : "Merge PR";
    if (primaryAction.blockedReason !== null) {
      return (
        <Tooltip>
          <TooltipTrigger
            render={
              <button
                type="button"
                aria-disabled="true"
                className={DOCK_PRIMARY_BLOCKED_CLASS_NAME}
              />
            }
          >
            {label}
          </TooltipTrigger>
          <TooltipPopup side="bottom">{primaryAction.blockedReason}</TooltipPopup>
        </Tooltip>
      );
    }
    return (
      <button
        type="button"
        disabled={actionPending}
        onClick={onMerge}
        className={DOCK_PRIMARY_BUTTON_CLASS_NAME}
      >
        {merging ? <LoaderIcon aria-hidden="true" className="size-3.5 animate-spin" /> : null}
        <span>{label}</span>
      </button>
    );
  }
  if (!canMutate && detailState === "open") {
    return (
      <Tooltip>
        <TooltipTrigger
          render={
            <button
              type="button"
              aria-disabled="true"
              className={DOCK_PRIMARY_BLOCKED_CLASS_NAME}
            />
          }
        >
          Merge PR
        </TooltipTrigger>
        <TooltipPopup side="bottom">
          Open on GitHub or link a local repository to merge.
        </TooltipPopup>
      </Tooltip>
    );
  }
  if (canMutate && detailState === "closed") {
    return (
      <button
        type="button"
        disabled={actionPending}
        onClick={onReopen}
        className={DOCK_PRIMARY_BUTTON_CLASS_NAME}
      >
        Reopen PR
      </button>
    );
  }
  return null;
}

function DockReviewMenu({
  detail,
  canMutate,
  canApprove,
  approving,
  actionPending,
  actionsMenu,
  onApprove,
  onAsk,
  askPending,
}: {
  detail: PullRequestDetail;
  canMutate: boolean;
  canApprove: boolean;
  approving: boolean;
  actionPending: boolean;
  actionsMenu: ReactNode;
  onApprove: () => void;
  onAsk: (() => void) | undefined;
  askPending: boolean;
}) {
  const { t } = useTranslation();

  return (
    <Menu>
      <MenuTrigger render={<button type="button" className={DOCK_SECONDARY_BUTTON_CLASS_NAME} />}>
        Review
        <ChevronDownIcon aria-hidden="true" className="size-3.5 text-muted-foreground" />
      </MenuTrigger>
      <ComposerPickerMenuPopup align="end" side="bottom" className="w-56 min-w-56">
        {canApprove ? (
          <MenuItem disabled={actionPending} onClick={onApprove}>
            {approving ? (
              <LoaderIcon className={cn(MENU_ICON_CLASS_NAME, "animate-spin")} />
            ) : (
              <CheckIcon className={MENU_ICON_CLASS_NAME} />
            )}
            <span>{approving ? t("git:approving") : t("git:approve")}</span>
          </MenuItem>
        ) : null}
        <MenuItem onClick={() => void ensureNativeApi().shell.openExternal(`${detail.url}/files`)}>
          <GitHubMarkIcon className={MENU_ICON_CLASS_NAME} />
          <span>{t("git:reviewOnGitHub")}</span>
        </MenuItem>
        {canMutate ? (
          <>
            <MenuSeparator />
            {actionsMenu}
          </>
        ) : (
          <>
            <MenuItem onClick={() => copyPullRequestLink(detail.url)}>
              <LinkIcon className={MENU_ICON_CLASS_NAME} />
              <span>{t("computer:panel_copyLink")}</span>
            </MenuItem>
            {onAsk ? (
              <MenuItem onClick={onAsk} disabled={askPending}>
                <ChatBubbleIcon className={MENU_ICON_CLASS_NAME} />
                <span>{t("git:askInASideChat")}</span>
              </MenuItem>
            ) : null}
          </>
        )}
      </ComposerPickerMenuPopup>
    </Menu>
  );
}

function DockReadinessStrip({
  detail,
  readiness,
  canMutate,
  canApprove,
  approving,
  actionPending,
  pendingAction,
  primaryAction,
  actionsMenu,
  onApprove,
  onReady,
  onMerge,
  onReopen,
  onAsk,
  askPending,
}: {
  detail: PullRequestDetail;
  readiness: PullRequestReadinessSummary;
  canMutate: boolean;
  canApprove: boolean;
  approving: boolean;
  actionPending: boolean;
  pendingAction: PullRequestAction | null;
  primaryAction: PullRequestPrimaryAction | null;
  actionsMenu: ReactNode;
  onApprove: () => void;
  onReady: () => void;
  onMerge: () => void;
  onReopen: () => void;
  onAsk: (() => void) | undefined;
  askPending: boolean;
}) {
  const [checksOpen, setChecksOpen] = useState(false);
  const checkRows = detail.checks.length > 0 ? withStableCheckKeys(detail.checks) : [];
  const statusContent = (
    <>
      <span
        aria-hidden="true"
        className={cn("size-[7px] shrink-0 rounded-full", readinessDotClassName(readiness.tone))}
      />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span
          dir="auto"
          className="text-ui font-semibold leading-snug text-pretty wrap-anywhere tabular-nums text-foreground"
        >
          {readiness.headline}
        </span>
        {readiness.subline ? (
          <span
            className="truncate text-ui-sm tabular-nums text-muted-foreground"
            dir="auto"
            title={readiness.subline}
          >
            {readiness.subline}
          </span>
        ) : null}
      </span>
    </>
  );

  return (
    <div data-testid="pr-dock-readiness-strip" className="pr-dock-strip flex flex-col rounded-xl">
      <div
        className={cn(
          "flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5",
          checksOpen && "sticky top-0 z-10 rounded-t-xl bg-(--pr-dock-surface-raised)",
        )}
      >
        {checkRows.length > 0 ? (
          <button
            type="button"
            aria-expanded={checksOpen}
            onClick={() => setChecksOpen((current) => !current)}
            className="flex min-h-10 min-w-0 flex-[1_1_16rem] cursor-pointer items-center gap-2 rounded-md text-start transition-colors duration-150 hover:bg-foreground/5 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
          >
            {statusContent}
            <DisclosureChevron open={checksOpen} />
          </button>
        ) : (
          <div className="flex min-w-0 flex-[1_1_16rem] items-center gap-2">{statusContent}</div>
        )}
        <div className="ms-auto flex flex-wrap items-center justify-end gap-2">
          <DockReviewMenu
            detail={detail}
            canMutate={canMutate}
            canApprove={canApprove}
            approving={approving}
            actionPending={actionPending}
            actionsMenu={actionsMenu}
            onApprove={onApprove}
            onAsk={onAsk}
            askPending={askPending}
          />
          <DockMergePrimaryControl
            primaryAction={primaryAction}
            detailState={detail.state}
            canMutate={canMutate}
            actionPending={actionPending}
            pendingAction={pendingAction}
            onReady={onReady}
            onMerge={onMerge}
            onReopen={onReopen}
          />
        </div>
      </div>
      {checkRows.length > 0 ? (
        <DisclosureRegion open={checksOpen}>
          <div className="flex flex-col border-t border-border/60 p-1.5">
            {checkRows.map(({ key, check }) => (
              <button
                key={key}
                type="button"
                disabled={!check.url}
                onClick={() => check.url && void ensureNativeApi().shell.openExternal(check.url)}
                className="flex min-h-10 pointer-coarse:min-h-11 min-w-0 shrink-0 scroll-mt-32 cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 text-start text-ui-sm text-foreground transition-colors hover:bg-foreground/5 disabled:cursor-default disabled:hover:bg-transparent focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
              >
                <PullRequestCheckStatusIcon status={check.status} />
                <span className="min-w-0 flex-1 truncate" title={check.name}>
                  {check.name}
                </span>
                <span className="shrink-0 text-muted-foreground">
                  {PULL_REQUEST_CHECK_STATUS_LABELS[check.status]}
                </span>
              </button>
            ))}
          </div>
        </DisclosureRegion>
      ) : null}
    </div>
  );
}

function DockTabs({
  children,
  detail,
  dockTab,
  dockDiffMode,
  onTabChange,
  onToggleDiffMode,
}: {
  children: ReactNode;
  detail: PullRequestDetail;
  dockTab: DockTab;
  dockDiffMode: "stacked" | "split";
  onTabChange: (tab: DockTab) => void;
  onToggleDiffMode: () => void;
}) {
  const { t } = useTranslation();
  const dockTabs: ReadonlyArray<{ value: DockTab; label: string; count?: number }> = [
    { value: "code", label: t("git:panel_changes"), count: detail.changedFiles },
    { value: "summary", label: t("chat:timeline_summaryLabel") },
    { value: "comments", label: t("git:comments"), count: detail.comments.length },
    { value: "commits", label: "Commits", count: detail.commits.length },
  ];

  return (
    <Tabs.Root
      className="flex min-h-0 flex-1 flex-col"
      value={dockTab}
      onValueChange={(value) => {
        const next = dockTabs.find((item) => item.value === value);
        if (next) onTabChange(next.value);
      }}
    >
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-4 @md:px-5">
        <Tabs.List
          aria-label={t("git:pullRequestDetailTabs")}
          className="flex min-w-0 items-center gap-3 overflow-x-auto tabular-nums @md:gap-5"
        >
          {dockTabs.map((item) => (
            <Tabs.Tab
              key={item.value}
              value={item.value}
              className="pr-dock-tab inline-flex min-h-10 pointer-coarse:min-h-11 shrink-0 cursor-pointer items-center gap-1 border-b-2 aria-[selected=false]:border-transparent text-ui-sm font-medium text-muted-foreground transition-colors duration-150 hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring aria-selected:text-foreground @sm:text-ui"
            >
              {item.label}
              {item.count !== undefined ? (
                <span className="text-ui-sm text-muted-foreground @max-[22rem]:sr-only">
                  {item.count}
                </span>
              ) : null}
            </Tabs.Tab>
          ))}
        </Tabs.List>
        <div className="flex w-7 shrink-0 justify-center">
          {dockTab === "code" ? (
            <button
              type="button"
              aria-label={
                dockDiffMode === "split" ? "Switch to unified diff" : "Switch to split diff"
              }
              title={dockDiffMode === "split" ? "Unified diff" : "Split diff"}
              aria-pressed={dockDiffMode === "split"}
              onClick={onToggleDiffMode}
              className={cn(
                "inline-visual-hit-target inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-sm transition-[background-color,color,scale] duration-150 ease-out motion-safe:active:scale-[0.96] focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring",
                dockDiffMode === "split"
                  ? "bg-foreground/10 text-foreground"
                  : "text-muted-foreground hover:bg-foreground/6 hover:text-foreground",
              )}
            >
              <Columns2Icon aria-hidden="true" className="size-3.5" />
            </button>
          ) : null}
        </div>
      </div>
      <Tabs.Panel
        key={dockTab}
        value={dockTab}
        className="flex min-h-0 flex-1 flex-col focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
      >
        {children}
      </Tabs.Panel>
    </Tabs.Root>
  );
}

function DockTabContent({
  input,
  detail,
  dockTab,
  dockDiffMode,
  host,
  onAskHunk,
}: {
  input: PullRequestDetailInput;
  detail: PullRequestDetail;
  dockTab: DockTab;
  dockDiffMode: "stacked" | "split";
  host: GitHubItemPageHost;
  onAskHunk?: ((target: PullRequestHunkAskTarget) => void) | undefined;
}) {
  const { t } = useTranslation();
  if (dockTab === "code") {
    return (
      <Suspense fallback={<DiffPanelLoadingState label={t("git:loadingPullRequestDiff")} />}>
        <PullRequestCodeTab
          input={input}
          detail={detail}
          layout="dock"
          diffRenderMode={dockDiffMode}
          onAskHunk={onAskHunk}
        />
      </Suspense>
    );
  }
  if (dockTab === "summary") {
    return (
      <PullRequestDockSummaryTab
        detail={detail}
        threads={host.threads}
        onOpenThread={host.onOpenThread}
      />
    );
  }
  if (dockTab === "comments") {
    return <PullRequestDockCommentsTab detail={detail} />;
  }
  return <PullRequestDockCommitsTab detail={detail} />;
}

function PullRequestDockView({
  input,
  detail,
  isPending,
  initialError,
  pullRequestUrl,
  onRetry,
  banners,
  stackPopover,
  renameTitle,
  mergeBlocker,
  stackLabel,
  canMutate,
  canApprove,
  approving,
  actionPending,
  pendingAction,
  primaryAction,
  actionsMenu,
  dockTab,
  dockDiffMode,
  host,
  confirmDialog,
  onTabChange,
  onToggleDiffMode,
  onApprove,
  onReady,
  onMerge,
  onReopen,
  onAsk,
  askPending,
  onAskHunk,
}: {
  input: PullRequestDetailInput;
  detail: PullRequestDetail | undefined;
  isPending: boolean;
  initialError: unknown;
  pullRequestUrl: string;
  onRetry: () => void;
  banners: ReactNode;
  stackPopover: ReactNode;
  renameTitle: ((title: string) => void) | undefined;
  mergeBlocker: string | null;
  stackLabel: string | null;
  canMutate: boolean;
  canApprove: boolean;
  approving: boolean;
  actionPending: boolean;
  pendingAction: PullRequestAction | null;
  primaryAction: PullRequestPrimaryAction | null;
  actionsMenu: ReactNode;
  dockTab: DockTab;
  dockDiffMode: "stacked" | "split";
  host: GitHubItemPageHost;
  confirmDialog: ReactNode;
  onTabChange: (tab: DockTab) => void;
  onToggleDiffMode: () => void;
  onApprove: () => void;
  onReady: () => void;
  onMerge: () => void;
  onReopen: () => void;
  onAsk: (() => void) | undefined;
  askPending: boolean;
  onAskHunk?: ((target: PullRequestHunkAskTarget) => void) | undefined;
}) {
  const { t } = useTranslation();

  let body: ReactNode;
  if (isPending) {
    body = <PullRequestDockSkeleton />;
  } else if (initialError) {
    body = (
      <PullRequestsUnavailableState
        error={initialError}
        externalUrl={pullRequestUrl}
        onRetry={onRetry}
      />
    );
  } else if (!detail) {
    body = (
      <Empty>
        <EmptyHeader>
          <EmptyTitle>{t("git:pullRequestNotFound")}</EmptyTitle>
          <EmptyDescription>{t("git:theSelectedPullRequestCouldNotBeLoaded")}</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  } else {
    const readiness = buildPullRequestReadinessSummary(detail, { mergeBlocker, stackLabel });
    body = (
      <>
        <div className="max-h-[60%] shrink-0 overflow-y-auto overscroll-contain">
          {banners}
          <div className="flex flex-col gap-4 px-4 pt-4 pb-2 @md:px-5">
            <GitHubItemHeader
              density="dock"
              item={{ kind: "pullRequest", ...detail }}
              onRenameTitle={renameTitle}
              trailingUtility={stackPopover}
            />
            <DockReadinessStrip
              detail={detail}
              readiness={readiness}
              canMutate={canMutate}
              canApprove={canApprove}
              approving={approving}
              actionPending={actionPending}
              pendingAction={pendingAction}
              primaryAction={primaryAction}
              actionsMenu={actionsMenu}
              onApprove={onApprove}
              onReady={onReady}
              onMerge={onMerge}
              onReopen={onReopen}
              onAsk={onAsk}
              askPending={askPending}
            />
          </div>
        </div>
        <DockTabs
          detail={detail}
          dockTab={dockTab}
          dockDiffMode={dockDiffMode}
          onTabChange={onTabChange}
          onToggleDiffMode={onToggleDiffMode}
        >
          <DockTabContent
            input={input}
            detail={detail}
            dockTab={dockTab}
            dockDiffMode={dockDiffMode}
            host={host}
            onAskHunk={onAskHunk}
          />
        </DockTabs>
      </>
    );
  }

  return (
    <div className="pr-dock-root app-pane-surface @container flex h-full min-h-0 min-w-0 w-full flex-col overflow-y-auto text-foreground wrap-anywhere [&_[data-slot=empty]]:px-4 [&_[data-slot=empty-title]]:text-ui-xl">
      {body}
      {confirmDialog}
    </div>
  );
}

function PageApproveControl({
  detail,
  approveLeads,
  approving,
  actionPending,
  onApprove,
}: {
  detail: PullRequestDetail;
  approveLeads: boolean;
  approving: boolean;
  actionPending: boolean;
  onApprove: () => void;
}) {
  const { t } = useTranslation();

  return (
    <Menu>
      <ChatHeaderSplitGroup label={t("git:approveActions")}>
        <Button
          shape="capsule"
          variant={approveLeads ? "default" : "subtle"}
          disabled={actionPending}
          onClick={onApprove}
          className={cn(CHAT_HEADER_SPLIT_LEADING_CLASS_NAME, TOP_BAR_PILL_CLASS_NAME)}
        >
          {approving ? <LoaderIcon className="size-3.5 animate-spin" /> : <CheckIcon />}
          <span className={TOP_BAR_NARROW_LABEL_CLASS_NAME}>
            {approving ? t("git:approving") : t("git:approve")}
          </span>
        </Button>
        <MenuTrigger
          render={
            <Button
              shape="capsule"
              variant={approveLeads ? "default" : "subtle"}
              aria-label={t("git:approveActions")}
              title={t("git:approveActions")}
              className={cn(
                CHAT_HEADER_SPLIT_TRAILING_CLASS_NAME,
                PAGE_SPLIT_CHEVRON_CLASS_NAME,
                approveLeads ? "border-s-primary-foreground/20" : "border-s-border",
              )}
            />
          }
        >
          <ChevronDownIcon aria-hidden className="size-3.5" />
        </MenuTrigger>
      </ChatHeaderSplitGroup>
      <ComposerPickerMenuPopup align="end" side="bottom" className="w-56 min-w-56">
        <MenuItem disabled={actionPending} onClick={onApprove}>
          <CheckIcon className={MENU_ICON_CLASS_NAME} />
          <span>{t("git:approve")}</span>
        </MenuItem>
        <MenuItem onClick={() => void ensureNativeApi().shell.openExternal(`${detail.url}/files`)}>
          <GitHubMarkIcon className={MENU_ICON_CLASS_NAME} />
          <span>{t("git:reviewOnGitHub")}</span>
        </MenuItem>
      </ComposerPickerMenuPopup>
    </Menu>
  );
}

function PageMergeControl({
  primaryAction,
  mergeVariant,
  pendingAction,
  actionPending,
  actionsMenu,
  onReady,
  onMerge,
}: {
  primaryAction: PullRequestPrimaryAction | null;
  mergeVariant: "default" | "subtle";
  pendingAction: PullRequestAction | null;
  actionPending: boolean;
  actionsMenu: ReactNode;
  onReady: () => void;
  onMerge: () => void;
}) {
  const { t } = useTranslation();

  const renderMenuTrigger = (children: ReactNode, className: string) => (
    <MenuTrigger
      render={
        <Button
          shape="capsule"
          variant={primaryAction ? mergeVariant : "ghost"}
          aria-label={t("workspace:workspaceFilePreviewHeader_moreActions")}
          title={t("workspace:workspaceFilePreviewHeader_moreActions")}
          className={className}
        />
      }
    >
      {children}
    </MenuTrigger>
  );

  return (
    <Menu>
      {primaryAction ? (
        <ChatHeaderSplitGroup label={t("git:mergeActions")}>
          <PullRequestPrimaryButton
            action={primaryAction}
            merging={pendingAction === "merge"}
            disabled={actionPending}
            onReady={onReady}
            onMerge={onMerge}
            size="default"
            className={cn(CHAT_HEADER_SPLIT_LEADING_CLASS_NAME, TOP_BAR_PILL_CLASS_NAME)}
            labelClassName={TOP_BAR_NARROW_LABEL_CLASS_NAME}
            shape="capsule"
            variant={mergeVariant}
          />
          {renderMenuTrigger(
            <ChevronDownIcon aria-hidden className="size-3.5" />,
            cn(
              CHAT_HEADER_SPLIT_TRAILING_CLASS_NAME,
              PAGE_SPLIT_CHEVRON_CLASS_NAME,
              mergeVariant === "subtle" ? "border-s-border" : "border-s-primary-foreground/20",
            ),
          )}
        </ChatHeaderSplitGroup>
      ) : (
        renderMenuTrigger(<EllipsisIcon aria-hidden className="size-4" />, "size-8 px-0 sm:size-8")
      )}
      <ComposerPickerMenuPopup align="end" side="bottom" className="w-56 min-w-56">
        {actionsMenu}
      </ComposerPickerMenuPopup>
    </Menu>
  );
}

function PageHeaderActions({
  inputNumber,
  detail,
  pullRequestUrl,
  stackPopover,
  sendTargets,
  preparingThread,
  onSendToAgent,
  canMutate,
  canApprove,
  approveLeads,
  approving,
  actionPending,
  pendingAction,
  primaryAction,
  mergeVariant,
  actionsMenu,
  pin,
  onApprove,
  onReady,
  onMerge,
  onClose,
}: {
  inputNumber: number;
  detail: PullRequestDetail | undefined;
  pullRequestUrl: string;
  stackPopover: ReactNode;
  sendTargets: ReadonlyArray<GitHubItemSendTarget>;
  preparingThread: PreparingThreadAction;
  onSendToAgent: (projectId: GitHubItemSendTarget["projectId"]) => void;
  canMutate: boolean;
  canApprove: boolean;
  approveLeads: boolean;
  approving: boolean;
  actionPending: boolean;
  pendingAction: PullRequestAction | null;
  primaryAction: PullRequestPrimaryAction | null;
  mergeVariant: "default" | "subtle";
  actionsMenu: ReactNode;
  pin: GitHubItemPageHost["pin"];
  onApprove: () => void;
  onReady: () => void;
  onMerge: () => void;
  onClose?: (() => void) | undefined;
}) {
  const { t } = useTranslation();

  return (
    <>
      {stackPopover}
      <GitHubItemPageIconActions
        url={pullRequestUrl}
        itemLabel={`pull request #${detail?.number ?? inputNumber}`}
        pin={detail ? pin : undefined}
      />
      {detail && sendTargets.length > 0 ? (
        <GitHubItemAgentActions
          sendTargets={sendTargets}
          sending={preparingThread === "send"}
          onSendToAgent={onSendToAgent}
          labelClassName={TOP_BAR_COMPACT_LABEL_CLASS_NAME}
        />
      ) : null}
      {detail && canApprove ? (
        <PageApproveControl
          detail={detail}
          approveLeads={approveLeads}
          approving={approving}
          actionPending={actionPending}
          onApprove={onApprove}
        />
      ) : null}
      {detail && canMutate ? (
        <PageMergeControl
          primaryAction={primaryAction}
          mergeVariant={mergeVariant}
          pendingAction={pendingAction}
          actionPending={actionPending}
          actionsMenu={actionsMenu}
          onReady={onReady}
          onMerge={onMerge}
        />
      ) : null}
      {onClose ? (
        <IconButton
          variant="ghost"
          size="icon-sm"
          label={t("git:closePullRequestPanel")}
          tooltip={t("common:app_close")}
          tooltipSide="bottom"
          className="size-8 rounded-full sm:size-8"
          onClick={onClose}
        >
          <XIcon className="size-4" />
        </IconButton>
      ) : null}
    </>
  );
}

function PageDetailContent({
  input,
  detail,
  tab,
  canMutate,
  actionPending,
  renameTitle,
  host,
  composer,
  onDraftStateChange,
}: {
  input: PullRequestDetailInput;
  detail: PullRequestDetail;
  tab: DetailTab;
  canMutate: boolean;
  actionPending: boolean;
  renameTitle: ((title: string) => void) | undefined;
  host: GitHubItemPageHost;
  composer: ReactNode;
  onDraftStateChange: (next: "draft" | "ready") => void;
}) {
  if (tab === "summary") {
    const stateMenu =
      canMutate && detail.state === "open" ? (
        <PullRequestDraftStateItems
          isDraft={detail.isDraft}
          disabled={actionPending}
          onChange={onDraftStateChange}
        />
      ) : undefined;
    return (
      <GitHubItemPageBody
        header={
          <GitHubItemHeader
            item={{ kind: "pullRequest", ...detail }}
            onRenameTitle={renameTitle}
            {...(stateMenu ? { stateMenu } : {})}
          />
        }
        info={
          <PullRequestInfo
            detail={detail}
            threads={host.threads}
            onOpenThread={host.onOpenThread}
          />
        }
        composer={composer}
      >
        <PullRequestPageSummary detail={detail} />
      </GitHubItemPageBody>
    );
  }
  return (
    <GitHubItemTabBody
      glyph={
        <PullRequestStateGlyph
          state={detail.state}
          isDraft={detail.isDraft}
          mergeability={detail.mergeability}
        />
      }
      title={detail.title}
      composer={tab === "timeline" ? composer : null}
    >
      {tab === "timeline" ? (
        <PullRequestTimelineTab detail={detail} />
      ) : (
        <Suspense fallback={<PullRequestDetailSkeleton />}>
          <PullRequestCodeTab input={input} detail={detail} layout="page" />
        </Suspense>
      )}
    </GitHubItemTabBody>
  );
}

function PullRequestPageView({
  input,
  detail,
  tab,
  onTabChange,
  onBack,
  onClose,
  isPending,
  initialError,
  onRetry,
  pullRequestUrl,
  banners,
  confirmDialog,
  stackPopover,
  sendTargets,
  preparingThread,
  onSendToAgent,
  canMutate,
  canApprove,
  approving,
  actionPending,
  pendingAction,
  primaryAction,
  actionsMenu,
  renameTitle,
  host,
  onApprove,
  onReady,
  onMerge,
  onDraftStateChange,
}: {
  input: PullRequestDetailInput;
  detail: PullRequestDetail | undefined;
  tab: DetailTab;
  onTabChange: (tab: DetailTab) => void;
  onBack?: (() => void) | undefined;
  onClose?: (() => void) | undefined;
  isPending: boolean;
  initialError: unknown;
  onRetry: () => void;
  pullRequestUrl: string;
  banners: ReactNode;
  confirmDialog: ReactNode;
  stackPopover: ReactNode;
  sendTargets: ReadonlyArray<GitHubItemSendTarget>;
  preparingThread: PreparingThreadAction;
  onSendToAgent: (projectId: GitHubItemSendTarget["projectId"]) => void;
  canMutate: boolean;
  canApprove: boolean;
  approving: boolean;
  actionPending: boolean;
  pendingAction: PullRequestAction | null;
  primaryAction: PullRequestPrimaryAction | null;
  actionsMenu: ReactNode;
  renameTitle: ((title: string) => void) | undefined;
  host: GitHubItemPageHost;
  onApprove: () => void;
  onReady: () => void;
  onMerge: () => void;
  onDraftStateChange: (next: "draft" | "ready") => void;
}) {
  const { t } = useTranslation();
  const primaryBlocked = isPullRequestPrimaryActionBlocked(primaryAction);
  const approveLeads = canApprove && detail?.reviewDecision !== "APPROVED";
  const mergeVariant = primaryBlocked || approveLeads ? "subtle" : "default";
  const pageTabs: ReadonlyArray<GitHubItemTabOption<DetailTab>> = [
    { value: "summary", label: t("chat:timeline_summaryLabel") },
    {
      value: "code",
      label: t("git:panel_changes"),
      trailing: detail ? (
        <PullRequestDiffStat
          additions={detail.additions}
          deletions={detail.deletions}
          tone="diff"
          className="text-ui-sm"
        />
      ) : null,
    },
    { value: "timeline", label: t("git:timeline") },
  ];
  const composer =
    detail && detail.projectId ? (
      <GitHubItemAskComposer
        noun="pull request"
        defaultProjectId={detail.projectId}
        sendTargets={sendTargets}
        buildTarget={(projectId) => ({
          projectId,
          source: githubItemCardSourceFromPullRequest(detail),
        })}
        host={host}
        onSendToAgent={onSendToAgent}
      />
    ) : null;

  return (
    <GitHubItemDetailPage
      onBack={onBack}
      tabs={
        <GitHubItemTabs
          label={t("git:pullRequestDetailTabs")}
          tabs={pageTabs}
          value={tab}
          onChange={onTabChange}
          appearance="segmented"
        />
      }
      actions={
        <PageHeaderActions
          inputNumber={input.number}
          detail={detail}
          pullRequestUrl={pullRequestUrl}
          stackPopover={stackPopover}
          sendTargets={sendTargets}
          preparingThread={preparingThread}
          onSendToAgent={onSendToAgent}
          canMutate={canMutate}
          canApprove={canApprove}
          approveLeads={approveLeads}
          approving={approving}
          actionPending={actionPending}
          pendingAction={pendingAction}
          primaryAction={primaryAction}
          mergeVariant={mergeVariant}
          actionsMenu={actionsMenu}
          pin={host.pin}
          onApprove={onApprove}
          onReady={onReady}
          onMerge={onMerge}
          onClose={onClose}
        />
      }
      query={{
        isPending,
        initialError,
        onRetry,
        loaded: detail !== undefined,
      }}
      notFound={{
        title: t("git:pullRequestNotFound"),
        description: t("git:theSelectedPullRequestCouldNotBeLoaded"),
      }}
      externalUrl={pullRequestUrl}
      banners={banners}
      overlay={confirmDialog}
    >
      {detail ? (
        <PageDetailContent
          input={input}
          detail={detail}
          tab={tab}
          canMutate={canMutate}
          actionPending={actionPending}
          renameTitle={renameTitle}
          host={host}
          composer={composer}
          onDraftStateChange={onDraftStateChange}
        />
      ) : null}
    </GitHubItemDetailPage>
  );
}

function usePullRequestPanelState(panelKey: string, initialTab: DetailTab) {
  const initialDockTab = resolveInitialDockTab(initialTab);
  const [panelState, setPanelState] = useState<{
    key: string;
    tab: DetailTab;
    dockTab: DockTab;
    dockDiffMode: "stacked" | "split";
    mergeMethod: PullRequestMergeMethod;
    confirmAction: "merge" | "close" | null;
  } | null>(null);
  const current = panelState !== null && panelState.key === panelKey ? panelState : null;
  const patch = (next: {
    tab?: DetailTab;
    dockTab?: DockTab;
    dockDiffMode?: "stacked" | "split";
    mergeMethod?: PullRequestMergeMethod;
    confirmAction?: "merge" | "close" | null;
  }) =>
    setPanelState((state) =>
      state !== null && state.key === panelKey
        ? { ...state, ...next }
        : {
            key: panelKey,
            tab: initialTab,
            dockTab: initialDockTab,
            dockDiffMode: "stacked",
            mergeMethod: "merge",
            confirmAction: null,
            ...next,
          },
    );
  return {
    tab: current?.tab ?? initialTab,
    dockTab: current?.dockTab ?? initialDockTab,
    dockDiffMode: current?.dockDiffMode ?? "stacked",
    mergeMethod: current?.mergeMethod ?? "merge",
    confirmAction: current?.confirmAction ?? null,
    setTab: (tab: DetailTab) => patch({ tab }),
    setDockTab: (dockTab: DockTab) => patch({ dockTab }),
    setDockDiffMode: (dockDiffMode: "stacked" | "split") => patch({ dockDiffMode }),
    setMergeMethod: (mergeMethod: PullRequestMergeMethod) => patch({ mergeMethod }),
    setConfirmAction: (confirmAction: "merge" | "close" | null) => patch({ confirmAction }),
  };
}

function resolveSendTargets(
  sendTargetsProp: ReadonlyArray<GitHubItemSendTarget> | undefined,
  detail: PullRequestDetail | undefined,
): ReadonlyArray<GitHubItemSendTarget> {
  if (sendTargetsProp && sendTargetsProp.length > 0) return sendTargetsProp;
  if (detail?.projectId && detail.projectTitle) {
    return [{ projectId: detail.projectId, projectTitle: detail.projectTitle }];
  }
  return [];
}

function PullRequestWarningBanners({
  stackMetadataIncomplete,
  hasBackgroundError,
}: {
  stackMetadataIncomplete: boolean;
  hasBackgroundError: boolean;
}) {
  const { t } = useTranslation();

  return (
    <>
      {stackMetadataIncomplete ? (
        <PullRequestWarningNote shape="banner" className="shrink-0" role="status">
          {t("git:stackDetailsCouldNotBeLoadedRefreshBeforeMerging")}
        </PullRequestWarningNote>
      ) : null}
      {hasBackgroundError ? (
        <PullRequestWarningNote shape="banner" className="shrink-0" role="status">
          {t("git:couldNotRefreshPullRequestDetailsShowingSavedData")}
        </PullRequestWarningNote>
      ) : null}
    </>
  );
}

function usePullRequestMutations(
  input: PullRequestDetailInput,
  detail: PullRequestDetail | undefined,
  effectiveProjectId: PullRequestDetail["projectId"],
  hostThreadId?: ThreadId | undefined,
) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const actionInFlightRef = useRef(false);
  const actionMutation = useMutation(pullRequestActionMutationOptions(queryClient));
  const editTitleMutation = useMutation(pullRequestEditTitleMutationOptions(queryClient));

  const runAction = (action: PullRequestAction, method?: PullRequestMergeMethod) => {
    if (actionInFlightRef.current || !effectiveProjectId) return;
    actionInFlightRef.current = true;
    void actionMutation
      .mutateAsync({
        projectId: effectiveProjectId,
        repository: input.repository,
        number: input.number,
        action,
        ...(method ? { mergeMethod: method } : {}),
        ...(action === "reopen" && hostThreadId ? { threadId: hostThreadId } : {}),
      })
      .then((result) => {
        const title = resolveActionSuccessTitle(
          action,
          result.mergeOutcome,
          Boolean(detail?.stack),
          t,
        );
        toastManager.add({ type: "success", title });
      })
      .catch((error: unknown) => {
        toastManager.add({
          type: "error",
          title: t("git:pullRequestActionFailed"),
          description: error instanceof Error ? error.message : t("git:gitHubCLIActionFailed"),
        });
      })
      .finally(() => {
        actionInFlightRef.current = false;
      });
  };

  const renameTitle = effectiveProjectId
    ? (title: string) => {
        editTitleMutation.mutate(
          {
            projectId: effectiveProjectId,
            repository: input.repository,
            number: input.number,
            title,
          },
          {
            onSuccess: () => {
              toastManager.add({ type: "success", title: t("git:pullRequestTitleUpdated") });
            },
            onError: (error) => {
              toastManager.add({
                type: "error",
                title: t("git:couldNotRenameThePullRequest"),
                description:
                  error instanceof Error ? error.message : t("git:gitHubCLIActionFailed"),
              });
            },
          },
        );
      }
    : undefined;

  return {
    runAction,
    renameTitle,
    actionPending: actionMutation.isPending,
    pendingAction: actionMutation.isPending ? (actionMutation.variables?.action ?? null) : null,
  };
}

function usePullRequestAgentDispatch(detail: PullRequestDetail | undefined) {
  const { t } = useTranslation();
  const { start: startItemThread, pendingAction: preparingThread } = useStartGitHubItemThread({
    workspaceRoot: detail?.workspaceRoot ?? null,
  });

  const sendToAgent = (projectId: GitHubItemSendTarget["projectId"]) => {
    if (!detail) return;
    const source = githubItemCardSourceFromPullRequest(detail);
    startItemThread({
      action: "send",
      projectId,
      pullRequestUrl: detail.url,
      card: (environment) => createGitHubItemContextDraft(source, environment),
      errorTitle: t("git:couldNotSendThePullRequestToAnAgent"),
    });
  };

  const fixFindings = () => {
    if (!detail || !detail.projectId) return;
    const card = createPullRequestContextDraft({
      scope: "everything",
      pr: detail,
      title: t("git:fixFindings"),
      subtitle: `#${detail.number} ${detail.title}`,
      text: buildFixFindingsPrompt({
        prNumber: detail.number,
        prTitle: detail.title,
        prUrl: detail.url,
        headBranch: detail.headBranch,
        baseBranch: detail.baseBranch,
        comments: detail.comments,
        checks: detail.checks,
        commentsTruncated: detail.commentsTruncated,
        commentsIncomplete: detail.commentsIncomplete,
      }),
    });
    startItemThread({
      action: "findings",
      projectId: detail.projectId,
      pullRequestUrl: detail.url,
      card: () => card,
      errorTitle: t("git:couldNotPrepareFindings"),
    });
  };

  const resolveConflicts = () => {
    if (!detail || !detail.projectId) return;
    const card = createPullRequestContextDraft({
      scope: "conflicts",
      pr: detail,
      title: t("git:mergeConflicts"),
      subtitle: `Conflicts with ${detail.baseBranch}`,
      text: buildResolveConflictsPrompt({
        prNumber: detail.number,
        prUrl: detail.url,
        baseBranch: detail.baseBranch,
        headBranch: detail.headBranch,
      }),
    });
    startItemThread({
      action: "conflicts",
      projectId: detail.projectId,
      pullRequestUrl: detail.url,
      card: () => card,
      errorTitle: t("git:couldNotPrepareConflictResolution"),
    });
  };

  return { preparingThread, sendToAgent, fixFindings, resolveConflicts };
}

function resolvePullRequestMergeContext(
  detail: PullRequestDetail | undefined,
  mergeMethod: PullRequestMergeMethod,
  canMutate: boolean,
) {
  const allowedMethods = detail
    ? (["merge", "squash", "rebase"] as const).filter((method) => detail.mergeCapabilities[method])
    : [];
  const selectedMergeMethod = allowedMethods.includes(mergeMethod)
    ? mergeMethod
    : (allowedMethods[0] ?? "merge");
  const stackAssessment = detail?.stack ? assessPullRequestStack(detail.stack) : null;
  const mergeBlocker = detail ? pullRequestMergeBlocker(detail, stackAssessment) : null;
  const primaryAction =
    detail && canMutate
      ? resolvePullRequestPrimaryAction(detail, {
          mergeBlocker,
          allowedMethodCount: allowedMethods.length,
          stackCount: stackAssessment?.mergeTargetCount ?? null,
        })
      : null;
  return {
    allowedMethods,
    selectedMergeMethod,
    stackAssessment,
    mergeBlocker,
    primaryAction,
  };
}

function resolveConfirmAction(
  confirmAction: "merge" | "close" | null,
  method: PullRequestMergeMethod,
): { kind: "merge"; method: PullRequestMergeMethod } | { kind: "close" } | null {
  if (confirmAction === "merge") return { kind: "merge", method };
  if (confirmAction === "close") return { kind: "close" };
  return null;
}

function buildAskTargetHandler(
  onAsk: ((target: GitHubItemAgentTarget) => void) | undefined,
  effectiveProjectId: PullRequestDetail["projectId"],
  detail: PullRequestDetail | undefined,
): (() => void) | undefined {
  if (!onAsk || !effectiveProjectId || !detail) return undefined;
  return () =>
    onAsk({
      projectId: effectiveProjectId,
      source: githubItemCardSourceFromPullRequest(detail),
    });
}

function resolvePanelDerivedMeta(
  input: PullRequestDetailInput,
  detail: PullRequestDetail | undefined,
  pendingAction: PullRequestAction | null,
) {
  const effectiveProjectId = detail?.projectId ?? input.projectId ?? null;
  const canMutate = effectiveProjectId !== null;
  return {
    effectiveProjectId,
    canMutate,
    pullRequestUrl: detail?.url ?? `https://github.com/${input.repository}/pull/${input.number}`,
    canApprove: canMutate && detail?.state === "open" && !detail.isDraft,
    approving: pendingAction === "approve",
    baseBranch: detail?.baseBranch ?? null,
    stack: detail?.stack ?? null,
    stackMetadataIncomplete: detail?.stackMetadataIncomplete === true,
  };
}

export function PullRequestDetailPanel({
  input,
  initialTab: initialTabProp,
  layout: layoutProp,
  hostThreadId,
  onClose,
  onBack,
  onSelectPullRequest,
  pollingEnabled: pollingEnabledProp,
  sendTargets: sendTargetsProp,
  onAsk,
  askPending,
  onAskHunk,
  pageHost,
}: {
  input: PullRequestDetailInput;
  initialTab?: DetailTab;
  layout?: "dock" | "page";
  hostThreadId?: ThreadId | undefined;
  onClose?: () => void;
  onBack?: () => void;
  onSelectPullRequest?: (number: number) => void;
  pollingEnabled?: boolean;
  sendTargets?: ReadonlyArray<GitHubItemSendTarget>;
  onAsk?: ((target: GitHubItemAgentTarget) => void) | undefined;
  askPending?: boolean;
  onAskHunk?: ((target: PullRequestHunkAskTarget) => void) | undefined;
  pageHost?: GitHubItemPageHost;
}) {
  const layout = layoutProp ?? "dock";
  const initialTab = initialTabProp ?? (layout === "dock" ? "code" : "summary");
  const pollingEnabled = pollingEnabledProp ?? true;
  const panelKey = `${input.projectId ?? ""}\u0000${input.repository}\u0000${input.number}\u0000${initialTab}`;
  const state = usePullRequestPanelState(panelKey, initialTab);
  const detailQuery = useQuery(pullRequestDetailQueryOptions(input, { pollingEnabled }));
  const detail = detailQuery.data;
  const detailErrorState = pullRequestQueryErrorState(detailQuery);
  const sendTargets = resolveSendTargets(sendTargetsProp, detail);
  const mutations = usePullRequestMutations(
    input,
    detail,
    detail?.projectId ?? input.projectId ?? null,
    hostThreadId,
  );
  const meta = resolvePanelDerivedMeta(input, detail, mutations.pendingAction);
  const agentDispatch = usePullRequestAgentDispatch(detail);
  const mergeContext = resolvePullRequestMergeContext(detail, state.mergeMethod, meta.canMutate);
  const ask = buildAskTargetHandler(onAsk, meta.effectiveProjectId, detail);
  const changeDraftState = (next: "draft" | "ready") => void mutations.runAction(next);
  const stackLabel = mergeContext.stackAssessment?.label ?? null;
  const stackMergeTargetCount = mergeContext.stackAssessment?.mergeTargetCount ?? 0;

  const actionsMenu = detail ? (
    <PullRequestActionMenuItems
      detail={detail}
      host={layout}
      actionPending={mutations.actionPending}
      mergeMethods={mergeContext.allowedMethods}
      selectedMergeMethod={mergeContext.selectedMergeMethod}
      mergeBlocker={mergeContext.mergeBlocker}
      preparingThread={agentDispatch.preparingThread}
      sendTargets={sendTargets}
      askPending={Boolean(askPending)}
      onStateChange={changeDraftState}
      onMergeMethodChange={state.setMergeMethod}
      onSendToAgent={agentDispatch.sendToAgent}
      onAsk={ask}
      onFixFindings={agentDispatch.fixFindings}
      onResolveConflicts={agentDispatch.resolveConflicts}
      onClose={() => state.setConfirmAction("close")}
      onReopen={() => void mutations.runAction("reopen")}
    />
  ) : null;
  const stackPopover = meta.stack ? (
    <PullRequestStackPopover
      stack={meta.stack}
      currentNumber={input.number}
      onSelectPullRequest={onSelectPullRequest}
    />
  ) : null;
  const banners = detail ? (
    <PullRequestWarningBanners
      stackMetadataIncomplete={meta.stackMetadataIncomplete}
      hasBackgroundError={Boolean(detailErrorState.backgroundError)}
    />
  ) : null;
  const confirmDisabled =
    state.confirmAction === "merge"
      ? !detail ||
        detail.state !== "open" ||
        detail.isDraft ||
        mergeContext.mergeBlocker !== null ||
        !mergeContext.allowedMethods.includes(mergeContext.selectedMergeMethod)
      : state.confirmAction === "close"
        ? !detail || detail.state !== "open"
        : false;
  const confirmDialog = (
    <PullRequestConfirmActionDialog
      action={resolveConfirmAction(state.confirmAction, mergeContext.selectedMergeMethod)}
      number={input.number}
      baseBranch={meta.baseBranch}
      stack={meta.stack}
      stackMergeTargetCount={stackMergeTargetCount}
      pending={mutations.actionPending}
      confirmDisabled={confirmDisabled}
      onDismiss={() => state.setConfirmAction(null)}
      onConfirm={(action) => {
        if (confirmDisabled) return;
        if (action.kind === "merge") void mutations.runAction("merge", action.method);
        else void mutations.runAction("close");
      }}
    />
  );

  const host = pageHost ?? DETACHED_GITHUB_ITEM_PAGE_HOST;
  const retry = () => void detailQuery.refetch();

  if (layout === "dock") {
    return (
      <PullRequestDockView
        input={input}
        detail={detail}
        isPending={detailQuery.isPending}
        initialError={detailErrorState.initialError}
        pullRequestUrl={meta.pullRequestUrl}
        onRetry={retry}
        banners={banners}
        stackPopover={stackPopover}
        renameTitle={mutations.renameTitle}
        mergeBlocker={mergeContext.mergeBlocker}
        stackLabel={stackLabel}
        canMutate={meta.canMutate}
        canApprove={meta.canApprove}
        approving={meta.approving}
        actionPending={mutations.actionPending}
        pendingAction={mutations.pendingAction}
        primaryAction={mergeContext.primaryAction}
        actionsMenu={actionsMenu}
        dockTab={state.dockTab}
        dockDiffMode={state.dockDiffMode}
        host={host}
        confirmDialog={confirmDialog}
        onTabChange={state.setDockTab}
        onToggleDiffMode={() =>
          state.setDockDiffMode(state.dockDiffMode === "split" ? "stacked" : "split")
        }
        onApprove={() => mutations.runAction("approve")}
        onReady={() => void mutations.runAction("ready")}
        onMerge={() => state.setConfirmAction("merge")}
        onReopen={() => void mutations.runAction("reopen")}
        onAsk={ask}
        askPending={Boolean(askPending)}
        onAskHunk={onAskHunk}
      />
    );
  }

  return (
    <PullRequestPageView
      input={input}
      detail={detail}
      tab={state.tab}
      onTabChange={state.setTab}
      onBack={onBack}
      onClose={onClose}
      isPending={detailQuery.isPending}
      initialError={detailErrorState.initialError}
      onRetry={retry}
      pullRequestUrl={meta.pullRequestUrl}
      banners={banners}
      confirmDialog={confirmDialog}
      stackPopover={stackPopover}
      sendTargets={sendTargets}
      preparingThread={agentDispatch.preparingThread}
      onSendToAgent={agentDispatch.sendToAgent}
      canMutate={meta.canMutate}
      canApprove={meta.canApprove}
      approving={meta.approving}
      actionPending={mutations.actionPending}
      pendingAction={mutations.pendingAction}
      primaryAction={mergeContext.primaryAction}
      actionsMenu={actionsMenu}
      renameTitle={mutations.renameTitle}
      host={host}
      onApprove={() => mutations.runAction("approve")}
      onReady={() => void mutations.runAction("ready")}
      onMerge={() => state.setConfirmAction("merge")}
      onDraftStateChange={changeDraftState}
    />
  );
}

export default PullRequestDetailPanel;
