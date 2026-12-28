import type { MessageId } from "@synara/contracts";
import { type ReactNode, useId } from "react";

import { useTranslation } from "~/i18n";
import { ChevronRightIcon } from "~/lib/icons";
import { cn } from "~/lib/utils";
import "./HubThread.css";
import { HubThreadChecklist } from "./HubThreadChecklist";
import type { HubThreadCoordinatorGroup } from "./HubThreadTranscript.logic";

function useDisclosureLabel(group: HubThreadCoordinatorGroup): string {
  const { t } = useTranslation();
  const from = group.messageIds.length;
  const sent = group.sent.length;
  if (from === 1 && sent === 0) return t("workspace:hubThreadFromCoordinator");
  if (from === 1 && sent === 1) return t("workspace:hubThreadFromAndSent");
  const fromLabel = t("workspace:hubThreadFromCount", { count: from });
  return sent === 0
    ? fromLabel
    : t("workspace:hubThreadFromAndSentCounts", {
        from: fromLabel,
        sent: t("workspace:hubThreadSentCount", { count: sent }),
      });
}

export interface HubThreadCoordinatorMessage {
  readonly id: MessageId;
  readonly text: string;
  readonly attachments: ReactNode;
  readonly actions: ReactNode;
}

export function HubThreadCoordinatorRow({
  group,
  messages,
  open,
  onToggle,
  onViewCoordinator,
}: {
  readonly group: HubThreadCoordinatorGroup;
  readonly messages: readonly HubThreadCoordinatorMessage[];
  readonly open: boolean;
  readonly onToggle: () => void;
  readonly onViewCoordinator: () => void;
}) {
  const { t } = useTranslation();
  const bodyId = useId();
  const label = useDisclosureLabel(group);

  return (
    <div data-testid="hub-thread-coordinator-row" className="flex flex-col">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? bodyId : undefined}
        onClick={onToggle}
        className={cn(
          "hub-focus -mx-1.5 -mt-1.5 flex cursor-pointer items-start gap-1 rounded-[8px] px-1.5 py-[5.5px] text-start hub-thread-sm text-hub-ink-2",
          !open && "-mb-1.5",
        )}
      >
        <span className="min-w-0">{label}</span>
        <ChevronRightIcon
          aria-hidden
          className={cn(
            "mt-[2.5px] size-3 shrink-0 transition-transform duration-[60ms] ease-[cubic-bezier(0.4,0,0.2,1)] motion-reduce:transition-none",
            open ? "rotate-90" : "rtl:rotate-180",
          )}
        />
      </button>
      {open ? (
        <div id={bodyId} className="flex flex-col gap-[13px] pt-1.5 hub-thread-sm text-hub-ink-2">
          {messages.map((message, index) => (
            <div key={message.id} className="group group/coordinator-message relative">
              {index === 0 ? (
                <p className="hub-thread-xs mb-1">{t("workspace:hubThreadFromCoordinator")}</p>
              ) : null}
              {message.attachments}
              <p dir="auto" className="whitespace-pre-wrap break-words">
                {message.text}
              </p>
              <div className="absolute end-0 -top-1 bg-hub-bg ps-2 opacity-0 group-focus-within/coordinator-message:opacity-100 group-hover/coordinator-message:opacity-100">
                {message.actions}
              </div>
            </div>
          ))}
          {group.sent.map((report, index) => (
            <div key={report}>
              {index === 0 ? (
                <p className="hub-thread-xs mb-1">{t("workspace:hubThreadSentToCoordinator")}</p>
              ) : null}
              <p dir="auto" className="whitespace-pre-wrap break-words">
                {report}
              </p>
            </div>
          ))}
          <button
            type="button"
            onClick={onViewCoordinator}
            className="hub-focus cursor-pointer self-start rounded-[2px] hub-thread-xs text-hub-link underline decoration-[color-mix(in_srgb,currentColor_40%,transparent)] underline-offset-[3px] hover:decoration-current"
          >
            {t("workspace:hubThreadViewCoordinator")}
          </button>
        </div>
      ) : null}
      {group.steps.length > 0 ? (
        <div className="mt-7">
          <HubThreadChecklist steps={group.steps} />
        </div>
      ) : null}
    </div>
  );
}
