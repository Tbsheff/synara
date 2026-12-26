import type { HubNotificationSettings, ProjectId } from "@synara/contracts";

import { useAppSettings } from "~/appSettings";
import { SettingsRow, SettingsSection } from "~/components/settings/SettingsPanelPrimitives";
import { Switch } from "~/components/ui/switch";
import { useTranslation } from "~/i18n";

import { useHubSettings } from "./useHubSettings";

const HUB_NOTIFICATION_ROWS = [
  {
    key: "coordinatorPosts",
    title: "workspace:hubNotifyCoordinatorPosts",
    description: "workspace:hubNotifyCoordinatorPostsDescription",
  },
  {
    key: "errors",
    title: "workspace:hubNotifyErrors",
    description: "workspace:hubNotifyErrorsDescription",
  },
  {
    key: "needsInput",
    title: "workspace:hubNotifyNeedsInput",
    description: "workspace:hubNotifyNeedsInputDescription",
  },
  {
    key: "everyTurn",
    title: "workspace:hubNotifyEveryTurn",
    description: "workspace:hubNotifyEveryTurnDescription",
  },
] as const satisfies ReadonlyArray<{
  key: keyof HubNotificationSettings;
  title: string;
  description: string;
}>;

export function GroupNotificationsSection(props: {
  readonly projectId: ProjectId;
  readonly onSaved?: (() => void) | undefined;
}) {
  const { t } = useTranslation();
  const { settings } = useAppSettings();
  const { hub, ready, update } = useHubSettings(props.projectId);
  const everyChannelIsOff =
    !settings.enableTaskCompletionToasts && !settings.enableSystemTaskCompletionNotifications;
  return (
    <div className="space-y-2">
      <SettingsSection title="workspace:hubNotifications">
        {HUB_NOTIFICATION_ROWS.map((row) => (
          <SettingsRow
            key={row.key}
            title={row.title}
            description={row.description}
            control={
              <Switch
                checked={hub.notifications[row.key]}
                disabled={!ready}
                onCheckedChange={(checked) => {
                  void update({ notifications: { [row.key]: Boolean(checked) } }).then((ok) => {
                    if (ok) props.onSaved?.();
                  });
                }}
                aria-label={t(row.title)}
              />
            }
          />
        ))}
      </SettingsSection>
      {everyChannelIsOff ? (
        <p className="px-1 text-ui-sm text-muted-foreground">
          {t("workspace:hubNotifyChannelsOff")}
        </p>
      ) : null}
    </div>
  );
}
