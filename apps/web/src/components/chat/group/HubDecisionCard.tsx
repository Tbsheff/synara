import type { ThreadId } from "@synara/contracts";
import { pendingRequestInstanceKey } from "@synara/shared/threadSummary";
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";

import { useTranslation } from "~/i18n";
import { CheckIcon, ChevronLeftIcon, ChevronRightIcon } from "~/lib/icons";
import { settleAfter } from "~/lib/settle";
import { cn } from "~/lib/utils";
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
import { Button } from "../../ui/button";
import { LiveStatusSpinner } from "../../ui/spinner";
import { toastManager } from "../../ui/toast";
import { respondToThreadUserInput } from "../respondToThreadUserInput";
import { usePendingUserInputDrafts } from "../usePendingUserInputDrafts";

const NO_REQUESTS: PendingUserInput[] = [];
const NO_ANSWERS: Record<string, PendingUserInputDraftAnswer> = {};

const NAV_BUTTON_CLASS_NAME =
  "flex size-6 items-center justify-center rounded-md text-muted-foreground transition-colors duration-150 hover:bg-foreground/[0.06] hover:text-foreground disabled:pointer-events-none disabled:opacity-30";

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
      <div role="status" className="space-y-1 px-1 py-3">
        <button
          type="button"
          title={thread.title}
          onClick={() => onOpenThread(threadId)}
          className="inline-flex max-w-full cursor-pointer items-center truncate rounded-xs text-left text-ui-xs font-normal text-muted-foreground underline-offset-2 transition-colors duration-150 hover:text-foreground hover:underline focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
        >
          {thread.title}
        </button>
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
  const inFlight = useRef(false);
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

  const saveAnswer = (questionId: string, answer: PendingUserInputDraftAnswer) =>
    setAnswers((current) => ({
      ...current,
      [requestKey]: { ...current[requestKey], [questionId]: answer },
    }));

  const advance = async (override?: Record<string, PendingUserInputDraftAnswer>) => {
    if (inFlight.current) return;
    const latest = { ...(answersRef.current[requestKey] ?? NO_ANSWERS), ...override };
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

  return (
    <div className="px-1 py-3" onKeyDown={handleShortcut}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5" dir="auto">
          <button
            type="button"
            title={thread.title}
            onClick={() => onOpenThread(thread.id)}
            className="inline-flex w-fit max-w-full cursor-pointer items-center truncate rounded-xs text-left text-ui-xs font-normal text-muted-foreground underline-offset-2 transition-colors duration-150 hover:text-foreground hover:underline focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
          >
            {thread.title}
          </button>
          <p className="min-w-0 text-ui-lg font-medium leading-snug text-balance text-foreground">
            {activeQuestion.question}
          </p>
        </div>
        {showNavigation ? (
          <div dir="ltr" className="flex shrink-0 items-center gap-0.5 text-muted-foreground">
            <button
              type="button"
              disabled={!canGoBack || submitting}
              onClick={() => setQuestionIndex(Math.max(0, progress.questionIndex - 1))}
              className={NAV_BUTTON_CLASS_NAME}
              aria-label={t("chat:composerPendingUserInputPanel_previousQuestion")}
            >
              <ChevronLeftIcon className="size-3.5" />
            </button>
            <span className="px-0.5 text-ui-xs tabular-nums">
              {progress.questionIndex + 1} {t("onboarding:of")} {questionCount}
            </span>
            <button
              type="button"
              disabled={!canGoForward || submitting}
              onClick={() => void advance()}
              className={NAV_BUTTON_CLASS_NAME}
              aria-label={t("chat:composerPendingUserInputPanel_nextQuestion")}
            >
              <ChevronRightIcon className="size-3.5" />
            </button>
          </div>
        ) : null}
      </div>

      {activeQuestion.multiSelect ? (
        <p className="mt-1 text-ui-xs text-muted-foreground">
          {t("chat:composerPendingUserInputPanel_selectOneOrMore")}
        </p>
      ) : null}

      {activeQuestion.options.length > 0 ? (
        <div className="mt-2 flex flex-col gap-0.5">
          {activeQuestion.options.map((option) => {
            const optionValue = option.value ?? option.label;
            const isSelected = selectedOptionLabelSet.has(optionValue);
            const { label, recommended } = splitRecommendedOptionLabel(option.label);
            return (
              <button
                key={`${activeQuestion.id}:${optionValue}`}
                type="button"
                dir="auto"
                aria-pressed={isSelected}
                disabled={submitting}
                onClick={() => selectOption(optionValue)}
                className={cn(
                  "group/option -mx-2 flex w-[calc(100%+1rem)] cursor-pointer items-start gap-2.5 rounded-lg px-2 py-1.5 text-start transition-[background-color,transform] duration-150 ease-out motion-reduce:transition-none motion-safe:active:scale-[0.99] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
                  isSelected ? "bg-foreground/[0.06]" : "hover:bg-foreground/[0.04]",
                )}
              >
                <span
                  aria-hidden
                  className={cn(
                    "mt-[3px] flex size-3.5 shrink-0 items-center justify-center rounded-full border transition-colors duration-150",
                    isSelected
                      ? "border-foreground bg-foreground text-background"
                      : "border-foreground/30 group-hover/option:border-foreground/55",
                  )}
                >
                  {isSelected ? <CheckIcon className="size-2.5" strokeWidth={2.5} /> : null}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                    <span className="text-ui-sm font-medium leading-snug text-foreground">
                      {label}
                    </span>
                    {recommended ? (
                      <span className="text-ui-xs font-normal text-muted-foreground">
                        {t("chat:recommended")}
                      </span>
                    ) : null}
                  </span>
                  {option.description && option.description !== label ? (
                    <span className="mt-0.5 block text-ui-xs leading-snug text-pretty text-muted-foreground">
                      {option.description}
                    </span>
                  ) : null}
                </span>
              </button>
            );
          })}
        </div>
      ) : null}

      {allowsText || activeQuestion.multiSelect ? (
        <div className="mt-2 flex items-center gap-2 ps-6">
          {allowsText ? (
            <input
              type="text"
              className="h-7 min-w-0 flex-1 border-0 border-b border-[var(--app-surface-divider)] bg-transparent font-sans! text-ui-sm text-foreground placeholder:text-[var(--color-text-placeholder)] outline-hidden transition-[border-color] duration-150 focus:border-foreground/40 disabled:opacity-50"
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
            size="xs"
            variant="ghost"
            className={cn(
              "ms-auto shrink-0 rounded-md transition-[background-color,color,opacity,transform] duration-150 ease-out motion-reduce:transition-none motion-safe:active:scale-[0.96] disabled:opacity-40",
              progress.customAnswer.trim().length > 0 ||
                ((activeQuestion.multiSelect || activeQuestion.options.length === 0) &&
                  progress.canAdvance)
                ? "bg-foreground/[0.09] font-medium text-foreground hover:bg-foreground/[0.15]"
                : "bg-foreground/[0.04] text-muted-foreground",
            )}
            disabled={
              submitting ||
              (activeQuestion.options.length > 0 && !activeQuestion.multiSelect
                ? progress.customAnswer.trim().length === 0
                : !progress.canAdvance)
            }
            onClick={() => void advance()}
          >
            {submitting ? <LiveStatusSpinner className="size-3 shrink-0" /> : null}
            {submitting
              ? t("chat:submitting")
              : progress.isLastQuestion
                ? t("workspace:hubAnswerDecision")
                : t("onboarding:common_next")}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
