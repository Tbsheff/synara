import type { HubWorkItem, ThreadId } from "@synara/contracts";

import type { GroupThreadSectionId } from "~/components/chat/project/groupOverview.logic";
import { HubMenuPopup } from "~/components/hub/HubMenuPopup";
import {
  HubThreadPreview,
  HubThreadWorkPreview,
  useHubThreadState,
} from "~/components/hub/HubConversationThreadPreview";
import type { HubStatus } from "~/components/hub/HubStatusIcon";
import { Menu, MenuItem, MenuTrigger } from "~/components/ui/menu";
import { LiveStatusSpinner } from "~/components/ui/spinner";
import { useTranslation } from "~/i18n";
import { CentralIcon } from "~/lib/central-icons";
import { CircleCheckIcon } from "~/lib/icons";
import { cn } from "~/lib/utils";
import "~/components/hub/hubConversation.css";
import { HUB_WORK_STATE_PRESENTATION } from "./HubWorkItemCard";

const STATE_TEXT_CLASS_NAME: Partial<Record<HubWorkItem["state"], string>> = {
  waiting: "text-hub-waiting",
  failed: "text-hub-danger",
};

const PREVIEW_STATE: Record<HubWorkItem["state"], HubStatus> = {
  queued: "queued",
  starting: "working",
  working: "working",
  waiting: "waiting",
  idle: "idle",
  completed: "review",
  failed: "failed",
  cancelled: "idle",
};

const MAX_STEP_DOTS = 4;

export function HubWorkState({ state }: { readonly state: HubWorkItem["state"] }) {
  const { t } = useTranslation();
  const running = state === "working" || state === "starting";
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-hub-sm tabular-nums",
        STATE_TEXT_CLASS_NAME[state] ?? "text-hub-ink-2",
      )}
    >
      {running ? <LiveStatusSpinner className="size-3 shrink-0" /> : null}
      {t(HUB_WORK_STATE_PRESENTATION[state].labelKey)}
    </span>
  );
}

function previewState(
  workState: HubWorkItem["state"],
  threadState: GroupThreadSectionId | null,
): HubStatus {
  if (threadState === "resolved") return threadState;
  const workEnded = workState === "completed" || workState === "idle" || workState === "cancelled";
  return workEnded && threadState ? threadState : PREVIEW_STATE[workState];
}

function reasonWithoutThread(item: HubWorkItem): string | null {
  if (item.workerThreadId !== null) return null;
  if (item.state === "queued") return item.queueReason;
  return item.state === "failed" ? (item.resultSummary ?? item.queueReason) : null;
}

export type HubWorkLinePlacement = "above" | "below";

function HubThreadCurve({ placement }: { readonly placement: HubWorkLinePlacement }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 12 12"
      data-placement={placement}
      className="hub-work-line__curve"
    >
      <path d="M.5 12V8.5a8 8 0 0 1 8-8H12" />
    </svg>
  );
}

function HubStepDots({ item }: { readonly item: HubWorkItem }) {
  const { t } = useTranslation();
  const steps = item.progress?.steps ?? [];
  if (steps.length === 0) return null;
  const done = steps.filter((step) => step.status === "completed").length;
  const dots = Math.min(steps.length, MAX_STEP_DOTS);
  const filled = done === steps.length ? dots : Math.floor((done / steps.length) * dots);
  const current = steps.find((step) => step.status !== "completed");
  return (
    <span className="hub-work-line__dots">
      {Array.from({ length: dots }, (_, index) => (
        <span key={index} aria-hidden data-done={index < filled || undefined} />
      ))}
      <span className="sr-only">
        {current
          ? t("workspace:hubStepProgress", {
              step: done + 1,
              total: steps.length,
              text: current.text,
            })
          : t("workspace:hubStepsDone", { count: steps.length })}
      </span>
    </span>
  );
}

export function HubWorkItemRow({
  item,
  placement,
  onOpenThread,
}: {
  readonly item: HubWorkItem;
  readonly placement: HubWorkLinePlacement;
  readonly onOpenThread?: ((threadId: ThreadId) => void) | undefined;
}) {
  const { t } = useTranslation();
  const { workerThreadId } = item;
  const threadState = useHubThreadState(workerThreadId, item.state);
  const resolved = threadState === "resolved";
  const reason = reasonWithoutThread(item);
  const content = (
    <>
      <CentralIcon name="bubble-5" className="size-3.5 shrink-0" />
      <span className="truncate" title={workerThreadId ? undefined : item.title}>
        {item.title}
      </span>
      {resolved ? (
        <>
          <CircleCheckIcon aria-hidden className="size-3 shrink-0" />
          <span className="sr-only">{t("workspace:hubStateResolved")}</span>
        </>
      ) : (
        <>
          <HubStepDots item={item} />
          {item.state === "completed" ? (
            <span className="sr-only">{t("workspace:hubWorkState_completed")}</span>
          ) : (
            <HubWorkState state={item.state} />
          )}
        </>
      )}
    </>
  );
  return (
    <div className="hub-work-line" data-hub-work-row={item.id}>
      <HubThreadCurve placement={placement} />
      <div className="min-w-0">
        {workerThreadId && onOpenThread ? (
          <HubThreadPreview
            label={item.title}
            trigger={
              <button
                type="button"
                className="hub-work-line__link hub-focus"
                onClick={() => onOpenThread(workerThreadId)}
              >
                {content}
              </button>
            }
          >
            <HubThreadWorkPreview
              threadId={workerThreadId}
              title={item.title}
              state={previewState(item.state, threadState)}
              summary={item.resultSummary ?? item.progress?.summary ?? null}
              onOpenThread={onOpenThread}
            />
          </HubThreadPreview>
        ) : (
          <div className="hub-work-line__link">{content}</div>
        )}
        {reason ? <p className="hub-work-line__reason">{reason}</p> : null}
      </div>
    </div>
  );
}

function HubThreadMenuRow({
  item,
  onOpenThread,
}: {
  readonly item: HubWorkItem;
  readonly onOpenThread?: ((threadId: ThreadId) => void) | undefined;
}) {
  const { t } = useTranslation();
  const { workerThreadId } = item;
  const resolved = useHubThreadState(workerThreadId, item.state) === "resolved";
  const reason = reasonWithoutThread(item);
  const Icon = resolved ? (
    <CircleCheckIcon aria-hidden className="-ms-1 size-4 shrink-0 text-hub-ink-2" />
  ) : (
    <CentralIcon name="bubble-5" className="-ms-1 size-4 shrink-0 text-hub-ink-2" />
  );
  return (
    <MenuItem
      data-hub-work-row={item.id}
      disabled={!workerThreadId || !onOpenThread}
      className={reason ? "items-start" : undefined}
      onClick={() => {
        if (workerThreadId) onOpenThread?.(workerThreadId);
      }}
    >
      {Icon}
      <span className="min-w-0 flex-1">
        <span className="block truncate" title={item.title}>
          {item.title}
        </span>
        {reason ? (
          <span className="block text-hub-sm font-normal text-pretty wrap-anywhere text-hub-ink-2">
            {reason}
          </span>
        ) : null}
      </span>
      {resolved ? (
        <span className="sr-only">{t("workspace:hubStateResolved")}</span>
      ) : item.state === "completed" ? (
        <span className="sr-only">{t("workspace:hubWorkState_completed")}</span>
      ) : (
        <HubWorkState state={item.state} />
      )}
    </MenuItem>
  );
}

export function HubWorkItemRows({
  items,
  placement,
  onOpenThread,
}: {
  readonly items: readonly HubWorkItem[];
  readonly placement: HubWorkLinePlacement;
  readonly onOpenThread?: ((threadId: ThreadId) => void) | undefined;
}) {
  const { t } = useTranslation();
  if (items.length === 1) {
    return <HubWorkItemRow item={items[0]!} placement={placement} onOpenThread={onOpenThread} />;
  }
  const count = (state: HubWorkItem["state"]) =>
    items.filter((item) => item.state === state).length;
  const waiting = count("waiting");
  const failed = count("failed");
  return (
    <div className="hub-work-line">
      <HubThreadCurve placement={placement} />
      <Menu>
        <MenuTrigger render={<button type="button" className="hub-work-line__link hub-focus" />}>
          <CentralIcon name="chat-bubbles" className="size-3.5 shrink-0" />
          <span className="tabular-nums">
            {t("workspace:hubThreadCount", { count: items.length })}
          </span>
          {waiting > 0 ? <span>{t("workspace:hubThreadsWaiting", { count: waiting })}</span> : null}
          {failed > 0 ? <span>{t("workspace:hubThreadsFailed", { count: failed })}</span> : null}
        </MenuTrigger>
        <HubMenuPopup align="start" className="w-auto">
          {items.map((item) => (
            <HubThreadMenuRow key={item.id} item={item} onOpenThread={onOpenThread} />
          ))}
        </HubMenuPopup>
      </Menu>
    </div>
  );
}
