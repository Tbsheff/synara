import type { HubWorkItem, ThreadId } from "@synara/contracts";
import { DisclosureRegion } from "~/components/ui/DisclosureRegion";
import { DisclosureChevron } from "~/components/ui/DisclosureChevron";
import { IconButton } from "~/components/ui/icon-button";
import { useState } from "react";
import { cn } from "~/lib/utils";
import { TaskProgressSteps } from "../TaskProgressSteps";
import { useTranslation } from "~/i18n";

export const HUB_WORK_STATE_PRESENTATION: Record<
  HubWorkItem["state"],
  {
    readonly labelKey: `workspace:hubWorkState_${HubWorkItem["state"]}`;
    readonly dotClass: string;
    readonly pillClass: string;
    readonly pulse?: boolean;
    readonly showCheck?: boolean;
  }
> = {
  queued: {
    labelKey: "workspace:hubWorkState_queued",
    dotClass: "bg-[var(--color-text-foreground-tertiary,var(--muted-foreground))]",
    pillClass: "text-muted-foreground",
  },
  starting: {
    labelKey: "workspace:hubWorkState_starting",
    dotClass: "bg-muted-foreground",
    pillClass: "text-muted-foreground",
  },
  working: {
    labelKey: "workspace:hubWorkState_working",
    dotClass: "bg-muted-foreground",
    pillClass: "text-muted-foreground",
  },
  waiting: {
    labelKey: "workspace:hubWorkState_waiting",
    dotClass: "bg-status-waiting",
    pillClass: "text-status-waiting font-medium",
  },
  idle: {
    labelKey: "workspace:hubWorkState_idle",
    dotClass: "bg-muted-foreground",
    pillClass: "text-muted-foreground",
  },
  completed: {
    labelKey: "workspace:hubWorkState_completed",
    dotClass: "bg-muted-foreground",
    pillClass: "text-muted-foreground",
  },
  failed: {
    labelKey: "workspace:hubWorkState_failed",
    dotClass: "bg-status-failure",
    pillClass: "text-status-failure font-medium",
  },
  cancelled: {
    labelKey: "workspace:hubWorkState_cancelled",
    dotClass: "bg-muted-foreground",
    pillClass: "text-muted-foreground",
  },
};

export function HubWorkItemCard({
  item,
  onOpenThread,
  hideStatus,
}: {
  item: HubWorkItem;
  onOpenThread?: ((threadId: ThreadId) => void) | undefined;
  hideStatus?: boolean | undefined;
}) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const workerThreadId = item.workerThreadId;
  const isClickable = Boolean(workerThreadId && onOpenThread);
  const hasDetails = Boolean(item.progress?.steps.length || item.progress?.summary);
  const statePresentation = HUB_WORK_STATE_PRESENTATION[item.state];

  const titleNode = (
    <span className="line-clamp-2 min-w-0 wrap-anywhere" title={item.title}>
      {item.title}
    </span>
  );

  return (
    <article
      className={cn(
        "group/workcard min-w-0 rounded-lg px-2 py-1.5 transition-[background-color] duration-150 ease-out motion-reduce:transition-none",
        isClickable && "hover:bg-foreground/[0.04]",
      )}
      aria-label={t("workspace:work", { value0: item.title })}
    >
      <div className="flex min-w-0 items-start justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-start gap-1.5">
          {hasDetails ? (
            <IconButton
              size="icon-sm"
              className="mt-0.5 size-5 shrink-0 rounded-md text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground"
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
          {workerThreadId && onOpenThread ? (
            <button
              type="button"
              className="min-w-0 flex-1 cursor-pointer rounded-sm text-left text-ui font-normal leading-snug text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--color-border-focus)]"
              onClick={() => onOpenThread(workerThreadId)}
            >
              {titleNode}
            </button>
          ) : (
            <p className="min-w-0 flex-1 text-ui font-normal leading-snug text-foreground/85">
              {titleNode}
            </p>
          )}
        </div>
        {hideStatus ? null : (
          <span
            className={cn(
              "shrink-0 whitespace-nowrap pt-0.5 text-ui-xs leading-snug tabular-nums",
              statePresentation.pillClass,
            )}
          >
            {t(statePresentation.labelKey)}
          </span>
        )}
      </div>
      {item.state === "queued" && item.queueReason ? (
        <p className="mt-0.5 text-ui-sm leading-snug text-pretty wrap-anywhere text-muted-foreground">
          {item.queueReason}
        </p>
      ) : null}
      <DisclosureRegion open={hasDetails && expanded}>
        <div className="mt-2 border-t border-[var(--app-surface-divider)] pt-2">
          {item.progress?.summary ? (
            <p className="text-ui-sm leading-5 text-pretty wrap-anywhere text-muted-foreground">
              {item.progress.summary}
            </p>
          ) : null}
          {item.progress?.steps.length ? (
            <TaskProgressSteps
              variant="inline"
              steps={item.progress.steps}
              {...(item.progress?.summary ? { className: "mt-1.5" } : {})}
            />
          ) : null}
        </div>
      </DisclosureRegion>
      {item.resultSummary ? (
        <p className="mt-0.5 whitespace-pre-wrap text-ui-sm leading-snug text-pretty wrap-anywhere text-muted-foreground">
          {item.resultSummary}
        </p>
      ) : null}
    </article>
  );
}

export function HubWorkItemCards({
  items,
  onOpenThread,
  hideStatus,
}: {
  items: readonly HubWorkItem[];
  onOpenThread?: ((threadId: ThreadId) => void) | undefined;
  hideStatus?: boolean | undefined;
}) {
  return (
    <div className="flex flex-col gap-0.5">
      {items.map((item) => (
        <HubWorkItemCard
          key={item.id}
          item={item}
          onOpenThread={onOpenThread}
          hideStatus={hideStatus}
        />
      ))}
    </div>
  );
}
