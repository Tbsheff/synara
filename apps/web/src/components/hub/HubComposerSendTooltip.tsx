import type { ReactElement } from "react";

import { useTranslation } from "~/i18n";
import { HubTooltip } from "./HubTooltip";

export function HubComposerSendTooltip({
  enabled,
  children,
}: {
  readonly enabled: boolean;
  readonly children: ReactElement;
}) {
  const { t } = useTranslation();
  if (!enabled) return children;
  return (
    <HubTooltip
      side="top"
      label={
        <span className="flex items-center gap-2">
          {t("workspace:hubComposerSend")}
          <span aria-hidden="true" className="opacity-60">
            ⏎
          </span>
        </span>
      }
    >
      {children}
    </HubTooltip>
  );
}
