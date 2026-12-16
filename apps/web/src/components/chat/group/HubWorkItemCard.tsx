import type { HubWorkItem, ThreadId } from "@synara/contracts";
import { DisclosureRegion } from "~/components/ui/DisclosureRegion";
import { DisclosureChevron } from "~/components/ui/DisclosureChevron";
import { IconButton } from "~/components/ui/icon-button";
import { Button } from "~/components/ui/button";
import { useState } from "react";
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
    dotClass: "bg-status-working/70",
    textClass: "text-status-working",
  },
  starting: {
    label: "Starting",
    dotClass: "bg-status-working",
    textClass: "text-status-working",
    pulse: true,
  },
  working: {
    label: "Working",
    dotClass: "bg-status-working",
    textClass: "text-status-working",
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
    dotClass: "bg-status-review",
    textClass: "text-status-review",
  },
  failed: {
    label: "Failed",
    dotClass: "bg-status-failure",
    textClass: "text-status-failure",
  },
  cancelled: {
    label: "Cancelled",
    dotClass: "bg-[var(--color-text-foreground-tertiary)]",
    textClass: "text-[var(--color-text-foreground-tertiary)]",
  },
};

export function HubWorkItemCard({
  item,
  onOpenThread,
}: {
  item: HubWorkItem;
  onOpenThread?: ((threadId: ThreadId) => void) | undefined;
}) {
  const { t } = useTranslation();

  const [expanded, setExpanded] = useState(false);
  const workerThreadId = item.workerThreadId;
  const hasDetails = Boolean(item.progress?.steps.length || item.progress?.summary);
  const statePresentation = STATE_PRESENTATION[item.state];
  return (
    <article
      className="rounded-xl border border-border bg-card px-3 py-2 shadow-[var(--app-elevated-shadow)]"
      aria-label={t("workspace:work", { value0: item.title })}
    >
      <div className="flex items-center gap-2">
        {hasDetails ? (
          <IconButton
            className="flex size-5 shrink-0 items-center justify-center text-muted-foreground"
            onClick={() => setExpanded(!expanded)}
            label={t("workspace:progressFor", {
              value0: expanded ? t("chat:hide") : t("chat:show"),
              value1: item.title,
            })}
            aria-expanded={expanded}
          >
            <DisclosureChevron open={expanded} className="size-3" />
          </IconButton>
        ) : null}
        {workerThreadId && onOpenThread ? (
          <Button
            variant="ghost"
            size="sm"
            className="h-auto min-w-0 flex-1 justify-start truncate p-0 text-left text-ui font-medium hover:bg-transparent hover:underline"
            onClick={() => onOpenThread(workerThreadId)}
          >
            {item.title}
          </Button>
        ) : (
          <p className="min-w-0 flex-1 truncate text-ui font-medium">{item.title}</p>
        )}
        <span
          className={cn(
            "inline-flex shrink-0 items-center gap-1.5 text-ui-xs font-medium",
            statePresentation.textClass,
          )}
        >
          <span
            className={cn(
              "block size-2 shrink-0 rounded-full",
              statePresentation.dotClass,
              statePresentation.pulse && "motion-safe:animate-pulse",
            )}
            aria-hidden
          />
          <span>{statePresentation.label}</span>
        </span>
      </div>
      {item.state === "queued" && item.queueReason ? (
        <p className="mt-1 text-ui-sm text-muted-foreground">{item.queueReason}</p>
      ) : null}
      <DisclosureRegion open={hasDetails && expanded}>
        {item.progress?.summary ? (
          <p className="mt-2 text-ui-sm text-muted-foreground">{item.progress.summary}</p>
        ) : null}
        {item.progress?.steps.length ? (
          <TaskProgressSteps steps={item.progress.steps} className="mt-1" />
        ) : null}
      </DisclosureRegion>
      {item.resultSummary ? (
        <p className="mt-1 whitespace-pre-wrap text-ui-sm">{item.resultSummary}</p>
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
    <div className="flex flex-col gap-2">
      {items.map((item) => (
        <HubWorkItemCard key={item.id} item={item} onOpenThread={onOpenThread} />
      ))}
    </div>
  );
}
