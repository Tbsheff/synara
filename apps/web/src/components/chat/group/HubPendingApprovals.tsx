import type {
  ApprovalRequestId,
  ProjectId,
  ProviderApprovalDecision,
  ThreadId,
} from "@synara/contracts";
import { pendingRequestInstanceKey } from "@synara/shared/threadSummary";
import { useEffect, useMemo, useState } from "react";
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
import { LiveStatusSpinner } from "../../ui/spinner";
import { toastManager } from "../../ui/toast";
import { ComposerPendingApprovalPanel } from "../ComposerPendingApprovalPanel";
import { COMPOSER_INPUT_SURFACE_CLASS_NAME } from "../composerPickerStyles";
import { ThreadAttributionHeader } from "../ThreadAttributionHeader";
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
    <div className="-mx-1 mb-2 max-h-[45vh] space-y-3 overflow-y-auto overscroll-contain px-1 py-0.5">
      {pendingThreadIds.length > 0 ? (
        <section aria-label={t("workspace:threadApprovals")} className="space-y-3">
          {pendingThreadIds.map((id) => (
            <HubThreadApprovals key={id} threadId={id} onOpenThread={props.onOpenThread} />
          ))}
        </section>
      ) : null}
      {decisionThreadIds.length > 0 ? (
        <section aria-label={t("workspace:hubDecisions")} className="space-y-3">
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
  return (
    <div className="space-y-1">
      {approvals.length === 0 ? (
        <div
          role="status"
          className={cn(
            COMPOSER_INPUT_SURFACE_CLASS_NAME,
            "space-y-1.5 overflow-hidden px-3.5 py-3",
          )}
        >
          <ThreadAttributionHeader title={thread.title} onOpen={() => onOpenThread(threadId)} />
          <p className="flex items-center gap-2 text-ui-sm text-muted-foreground">
            <LiveStatusSpinner className="size-3.5 shrink-0" />
            <span>{t("workspace:loadingApproval")}</span>
          </p>
        </div>
      ) : (
        <>
          <ThreadAttributionHeader
            className="px-1"
            title={thread.title}
            onOpen={() => onOpenThread(threadId)}
          />
          {approvals.map((approval) => (
            <HubApprovalCard
              key={pendingRequestInstanceKey(approval.requestId, approval.lifecycleGeneration)}
              thread={thread}
              approval={approval}
            />
          ))}
        </>
      )}
    </div>
  );
}

function HubApprovalCard({ thread, approval }: { thread: Thread; approval: PendingApproval }) {
  const { responding, respond } = useThreadApprovalResponder(thread);
  return (
    <ComposerPendingApprovalPanel
      approval={approval}
      pendingCount={1}
      isResponding={responding}
      onRespond={respond}
    />
  );
}
