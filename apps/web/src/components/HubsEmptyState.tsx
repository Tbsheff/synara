import type { ReactNode } from "react";

import { useTranslation } from "~/i18n";

export function HubsEmptyState({ action }: { readonly action: ReactNode }) {
  const { t } = useTranslation();

  return (
    <div className="flex flex-col items-center gap-4 px-3 py-12 text-center">
      <div className="flex max-w-80 flex-col gap-2">
        <p className="text-hub font-hub-label text-balance text-hub-ink">{t("common:noHubsYet")}</p>
        <p className="text-hub text-pretty text-hub-ink-2">{t("workspace:hubsEmptyHint")}</p>
      </div>
      {action}
    </div>
  );
}
