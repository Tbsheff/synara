import type { HubWorkItem, ThreadId } from "@synara/contracts";
import { useState } from "react";

import { DisclosureChevron } from "~/components/ui/DisclosureChevron";
import { DisclosureRegion } from "~/components/ui/DisclosureRegion";
import { useTranslation } from "~/i18n";
import { ChatBubbleIcon, CheckIcon, CircleAlertIcon, CircleDashedIcon } from "~/lib/icons";
import { cn } from "~/lib/utils";
import { HUB_WORK_STATE_PRESENTATION } from "./HubWorkItemCard";

const ROW_CLASS_NAME =
  "group/hubrow flex min-h-7 w-full min-w-0 items-center gap-2 rounded-lg px-2 py-1 text-left text-ui-sm leading-5 text-muted-foreground";
const ROW_BUTTON_CLASS_NAME =
  "cursor-pointer transition-[background-color,color,transform] duration-150 ease-out motion-reduce:transition-none hover:bg-[var(--color-background-button-secondary-hover)] hover:text-foreground motion-safe:active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--color-border-focus)]";

const STATE_TEXT_CLASS_NAME: Partial<Record<HubWorkItem["state"], string>> = {
  working: "text-status-working",
  starting: "text-status-working",
  waiting: "text-status-waiting",
  failed: "text-status-failure",
};

const LIVE_STATES: ReadonlySet<HubWorkItem["state"]> = new Set([
  "queued",
  "starting",
  "working",
  "waiting",
]);

export function HubWorkState({ state }: { readonly state: HubWorkItem["state"] }) {
  const { t } = useTranslation();
  const presentation = HUB_WORK_STATE_PRESENTATION[state];
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-ui-xs font-medium tabular-nums",
        STATE_TEXT_CLASS_NAME[state] ?? "text-muted-foreground",
      )}
    >
      {presentation.showCheck ? (
        <CheckIcon aria-hidden className="size-3 shrink-0 text-status-success" />
      ) : (
        <span
          aria-hidden
          className={cn(
            "block size-1.5 shrink-0 rounded-full",
            presentation.dotClass,
            presentation.pulse && "motion-safe:animate-pulse",
          )}
        />
      )}
      {t(presentation.labelKey)}
    </span>
  );
}

export function HubWorkItemRow({
  item,
  onOpenThread,
}: {
  readonly item: HubWorkItem;
  readonly onOpenThread?: ((threadId: ThreadId) => void) | undefined;
}) {
  const { workerThreadId } = item;
  const isClickable = Boolean(workerThreadId && onOpenThread);
  const reason =
    workerThreadId === null
      ? item.state === "queued"
        ? item.queueReason
        : item.state === "failed"
          ? (item.resultSummary ?? item.queueReason)
          : null
      : null;
  const leadingIcon = isClickable ? (
    <ChatBubbleIcon
      aria-hidden
      className="size-3.5 shrink-0 text-muted-foreground transition-colors duration-150 group-hover/hubrow:text-foreground"
    />
  ) : item.state === "failed" ? (
    <CircleAlertIcon aria-hidden className="size-3.5 shrink-0 text-status-failure/80" />
  ) : (
    <CircleDashedIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground/70" />
  );
  const content = (
    <>
      {leadingIcon}
      <span
        className={cn(
          "min-w-0 flex-1 truncate",
          isClickable && "font-medium text-foreground/90 group-hover/hubrow:text-foreground",
        )}
        title={item.title}
      >
        {item.title}
      </span>
      <HubWorkState state={item.state} />
    </>
  );
  return (
    <div className="w-full max-w-[36rem] min-w-0" data-hub-work-row={item.id}>
      {workerThreadId && onOpenThread ? (
        <button
          type="button"
          className={cn(ROW_CLASS_NAME, ROW_BUTTON_CLASS_NAME)}
          onClick={() => onOpenThread(workerThreadId)}
        >
          {content}
        </button>
      ) : (
        <div className={ROW_CLASS_NAME}>{content}</div>
      )}
      {reason ? (
        <p className="ps-7.5 pe-2 pb-1 text-ui-xs leading-4 text-pretty wrap-anywhere text-muted-foreground">
          {reason}
        </p>
      ) : null}
    </div>
  );
}

export function HubWorkItemRows({
  items,
  onOpenThread,
}: {
  readonly items: readonly HubWorkItem[];
  readonly onOpenThread?: ((threadId: ThreadId) => void) | undefined;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(() => items.some((item) => LIVE_STATES.has(item.state)));
  if (items.length === 1) {
    return <HubWorkItemRow item={items[0]!} onOpenThread={onOpenThread} />;
  }
  const count = (...states: HubWorkItem["state"][]) =>
    items.filter((item) => states.includes(item.state)).length;
  const waiting = count("waiting");
  const failed = count("failed");
  const working = count("starting", "working");
  const summaryParts: ReadonlyArray<{
    readonly key: string;
    readonly text: string;
    readonly textClass: string;
    readonly dotClass: string;
  }> = [
    ...(waiting > 0
      ? [
          {
            key: "waiting",
            text: t("workspace:hubThreadsWaiting", { count: waiting }),
            textClass: "text-status-waiting",
            dotClass: "bg-status-waiting",
          },
        ]
      : []),
    ...(failed > 0
      ? [
          {
            key: "failed",
            text: t("workspace:hubThreadsFailed", { count: failed }),
            textClass: "text-status-failure",
            dotClass: "bg-status-failure",
          },
        ]
      : []),
    ...(working > 0
      ? [
          {
            key: "working",
            text: t("workspace:hubThreadsWorking", { count: working }),
            textClass: "text-status-working",
            dotClass: "bg-status-working",
          },
        ]
      : []),
  ];
  return (
    <div className="w-full max-w-[36rem] min-w-0">
      <button
        type="button"
        aria-expanded={open}
        className={cn(ROW_CLASS_NAME, ROW_BUTTON_CLASS_NAME, "items-start justify-between")}
        onClick={() => setOpen(!open)}
      >
        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2.5 gap-y-0.5">
          <span className="inline-flex items-center gap-2 font-medium text-foreground/90 tabular-nums">
            <ChatBubbleIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
            <span>{t("workspace:hubThreadCount", { count: items.length })}</span>
          </span>
          {summaryParts.map((part) => (
            <span
              key={part.key}
              className={cn(
                "inline-flex items-center gap-1.5 text-ui-xs font-medium tabular-nums",
                part.textClass,
              )}
            >
              <span
                aria-hidden
                className={cn("block size-1.5 shrink-0 rounded-full", part.dotClass)}
              />
              <span>{part.text}</span>
            </span>
          ))}
        </span>
        <span className="flex h-5 shrink-0 items-center">
          <DisclosureChevron open={open} className="size-3.5" />
        </span>
      </button>
      <DisclosureRegion open={open}>
        <div className="ms-3.5 mt-0.5 flex flex-col gap-0.5 border-s border-[color:var(--color-border-light)] ps-2">
          {items.map((item) => (
            <HubWorkItemRow key={item.id} item={item} onOpenThread={onOpenThread} />
          ))}
        </div>
      </DisclosureRegion>
    </div>
  );
}
