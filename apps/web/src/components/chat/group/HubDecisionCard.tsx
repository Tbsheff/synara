import type { ThreadId } from "@synara/contracts";
import { pendingRequestInstanceKey } from "@synara/shared/threadSummary";
import { useEffect, useMemo, useRef, useState } from "react";

import { useTranslation } from "~/i18n";
import { settleAfter } from "~/lib/settle";
import { cn } from "~/lib/utils";
import {
  buildPendingUserInputAnswers,
  derivePendingUserInputProgress,
  setPendingUserInputCustomAnswer,
  togglePendingUserInputOptionSelection,
  type PendingUserInputDraftAnswer,
} from "../../../pendingUserInput";
import {
  canSessionAnswerPendingRequests,
  derivePendingUserInputs,
  type PendingUserInput,
} from "../../../session-logic";
import { useStore } from "../../../store";
import { createThreadSelector } from "../../../storeSelectors";
import { retainThreadDetailSubscription } from "../../../threadDetailSubscriptionRetention";
import type { Thread } from "../../../types";
import { Button } from "../../ui/button";
import { Input } from "../../ui/input";
import { LiveStatusSpinner } from "../../ui/spinner";
import { toastManager } from "../../ui/toast";
import { COMPOSER_INPUT_SURFACE_CLASS_NAME } from "../composerPickerStyles";
import { respondToThreadUserInput } from "../respondToThreadUserInput";
import { ThreadAttributionHeader } from "../ThreadAttributionHeader";
import { usePendingUserInputDrafts } from "../usePendingUserInputDrafts";
import { UserInputQuestionForm } from "../UserInputQuestionForm";

const NO_REQUESTS: PendingUserInput[] = [];
const NO_ANSWERS: Record<string, PendingUserInputDraftAnswer> = {};

export function HubThreadDecisions({
  threadId,
  onOpenThread,
}: {
  readonly threadId: ThreadId;
  readonly onOpenThread: (threadId: ThreadId) => void;
}) {
  const { t } = useTranslation();
  useEffect(() => retainThreadDetailSubscription(threadId), [threadId]);
  const selectThread = useMemo(() => createThreadSelector(threadId), [threadId]);
  const thread = useStore(selectThread) ?? null;
  const requests = useMemo(
    () =>
      thread && canSessionAnswerPendingRequests(thread.session)
        ? derivePendingUserInputs(thread.activities, thread.pendingInteractions, {
            authoritativeHasPending: thread.hasPendingUserInput,
            latestTurnId: thread.latestTurn?.turnId,
            responseClaimReferenceAt: new Date().toISOString(),
          })
        : NO_REQUESTS,
    [thread],
  );
  if (!thread || !canSessionAnswerPendingRequests(thread.session)) return null;
  const request = requests[0];
  if (!request) {
    return (
      <div
        role="status"
        className={cn(COMPOSER_INPUT_SURFACE_CLASS_NAME, "space-y-1.5 overflow-hidden px-4 py-3")}
      >
        <ThreadAttributionHeader title={thread.title} onOpen={() => onOpenThread(threadId)} />
        <p className="flex items-center gap-2 text-ui-sm text-muted-foreground">
          <LiveStatusSpinner className="size-3.5 shrink-0" />
          <span>{t("workspace:hubLoadingQuestion")}</span>
        </p>
      </div>
    );
  }
  return (
    <HubDecisionCard
      key={pendingRequestInstanceKey(request.requestId, request.lifecycleGeneration)}
      thread={thread}
      request={request}
      requests={requests}
      onOpenThread={onOpenThread}
    />
  );
}

function HubDecisionCard({
  thread,
  request,
  requests,
  onOpenThread,
}: {
  readonly thread: Thread;
  readonly request: PendingUserInput;
  readonly requests: PendingUserInput[];
  readonly onOpenThread: (threadId: ThreadId) => void;
}) {
  const { t } = useTranslation();
  const requestKey = pendingRequestInstanceKey(request.requestId, request.lifecycleGeneration);
  const { answers, answersRef, setAnswers } = usePendingUserInputDrafts(
    thread.id,
    requests,
    thread.activities,
  );
  const draft = answers[requestKey] ?? NO_ANSWERS;
  const [questionIndex, setQuestionIndex] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [submissionVersion, setSubmissionVersion] = useState(0);
  const inFlight = useRef(false);
  const progress = derivePendingUserInputProgress(request.questions, draft, questionIndex);
  const { activeQuestion } = progress;

  const saveAnswer = (questionId: string, answer: PendingUserInputDraftAnswer) =>
    setAnswers((current) => ({
      ...current,
      [requestKey]: { ...current[requestKey], [questionId]: answer },
    }));

  const advance = async () => {
    if (inFlight.current) return;
    const latest = answersRef.current[requestKey] ?? NO_ANSWERS;
    const current = derivePendingUserInputProgress(request.questions, latest, questionIndex);
    if (!current.canAdvance) return;
    if (!current.isLastQuestion) {
      setQuestionIndex(current.questionIndex + 1);
      return;
    }
    const resolved = buildPendingUserInputAnswers(request.questions, latest);
    if (!resolved) return;
    inFlight.current = true;
    setSubmitting(true);
    setSubmissionVersion((version) => version + 1);
    await settleAfter(
      async () => {
        try {
          await respondToThreadUserInput({
            threadId: thread.id,
            requestId: request.requestId,
            answers: resolved,
            lifecycleGeneration: request.lifecycleGeneration,
          });
        } catch (error) {
          toastManager.add({
            type: "error",
            title: t("workspace:couldnTSendYourAnswer"),
            description:
              error instanceof Error ? error.message : t("workspace:tryAgainFromTheThread"),
          });
        }
      },
      () => {
        inFlight.current = false;
        setSubmitting(false);
      },
    );
  };

  if (!activeQuestion) return null;
  const allowsText = activeQuestion.allowCustomAnswer !== false;
  return (
    <UserInputQuestionForm
      header={
        <ThreadAttributionHeader title={thread.title} onOpen={() => onOpenThread(thread.id)} />
      }
      optionMarkers="letters"
      keyboardShortcuts="local"
      questions={request.questions}
      answers={draft}
      questionIndex={questionIndex}
      submissionVersion={submissionVersion}
      isResponding={submitting}
      onToggleOption={(questionId, optionValue) => {
        const question = request.questions.find((entry) => entry.id === questionId);
        if (!question) return null;
        const answer = togglePendingUserInputOptionSelection(
          question,
          answersRef.current[requestKey]?.[questionId],
          optionValue,
        );
        saveAnswer(questionId, answer);
        return answer;
      }}
      onAdvance={() => void advance()}
      onPrevious={() => setQuestionIndex(Math.max(0, progress.questionIndex - 1))}
    >
      {allowsText || activeQuestion.multiSelect ? (
        <div className="mt-2 flex items-center gap-2">
          {allowsText ? (
            <Input
              size="sm"
              className="min-w-0 flex-1"
              aria-label={t("chat:answer2", { value0: activeQuestion.question })}
              dir="auto"
              value={progress.customAnswer}
              disabled={submitting}
              placeholder={
                activeQuestion.options.length > 0
                  ? t("chat:orTypeYourOwnAnswer")
                  : t("chat:typeYourAnswer")
              }
              onChange={(event) =>
                saveAnswer(
                  activeQuestion.id,
                  setPendingUserInputCustomAnswer(draft[activeQuestion.id], event.target.value),
                )
              }
              onKeyDown={(event) => {
                if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
                event.preventDefault();
                void advance();
              }}
            />
          ) : null}
          <Button
            type="button"
            size="sm"
            className="ms-auto shrink-0 transition-[background-color,opacity,transform] duration-150 ease-out motion-reduce:transition-none motion-safe:active:scale-[0.96] disabled:opacity-40"
            disabled={submitting || !progress.canAdvance}
            onClick={() => void advance()}
          >
            {submitting ? <LiveStatusSpinner className="size-3.5 shrink-0" /> : null}
            {submitting
              ? t("chat:submitting")
              : progress.isLastQuestion
                ? t("workspace:hubAnswerDecision")
                : t("onboarding:common_next")}
          </Button>
        </div>
      ) : null}
    </UserInputQuestionForm>
  );
}
