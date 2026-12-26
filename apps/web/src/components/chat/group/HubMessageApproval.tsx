import {
  HUB_MESSAGE_ACTIVITY_KIND,
  HUB_MESSAGE_MAX_AUTOMATIC,
  type HubMessage,
  type HubMessageDecision,
  type HubMessageFailure,
  type HubMessagingListPendingResult,
  type ProjectId,
  type ThreadId,
} from "@synara/contracts";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type KeyboardEvent, useRef } from "react";

import { useTranslation } from "~/i18n";
import { TriangleAlertIcon } from "~/lib/icons";
import { cn } from "~/lib/utils";
import { ensureNativeApi } from "~/nativeApi";

import { useStore } from "../../../store";
import { getThreadFromState } from "../../../threadDerivation";
import { toastManager } from "../../ui/toast";
import { ComposerChoiceRow, type ComposerChoiceTone } from "../ComposerChoiceRow";
import { COMPOSER_INPUT_SURFACE_CLASS_NAME } from "../composerPickerStyles";

const pendingQueryKey = (projectId: ProjectId) => ["hub-messages", "pending", projectId] as const;

const CHOICES: ReadonlyArray<{
  readonly decision: HubMessageDecision;
  readonly labelKey: string;
  readonly descriptionKey: string;
  readonly tone: ComposerChoiceTone;
}> = [
  {
    decision: "allow-once",
    labelKey: "workspace:hubMessage_allowOnce",
    descriptionKey: "workspace:hubMessage_allowOnceDescription",
    tone: "primary",
  },
  {
    decision: "always-allow",
    labelKey: "workspace:hubMessage_alwaysAllow",
    descriptionKey: "workspace:hubMessage_alwaysAllowDescription",
    tone: "neutral",
  },
  {
    decision: "deny",
    labelKey: "workspace:hubMessage_deny",
    descriptionKey: "workspace:hubMessage_denyDescription",
    tone: "destructive",
  },
];

const FAILURE_KEYS: Record<HubMessageFailure, string> = {
  paused: "workspace:hubMessage_failurePaused",
  archived: "workspace:hubMessage_failureArchived",
  deleted: "workspace:hubMessage_failureDeleted",
  unavailable: "workspace:hubMessage_failureUnavailable",
  "sender-unavailable": "workspace:hubMessage_failureSender",
  "messaging-off": "workspace:hubMessage_failureOff",
  rejected: "workspace:hubMessage_failureUnavailable",
};

export function HubMessageApproval({
  projectId,
  threadId,
}: {
  projectId: ProjectId | null;
  threadId: ThreadId | null;
}) {
  if (projectId === null) return null;
  return <PendingHubMessages projectId={projectId} threadId={threadId} />;
}

function PendingHubMessages({
  projectId,
  threadId,
}: {
  projectId: ProjectId;
  threadId: ThreadId | null;
}) {
  const { t } = useTranslation();
  const latestChange = useStore((state) =>
    threadId === null
      ? null
      : (getThreadFromState(state, threadId)?.activities.findLast(
          (activity) => activity.kind === HUB_MESSAGE_ACTIVITY_KIND,
        )?.id ?? null),
  );
  const pending = useQuery({
    queryKey: [...pendingQueryKey(projectId), latestChange],
    queryFn: () => ensureNativeApi().hubMessaging.listPending({ projectId }),
    placeholderData: keepPreviousData,
    retry: false,
  });
  const messages = (pending.data?.messages ?? []).filter(
    (message) => message.sourceProjectId === projectId,
  );
  if (messages.length === 0) return null;
  return (
    <section
      aria-label={t("workspace:hubMessage_approvals")}
      className="-mx-1 mb-2 max-h-[45vh] space-y-2 overflow-y-auto overscroll-contain px-1 py-0.5"
    >
      {messages.map((message) => (
        <HubMessageCard key={message.id} message={message} />
      ))}
    </section>
  );
}

function HubMessageCard({ message }: { message: HubMessage }) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const isAnswered = useRef(false);
  const hub = message.targetHubName;
  const queryKey = pendingQueryKey(message.sourceProjectId);
  const answer = useMutation({
    mutationFn: (decision: HubMessageDecision) =>
      ensureNativeApi().hubMessaging.resolve({ messageId: message.id, decision }),
    onSuccess: (result) => {
      client.setQueriesData<HubMessagingListPendingResult>({ queryKey }, (current) =>
        current
          ? { messages: current.messages.filter((entry) => entry.id !== message.id) }
          : current,
      );
      if (result.failure === null) return;
      toastManager.add({
        type: "error",
        title: t("workspace:hubMessage_notSent"),
        description: t(FAILURE_KEYS[result.failure], { hub }),
      });
    },
    onError: (error) => {
      isAnswered.current = false;
      toastManager.add({
        type: "error",
        title: t("workspace:couldnTSendYourAnswer"),
        description: error.message,
      });
      void client.invalidateQueries({ queryKey });
    },
  });

  const answerOnce = (decision: HubMessageDecision) => {
    if (isAnswered.current) return;
    isAnswered.current = true;
    answer.mutate(decision);
  };
  const answerByDigit = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
    const choice = /^[1-9]$/u.test(event.key) ? CHOICES[Number(event.key) - 1] : undefined;
    if (!choice) return;
    event.preventDefault();
    answerOnce(choice.decision);
  };

  return (
    <div
      role="group"
      aria-label={t("workspace:hubMessage_title", { hub })}
      aria-busy={answer.isPending || undefined}
      onKeyDown={answerByDigit}
      className={cn(COMPOSER_INPUT_SURFACE_CLASS_NAME, "overflow-hidden px-3.5 py-3")}
    >
      <p className="min-w-0 break-words text-ui-lg font-medium leading-snug text-balance text-foreground">
        {t("workspace:hubMessage_title", { hub })}
      </p>
      {message.askReason === "loop-limit" ? (
        <p className="mt-1.5 flex items-start gap-1.5 text-ui-sm leading-snug text-pretty text-status-waiting">
          <TriangleAlertIcon aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          <span>{t("workspace:hubMessage_loopLimit", { limit: HUB_MESSAGE_MAX_AUTOMATIC })}</span>
        </p>
      ) : null}
      <div
        role="region"
        aria-label={t("workspace:hubMessage_text")}
        dir="auto"
        className="mt-2.5 max-h-48 overflow-y-auto whitespace-pre-wrap break-words rounded-lg bg-[var(--color-background-elevated-secondary)] px-3 py-2 text-ui leading-relaxed text-foreground ring-1 ring-inset ring-foreground/[0.06]"
      >
        {message.text}
      </div>
      <div className="mt-2.5 space-y-0.5">
        {CHOICES.map((choice, index) => (
          <ComposerChoiceRow
            key={choice.decision}
            shortcut={index + 1}
            label={t(choice.labelKey)}
            description={t(choice.descriptionKey, { hub })}
            tone={choice.tone}
            disabled={answer.isPending}
            onSelect={() => answerOnce(choice.decision)}
          />
        ))}
      </div>
    </div>
  );
}
