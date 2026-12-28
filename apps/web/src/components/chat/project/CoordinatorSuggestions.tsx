import { useState } from "react";

import { useTranslation } from "~/i18n";
import { CentralIcon } from "~/lib/central-icons";
import { settleAttempt } from "~/lib/settle";
import { LiveStatusSpinner } from "../../ui/spinner";
import { toastManager } from "../../ui/toast";
import type { GroupSettingsSection } from "../group/groupSettingsDialog.logic";
import {
  type CoordinatorSuggestionChip,
  coordinatorSuggestionSection,
} from "./coordinatorSuggestions.logic";

const CHIP_ICONS: Record<CoordinatorSuggestionChip, string> = {
  "Connect repositories": "branch",
  "Add a goal": "checklist",
  "Write instructions": "edit-big",
};

const CHIP_LABEL_KEYS = {
  "Connect repositories": "workspace:hubStartConnectRepositories",
  "Add a goal": "workspace:hubStartAddGoal",
  "Write instructions": "workspace:hubStartWriteInstructions",
} as const satisfies Record<CoordinatorSuggestionChip, string>;

export function CoordinatorSuggestions({
  chips,
  onOpenSettings,
  onRecommendSetup,
}: {
  chips: readonly CoordinatorSuggestionChip[];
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
    <div className="hub-start-chips">
      {onRecommendSetup ? (
        <button
          type="button"
          disabled={requesting}
          className="hub-start-chip hub-focus"
          onClick={() => void recommendSetup()}
        >
          {requesting ? (
            <LiveStatusSpinner className="size-5 shrink-0" />
          ) : (
            <CentralIcon name="building-blocks" className="size-5 shrink-0" />
          )}
          <span>{t("workspace:hubRecommendSetup")}</span>
        </button>
      ) : null}
      {chips.map((label) => (
        <button
          key={label}
          type="button"
          className="hub-start-chip hub-focus"
          onClick={() => onOpenSettings(coordinatorSuggestionSection(label))}
        >
          <CentralIcon name={CHIP_ICONS[label]} className="size-5 shrink-0" />
          <span>{t(CHIP_LABEL_KEYS[label])}</span>
        </button>
      ))}
    </div>
  );
}
