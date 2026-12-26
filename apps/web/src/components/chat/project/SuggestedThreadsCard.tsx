import type { HubSuggestedThreads, MessageId } from "@synara/contracts";
import { useContext, useRef, useState } from "react";

import { Button } from "~/components/ui/button";
import { IconButton } from "~/components/ui/icon-button";
import { LiveStatusSpinner } from "~/components/ui/spinner";
import { toastManager } from "~/components/ui/toast";
import { useTranslation } from "~/i18n";
import { ArrowRightIcon, ArrowUpRightIcon, ChatBubbleIcon } from "~/lib/icons";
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
      className="hub-card my-2 min-w-0 max-w-[36rem] overflow-hidden rounded-xl"
      data-scroll-anchor-ignore
    >
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--app-surface-divider)] px-3.5 py-2.5">
        <h3 className="text-ui-sm font-medium text-muted-foreground">
          {t("workspace:hubSuggestedThreads")}
        </h3>
        {card.threads.length > 1 && waiting.length > 0 ? (
          <Button
            size="xs"
            variant="outline"
            className="rounded-md transition-[background-color,opacity,transform] duration-150 ease-out motion-reduce:transition-none motion-safe:active:scale-[0.96] disabled:opacity-35"
            disabled={!hub || !settled}
            onClick={() => void start(waiting)}
          >
            {t("workspace:hubStartAllThreads", { count: waiting.length })}
          </Button>
        ) : null}
      </header>
      <ul className="divide-y divide-[var(--app-surface-divider)]">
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
              className="flex min-w-0 items-start gap-2.5 px-3.5 py-2.5"
            >
              <ChatBubbleIcon
                aria-hidden
                className="mt-[3px] size-3.5 shrink-0 text-muted-foreground"
              />
              <div className="min-w-0 flex-1">
                <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
                  {hub && workerThreadId ? (
                    <button
                      type="button"
                      className="group/slink inline-flex min-w-0 cursor-pointer items-baseline gap-1 rounded-xs text-left text-ui font-medium leading-5 wrap-anywhere text-foreground underline decoration-[var(--color-border-heavy)] underline-offset-[3px] transition-[text-decoration-color] duration-150 hover:decoration-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--color-border-focus)]"
                      onClick={() => hub.onOpenThread(workerThreadId)}
                    >
                      <span>{thread.title}</span>
                      <ArrowUpRightIcon
                        aria-hidden
                        className="size-3 shrink-0 self-center text-muted-foreground transition-[color,transform] duration-150 ease-out group-hover/slink:translate-x-[1px] group-hover/slink:-translate-y-[1px] group-hover/slink:text-foreground"
                      />
                    </button>
                  ) : (
                    <span className="min-w-0 text-ui font-medium leading-5 wrap-anywhere text-foreground">
                      {thread.title}
                    </span>
                  )}
                  {thread.repository ? (
                    <span className="inline-flex min-w-0 items-center rounded bg-foreground/[0.06] px-1.5 py-px font-mono text-ui-xs leading-4 wrap-anywhere text-muted-foreground">
                      {thread.repository}
                    </span>
                  ) : null}
                </div>
                <p className="mt-0.5 text-ui-sm leading-5 text-pretty wrap-anywhere text-muted-foreground">
                  {thread.brief}
                </p>
              </div>
              <div className="flex min-h-7 shrink-0 items-center justify-end text-muted-foreground">
                {item ? (
                  <HubWorkState state={item.state} />
                ) : started.has(index) ? (
                  <span className="text-ui-xs font-medium text-muted-foreground">
                    {t("workspace:hubSuggestionSent")}
                  </span>
                ) : sending.has(index) ? (
                  <span
                    role="status"
                    className="inline-flex items-center gap-1.5 text-ui-xs font-medium"
                  >
                    <LiveStatusSpinner className="size-3 shrink-0" />
                    <span>{t("workspace:hubSuggestionSending")}</span>
                  </span>
                ) : (
                  <IconButton
                    size="icon-sm"
                    variant="outline"
                    className="size-7 rounded-lg transition-[background-color,border-color,opacity,transform] duration-150 ease-out motion-reduce:transition-none motion-safe:active:scale-[0.96] disabled:opacity-30 sm:size-7"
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
    </section>
  );
}
