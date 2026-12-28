import type { TimestampFormat } from "~/appSettings";
import { useTranslation } from "~/i18n";
import { formatShortTimestamp } from "~/timestampFormat";

import { hubDayDistance } from "./HubConversationTime";

export function HubConversationDateDivider({
  at,
  timestampFormat,
}: {
  readonly at: string;
  readonly timestampFormat: TimestampFormat;
}) {
  const { t, formatLocale } = useTranslation();
  const date = new Date(at);
  const time = formatShortTimestamp(at, timestampFormat, formatLocale);
  const daysAgo = hubDayDistance(date, new Date());
  const label =
    daysAgo === 0
      ? t("workspace:hubDateToday", { time })
      : daysAgo === 1
        ? t("workspace:hubDateYesterday", { time })
        : t("workspace:hubDateOn", {
            date: date.toLocaleDateString(formatLocale, {
              weekday: "long",
              month: "short",
              day: "numeric",
              ...(date.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }),
            }),
            time,
          });
  return (
    <div role="separator" aria-label={label} className="hub-date-divider">
      <span aria-hidden className="hub-date-divider__wave" />
      <time dateTime={at}>{label}</time>
      <span aria-hidden className="hub-date-divider__wave" />
    </div>
  );
}
