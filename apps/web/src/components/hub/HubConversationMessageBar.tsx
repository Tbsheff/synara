import type { ReactNode } from "react";

import type { TimestampFormat } from "~/appSettings";
import { useTranslation } from "~/i18n";

import { formatHubMessageTime } from "./HubConversationTime";

export function HubConversationMessageBar({
  createdAt,
  timestampFormat,
  children,
}: {
  readonly createdAt: string;
  readonly timestampFormat: TimestampFormat;
  readonly children?: ReactNode;
}) {
  const { t, formatLocale } = useTranslation();
  return (
    <div role="toolbar" aria-label={t("workspace:hubMessageActions")} className="hub-message-bar">
      <time dateTime={createdAt} className="hub-message-bar__time">
        {formatHubMessageTime(createdAt, timestampFormat, formatLocale)}
      </time>
      {children}
    </div>
  );
}
