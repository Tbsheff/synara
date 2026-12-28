import { useId } from "react";

import { useTranslation } from "~/i18n";

import { CharacterCountTextarea } from "./CharacterCountTextarea";
import { GroupTextFieldFrame, type HubTextFieldControl } from "./GroupTextFieldFrame";
import { GROUP_INSTRUCTIONS_MAX_CHARS } from "./groupSettingsDialog.logic";

export function GroupInstructionsSection(props: {
  readonly control: HubTextFieldControl;
  readonly loading: boolean;
  readonly loadError: string | null;
}) {
  const { t } = useTranslation();
  const fieldId = useId();
  const descriptionId = useId();
  return (
    <section className="flex flex-col gap-3 py-3">
      <div className="flex flex-col gap-1">
        <label htmlFor={fieldId} className="text-hub leading-none text-hub-ink">
          {t("workspace:hubInstructions")}
        </label>
        <p id={descriptionId} className="text-hub text-hub-ink-2">
          {t("workspace:hubSettingsInstructionsDescription")}
        </p>
      </div>
      <GroupTextFieldFrame control={props.control}>
        <CharacterCountTextarea
          id={fieldId}
          aria-describedby={descriptionId}
          value={props.control.value}
          onChange={(event) => props.control.onChange(event.target.value)}
          maxChars={GROUP_INSTRUCTIONS_MAX_CHARS}
          placeholder={t("workspace:hubSettingsInstructionsPlaceholder")}
          aria-label={t("workspace:hubInstructions")}
          disabled={props.loading || props.loadError !== null}
        />
      </GroupTextFieldFrame>
      {props.loadError ? (
        <p className="text-hub text-hub-danger" role="alert">
          {props.loadError}
        </p>
      ) : null}
    </section>
  );
}
