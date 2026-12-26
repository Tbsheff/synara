import type { InlineVisualTone } from "@synara/contracts";
import type { ReactNode } from "react";

import { CheckIcon, XIcon } from "~/lib/icons";
import { cn } from "~/lib/utils";
import { toneColor } from "../InlineVisualSurface";
import styles from "./ArcTimeline.module.css";

export interface ArcTimelineItem {
  readonly title: string;
  readonly timestamp?: string | undefined;
  readonly detail?: string | undefined;
  readonly status?: "done" | "current" | "pending" | "failed" | undefined;
  readonly tone?: InlineVisualTone | undefined;
  readonly meta?: string | undefined;
}

function TimelineDot({
  status,
  accent,
}: {
  readonly status: ArcTimelineItem["status"];
  readonly accent: string | undefined;
}) {
  if (status === "done") {
    return (
      <span key="done" className={styles.dotDone}>
        <CheckIcon className="size-2.5" strokeWidth={2.5} />
      </span>
    );
  }
  if (status === "failed") {
    return (
      <span key="failed" className={styles.dotFailed}>
        <XIcon className="size-2.5" strokeWidth={2.5} />
      </span>
    );
  }
  if (status === "current") {
    return (
      <span key="current" className={styles.dotCurrent}>
        <span className={styles.dotCurrentCore} />
      </span>
    );
  }
  return (
    <span
      key="pending"
      className={styles.dot}
      style={accent ? { background: accent } : undefined}
    />
  );
}

export function ArcTimeline({
  items,
  renderDetail,
  activeIndex,
  onSelectIndex,
  className,
}: {
  readonly items: ReadonlyArray<ArcTimelineItem>;
  readonly renderDetail?: (text: string) => ReactNode;
  readonly activeIndex?: number | undefined;
  readonly onSelectIndex?: ((index: number) => void) | undefined;
  readonly className?: string;
}) {
  return (
    <ol className={cn(styles.list, className)}>
      {items.map((item, index) => {
        const accent = item.tone && item.tone !== "neutral" ? toneColor(item.tone) : undefined;
        const isCurrent =
          activeIndex !== undefined ? index === activeIndex : item.status === "current";
        const body = (
          <>
            <div className={styles.head}>
              <span
                className={cn(
                  styles.title,
                  !onSelectIndex && item.status === "current" && styles.titleCurrent,
                  item.status === "pending" &&
                    (onSelectIndex ? "text-muted-foreground" : styles.titlePending),
                )}
              >
                {item.title}
              </span>
              {item.timestamp ? <span className={styles.timestamp}>{item.timestamp}</span> : null}
              {item.meta ? <span className={styles.meta}>{item.meta}</span> : null}
            </div>
            {item.detail ? (
              <div className={styles.detail}>
                {renderDetail ? renderDetail(item.detail) : item.detail}
              </div>
            ) : null}
          </>
        );
        return (
          <li
            key={`${item.title}:${index}`}
            className={styles.item}
            aria-current={isCurrent ? "step" : undefined}
          >
            <span className={styles.rail} aria-hidden="true" />
            <span className={styles.dotWrap} aria-hidden="true">
              <TimelineDot status={item.status} accent={accent} />
            </span>
            {onSelectIndex ? (
              <button
                type="button"
                onClick={() => onSelectIndex(index)}
                className={cn(
                  styles.body,
                  "-my-0.5 w-full cursor-pointer rounded-md px-1.5 py-0.5 text-left transition-colors duration-100 hover:bg-[var(--visual-surface-hover)] focus-visible:outline-2 focus-visible:outline-[var(--ring)]",
                )}
              >
                {body}
              </button>
            ) : (
              <div className={styles.body}>{body}</div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
