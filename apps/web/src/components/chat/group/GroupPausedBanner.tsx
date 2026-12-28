import type { ProjectId } from "@synara/contracts";
import { type ComponentProps, useState } from "react";

import { HUB_SECONDARY_BUTTON_CLASS } from "~/components/hub/hubStyles";
import { Button } from "~/components/ui/button";
import { Spinner } from "~/components/ui/spinner";
import { useTranslation } from "~/i18n";
import { PauseIcon } from "~/lib/icons";

export function GroupPausedBanner(props: {
  readonly projectId: ProjectId;
  readonly surface: "hub" | "mate";
  readonly onResume: () => Promise<void>;
}) {
  const { t } = useTranslation();

  const [busy, setBusy] = useState(false);
  const resumeProps = {
    type: "button",
    disabled: busy,
    "aria-label": t("workspace:resumeHub2", { value0: props.projectId }),
    onClick: () => {
      setBusy(true);
      void props.onResume().finally(() => setBusy(false));
    },
    children: (
      <>
        {busy ? <Spinner className="size-3" aria-hidden /> : null}
        {t("chat:detail_resume")}
      </>
    ),
  } satisfies ComponentProps<"button">;
  if (props.surface === "mate") {
    return (
      <div
        role="status"
        className="flex items-center gap-2.5 border-b border-[var(--app-surface-divider)] px-2 py-2 text-ui text-foreground"
      >
        <PauseIcon className="size-3.5 shrink-0 text-status-waiting" aria-hidden />
        <span className="min-w-0 flex-1 font-medium">{t("workspace:thisHubIsPaused")}</span>
        <Button variant="ghost" size="xs" className="shrink-0" {...resumeProps} />
      </div>
    );
  }
  return (
    <div role="status" className="hub-notice">
      <PauseIcon className="size-4 shrink-0 text-hub-waiting" aria-hidden />
      <span className="min-w-0 flex-1">{t("workspace:thisHubIsPaused")}</span>
      <button className={HUB_SECONDARY_BUTTON_CLASS} {...resumeProps} />
    </div>
  );
}
