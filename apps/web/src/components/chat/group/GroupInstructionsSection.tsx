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
  return (
    <section className="space-y-2">
      <h2 className="text-ui-sm font-medium text-foreground">{t("workspace:hubInstructions")}</h2>
      <GroupTextFieldFrame control={props.control}>
        <CharacterCountTextarea
          value={props.control.value}
          onChange={(event) => props.control.onChange(event.target.value)}
          maxChars={GROUP_INSTRUCTIONS_MAX_CHARS}
          helper={t("workspace:hubInstructionsHelper")}
          placeholder={t("workspace:instructionsEveryThreadInThisHubFollows")}
          aria-label={t("workspace:hubInstructions")}
          disabled={props.loading || props.loadError !== null}
        />
      </GroupTextFieldFrame>
      {props.loadError ? (
        <p className="mt-1 text-ui-sm text-destructive" role="alert">
          {props.loadError}
        </p>
      ) : null}
    </section>
  );
}
