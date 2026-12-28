import type { ProjectId } from "@synara/contracts";

import { Switch } from "~/components/ui/switch";
import { useUsageLimitRecoverySetting } from "~/hooks/useUsageLimitRecoverySetting";
import { useTranslation } from "~/i18n";

import { HubSettingsRow } from "./HubSettingsRow";
import { useHubSettings } from "./useHubSettings";

export function GroupAutoContinueRow(props: {
  readonly projectId: ProjectId;
  readonly onSaved?: (() => void) | undefined;
}) {
  const { t } = useTranslation();
  const everyChat = useUsageLimitRecoverySetting();
  const { hub, ready, update } = useHubSettings(props.projectId);
  if (!everyChat.supported) return null;
  return (
    <HubSettingsRow
      label={t("workspace:hubAutoContinue")}
      description={
        everyChat.enabled
          ? undefined
          : t("workspace:hubAutoContinueOffEverywhere", {
              setting: t("settings:resumeAfterUsageLimits"),
            })
      }
    >
      <Switch
        className="hub-switch"
        checked={hub.autoContinueAfterUsageLimits}
        disabled={!ready}
        onCheckedChange={(checked) => {
          void update({ autoContinueAfterUsageLimits: Boolean(checked) }).then((ok) => {
            if (ok) props.onSaved?.();
          });
        }}
        aria-label={t("workspace:hubAutoContinue")}
      />
    </HubSettingsRow>
  );
}
