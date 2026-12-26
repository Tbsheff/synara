import { useState } from "react";

import { DelegateIcon } from "~/lib/icons";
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

const SUGGESTION_BASE_CLASS_NAME =
  "inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-ui-sm leading-4 transition-[background-color,box-shadow,color,transform] duration-150 ease-out motion-reduce:transition-none motion-safe:active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--color-border-focus)] disabled:cursor-not-allowed disabled:opacity-50";

const SUGGESTION_CLASS_NAME = cn(
  SUGGESTION_BASE_CLASS_NAME,
  "bg-foreground/[0.025] text-foreground/90 shadow-[0_0_0_1px_color-mix(in_srgb,var(--foreground)_10%,transparent)] hover:bg-foreground/[0.06] hover:text-foreground hover:shadow-[0_0_0_1px_color-mix(in_srgb,var(--foreground)_16%,transparent)]",
);

const PRIMARY_SUGGESTION_CLASS_NAME = cn(
  SUGGESTION_BASE_CLASS_NAME,
  "bg-foreground/[0.06] font-medium text-foreground shadow-[0_0_0_1px_color-mix(in_srgb,var(--foreground)_16%,transparent)] hover:bg-foreground/[0.1] hover:shadow-[0_0_0_1px_color-mix(in_srgb,var(--foreground)_24%,transparent)]",
);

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
      <div className={cn(CHAT_COLUMN_FRAME_CLASS_NAME, "flex flex-col gap-2 px-1")}>
        <div className="text-ui-xs font-medium text-muted-foreground">
          {t("workspace:suggestions")}
        </div>
        <div className="flex flex-wrap gap-2">
          {onRecommendSetup ? (
            <button
              type="button"
              disabled={requesting}
              className={PRIMARY_SUGGESTION_CLASS_NAME}
              onClick={() => void recommendSetup()}
            >
              {requesting ? (
                <LiveStatusSpinner className="size-3.5 shrink-0" />
              ) : (
                <DelegateIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
              )}
              <span>{t("workspace:hubRecommendSetup")}</span>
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
