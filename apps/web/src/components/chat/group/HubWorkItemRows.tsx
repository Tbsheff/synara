import type { HubWorkItem, ThreadId } from "@synara/contracts";
import { useState } from "react";

import { DisclosureChevron } from "~/components/ui/DisclosureChevron";
import { DisclosureRegion } from "~/components/ui/DisclosureRegion";
import { LiveStatusSpinner } from "~/components/ui/spinner";
import { useTranslation } from "~/i18n";
import { cn } from "~/lib/utils";
import { HUB_WORK_STATE_PRESENTATION } from "./HubWorkItemCard";

const ROW_CLASS_NAME =
  "group/hubrow flex min-h-7 w-full min-w-0 items-center justify-between gap-3 rounded-lg px-2 py-1 text-left text-ui-sm leading-5 text-muted-foreground";
const ROW_BUTTON_CLASS_NAME =
  "cursor-pointer transition-[background-color,color,transform] duration-150 ease-out motion-reduce:transition-none hover:bg-foreground/[0.04] hover:text-foreground motion-safe:active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--color-border-focus)]";

const STATE_TEXT_CLASS_NAME: Partial<Record<HubWorkItem["state"], string>> = {
  waiting: "text-status-waiting font-medium",
  failed: "text-status-failure font-medium",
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
  const running = state === "working" || state === "starting";
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-ui-xs tabular-nums",
        STATE_TEXT_CLASS_NAME[state] ?? "font-normal text-muted-foreground",
      )}
    >
      {running ? <LiveStatusSpinner className="size-3 shrink-0 text-muted-foreground" /> : null}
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
  const content = (
    <>
      <span
        className={cn(
          "min-w-0 flex-1 truncate",
          isClickable &&
            (item.state === "waiting" || item.state === "failed"
              ? "font-medium text-foreground"
              : "font-normal text-foreground/90 group-hover/hubrow:text-foreground"),
        )}
        title={item.title}
      >
        {item.title}
      </span>
      <HubWorkState state={item.state} />
    </>
  );
  return (
    <div className="w-full min-w-0" data-hub-work-row={item.id}>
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
        <p className="px-2 pb-1 text-ui-xs leading-4 text-pretty wrap-anywhere text-muted-foreground">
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
  const summaryParts: ReadonlyArray<{
    readonly key: string;
    readonly text: string;
    readonly textClass: string;
  }> = [
    ...(waiting > 0
      ? [
          {
            key: "waiting",
            text: t("workspace:hubThreadsWaiting", { count: waiting }),
            textClass: "text-status-waiting",
          },
        ]
      : []),
    ...(failed > 0
      ? [
          {
            key: "failed",
            text: t("workspace:hubThreadsFailed", { count: failed }),
            textClass: "text-status-failure",
          },
        ]
      : []),
  ];
  return (
    <div className="w-full min-w-0">
      <button
        type="button"
        aria-expanded={open}
        className={cn(ROW_CLASS_NAME, ROW_BUTTON_CLASS_NAME, "items-center justify-between")}
        onClick={() => setOpen(!open)}
      >
        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-0.5">
          <span className="font-medium text-foreground/85 tabular-nums">
            {t("workspace:hubThreadCount", { count: items.length })}
          </span>
          {!open
            ? summaryParts.map((part) => (
                <span
                  key={part.key}
                  className={cn("text-ui-xs font-medium tabular-nums", part.textClass)}
                >
                  {part.text}
                </span>
              ))
            : null}
        </span>
        <span className="flex h-5 shrink-0 items-center text-muted-foreground">
          <DisclosureChevron open={open} className="size-3.5" />
        </span>
      </button>
      <DisclosureRegion open={open}>
        <div className="ms-2 mt-0.5 flex flex-col gap-0.5 border-s border-[color:var(--app-surface-divider)] ps-2">
          {items.map((item) => (
            <HubWorkItemRow key={item.id} item={item} onOpenThread={onOpenThread} />
          ))}
        </div>
      </DisclosureRegion>
    </div>
  );
}
