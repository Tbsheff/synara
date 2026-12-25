import type { HubWorkItem, ThreadId } from "@synara/contracts";
import { useState } from "react";

import { DisclosureChevron } from "~/components/ui/DisclosureChevron";
import { DisclosureRegion } from "~/components/ui/DisclosureRegion";
import { useTranslation } from "~/i18n";
import { ChatBubbleIcon } from "~/lib/icons";
import { cn } from "~/lib/utils";
import { HUB_WORK_STATE_PRESENTATION } from "./HubWorkItemCard";

const ROW_CLASS_NAME =
  "group/hubrow flex min-h-7 w-fit max-w-full min-w-0 items-center gap-1.5 rounded-md px-1.5 py-1 text-left text-ui-sm leading-5 text-muted-foreground";
const ROW_BUTTON_CLASS_NAME =
  "cursor-pointer transition-colors duration-150 hover:bg-[var(--color-background-button-secondary-hover)] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--color-border-focus)]";

const STATE_TEXT_CLASS_NAME: Partial<Record<HubWorkItem["state"], string>> = {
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
        "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-ui-xs",
        STATE_TEXT_CLASS_NAME[state],
      )}
    >
      <span
        aria-hidden
        className={cn(
          "block size-1.5 shrink-0 rounded-full",
          presentation.dotClass,
          presentation.pulse && "motion-safe:animate-pulse",
        )}
      />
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
      <ChatBubbleIcon aria-hidden className="size-3.5 shrink-0" />
      <span className="min-w-0 truncate" title={item.title}>
        {item.title}
      </span>
      <HubWorkState state={item.state} />
    </>
  );
  return (
    <div className="min-w-0" data-hub-work-row={item.id}>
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
        <p className="ps-7 pe-2 pb-1 text-ui-xs text-pretty wrap-anywhere text-muted-foreground">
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
  return (
    <div className="min-w-0">
      <button
        type="button"
        aria-expanded={open}
        className={cn(ROW_CLASS_NAME, ROW_BUTTON_CLASS_NAME, "flex-wrap")}
        onClick={() => setOpen(!open)}
      >
        <ChatBubbleIcon aria-hidden className="size-3.5 shrink-0" />
        <span>{t("workspace:hubThreadCount", { count: items.length })}</span>
        {waiting > 0 ? (
          <span className="text-ui-xs text-status-waiting">
            {t("workspace:hubThreadsWaiting", { count: waiting })}
          </span>
        ) : null}
        {failed > 0 ? (
          <span className="text-ui-xs text-status-failure">
            {t("workspace:hubThreadsFailed", { count: failed })}
          </span>
        ) : null}
        {working > 0 ? (
          <span className="text-ui-xs">{t("workspace:hubThreadsWorking", { count: working })}</span>
        ) : null}
        <DisclosureChevron open={open} className="size-3.5 shrink-0" />
      </button>
      <DisclosureRegion open={open}>
        <div className="ms-3 flex flex-col border-s border-[color:var(--color-border-light)] ps-2">
          {items.map((item) => (
            <HubWorkItemRow key={item.id} item={item} onOpenThread={onOpenThread} />
          ))}
        </div>
      </DisclosureRegion>
    </div>
  );
}
