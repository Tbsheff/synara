import { useMemo, useState } from "react";

import { useTranslation } from "~/i18n";
import { cn } from "~/lib/utils";
import { InlineVisualScrollArea } from "../InlineVisualSurface";
import styles from "./ArcComparisonTable.module.css";

export interface ArcComparePoint {
  readonly label: string;
  readonly value: string;
}

export interface ArcCompareOption {
  readonly title: string;
  readonly subtitle?: string | undefined;
  readonly highlight?: boolean | undefined;
  readonly points: ReadonlyArray<ArcComparePoint>;
}

export function ArcComparisonTable({
  options,
  className,
}: {
  readonly options: ReadonlyArray<ArcCompareOption>;
  readonly className?: string;
}) {
  const { t } = useTranslation();
  const [diffOnly, setDiffOnly] = useState(false);

  const rows = useMemo(() => {
    const labels: string[] = [];
    for (const option of options) {
      for (const point of option.points) {
        if (!labels.includes(point.label)) labels.push(point.label);
      }
    }
    return labels.map((label) => {
      const values = options.map(
        (option) => option.points.find((point) => point.label === label)?.value ?? "—",
      );
      const allEqual = values.every((value) => value === values[0]);
      return { label, values, allEqual };
    });
  }, [options]);

  const hasSharedRows = rows.some((row) => row.allEqual) && rows.some((row) => !row.allEqual);
  const visibleRows = diffOnly ? rows.filter((row) => !row.allEqual) : rows;

  return (
    <div className={cn(styles.root, className)}>
      {hasSharedRows ? (
        <div className={styles.toolbar}>
          <button
            type="button"
            className={styles.diffToggle}
            aria-pressed={diffOnly}
            onClick={() => setDiffOnly((previous) => !previous)}
          >
            <span>Differences only</span>
          </button>
        </div>
      ) : null}

      <div className={styles.desktop}>
        <InlineVisualScrollArea>
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col" className={cn(styles.th, styles.thAttr)}>
                  Criteria
                </th>
                {options.map((option, index) => (
                  <th
                    key={`${option.title}:${index}`}
                    scope="col"
                    className={cn(styles.th, option.highlight && styles.thHighlight)}
                  >
                    <div className={styles.optionHead}>
                      <span className={styles.optionTitle}>{option.title}</span>
                      {option.highlight ? (
                        <span className={styles.recommended}>
                          <span aria-hidden="true" className={styles.recommendedDot} />
                          {t("chat:recommended")}
                        </span>
                      ) : null}
                    </div>
                    {option.subtitle ? (
                      <div className={styles.optionSubtitle}>{option.subtitle}</div>
                    ) : null}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className={styles.tbody}>
              {visibleRows.map((row) => (
                <tr key={row.label} className={styles.row}>
                  <td className={cn(styles.td, styles.tdAttr)}>{row.label}</td>
                  {row.values.map((value, colIndex) => (
                    <td
                      key={colIndex}
                      className={cn(styles.td, options[colIndex]?.highlight && styles.tdHighlight)}
                    >
                      {value}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </InlineVisualScrollArea>
      </div>

      <div className={styles.stacked}>
        {options.map((option, optionIndex) => (
          <div
            key={`${option.title}:${optionIndex}`}
            className={cn(styles.stackedCard, option.highlight && styles.stackedCardHighlight)}
          >
            <div>
              <div className={styles.optionHead}>
                <span className={styles.optionTitle}>{option.title}</span>
                {option.highlight ? (
                  <span className={styles.recommended}>
                    <span aria-hidden="true" className={styles.recommendedDot} />
                    {t("chat:recommended")}
                  </span>
                ) : null}
              </div>
              {option.subtitle ? (
                <div className={styles.optionSubtitle}>{option.subtitle}</div>
              ) : null}
            </div>
            <dl className={styles.stackedList}>
              {visibleRows.map((row) => (
                <div key={row.label} className={styles.stackedItem}>
                  <dt className={styles.stackedDt}>{row.label}</dt>
                  <dd className={styles.stackedDd}>{row.values[optionIndex] ?? "—"}</dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
      </div>
    </div>
  );
}
