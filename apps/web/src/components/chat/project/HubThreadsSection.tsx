import type { ReactNode } from "react";

import "~/components/hub/threads.css";
import { useTranslation } from "~/i18n";
import { ChevronDownIcon } from "~/lib/icons";
import { cn } from "~/lib/utils";

const HEAD_LABEL_CLASS = "flex min-w-0 items-center gap-1 text-hub font-hub-label text-hub-ink-2";

export function HubThreadsSection({
  id,
  label,
  count,
  open,
  waiting,
  onToggle,
  testId,
  children,
}: {
  readonly id: string;
  readonly label: string;
  readonly count?: number | undefined;
  readonly open: boolean;
  readonly waiting?: boolean | undefined;
  readonly onToggle?: (() => void) | undefined;
  readonly testId?: string | undefined;
  readonly children: ReactNode;
}) {
  const { t } = useTranslation();
  const heading = (
    <>
      <span className="truncate">{label}</span>
      {count === undefined ? null : (
        <>
          <span aria-hidden>·</span>
          <span className="tabular-nums">{count}</span>
        </>
      )}
    </>
  );
  return (
    <section
      aria-label={label}
      data-hub-thread-bucket={id}
      data-testid={testId}
      className={cn("group/bucket", !open && "pb-0.5")}
    >
      <div className="hub-threads-head">
        <div className="hub-threads-head-ground relative pt-4 group-first/bucket:pt-2.5">
          <h4 className="flex h-7 items-center ps-5 pe-5">
            {onToggle ? (
              <button
                type="button"
                aria-expanded={open}
                onClick={onToggle}
                className={cn(
                  HEAD_LABEL_CLASS,
                  "hub-focus -ms-[9px] h-7 cursor-pointer rounded-[8px] px-[9px]",
                )}
              >
                {heading}
                {waiting && !open ? (
                  <span className="sr-only">{t("workspace:hubSectionWaiting")}</span>
                ) : null}
                <span
                  aria-hidden
                  data-open={open}
                  className="hub-threads-chevron grid size-2.5 shrink-0 place-items-center"
                >
                  <ChevronDownIcon className="-m-[1.5px] size-[13px]" strokeWidth={2.25} />
                </span>
              </button>
            ) : (
              <span className={HEAD_LABEL_CLASS}>{heading}</span>
            )}
            {waiting && !open ? (
              <span aria-hidden className="hub-threads-head-dot ms-auto size-1.5 rounded-full" />
            ) : null}
          </h4>
        </div>
      </div>
      {open ? children : null}
    </section>
  );
}
