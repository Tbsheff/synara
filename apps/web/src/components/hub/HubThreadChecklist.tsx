import type { HubWorkProgressStep } from "@synara/contracts";

import { useTranslation } from "~/i18n";
import { cn } from "~/lib/utils";
import { HubStatusIcon } from "./HubStatusIcon";

const STEP_LABEL_KEYS: Record<HubWorkProgressStep["status"], string> = {
  completed: "workspace:hubThreadStepDone",
  inProgress: "workspace:hubThreadStepInProgress",
  pending: "workspace:hubThreadStepPending",
};

function StepIcon({ status }: { readonly status: HubWorkProgressStep["status"] }) {
  if (status === "completed") return <HubStatusIcon state="resolved" className="mt-0.5" />;
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      aria-hidden
      className="mt-0.5 size-4 shrink-0 text-hub-ink-2"
    >
      <circle cx="8" cy="8" r="6.25" opacity="0.6" />
      {status === "inProgress"
        ? [5.25, 8, 10.75].map((cx) => (
            <circle key={cx} cx={cx} cy="8" r="0.85" fill="currentColor" stroke="none" />
          ))
        : null}
    </svg>
  );
}

export function HubThreadChecklist({ steps }: { readonly steps: readonly HubWorkProgressStep[] }) {
  const { t } = useTranslation();
  return (
    <ul
      aria-label={t("workspace:hubThreadChecklist")}
      data-testid="hub-thread-checklist"
      className="m-0 flex list-none flex-col gap-2 rounded-[12px] bg-hub-fill p-3.5 text-hub text-hub-ink"
    >
      {steps.map((step) => (
        <li key={step.id} className="flex gap-3">
          <StepIcon status={step.status} />
          <span className="sr-only">{t(STEP_LABEL_KEYS[step.status])}</span>
          <span
            className={cn(
              "min-w-0 flex-1 break-words",
              step.status === "completed" &&
                "text-hub-ink-2 line-through decoration-[color-mix(in_srgb,currentColor_60%,transparent)]",
            )}
          >
            {step.text}
          </span>
        </li>
      ))}
    </ul>
  );
}
