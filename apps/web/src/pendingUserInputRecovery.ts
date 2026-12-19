import {
  ApprovalRequestId,
  UserInputQuestion,
  type OrchestrationThreadActivity,
} from "@synara/contracts";
import { createStalePendingInteractionMatcher } from "@synara/shared/pendingInteractions";
import { pendingRequestInstanceKey } from "@synara/shared/threadSummary";
import { Schema } from "effect";
import type { PendingUserInput } from "./pendingInteractionDerivation";
import {
  resolvePendingUserInputAnswer,
  type PendingUserInputDraftAnswer,
} from "./pendingUserInput";

export interface PendingUserInputRecoveryDraft {
  request: PendingUserInput;
  answers: Record<string, PendingUserInputDraftAnswer>;
}

const StoredDraft = Schema.Struct({
  request: Schema.Struct({
    requestId: ApprovalRequestId,
    lifecycleGeneration: Schema.optionalKey(Schema.String),
    createdAt: Schema.String,
    questions: Schema.Array(UserInputQuestion),
  }),
  answers: Schema.Record(
    Schema.String,
    Schema.Struct({
      customAnswer: Schema.optionalKey(Schema.String),
      selectedOptionLabels: Schema.optionalKey(Schema.Array(Schema.String)),
    }),
  ),
});

export function normalizePendingUserInputDrafts(
  value: unknown,
): Record<string, PendingUserInputRecoveryDraft> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value).flatMap(([key, draft]) => {
      if (
        !Schema.is(StoredDraft)(draft) ||
        key !==
          pendingRequestInstanceKey(draft.request.requestId, draft.request.lifecycleGeneration)
      ) {
        return [];
      }
      const stored: typeof StoredDraft.Type = draft;
      const answers = Object.fromEntries(
        Object.entries(stored.answers).map(([id, answer]) => [
          id,
          {
            ...(answer.customAnswer !== undefined ? { customAnswer: answer.customAnswer } : {}),
            ...(answer.selectedOptionLabels
              ? { selectedOptionLabels: [...answer.selectedOptionLabels] }
              : {}),
          },
        ]),
      );
      return [[key, { request: stored.request, answers }]];
    }),
  );
}

export function expiredUserInputDrafts(
  drafts: Record<string, PendingUserInputRecoveryDraft>,
  activities: ReadonlyArray<OrchestrationThreadActivity>,
): Array<[string, PendingUserInputRecoveryDraft]> {
  const isStale = createStalePendingInteractionMatcher(activities);
  return Object.entries(drafts).filter(([, draft]) =>
    isStale({ ...draft.request, interactionKind: "userInput" }),
  );
}

function displayLabelForOptionValue(question: UserInputQuestion, value: string): string {
  const option = question.options.find((entry) => (entry.value ?? entry.label) === value);
  return option ? option.label : value;
}

export function restoreUserInputDraft(
  prompt: string,
  draft: PendingUserInputRecoveryDraft,
): string {
  const pairs = draft.request.questions.flatMap((question) => {
    const answerDraft = draft.answers[question.id];
    const customAnswer =
      question.allowCustomAnswer === false ? null : answerDraft?.customAnswer?.trim() || null;
    if (customAnswer) {
      return [`${question.question}\n${customAnswer}`];
    }
    const answer = resolvePendingUserInputAnswer(question, answerDraft);
    if (answer === null) {
      return [];
    }
    const displayAnswer = Array.isArray(answer)
      ? answer.map((value) => displayLabelForOptionValue(question, value)).join(", ")
      : displayLabelForOptionValue(question, answer);
    return [`${question.question}\n${displayAnswer}`];
  });
  return [prompt, pairs.join("\n\n")].filter((part) => part.length > 0).join("\n\n");
}
