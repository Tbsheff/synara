import type { HubWorkItem, ThreadId } from "@synara/contracts";
import { DisclosureRegion } from "~/components/ui/DisclosureRegion";
import { DisclosureChevron } from "~/components/ui/DisclosureChevron";
import { IconButton } from "~/components/ui/icon-button";
import { useState } from "react";
import { ArrowUpRightIcon } from "~/lib/icons";
import { cn } from "~/lib/utils";
import { TaskProgressSteps } from "../TaskProgressSteps";
import { useTranslation } from "~/i18n";

const STATE_PRESENTATION: Record<
  HubWorkItem["state"],
  {
    readonly label: string;
    readonly dotClass: string;
    readonly textClass: string;
    readonly pulse?: boolean;
  }
> = {
  queued: {
    label: "Queued",
    dotClass: "bg-muted-foreground/60",
    textClass: "text-muted-foreground",
  },
  starting: {
    label: "Starting",
    dotClass: "bg-status-working",
    textClass: "text-muted-foreground",
    pulse: true,
  },
  working: {
    label: "Working",
    dotClass: "bg-status-working",
    textClass: "text-muted-foreground",
    pulse: true,
  },
  waiting: {
    label: "Waiting on you",
    dotClass: "bg-status-waiting",
    textClass: "text-status-waiting",
  },
  idle: {
    label: "Idle",
    dotClass: "border-[1.5px] border-[var(--color-text-foreground-tertiary)] bg-transparent",
    textClass: "text-muted-foreground",
  },
  completed: {
    label: "Completed",
    dotClass: "bg-muted-foreground/60",
    textClass: "text-muted-foreground",
  },
  failed: {
    label: "Failed",
    dotClass: "bg-status-failure",
    textClass: "text-status-failure",
  },
  cancelled: {
    label: "Cancelled",
    dotClass: "bg-[var(--color-text-foreground-tertiary)]",
    textClass: "text-muted-foreground",
  },
};

function HubWorkItemTitle({
  title,
  workerThreadId,
  onOpenThread,
}: {
  title: string;
  workerThreadId: ThreadId | null;
  onOpenThread?: ((threadId: ThreadId) => void) | undefined;
}) {
  if (workerThreadId && onOpenThread) {
    return (
      <button
        type="button"
        className="group/task-link col-start-2 flex min-h-7 w-fit max-w-full min-w-0 cursor-pointer items-start gap-1 rounded-md px-1.5 py-1 text-left text-ui leading-5 font-medium text-foreground transition-[background-color,color] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] hover:bg-[var(--color-background-button-secondary-hover)] active:bg-[var(--color-background-button-secondary,var(--muted))] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--color-border-focus,var(--ring))]"
        onClick={() => onOpenThread(workerThreadId)}
      >
        <span
          className="line-clamp-3 min-w-0 wrap-anywhere underline decoration-border-strong decoration-1 underline-offset-[3px] transition-[text-decoration-color] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] group-hover/task-link:decoration-foreground/60"
          title={title}
        >
          {title}
        </span>
        <ArrowUpRightIcon
          aria-hidden
          className="mt-[3px] size-3.5 shrink-0 text-muted-foreground/80 transition-[color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] group-hover/task-link:translate-x-[0.5px] group-hover/task-link:-translate-y-[0.5px] group-hover/task-link:text-foreground motion-reduce:transform-none"
        />
      </button>
    );
  }
  return (
    <p className="col-start-2 flex min-h-7 min-w-0 items-start px-1.5 py-1 text-ui leading-5 text-foreground/75">
      <span className="line-clamp-3 min-w-0 wrap-anywhere" title={title}>
        {title}
      </span>
    </p>
  );
}

export function HubWorkItemCard({
  item,
  onOpenThread,
}: {
  item: HubWorkItem;
  onOpenThread?: ((threadId: ThreadId) => void) | undefined;
}) {
  const { t } = useTranslation();

  const [expanded, setExpanded] = useState(false);
  const hasDetails = Boolean(item.progress?.steps.length || item.progress?.summary);
  const statePresentation = STATE_PRESENTATION[item.state];
  return (
    <article className="min-w-0 py-0.5" aria-label={t("workspace:work", { value0: item.title })}>
      <div className="grid min-w-0 grid-cols-[1.75rem_minmax(0,1fr)_auto] items-start gap-0.5">
        {hasDetails ? (
          <IconButton
            size="icon-sm"
            className="size-7 shrink-0 rounded-md text-muted-foreground sm:size-7"
            onClick={() => setExpanded(!expanded)}
            label={t("workspace:progressFor", {
              value0: expanded ? t("chat:hide") : t("chat:show"),
              value1: item.title,
            })}
            aria-expanded={expanded}
          >
            <DisclosureChevron open={expanded} className="size-3.5" />
          </IconButton>
        ) : null}
        <HubWorkItemTitle
          title={item.title}
          workerThreadId={item.workerThreadId}
          onOpenThread={onOpenThread}
        />
        <span
          className={cn(
            "inline-flex min-h-7 shrink-0 items-center gap-1.5 whitespace-nowrap pr-1 pl-2 text-ui-xs",
            statePresentation.textClass,
          )}
        >
          <span
            className={cn(
              "block size-1.5 shrink-0 rounded-full",
              statePresentation.dotClass,
              statePresentation.pulse && "motion-safe:animate-pulse",
            )}
            aria-hidden
          />
          <span>{statePresentation.label}</span>
        </span>
      </div>
      {item.state === "queued" && item.queueReason ? (
        <p className="pr-2 pb-1 pl-9 text-ui-sm leading-5 wrap-anywhere text-muted-foreground">
          {item.queueReason}
        </p>
      ) : null}
      <DisclosureRegion open={hasDetails && expanded}>
        <div className="pr-2 pb-1">
          {item.progress?.summary ? (
            <p className="pl-9 text-ui-sm leading-5 wrap-anywhere text-muted-foreground">
              {item.progress.summary}
            </p>
          ) : null}
          {item.progress?.steps.length ? (
            <TaskProgressSteps
              variant="inline"
              steps={item.progress.steps}
              {...(item.progress?.summary ? { className: "mt-1" } : {})}
            />
          ) : null}
        </div>
      </DisclosureRegion>
      {item.resultSummary ? (
        <p className="pr-2 pb-1 pl-9 whitespace-pre-wrap text-ui-sm leading-5 wrap-anywhere text-muted-foreground">
          {item.resultSummary}
        </p>
      ) : null}
    </article>
  );
}

export function HubWorkItemCards({
  items,
  onOpenThread,
}: {
  items: readonly HubWorkItem[];
  onOpenThread?: ((threadId: ThreadId) => void) | undefined;
}) {
  return (
    <div className="flex flex-col gap-1">
      {items.map((item) => (
        <HubWorkItemCard key={item.id} item={item} onOpenThread={onOpenThread} />
      ))}
    </div>
  );
}
