import { useState } from "react";

import { settleAttempt } from "~/lib/settle";
import type { GroupSettingsSection } from "../group/groupSettingsDialog.logic";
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

const SUGGESTION_CLASS_NAME =
  "rounded-full border border-[color:var(--color-border-light)] px-3 py-1 text-ui text-foreground hover:bg-foreground/5 disabled:opacity-60";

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
    await settleAttempt(
      onRecommendSetup,
      (error) => {
        toastManager.add({
          type: "error",
          title: t("workspace:hubCouldNotUpdateSetup"),
          description: error instanceof Error ? error.message : undefined,
        });
      },
      () => setRequesting(false),
    );
  };

  return (
    <div
      className={cn("shrink-0 pb-28", CHAT_COLUMN_GUTTER_CLASS_NAME)}
      style={{ paddingBottom: `max(7rem, ${composerHeightPx + 8}px)` }}
    >
      <div className={cn(CHAT_COLUMN_FRAME_CLASS_NAME, "flex flex-col gap-2 px-1")}>
        <div className="text-ui text-muted-foreground">{t("workspace:suggestions")}</div>
        <div className="flex flex-wrap gap-2">
          {onRecommendSetup ? (
            <button
              type="button"
              disabled={requesting}
              className={SUGGESTION_CLASS_NAME}
              onClick={() => void recommendSetup()}
            >
              {t("workspace:hubRecommendSetup")}
            </button>
          ) : null}
          {chips.map((label) => (
            <button
              key={label}
              type="button"
              className={SUGGESTION_CLASS_NAME}
              onClick={() => onOpenSettings(coordinatorSuggestionSection(label))}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
