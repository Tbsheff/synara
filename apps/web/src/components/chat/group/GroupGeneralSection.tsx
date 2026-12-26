import { DEFAULT_PROJECT_AGENT_LIMITS, type ModelSelection } from "@synara/contracts";
import type { ReactNode } from "react";

import { Input } from "~/components/ui/input";
import { SettingsRow } from "~/components/settings/SettingsPanelPrimitives";
import { SettingsSelectControl } from "~/components/settings/SettingControls";
import { SelectItem } from "~/components/ui/select";
import { cn } from "~/lib/utils";

import { COORDINATOR_COLOR_OPTIONS, COORDINATOR_ICON_OPTIONS } from "./coordinatorAppearance";
import { GroupEffortRow, GroupModelRow } from "./GroupModelEffortRow";
import { GroupTextFieldFrame, type HubTextFieldControl } from "./GroupTextFieldFrame";
import { HubMessagingSetting } from "./HubMessagingSetting";
import { GROUP_NAME_MAX_CHARS, type GroupSettingsDraft } from "./groupSettingsDialog.logic";
import { useTranslation } from "~/i18n";

function appearanceOptionClassName(selected: boolean): string {
  return cn(
    "grid size-7 place-items-center rounded-md border transition-[background-color,border-color,transform] duration-150 ease-out active:scale-[0.96] motion-reduce:transition-none",
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
    selected
      ? "border-foreground/40 bg-foreground/[0.06]"
      : "border-transparent hover:bg-foreground/[0.04]",
  );
}

export function GroupGeneralSection(props: {
  readonly draft: GroupSettingsDraft;
  readonly defaultModelSelection: ModelSelection | null;
  readonly projectCwd: string;
  readonly name: HubTextFieldControl;
  readonly instructions: ReactNode;
  readonly autoContinue?: ReactNode;
  readonly notifications?: ReactNode;
  readonly onChange: (patch: Partial<GroupSettingsDraft>) => void;
  readonly onSettingSaved?: (() => void) | undefined;
}) {
  const { t } = useTranslation();

  const { draft, onChange } = props;
  const selectedColorClassName =
    COORDINATOR_COLOR_OPTIONS.find((option) => option.key === draft.coordinatorColor)
      ?.iconClassName ?? "";
  const isDefaultAppearance = draft.coordinatorIcon === "" && draft.coordinatorColor === "";
  return (
    <div className="space-y-7">
      <section className="space-y-1.5">
        <GroupTextFieldFrame control={props.name}>
          <p className="mb-1.5 text-ui-sm font-medium text-foreground">
            {t("common:scripts_name")}
          </p>
          <Input
            value={props.name.value}
            maxLength={GROUP_NAME_MAX_CHARS}
            onChange={(event) => props.name.onChange(event.target.value)}
            placeholder={t("workspace:hubName")}
            aria-label={t("workspace:hubName")}
          />
        </GroupTextFieldFrame>
      </section>

      {props.instructions}

      <section className="space-y-1.5 border-t border-[var(--app-surface-divider)] pt-5">
        <h2 className="text-ui-xs font-medium text-muted-foreground">{t("workspace:execution")}</h2>
        <div className="divide-y divide-[var(--app-surface-divider)] [&>[data-slot=settings-row]]:px-0">
          <SettingsRow
            id="setting-parallel-threads"
            title="workspace:parallelThreads"
            description="workspace:additionalWorkWaitsInTheQueueUntilASlot"
            control={
              <SettingsSelectControl
                value={String(draft.maxConcurrentWorkers)}
                valueContent={String(
                  Math.min(
                    draft.maxConcurrentWorkers,
                    DEFAULT_PROJECT_AGENT_LIMITS.maxConcurrentWorkers,
                  ),
                )}
                ariaLabel={t("workspace:parallelThreads")}
                onValueChange={(value) => onChange({ maxConcurrentWorkers: Number(value) })}
              >
                {Array.from(
                  { length: DEFAULT_PROJECT_AGENT_LIMITS.maxConcurrentWorkers },
                  (_, index) => (
                    <SelectItem key={index + 1} value={String(index + 1)}>
                      {index + 1}
                    </SelectItem>
                  ),
                )}
              </SettingsSelectControl>
            }
          />
          {props.autoContinue}
        </div>
      </section>

      <section className="space-y-1.5 border-t border-[var(--app-surface-divider)] pt-5">
        <h2 className="text-ui-xs font-medium text-muted-foreground">
          {t("workspace:nav_models")}
        </h2>
        <div className="divide-y divide-[var(--app-surface-divider)] [&>[data-slot=settings-row]]:px-0">
          <GroupModelRow
            title={t("workspace:coordinatorModel")}
            description={t("workspace:modelForManagingAndCreatingThreads")}
            selection={draft.coordinatorModelSelection}
            defaultSelection={props.defaultModelSelection}
            projectCwd={props.projectCwd}
            onChange={(next) => onChange({ coordinatorModelSelection: next })}
          />
          <GroupEffortRow
            title={t("workspace:coordinatorEffort")}
            description={t("workspace:effortForManagingAndCreatingThreads")}
            selection={draft.coordinatorModelSelection}
            projectCwd={props.projectCwd}
            onChange={(next) => onChange({ coordinatorModelSelection: next })}
          />
          <GroupModelRow
            title={t("workspace:threadModel")}
            description={t("workspace:defaultModelForNewThreads")}
            selection={draft.workerModelSelection}
            defaultSelection={props.defaultModelSelection}
            projectCwd={props.projectCwd}
            onChange={(next) => onChange({ workerModelSelection: next })}
          />
          <GroupEffortRow
            title={t("workspace:threadEffort")}
            description={t("workspace:defaultEffortForNewThreads")}
            selection={draft.workerModelSelection}
            projectCwd={props.projectCwd}
            onChange={(next) => onChange({ workerModelSelection: next })}
          />
        </div>
      </section>

      {props.notifications}

      <section className="space-y-2 border-t border-[var(--app-surface-divider)] pt-5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-ui-xs font-medium text-muted-foreground">{t("workspace:icon")}</h2>
          <button
            type="button"
            disabled={isDefaultAppearance}
            aria-label={t("workspace:useTheDefaultHubIcon")}
            className={cn(
              "cursor-pointer rounded-sm text-ui-xs text-muted-foreground transition-colors hover:text-foreground",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
              "disabled:pointer-events-none disabled:opacity-40",
            )}
            onClick={() => onChange({ coordinatorIcon: "", coordinatorColor: "" })}
          >
            {t("workspace:useDefault")}
          </button>
        </div>
        <div className="space-y-2 pt-1">
          <div
            className="flex flex-wrap items-center gap-1"
            role="group"
            aria-label={t("workspace:hubIcon")}
          >
            {COORDINATOR_ICON_OPTIONS.map(({ key, label, Icon }) => {
              const selected = draft.coordinatorIcon === key;
              return (
                <button
                  key={key}
                  type="button"
                  title={label}
                  aria-label={t("workspace:hubIcon2", { value0: label })}
                  aria-pressed={selected}
                  className={appearanceOptionClassName(selected)}
                  onClick={() => onChange({ coordinatorIcon: selected ? "" : key })}
                >
                  <Icon className={cn("size-4", selectedColorClassName)} />
                </button>
              );
            })}
          </div>
          <div
            className="flex flex-wrap items-center gap-1"
            role="group"
            aria-label={t("workspace:hubIconColor")}
          >
            {COORDINATOR_COLOR_OPTIONS.map((option) => {
              const selected = draft.coordinatorColor === option.key;
              return (
                <button
                  key={option.key}
                  type="button"
                  title={option.label}
                  aria-label={t("workspace:hubIconColor2", { value0: option.label })}
                  aria-pressed={selected}
                  className={appearanceOptionClassName(selected)}
                  onClick={() => onChange({ coordinatorColor: selected ? "" : option.key })}
                >
                  <span className={cn("size-3 rounded-full", option.swatchClassName)} aria-hidden />
                </button>
              );
            })}
          </div>
        </div>
      </section>

      <HubMessagingSetting projectCwd={props.projectCwd} onSaved={props.onSettingSaved} />
    </div>
  );
}
