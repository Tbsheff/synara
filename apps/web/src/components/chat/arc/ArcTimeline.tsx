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

export function ArcTimeline({
  items,
  renderDetail,
  className,
}: {
  readonly items: ReadonlyArray<ArcTimelineItem>;
  readonly renderDetail?: (text: string) => ReactNode;
  readonly className?: string;
}) {
  return (
    <ol className={cn(styles.list, className)}>
      {items.map((item, index) => {
        const accent = item.tone && item.tone !== "neutral" ? toneColor(item.tone) : undefined;
        return (
          <li key={`${item.title}:${index}`} className={styles.item}>
            <span className={styles.rail} aria-hidden="true" />
            <span className={styles.dotWrap} aria-hidden="true">
              {item.status === "done" ? (
                <span className={styles.dotDone}>
                  <CheckIcon className="size-2.5" strokeWidth={2.5} />
                </span>
              ) : item.status === "failed" ? (
                <span className={styles.dotFailed}>
                  <XIcon className="size-2.5" strokeWidth={2.5} />
                </span>
              ) : item.status === "current" ? (
                <span className={styles.dotCurrent}>
                  <span className={styles.dotCurrentCore} />
                </span>
              ) : (
                <span className={styles.dot} style={accent ? { background: accent } : undefined} />
              )}
            </span>
            <div className={styles.body}>
              <div className={styles.head}>
                <span
                  className={cn(
                    styles.title,
                    item.status === "current" && styles.titleCurrent,
                    item.status === "pending" && styles.titlePending,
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
            </div>
          </li>
        );
      })}
    </ol>
  );
}
