import type { ProviderUserInputAnswers, ThreadId } from "@synara/contracts";
import { pendingRequestInstanceKey } from "@synara/shared/threadSummary";
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";

import { useTranslation } from "~/i18n";
import { CheckIcon, ChevronLeftIcon, ChevronRightIcon } from "~/lib/icons";
import { settleAfter } from "~/lib/settle";
import {
  buildPendingUserInputAnswers,
  derivePendingUserInputProgress,
  setPendingUserInputCustomAnswer,
  splitRecommendedOptionLabel,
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
import {
  HubCard,
  HubCardButton,
  HubCardFooter,
  HubCardHeader,
  HubCardOption,
} from "../../hub/HubConversationCard";
import { LiveStatusSpinner } from "../../ui/spinner";
import { toastManager } from "../../ui/toast";
import { respondToThreadUserInput } from "../respondToThreadUserInput";
import { usePendingUserInputDrafts } from "../usePendingUserInputDrafts";

const NO_REQUESTS: PendingUserInput[] = [];
const NO_ANSWERS: Record<string, PendingUserInputDraftAnswer> = {};

function optionIndexFromKey(key: string): number {
  if (/^[a-z]$/i.test(key)) return key.toLowerCase().charCodeAt(0) - 97;
  return /^[1-9]$/.test(key) ? Number(key) - 1 : -1;
}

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
      <HubCard role="status">
        <HubCardHeader
          sourceTitle={thread.title}
          onOpenSource={() => onOpenThread(threadId)}
          title={
            <span className="flex items-center gap-2 font-normal text-hub-ink-2">
              <LiveStatusSpinner className="size-3.5 shrink-0" />
              {t("workspace:hubLoadingQuestion")}
            </span>
          }
        />
      </HubCard>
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
  const inFlight = useRef(false);
  const skippedQuestionIds = useRef(new Set<string>());
  const autoAdvanceTimerRef = useRef<number | null>(null);
  const progress = derivePendingUserInputProgress(request.questions, draft, questionIndex);
  const { activeQuestion } = progress;
  const selectedOptionLabelSet = new Set(progress.selectedOptionLabels);

  useEffect(
    () => () => {
      if (autoAdvanceTimerRef.current !== null) {
        window.clearTimeout(autoAdvanceTimerRef.current);
        autoAdvanceTimerRef.current = null;
      }
    },
    [activeQuestion?.id, submitting],
  );

  const saveAnswer = (questionId: string, answer: PendingUserInputDraftAnswer) => {
    skippedQuestionIds.current.delete(questionId);
    setAnswers((current) => ({
      ...current,
      [requestKey]: { ...current[requestKey], [questionId]: answer },
    }));
  };

  const sendUnskipped = async (latest: Record<string, PendingUserInputDraftAnswer>) => {
    const resolved = buildPendingUserInputAnswers(
      request.questions.filter((question) => !skippedQuestionIds.current.has(question.id)),
      latest,
    );
    if (resolved) await send(resolved);
  };

  const advance = async (override?: Record<string, PendingUserInputDraftAnswer>) => {
    if (inFlight.current) return;
    const latest = { ...(answersRef.current[requestKey] ?? NO_ANSWERS), ...override };
    const current = derivePendingUserInputProgress(request.questions, latest, questionIndex);
    if (!current.canAdvance) return;
    if (!current.isLastQuestion) {
      setQuestionIndex(current.questionIndex + 1);
      return;
    }
    await sendUnskipped(latest);
  };

  const skip = () => {
    if (inFlight.current || !activeQuestion) return;
    skippedQuestionIds.current.add(activeQuestion.id);
    if (!progress.isLastQuestion) {
      setQuestionIndex(progress.questionIndex + 1);
      return;
    }
    void sendUnskipped(answersRef.current[requestKey] ?? NO_ANSWERS);
  };

  const send = async (resolved: ProviderUserInputAnswers) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setSubmitting(true);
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

  const selectOption = (optionValue: string) => {
    const answer = togglePendingUserInputOptionSelection(
      activeQuestion,
      answersRef.current[requestKey]?.[activeQuestion.id],
      optionValue,
    );
    saveAnswer(activeQuestion.id, answer);
    if (activeQuestion.multiSelect) return;
    if (autoAdvanceTimerRef.current !== null) {
      window.clearTimeout(autoAdvanceTimerRef.current);
    }
    autoAdvanceTimerRef.current = window.setTimeout(() => {
      autoAdvanceTimerRef.current = null;
      void advance({ [activeQuestion.id]: answer });
    }, 200);
  };

  const handleShortcut = (event: KeyboardEvent<HTMLDivElement>) => {
    if (/^[1-9]$/.test(event.key)) event.stopPropagation();
    if (submitting || event.metaKey || event.ctrlKey || event.altKey) return;
    const target = event.target;
    if (
      target instanceof HTMLElement &&
      target.closest('input, textarea, [contenteditable]:not([contenteditable="false"])')
    ) {
      return;
    }
    const option = activeQuestion.options[optionIndexFromKey(event.key)];
    if (!option) return;
    event.preventDefault();
    selectOption(option.value ?? option.label);
  };

  const questionCount = request.questions.length;
  const showNavigation = questionCount > 1;
  const canGoBack = progress.questionIndex > 0;
  const canGoForward = !progress.isLastQuestion && progress.canAdvance;
  const allowsText = activeQuestion.allowCustomAnswer !== false;

  const showSend = allowsText || activeQuestion.multiSelect;
  const canSend =
    activeQuestion.options.length > 0 && !activeQuestion.multiSelect
      ? progress.customAnswer.trim().length > 0
      : progress.canAdvance;

  return (
    <HubCard onKeyDown={handleShortcut} aria-busy={submitting || undefined}>
      <HubCardHeader
        sourceTitle={thread.title}
        onOpenSource={() => onOpenThread(thread.id)}
        title={activeQuestion.question}
        aside={
          showNavigation ? (
            <div dir="ltr" className="hub-question-card__steps">
              <HubCardButton
                data-icon-only
                disabled={!canGoBack || submitting}
                onClick={() => setQuestionIndex(Math.max(0, progress.questionIndex - 1))}
                aria-label={t("chat:composerPendingUserInputPanel_previousQuestion")}
              >
                <ChevronLeftIcon className="size-4" />
              </HubCardButton>
              <span>
                {progress.questionIndex + 1} {t("onboarding:of")} {questionCount}
              </span>
              <HubCardButton
                data-icon-only
                disabled={!canGoForward || submitting}
                onClick={() => void advance()}
                aria-label={t("chat:composerPendingUserInputPanel_nextQuestion")}
              >
                <ChevronRightIcon className="size-4" />
              </HubCardButton>
            </div>
          ) : null
        }
      />
      {activeQuestion.multiSelect ? (
        <p className="hub-question-card__hint">
          {t("chat:composerPendingUserInputPanel_selectOneOrMore")}
        </p>
      ) : null}
      {activeQuestion.options.length > 0 ? (
        <div className="hub-question-card__options">
          {activeQuestion.options.map((option, index) => {
            const optionValue = option.value ?? option.label;
            const { label, recommended } = splitRecommendedOptionLabel(option.label);
            return (
              <HubCardOption
                key={`${activeQuestion.id}:${optionValue}`}
                tile={String.fromCharCode(65 + index)}
                title={label}
                badge={recommended ? t("chat:recommended") : undefined}
                description={
                  option.description && option.description !== label
                    ? option.description
                    : undefined
                }
                trailing={<CheckIcon className="hub-question-option__check" />}
                aria-pressed={selectedOptionLabelSet.has(optionValue)}
                disabled={submitting}
                onClick={() => selectOption(optionValue)}
              />
            );
          })}
        </div>
      ) : null}
      {allowsText ? (
        <div className="hub-question-card__field">
          <input
            type="text"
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
        </div>
      ) : null}
      <HubCardFooter onOpenSource={() => onOpenThread(thread.id)}>
        <HubCardButton
          disabled={submitting}
          onClick={(event) => {
            const isRepeatClick = event.detail > 1;
            if (!isRepeatClick) skip();
          }}
        >
          {t("workspace:hubSkipQuestion")}
        </HubCardButton>
        {showSend ? (
          <HubCardButton
            data-primary={canSend || undefined}
            disabled={submitting || !canSend}
            onClick={() => void advance()}
          >
            {submitting ? <LiveStatusSpinner className="size-3 shrink-0" /> : null}
            {submitting
              ? t("chat:submitting")
              : progress.isLastQuestion
                ? t("workspace:hubAnswerDecision")
                : t("onboarding:common_next")}
          </HubCardButton>
        ) : null}
      </HubCardFooter>
    </HubCard>
  );
}
