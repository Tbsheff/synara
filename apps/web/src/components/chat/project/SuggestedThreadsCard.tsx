import type { HubSuggestedThreads, MessageId } from "@synara/contracts";
import { useContext, useRef, useState } from "react";

import { Button } from "~/components/ui/button";
import { IconButton } from "~/components/ui/icon-button";
import { toastManager } from "~/components/ui/toast";
import { useTranslation } from "~/i18n";
import { ArrowRightIcon, ChatBubbleIcon } from "~/lib/icons";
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
      className="my-2 min-w-0 max-w-[36rem]"
      data-scroll-anchor-ignore
    >
      <h3 className="px-1 pb-1.5 text-ui-sm font-medium text-muted-foreground">
        {t("workspace:hubSuggestedThreads")}
      </h3>
      <ul className="hub-card divide-y divide-[var(--app-surface-divider)] overflow-hidden rounded-xl">
        {card.threads.map((thread, index) => {
          const item = workItemForSuggestion({
            workItems: hub?.workItems ?? [],
            start: started.get(index),
            index,
            title: thread.title,
          });
          const workerThreadId = item?.workerThreadId ?? null;
          return (
            <li
              key={`${index}:${thread.title}`}
              className="flex min-w-0 items-start gap-2 px-3 py-2.5"
            >
              <ChatBubbleIcon
                aria-hidden
                className="mt-[3px] size-3.5 shrink-0 text-muted-foreground"
              />
              <div className="min-w-0 flex-1">
                <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                  {hub && workerThreadId ? (
                    <button
                      type="button"
                      className="min-w-0 cursor-pointer rounded-xs text-left text-ui font-medium wrap-anywhere text-foreground underline decoration-[var(--color-border-heavy)] underline-offset-[3px] hover:decoration-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--color-border-focus)]"
                      onClick={() => hub.onOpenThread(workerThreadId)}
                    >
                      {thread.title}
                    </button>
                  ) : (
                    <span className="min-w-0 text-ui font-medium wrap-anywhere text-foreground">
                      {thread.title}
                    </span>
                  )}
                  {thread.repository ? (
                    <span className="min-w-0 text-ui-xs wrap-anywhere text-muted-foreground">
                      {thread.repository}
                    </span>
                  ) : null}
                </div>
                <p className="text-ui-sm leading-5 text-pretty wrap-anywhere text-muted-foreground">
                  {thread.brief}
                </p>
              </div>
              <div className="flex min-h-7 shrink-0 items-center text-muted-foreground">
                {item ? (
                  <HubWorkState state={item.state} />
                ) : started.has(index) ? (
                  <span className="text-ui-xs">{t("workspace:hubSuggestionSent")}</span>
                ) : sending.has(index) ? (
                  <span role="status" className="text-ui-xs">
                    {t("workspace:hubSuggestionSending")}
                  </span>
                ) : (
                  <IconButton
                    size="icon-sm"
                    className="size-7 sm:size-7"
                    label={t("workspace:hubStartSuggestedThread", { title: thread.title })}
                    disabled={!hub || !settled}
                    onClick={() => void start([index])}
                  >
                    <ArrowRightIcon className="size-3.5 rtl:-scale-x-100" />
                  </IconButton>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {card.threads.length > 1 && waiting.length > 0 ? (
        <Button
          size="sm"
          variant="outline"
          className="mt-2"
          disabled={!hub || !settled}
          onClick={() => void start(waiting)}
        >
          {t("workspace:hubStartAllThreads", { count: waiting.length })}
        </Button>
      ) : null}
    </section>
  );
}
