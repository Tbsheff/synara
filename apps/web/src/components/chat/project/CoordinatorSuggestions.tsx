import { useState } from "react";

import { settleAttempt } from "~/lib/settle";
import type { GroupSettingsSection } from "../group/groupSettingsDialog.logic";
import { LiveStatusSpinner } from "../../ui/spinner";
import { toastManager } from "../../ui/toast";
import { cn } from "~/lib/utils";
import {
  CHAT_COLUMN_FRAME_CLASS_NAME,
  CHAT_COLUMN_GUTTER_CLASS_NAME,
} from "../composerPickerStyles";
import {
  type CoordinatorSuggestionChip,
  coordinatorSuggestionSection,
} from "./coordinatorSuggestions.logic";
import { useTranslation } from "~/i18n";

const ACTION_CLASS_NAME =
  "inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1 text-ui-sm leading-5 text-muted-foreground transition-[background-color,color,transform] duration-150 ease-out motion-reduce:transition-none hover:bg-foreground/[0.05] hover:text-foreground motion-safe:active:scale-[0.96] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50";

export function CoordinatorSuggestions({
  chips,
  composerHeightPx,
  onOpenSettings,
  onRecommendSetup,
}: {
  chips: readonly CoordinatorSuggestionChip[];
  composerHeightPx: number;
  onOpenSettings: (section: GroupSettingsSection) => void;
  onRecommendSetup?: (() => Promise<void>) | undefined;
}) {
  const { t } = useTranslation();
  const [requesting, setRequesting] = useState(false);
  const recommendSetup = async () => {
    if (!onRecommendSetup || requesting) return;
    setRequesting(true);
    await settleAttempt(onRecommendSetup, (error) => {
      setRequesting(false);
      toastManager.add({
        type: "error",
        title: t("workspace:hubCouldNotUpdateSetup"),
        description: error instanceof Error ? error.message : undefined,
      });
    });
  };

  return (
    <div
      className={cn("shrink-0 pb-28", CHAT_COLUMN_GUTTER_CLASS_NAME)}
      style={{ paddingBottom: `max(7rem, ${composerHeightPx + 8}px)` }}
    >
      <div className={cn(CHAT_COLUMN_FRAME_CLASS_NAME, "flex flex-wrap items-center gap-1.5 px-1")}>
        {onRecommendSetup ? (
          <button
            type="button"
            disabled={requesting}
            className={cn(
              ACTION_CLASS_NAME,
              "border border-[var(--app-surface-divider)] font-medium text-foreground",
            )}
            onClick={() => void recommendSetup()}
          >
            {requesting ? <LiveStatusSpinner className="size-3.5 shrink-0" /> : null}
            <span>{t("workspace:hubRecommendSetup")}</span>
          </button>
        ) : null}
        {chips.map((label) => (
          <button
            key={label}
            type="button"
            className={ACTION_CLASS_NAME}
            onClick={() => onOpenSettings(coordinatorSuggestionSection(label))}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}
