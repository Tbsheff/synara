import type { ProjectId } from "@synara/contracts";
import { useState } from "react";

import { Button } from "~/components/ui/button";
import { Spinner } from "~/components/ui/spinner";
import { useTranslation } from "~/i18n";
import { PauseIcon } from "~/lib/icons";
import { cn } from "~/lib/utils";

export function GroupPausedBanner(props: {
  readonly projectId: ProjectId;
  readonly onResume: () => Promise<void>;
}) {
  const { t } = useTranslation();

  const [busy, setBusy] = useState(false);
  return (
    <div
      role="status"
      className={cn(
        "flex items-center gap-2.5 rounded-lg border border-status-waiting/30",
        "bg-status-waiting/8 px-3 py-2 text-ui text-foreground",
      )}
    >
      <PauseIcon className="size-3.5 shrink-0 text-status-waiting" aria-hidden />
      <span className="min-w-0 flex-1 font-medium">{t("workspace:thisHubIsPaused")}</span>
      <Button
        type="button"
        variant="outline"
        size="xs"
        disabled={busy}
        className="shrink-0"
        aria-label={t("workspace:resumeHub2", { value0: props.projectId })}
        onClick={() => {
          setBusy(true);
          void props.onResume().finally(() => setBusy(false));
        }}
      >
        {busy ? <Spinner className="size-3" aria-hidden /> : null}
        {t("chat:detail_resume")}
      </Button>
    </div>
  );
}
