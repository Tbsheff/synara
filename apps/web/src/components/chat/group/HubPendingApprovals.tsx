import type {
  ApprovalRequestId,
  ProjectId,
  ProviderApprovalDecision,
  ThreadId,
} from "@synara/contracts";
import { pendingRequestInstanceKey } from "@synara/shared/threadSummary";
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { useComposerDraftStore } from "../../../composerDraftStore";
import {
  canSessionAnswerPendingRequests,
  derivePendingApprovals,
  type PendingApproval,
} from "../../../session-logic";
import { useStore } from "../../../store";
import { createThreadSelector } from "../../../storeSelectors";
import { retainThreadDetailSubscription } from "../../../threadDetailSubscriptionRetention";
import type { Thread } from "../../../types";
import { Button } from "../../ui/button";
import { LiveStatusSpinner } from "../../ui/spinner";
import { toastManager } from "../../ui/toast";
import {
  ApprovalDetail,
  approvalActionsFor,
  approvalPromptKey,
  parseApprovalDetail,
  type ApprovalAction,
} from "../ComposerPendingApprovalPanel";
import { respondToThreadApproval } from "../respondToThreadApproval";
import { cn } from "~/lib/utils";
import { useTranslation } from "~/i18n";
import { HubThreadDecisions } from "./HubDecisionCard";

export interface HubPendingApprovalsProps {
  threadIds: readonly ThreadId[];
  hubProjectId?: ProjectId;
  coordinatorThreadId?: ThreadId;
  visibleThreads?: ReadonlySet<ThreadId | null> | undefined;
  openWorkerThreadId?: ThreadId | null;
  onOpenThread: (threadId: ThreadId) => void;
}

function useHubPendingThreadIds(
  {
    threadIds,
    hubProjectId,
    coordinatorThreadId,
    visibleThreads,
    openWorkerThreadId,
  }: Omit<HubPendingApprovalsProps, "onOpenThread">,
  pending: "hasPendingApprovals" | "hasPendingUserInput",
): ThreadId[] {
  return useStore(
    useShallow((state) =>
      [
        ...new Set([
          ...threadIds,
          ...Object.values(state.sidebarThreadSummaryById)
            .filter((thread) => hubProjectId !== undefined && thread.projectId === hubProjectId)
            .map((thread) => thread.id),
          ...Object.values(state.threadShellById ?? {})
            .filter((thread) => hubProjectId !== undefined && thread.projectId === hubProjectId)
            .map((thread) => thread.id),
        ]),
      ].filter(
        (id) =>
          id !== coordinatorThreadId &&
          id !== openWorkerThreadId &&
          !visibleThreads?.has(id) &&
          (state.sidebarThreadSummaryById[id]?.[pending] ?? state.threadShellById?.[id]?.[pending]),
      ),
    ),
  );
}

export function useHubPendingApprovalThreadIds(
  props: Omit<HubPendingApprovalsProps, "onOpenThread">,
): ThreadId[] {
  return useHubPendingThreadIds(props, "hasPendingApprovals");
}

export function useThreadPendingApprovals(threadId: ThreadId | null): {
  readonly thread: Thread | null;
  readonly approvals: PendingApproval[] | null;
} {
  useEffect(() => (threadId ? retainThreadDetailSubscription(threadId) : undefined), [threadId]);
  const selectThread = useMemo(() => createThreadSelector(threadId), [threadId]);
  const thread = useStore(selectThread) ?? null;
  const approvals = useMemo(
    () =>
      thread && canSessionAnswerPendingRequests(thread.session)
        ? derivePendingApprovals(thread.activities, thread.pendingInteractions, {
            authoritativeHasPending: thread.hasPendingApprovals,
            latestTurnId: thread.latestTurn?.turnId,
          })
        : null,
    [thread],
  );
  return { thread, approvals };
}

/** React Compiler cannot lower try/finally, so this lives outside the component. */
async function respondReportingFailure(
  respond: () => Promise<unknown>,
  report: (error: unknown) => void,
  settle: () => void,
): Promise<void> {
  try {
    await respond();
  } catch (error) {
    report(error);
    throw error;
  } finally {
    settle();
  }
}

export function useThreadApprovalResponder(thread: Thread | null) {
  const { t } = useTranslation();
  const [responding, setResponding] = useState(false);
  const respond = async (
    requestId: ApprovalRequestId,
    decision: ProviderApprovalDecision,
    lifecycleGeneration?: string,
    requestKind?: PendingApproval["requestKind"],
  ): Promise<void> => {
    if (!thread) return;
    setResponding(true);
    await respondReportingFailure(
      () =>
        respondToThreadApproval({
          threadId: thread.id,
          requestId,
          decision,
          lifecycleGeneration,
          requestKind,
          runtimeMode:
            useComposerDraftStore.getState().draftsByThreadId[thread.id]?.runtimeMode ??
            thread.runtimeMode,
        }),
      (error) =>
        toastManager.add({
          type: "error",
          title: t("workspace:couldnTSendYourAnswer"),
          description:
            error instanceof Error ? error.message : t("workspace:tryAgainFromTheThread"),
        }),
      () => setResponding(false),
    );
  };
  return { responding, respond };
}

export function HubPendingApprovals(props: HubPendingApprovalsProps) {
  const { t } = useTranslation();
  const pendingThreadIds = useHubPendingApprovalThreadIds(props);
  const decisionThreadIds = useHubPendingThreadIds(props, "hasPendingUserInput");
  if (pendingThreadIds.length + decisionThreadIds.length === 0) return null;
  return (
    <div className="mb-3 max-h-[54vh] divide-y divide-[var(--app-surface-divider)] overflow-y-auto overscroll-contain border-t border-[var(--app-surface-divider)] pt-1">
      {pendingThreadIds.length > 0 ? (
        <section
          aria-label={t("workspace:threadApprovals")}
          className="divide-y divide-[var(--app-surface-divider)]"
        >
          {pendingThreadIds.map((id) => (
            <HubThreadApprovals key={id} threadId={id} onOpenThread={props.onOpenThread} />
          ))}
        </section>
      ) : null}
      {decisionThreadIds.length > 0 ? (
        <section
          aria-label={t("workspace:hubDecisions")}
          className="divide-y divide-[var(--app-surface-divider)]"
        >
          {decisionThreadIds.map((id) => (
            <HubThreadDecisions key={id} threadId={id} onOpenThread={props.onOpenThread} />
          ))}
        </section>
      ) : null}
    </div>
  );
}

function HubThreadAttribution({
  title,
  onOpen,
}: {
  readonly title: string;
  readonly onOpen: () => void;
}) {
  return (
    <button
      type="button"
      title={title}
      onClick={onOpen}
      className="inline-flex max-w-full cursor-pointer items-center truncate rounded-xs text-left text-ui-xs font-normal text-muted-foreground underline-offset-2 transition-colors duration-150 hover:text-foreground hover:underline focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
    >
      {title}
    </button>
  );
}

function HubThreadApprovals({
  threadId,
  onOpenThread,
}: {
  threadId: ThreadId;
  onOpenThread: (id: ThreadId) => void;
}) {
  const { t } = useTranslation();
  const { thread, approvals } = useThreadPendingApprovals(threadId);
  if (!thread || !approvals) return null;
  if (approvals.length === 0) {
    return (
      <div role="status" className="space-y-1 px-1 py-3">
        <HubThreadAttribution title={thread.title} onOpen={() => onOpenThread(threadId)} />
        <p className="flex items-center gap-2 text-ui-sm text-muted-foreground">
          <LiveStatusSpinner className="size-3.5 shrink-0" />
          <span>{t("workspace:loadingApproval")}</span>
        </p>
      </div>
    );
  }
  return (
    <div className="divide-y divide-[var(--app-surface-divider)]">
      {approvals.map((approval) => (
        <HubApprovalRow
          key={pendingRequestInstanceKey(approval.requestId, approval.lifecycleGeneration)}
          thread={thread}
          approval={approval}
          onOpenThread={() => onOpenThread(threadId)}
        />
      ))}
    </div>
  );
}

function HubApprovalRow({
  thread,
  approval,
  onOpenThread,
}: {
  readonly thread: Thread;
  readonly approval: PendingApproval;
  readonly onOpenThread: () => void;
}) {
  const { t } = useTranslation();
  const { responding, respond } = useThreadApprovalResponder(thread);
  const parsed = parseApprovalDetail(approval.detail);
  const requestId = approval.requestId;
  const requestKey = pendingRequestInstanceKey(requestId, approval.lifecycleGeneration);
  const submissionKey = JSON.stringify([requestKey, approval.responseAttemptKey ?? null]);
  const submittedRequestKeyRef = useRef<string | null>(null);
  const actions = approvalActionsFor(approval);
  const toolLabel = approval.approvalScope ? null : (approval.toolName ?? parsed.tool);

  const respondOnce = (choice: ApprovalAction) => {
    if (responding || submittedRequestKeyRef.current === submissionKey) return;
    submittedRequestKeyRef.current = submissionKey;
    void respond(
      requestId,
      choice.decision,
      approval.lifecycleGeneration,
      approval.requestKind,
    ).catch(() => {
      if (submittedRequestKeyRef.current === submissionKey) {
        submittedRequestKeyRef.current = null;
      }
    });
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (responding || event.metaKey || event.ctrlKey || event.altKey) return;
    const target = event.target;
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return;
    if (
      target instanceof HTMLElement &&
      target.closest('[contenteditable]:not([contenteditable="false"])')
    ) {
      return;
    }
    const digit = Number.parseInt(event.key, 10);
    if (Number.isNaN(digit) || digit < 1 || digit > actions.length) return;
    const choice = actions[digit - 1];
    if (!choice) return;
    event.preventDefault();
    respondOnce(choice);
  };

  return (
    <div onKeyDown={handleKeyDown} className="px-1 py-3">
      <div className="flex flex-col gap-0.5">
        <HubThreadAttribution title={thread.title} onOpen={onOpenThread} />
        <p className="text-ui-lg font-medium leading-snug text-foreground">
          {t(approvalPromptKey(approval))}
          {toolLabel ? (
            <span className="ms-2 text-ui-xs font-normal text-muted-foreground">{toolLabel}</span>
          ) : null}
        </p>
      </div>
      <div className="mt-1.5">
        {!approval.permissionProfile &&
        !approval.toolParamsDisplay?.length &&
        !parsed.fileName &&
        (parsed.command ?? parsed.fallback) ? (
          <pre
            className="max-h-32 overflow-y-auto whitespace-pre-wrap break-words border-s-2 border-[var(--app-surface-divider)] ps-2.5 py-0.5 font-mono text-ui-sm leading-snug text-foreground/90 [overflow-wrap:anywhere]"
            title={parsed.command ?? parsed.fallback ?? undefined}
          >
            <code className="block">{parsed.command ?? parsed.fallback}</code>
          </pre>
        ) : (
          <ApprovalDetail
            parsed={parsed}
            {...(approval.permissionProfile
              ? { permissionProfile: approval.permissionProfile }
              : {})}
            {...(approval.toolName ? { toolName: approval.toolName } : {})}
            {...(approval.toolParamsDisplay
              ? { toolParamsDisplay: approval.toolParamsDisplay }
              : {})}
          />
        )}
      </div>
      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
        {actions.map((choice) => {
          const isPrimary = choice.tone === "primary";
          const isDestructive = choice.tone === "destructive";
          return (
            <Button
              key={choice.decision}
              type="button"
              size="xs"
              variant="ghost"
              disabled={responding}
              title={t(choice.descriptionKey)}
              className={cn(
                "rounded-md transition-[background-color,color,opacity,transform] duration-150 ease-out motion-reduce:transition-none motion-safe:active:scale-[0.96]",
                isPrimary &&
                  "bg-foreground px-2.5 font-medium text-background hover:bg-foreground/90 hover:text-background",
                isDestructive &&
                  "text-status-failure hover:bg-status-failure/8 hover:text-status-failure",
                !isPrimary && !isDestructive && "text-muted-foreground hover:text-foreground",
              )}
              onClick={() => respondOnce(choice)}
            >
              {t(choice.labelKey)}
            </Button>
          );
        })}
      </div>
    </div>
  );
}
