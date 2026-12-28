import type { HubSuggestedThreads, MessageId } from "@synara/contracts";
import { useContext, useRef, useState } from "react";

import { HubCardButton } from "~/components/hub/HubConversationCard";
import { HubIconButton } from "~/components/hub/HubIconButton";
import { LiveStatusSpinner } from "~/components/ui/spinner";
import { toastManager } from "~/components/ui/toast";
import { useTranslation } from "~/i18n";
import { CentralIcon } from "~/lib/central-icons";
import { ArrowRightIcon } from "~/lib/icons";
import { settleAfter } from "~/lib/settle";
import { HubWorkState } from "../group/HubWorkItemRows";
import { HubConversationContext } from "./hubConversationContext";
import {
  hubStartMessageId,
  hubStartMessagePrefix,
  startedSuggestions,
  suggestedThreadLine,
  workItemForSuggestion,
} from "./hubCards.logic";
import { sendHubUserMessage } from "./sendHubUserMessage";
import { useThreadMessageIds } from "./useThreadMessageIds";

const NONE: ReadonlySet<number> = new Set();

export function SuggestedThreadsCard({
  sourceMessageId,
  cardKey,
  card,
  settled,
}: {
  readonly sourceMessageId: MessageId;
  readonly cardKey: string;
  readonly card: HubSuggestedThreads;
  readonly settled: boolean;
}) {
  const { t } = useTranslation();
  const hub = useContext(HubConversationContext);
  const prefix = hubStartMessagePrefix(sourceMessageId, cardKey);
  const started = startedSuggestions(prefix, useThreadMessageIds(hub?.threadId ?? null, prefix));
  const [sending, setSending] = useState(NONE);
  const claimed = useRef(new Set<number>());

  const start = async (indexes: readonly number[]) => {
    const fresh = indexes.filter((index) => !claimed.current.has(index) && !started.has(index));
    if (!hub || !settled || fresh.length === 0) return;
    for (const index of fresh) claimed.current.add(index);
    setSending(new Set(claimed.current));
    let sent = false;
    await settleAfter(
      async () => {
        try {
          await sendHubUserMessage({
            threadId: hub.threadId,
            messageId: hubStartMessageId(prefix, fresh),
            text: [
              t("workspace:hubStartThreadsMessage", { count: fresh.length }),
              "",
              ...fresh.map((index) => suggestedThreadLine(index + 1, card.threads[index]!)),
            ].join("\n"),
          });
          sent = true;
        } catch (error) {
          toastManager.add({
            type: "error",
            title: t("workspace:hubCouldNotStartThread"),
            description: error instanceof Error ? error.message : undefined,
          });
        }
      },
      () => {
        if (sent) return;
        for (const index of fresh) claimed.current.delete(index);
        setSending(new Set(claimed.current));
      },
    );
  };

  const waiting = card.threads.flatMap((_, index) =>
    started.has(index) || sending.has(index) ? [] : [index],
  );
  return (
    <section
      aria-label={t("workspace:hubSuggestedThreads")}
      className="hub-chat-card"
      data-scroll-anchor-ignore
    >
      <header className="hub-chat-card__header">
        <h3>{t("workspace:hubSuggestedThreads")}</h3>
        {card.threads.length > 1 && waiting.length > 0 ? (
          <HubCardButton disabled={!hub || !settled} onClick={() => void start(waiting)}>
            {t("workspace:hubStartAllThreads", { count: waiting.length })}
          </HubCardButton>
        ) : null}
      </header>
      <ul>
        {card.threads.map((thread, index) => {
          const item = workItemForSuggestion({
            workItems: hub?.workItems ?? [],
            start: started.get(index),
            index,
            title: thread.title,
          });
          const workerThreadId = item?.workerThreadId ?? null;
          return (
            <li key={`${index}:${thread.title}`} className="hub-chat-card__row">
              <div className="min-w-0 flex-1">
                <div className="hub-chat-card__title">
                  {hub && workerThreadId ? (
                    <button
                      type="button"
                      className="hub-chat-card__link hub-focus"
                      onClick={() => hub.onOpenThread(workerThreadId)}
                    >
                      <CentralIcon name="bubble-5" className="size-4 shrink-0" />
                      <span>{thread.title}</span>
                    </button>
                  ) : (
                    <span className="min-w-0 wrap-anywhere">{thread.title}</span>
                  )}
                  {thread.repository ? <code>{thread.repository}</code> : null}
                </div>
                <p>{thread.brief}</p>
              </div>
              <div className="hub-chat-card__status">
                {item ? (
                  <HubWorkState state={item.state} />
                ) : started.has(index) ? (
                  <span>{t("workspace:hubSuggestionSent")}</span>
                ) : sending.has(index) ? (
                  <span role="status" className="inline-flex items-center gap-1.5">
                    <LiveStatusSpinner className="size-3 shrink-0" />
                    <span>{t("workspace:hubSuggestionSending")}</span>
                  </span>
                ) : (
                  <HubIconButton
                    label={t("workspace:hubStartSuggestedThread", { title: thread.title })}
                    disabled={!hub || !settled}
                    onClick={() => void start([index])}
                  >
                    <ArrowRightIcon className="rtl:-scale-x-100" />
                  </HubIconButton>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
