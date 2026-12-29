import { DEFAULT_PROJECT_AGENT_LIMITS, type ModelSelection } from "@synara/contracts";
import type { ReactNode } from "react";

import { HubIconTile } from "~/components/hub/HubIconTile";
import { SelectItem } from "~/components/ui/select";
import { HubIconPicker } from "~/components/hub/HubIconPicker";

import { resolveCoordinatorAppearance } from "./coordinatorAppearance";
import { GroupEffortRow, GroupModelRow } from "./GroupModelEffortRow";
import { GroupTextFieldFrame, type HubTextFieldControl } from "./GroupTextFieldFrame";
import { HubMessagingSetting } from "./HubMessagingSetting";
import {
  HubSelect,
  HubSettingsDivider,
  HubSettingsHeading,
  HubSettingsRow,
} from "./HubSettingsRow";
import { GROUP_NAME_MAX_CHARS, type GroupSettingsDraft } from "./groupSettingsDialog.logic";
import { useTranslation } from "~/i18n";

export function GroupGeneralSection(props: {
  readonly draft: GroupSettingsDraft;
  readonly defaultModelSelection: ModelSelection | null;
  readonly projectCwd: string;
  readonly name: HubTextFieldControl;
  readonly instructions: ReactNode;
  readonly autoContinue?: ReactNode;
  readonly archive?: ReactNode;
  readonly onChange: (patch: Partial<GroupSettingsDraft>) => void;
  readonly onSettingSaved?: (() => void) | undefined;
}) {
  const { t } = useTranslation();

  const { draft, onChange } = props;
  const currentAppearance = resolveCoordinatorAppearance({
    coordinatorIcon: draft.coordinatorIcon || null,
    coordinatorColor: draft.coordinatorColor || null,
  });
  return (
    <div className="flex flex-col">
      <GroupTextFieldFrame control={props.name} actionsClassName="justify-end pb-2">
        <HubSettingsRow label={t("workspace:hubSettingsNameAndIcon")}>
          <div className="flex h-7 w-[224px] items-center gap-2 rounded-[8px] bg-hub-field pe-3 focus-within:shadow-[0_0_0_1px_var(--hub-accent),var(--hub-focus-halo)] hover:bg-hub-field-hover">
            <span className="grid size-7 shrink-0 place-items-center">
              <HubIconPicker
                iconKey={currentAppearance.iconKey}
                colorKey={currentAppearance.colorKey}
                onChange={({ iconKey, colorKey }) =>
                  onChange({ coordinatorIcon: iconKey, coordinatorColor: colorKey })
                }
              >
                <button
                  type="button"
                  aria-label={t("workspace:hubIcon")}
                  title={t("workspace:icon")}
                  className="hub-focus flex size-[22px] shrink-0 cursor-pointer rounded-[5px] outline-none hover:opacity-80"
                >
                  <HubIconTile appearance={currentAppearance} size="sm" />
                </button>
              </HubIconPicker>
            </span>
            <input
              className="h-7 min-w-0 flex-1 bg-transparent text-hub text-hub-ink outline-none placeholder:text-hub-ink-3"
              value={props.name.value}
              maxLength={GROUP_NAME_MAX_CHARS}
              onChange={(event) => props.name.onChange(event.target.value)}
              placeholder={t("workspace:hubName")}
              aria-label={t("workspace:hubName")}
            />
          </div>
        </HubSettingsRow>
      </GroupTextFieldFrame>

      {props.instructions}

      <HubSettingsHeading>{t("workspace:nav_models")}</HubSettingsHeading>
      <GroupModelRow
        title={t("workspace:coordinator")}
        selection={draft.coordinatorModelSelection}
        defaultSelection={props.defaultModelSelection}
        projectCwd={props.projectCwd}
        onChange={(next) => onChange({ coordinatorModelSelection: next })}
      />
      <GroupModelRow
        title={t("workspace:hubSettingsThreads")}
        showEffort
        selection={draft.workerModelSelection}
        defaultSelection={props.defaultModelSelection}
        projectCwd={props.projectCwd}
        onChange={(next) => onChange({ workerModelSelection: next })}
      />
      <GroupEffortRow
        title={t("workspace:coordinatorEffort")}
        description={t("workspace:effortForManagingAndCreatingThreads")}
        selection={draft.coordinatorModelSelection}
        projectCwd={props.projectCwd}
        onChange={(next) => onChange({ coordinatorModelSelection: next })}
      />
      <HubSettingsRow
        label={t("workspace:parallelThreads")}
        description={t("workspace:additionalWorkWaitsInTheQueueUntilASlot")}
      >
        <HubSelect
          value={String(draft.maxConcurrentWorkers)}
          valueContent={String(
            Math.min(draft.maxConcurrentWorkers, DEFAULT_PROJECT_AGENT_LIMITS.maxConcurrentWorkers),
          )}
          ariaLabel={t("workspace:parallelThreads")}
          onValueChange={(value) => onChange({ maxConcurrentWorkers: Number(value) })}
        >
          {Array.from({ length: DEFAULT_PROJECT_AGENT_LIMITS.maxConcurrentWorkers }, (_, index) => (
            <SelectItem key={index + 1} value={String(index + 1)}>
              {index + 1}
            </SelectItem>
          ))}
        </HubSelect>
      </HubSettingsRow>

      <HubSettingsDivider />

      {props.autoContinue}
      <HubMessagingSetting projectCwd={props.projectCwd} onSaved={props.onSettingSaved} />
      {props.archive}
    </div>
  );
}
