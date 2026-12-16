import type { InlineVisualTone } from "@synara/contracts";

import { useTranslation } from "~/i18n";
import { ArrowDownIcon, ArrowUpIcon, MinusIcon } from "~/lib/icons";
import { cn } from "~/lib/utils";
import { toneTextClassName } from "../InlineVisualSurface";
import { ArcSparkline } from "./ArcSparkline";
import styles from "./ArcMetricStrip.module.css";

export interface ArcMetricItem {
  readonly label: string;
  readonly value: string;
  readonly detail?: string | undefined;
  readonly trend?: "up" | "down" | "flat" | undefined;
  readonly tone?: InlineVisualTone | undefined;
  readonly lead?: boolean | undefined;
  readonly sparkline?: ReadonlyArray<number> | undefined;
}

function MetricDetail({
  item,
  className,
}: {
  readonly item: ArcMetricItem;
  readonly className?: string;
}) {
  const { t } = useTranslation();
  const isCompactDelta =
    item.trend !== undefined &&
    (item.detail === undefined || item.detail.length <= 24) &&
    (item.tone === "success" || item.tone === "danger" || item.tone === "warning");

  return (
    <span
      className={cn(
        styles.detail,
        toneTextClassName(item.tone === "accent" ? undefined : item.tone),
        isCompactDelta && styles.detailBadge,
        isCompactDelta && item.tone === "success" && styles.badgeSuccess,
        isCompactDelta && item.tone === "danger" && styles.badgeDanger,
        isCompactDelta && item.tone === "warning" && styles.badgeWarning,
        className,
      )}
    >
      {item.trend === "up" ? (
        <ArrowUpIcon
          className="mt-[0.15em] size-3 shrink-0"
          strokeWidth={2}
          aria-label={t("computer:up")}
        />
      ) : item.trend === "down" ? (
        <ArrowDownIcon
          className="mt-[0.15em] size-3 shrink-0"
          strokeWidth={2}
          aria-label={t("computer:down")}
        />
      ) : item.trend === "flat" ? (
        <MinusIcon
          className="mt-[0.15em] size-3 shrink-0"
          strokeWidth={2}
          aria-label={t("chat:flat")}
        />
      ) : null}
      {item.detail ? <span className="min-w-0">{item.detail}</span> : null}
    </span>
  );
}

export function ArcMetricStrip({
  items,
  className,
}: {
  readonly items: ReadonlyArray<ArcMetricItem>;
  readonly className?: string;
}) {
  const lead = items.find((item) => item.lead);
  const rest = items.filter((item) => item !== lead);
  const rows = rest.some(
    (item) => item.detail || item.trend || (item.sparkline && item.sparkline.length >= 2),
  )
    ? 3
    : 2;

  return (
    <div className={cn(styles.root, className)}>
      {lead ? (
        <div className={styles.lead}>
          <span className={styles.label}>{lead.label}</span>
          <div className={styles.leadRow}>
            <span
              className={cn(
                styles.leadValue,
                lead.tone === "accent" && toneTextClassName("accent"),
              )}
            >
              {lead.value}
            </span>
            {lead.detail || lead.trend ? (
              <MetricDetail item={lead} className="max-w-[42ch]" />
            ) : null}
            {lead.sparkline && lead.sparkline.length >= 2 ? (
              <ArcSparkline
                data={lead.sparkline}
                label={lead.label}
                tone={lead.tone}
                height={30}
                className="ms-auto max-w-32"
              />
            ) : null}
          </div>
        </div>
      ) : null}
      {rest.length > 0 ? (
        <div className={styles.strip} data-count={rest.length}>
          {rest.map((item, index) => (
            <div
              key={`${item.label}:${index}`}
              className={styles.tile}
              style={{ gridRow: `span ${rows}` }}
            >
              <span className={styles.label}>{item.label}</span>
              <span
                className={cn(styles.value, item.tone === "accent" && toneTextClassName("accent"))}
              >
                {item.value}
              </span>
              {item.detail || item.trend || (item.sparkline && item.sparkline.length >= 2) ? (
                <div className="flex min-w-0 flex-col gap-1.5">
                  {item.detail || item.trend ? <MetricDetail item={item} /> : null}
                  {item.sparkline && item.sparkline.length >= 2 ? (
                    <ArcSparkline
                      data={item.sparkline}
                      label={item.label}
                      tone={item.tone}
                      height={22}
                      className="max-w-28"
                    />
                  ) : null}
                </div>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
