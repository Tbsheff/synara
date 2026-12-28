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
import {
  HubCard,
  HubCardButton,
  HubCardFooter,
  HubCardHeader,
} from "../../hub/HubConversationCard";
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
    <div className="hub-question-list">
      {pendingThreadIds.length > 0 ? (
        <section aria-label={t("workspace:threadApprovals")}>
          {pendingThreadIds.map((id) => (
            <HubThreadApprovals key={id} threadId={id} onOpenThread={props.onOpenThread} />
          ))}
        </section>
      ) : null}
      {decisionThreadIds.length > 0 ? (
        <section aria-label={t("workspace:hubDecisions")}>
          {decisionThreadIds.map((id) => (
            <HubThreadDecisions key={id} threadId={id} onOpenThread={props.onOpenThread} />
          ))}
        </section>
      ) : null}
    </div>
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
      <HubCard role="status">
        <HubCardHeader
          sourceTitle={thread.title}
          onOpenSource={() => onOpenThread(threadId)}
          title={
            <span className="flex items-center gap-2 font-normal text-hub-ink-2">
              <LiveStatusSpinner className="size-3.5 shrink-0" />
              {t("workspace:loadingApproval")}
            </span>
          }
        />
      </HubCard>
    );
  }
  return approvals.map((approval) => (
    <HubApprovalRow
      key={pendingRequestInstanceKey(approval.requestId, approval.lifecycleGeneration)}
      thread={thread}
      approval={approval}
      onOpenThread={() => onOpenThread(threadId)}
    />
  ));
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
    <HubCard onKeyDown={handleKeyDown} aria-busy={responding || undefined}>
      <HubCardHeader
        sourceTitle={thread.title}
        onOpenSource={onOpenThread}
        title={
          <>
            {t(approvalPromptKey(approval))}
            {toolLabel ? <span className="hub-question-card__tool">{toolLabel}</span> : null}
          </>
        }
      />
      <div className="hub-question-card__detail">
        {!approval.permissionProfile &&
        !approval.toolParamsDisplay?.length &&
        !parsed.fileName &&
        (parsed.command ?? parsed.fallback) ? (
          <pre title={parsed.command ?? parsed.fallback ?? undefined}>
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
      <HubCardFooter onOpenSource={onOpenThread}>
        {actions.map((choice) => (
          <HubCardButton
            key={choice.decision}
            data-primary={choice.tone === "primary" || undefined}
            data-destructive={choice.tone === "destructive" || undefined}
            disabled={responding}
            title={t(choice.descriptionKey)}
            onClick={() => respondOnce(choice)}
          >
            {t(choice.labelKey)}
          </HubCardButton>
        ))}
      </HubCardFooter>
    </HubCard>
  );
}
