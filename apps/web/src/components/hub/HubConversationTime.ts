import type { TimestampFormat } from "~/appSettings";
import { formatShortTimestamp } from "~/timestampFormat";

export function hubDayDistance(from: Date, to: Date): number {
  const start = new Date(from.getFullYear(), from.getMonth(), from.getDate()).getTime();
  const end = new Date(to.getFullYear(), to.getMonth(), to.getDate()).getTime();
  return Math.round((end - start) / 86_400_000);
}

export function formatHubMessageTime(
  isoDate: string,
  timestampFormat: TimestampFormat,
  locale: string,
): string {
  const date = new Date(isoDate);
  const now = new Date();
  const time = formatShortTimestamp(isoDate, timestampFormat, locale);
  if (hubDayDistance(date, now) === 0) return time;
  const day = date.toLocaleDateString(locale, {
    month: "short",
    day: "numeric",
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  });
  return `${day}, ${time}`;
}
