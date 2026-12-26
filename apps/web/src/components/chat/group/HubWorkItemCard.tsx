import type { HubWorkItem, ThreadId } from "@synara/contracts";
import { DisclosureRegion } from "~/components/ui/DisclosureRegion";
import { DisclosureChevron } from "~/components/ui/DisclosureChevron";
import { IconButton } from "~/components/ui/icon-button";
import { useState } from "react";
import {
  ArrowUpRightIcon,
  ChatBubbleIcon,
  CheckIcon,
  CircleAlertIcon,
  CircleDashedIcon,
} from "~/lib/icons";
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
    pillClass: "text-[var(--color-text-foreground-tertiary,var(--muted-foreground))]",
  },
  starting: {
    labelKey: "workspace:hubWorkState_starting",
    dotClass: "bg-status-working",
    pillClass: "bg-status-working/10 text-status-working",
    pulse: true,
  },
  working: {
    labelKey: "workspace:hubWorkState_working",
    dotClass: "bg-status-working",
    pillClass: "bg-status-working/10 text-status-working",
    pulse: true,
  },
  waiting: {
    labelKey: "workspace:hubWorkState_waiting",
    dotClass: "bg-status-waiting",
    pillClass: "bg-status-waiting/12 text-status-waiting",
  },
  idle: {
    labelKey: "workspace:hubWorkState_idle",
    dotClass:
      "border-[1.5px] border-[var(--color-text-foreground-tertiary,var(--muted-foreground))] bg-transparent",
    pillClass: "text-muted-foreground",
  },
  completed: {
    labelKey: "workspace:hubWorkState_completed",
    dotClass: "bg-status-success",
    pillClass: "text-muted-foreground",
    showCheck: true,
  },
  failed: {
    labelKey: "workspace:hubWorkState_failed",
    dotClass: "bg-status-failure",
    pillClass: "bg-status-failure/10 text-status-failure",
  },
  cancelled: {
    labelKey: "workspace:hubWorkState_cancelled",
    dotClass: "bg-[var(--color-text-foreground-tertiary,var(--muted-foreground))]",
    pillClass: "text-[var(--color-text-foreground-tertiary,var(--muted-foreground))]",
  },
};

function HubWorkItemLeading({
  hasDetails,
  expanded,
  isClickable,
  state,
  title,
  onToggle,
}: {
  hasDetails: boolean;
  expanded: boolean;
  isClickable: boolean;
  state: HubWorkItem["state"];
  title: string;
  onToggle: () => void;
}) {
  const { t } = useTranslation();
  if (hasDetails) {
    return (
      <IconButton
        size="icon-sm"
        className="size-7 shrink-0 rounded-lg text-muted-foreground transition-[background-color,color,transform] duration-150 ease-out motion-reduce:transition-none hover:bg-[var(--color-background-elevated-secondary)] hover:text-foreground motion-safe:active:scale-[0.96] sm:size-7"
        onClick={onToggle}
        label={t("workspace:progressFor", {
          value0: expanded ? t("chat:hide") : t("chat:show"),
          value1: title,
        })}
        aria-expanded={expanded}
      >
        <DisclosureChevron open={expanded} className="size-3.5" />
      </IconButton>
    );
  }
  return (
    <span className="flex size-7 shrink-0 items-center justify-center" aria-hidden>
      {isClickable ? (
        <ChatBubbleIcon className="size-3.5 text-[var(--color-text-foreground-tertiary,var(--muted-foreground))] transition-colors duration-150 group-hover/workcard:text-muted-foreground" />
      ) : state === "failed" ? (
        <CircleAlertIcon className="size-3.5 text-status-failure/80" />
      ) : (
        <CircleDashedIcon className="size-3.5 text-[var(--color-text-foreground-tertiary,var(--muted-foreground))]" />
      )}
    </span>
  );
}

function HubWorkItemStatusPill({
  statePresentation,
}: {
  statePresentation: (typeof HUB_WORK_STATE_PRESENTATION)[HubWorkItem["state"]];
}) {
  const { t } = useTranslation();
  return (
    <span className="inline-flex min-h-7 shrink-0 items-center ps-1">
      <span
        className={cn(
          "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-ui-xs font-medium leading-4",
          statePresentation.pillClass,
        )}
      >
        {statePresentation.showCheck ? (
          <CheckIcon className="size-3 shrink-0 text-status-success" aria-hidden />
        ) : (
          <span
            className={cn(
              "block size-1.5 shrink-0 rounded-full",
              statePresentation.dotClass,
              statePresentation.pulse && "motion-safe:animate-pulse",
            )}
            aria-hidden
          />
        )}
        <span>{t(statePresentation.labelKey)}</span>
      </span>
    </span>
  );
}

function workCardTone(
  state: HubWorkItem["state"],
  isClickable: boolean,
): "warning" | "quiet" | undefined {
  if (state === "waiting") return "warning";
  return isClickable ? undefined : "quiet";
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
  const workerThreadId = item.workerThreadId;
  const isClickable = Boolean(workerThreadId && onOpenThread);
  const hasDetails = Boolean(item.progress?.steps.length || item.progress?.summary);
  const statePresentation = HUB_WORK_STATE_PRESENTATION[item.state];
  const title = (
    <span
      className={cn(
        "line-clamp-3 min-w-0 wrap-anywhere",
        isClickable &&
          "underline decoration-border-strong decoration-1 underline-offset-[3px] transition-[text-decoration-color] duration-150 group-hover/title:decoration-foreground/60",
      )}
      title={item.title}
    >
      {item.title}
    </span>
  );
  return (
    <article
      className="group/workcard hub-card min-w-0 rounded-xl px-2.5 py-2"
      data-interactive={isClickable ? "true" : undefined}
      data-tone={workCardTone(item.state, isClickable)}
      aria-label={t("workspace:work", { value0: item.title })}
    >
      <div className="grid min-w-0 grid-cols-[1.75rem_minmax(0,1fr)_auto] items-start gap-0.5">
        <HubWorkItemLeading
          hasDetails={hasDetails}
          expanded={expanded}
          isClickable={isClickable}
          state={item.state}
          title={item.title}
          onToggle={() => setExpanded(!expanded)}
        />
        {workerThreadId && onOpenThread ? (
          <button
            type="button"
            className="group/title col-start-2 flex min-h-7 min-w-0 cursor-pointer items-start gap-1 rounded-lg px-1.5 py-1 text-left text-ui font-medium leading-5 text-foreground transition-[background-color,color,transform] duration-150 ease-out motion-reduce:transition-none hover:bg-[var(--color-background-elevated-secondary)] motion-safe:active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--color-border-focus)]"
            onClick={() => onOpenThread(workerThreadId)}
          >
            {title}
            <ArrowUpRightIcon
              aria-hidden
              className="mt-[3px] size-3.5 shrink-0 text-[var(--color-text-foreground-tertiary)] transition-[color,transform] duration-150 ease-out motion-reduce:transition-none group-hover/workcard:translate-x-[1px] group-hover/workcard:-translate-y-[1px] group-hover/workcard:text-foreground group-hover/title:translate-x-[1px] group-hover/title:-translate-y-[1px] group-hover/title:text-foreground"
            />
          </button>
        ) : (
          <p className="col-start-2 flex min-h-7 min-w-0 items-center px-1.5 py-1 text-ui font-normal leading-5 text-muted-foreground">
            {title}
          </p>
        )}
        <HubWorkItemStatusPill statePresentation={statePresentation} />
      </div>
      {item.state === "queued" && item.queueReason ? (
        <p className="pt-0.5 pr-2 pb-0.5 pl-9 text-ui-sm leading-5 text-pretty wrap-anywhere text-muted-foreground">
          {item.queueReason}
        </p>
      ) : null}
      <DisclosureRegion open={hasDetails && expanded}>
        <div className="mt-2 border-t border-[var(--app-surface-divider)] pt-2 pr-2 pb-0.5">
          {item.progress?.summary ? (
            <p className="pl-9 text-ui-sm leading-5 text-pretty wrap-anywhere text-muted-foreground">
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
        <p className="pt-1 pr-2 pb-0.5 pl-9 whitespace-pre-wrap text-ui-sm leading-5 text-pretty wrap-anywhere text-muted-foreground">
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
    <div className="flex flex-col gap-2">
      {items.map((item) => (
        <HubWorkItemCard key={item.id} item={item} onOpenThread={onOpenThread} />
      ))}
    </div>
  );
}
