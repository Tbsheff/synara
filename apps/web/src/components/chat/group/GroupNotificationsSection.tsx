import type { HubNotificationSettings, ProjectId } from "@synara/contracts";
import { DEFAULT_HUB_SETTINGS } from "@synara/contracts";
import { Schema } from "effect";

import { useAppSettings } from "~/appSettings";
import { SelectItem } from "~/components/ui/select";
import { Switch } from "~/components/ui/switch";
import { getLocalStorageItem, setLocalStorageItem } from "~/hooks/useLocalStorage";
import { useTranslation } from "~/i18n";

import { HubSelect, HubSettingsRow } from "./HubSettingsRow";
import { useHubSettings } from "./useHubSettings";

const THREAD_NOTIFICATION_CHOICES = {
  every: {
    label: "workspace:hubNotifyThreadsEvery",
    patch: { everyTurn: true, needsInput: true },
  },
  needsYou: {
    label: "workspace:hubNotifyThreadsNeedsYou",
    patch: { everyTurn: false, needsInput: true },
  },
  never: {
    label: "workspace:hubNotifyThreadsNever",
    patch: { everyTurn: false, needsInput: false },
  },
} as const;
type ThreadNotificationChoice = keyof typeof THREAD_NOTIFICATION_CHOICES;

const PausedNotifications = Schema.Struct({
  coordinatorPosts: Schema.Boolean,
  errors: Schema.Boolean,
  needsInput: Schema.Boolean,
  everyTurn: Schema.Boolean,
});
const pausedNotificationsKey = (projectId: ProjectId) =>
  `synara:hub-notifications-before-off:${projectId}`;

const ALL_OFF: HubNotificationSettings = {
  coordinatorPosts: false,
  errors: false,
  needsInput: false,
  everyTurn: false,
};

export function GroupNotificationsSection(props: {
  readonly projectId: ProjectId;
  readonly onSaved?: (() => void) | undefined;
}) {
  const { t } = useTranslation();
  const { settings } = useAppSettings();
  const { hub, ready, update } = useHubSettings(props.projectId);
  const everyChannelIsOff =
    !settings.enableTaskCompletionToasts && !settings.enableSystemTaskCompletionNotifications;
  const notifications = hub.notifications;
  const enabled = Object.values(notifications).some(Boolean);
  const choice: ThreadNotificationChoice = notifications.everyTurn
    ? "every"
    : notifications.needsInput
      ? "needsYou"
      : "never";

  const save = (patch: Partial<HubNotificationSettings>) => {
    void update({ notifications: patch }).then((ok) => {
      if (ok) props.onSaved?.();
    });
  };

  return (
    <div>
      <HubSettingsRow label={t("workspace:hubNotifyAbout")}>
        <Switch
          className="hub-switch"
          checked={enabled}
          disabled={!ready}
          onCheckedChange={(checked) => {
            const key = pausedNotificationsKey(props.projectId);
            if (checked) {
              save(
                getLocalStorageItem(key, PausedNotifications) ?? DEFAULT_HUB_SETTINGS.notifications,
              );
              return;
            }
            setLocalStorageItem(key, notifications, PausedNotifications);
            save(ALL_OFF);
          }}
          aria-label={t("workspace:hubNotifyAbout")}
        />
      </HubSettingsRow>
      <HubSettingsRow
        label={t("workspace:coordinator")}
        description={
          notifications.everyTurn ? t("workspace:hubNotifyCoordinatorIncluded") : undefined
        }
      >
        <Switch
          className="hub-switch"
          checked={notifications.coordinatorPosts || notifications.everyTurn}
          disabled={!ready || notifications.everyTurn}
          onCheckedChange={(checked) => save({ coordinatorPosts: Boolean(checked) })}
          aria-label={t("workspace:coordinator")}
        />
      </HubSettingsRow>
      <HubSettingsRow label={t("workspace:hubNotifyThreads")}>
        <HubSelect
          className="w-auto gap-1 pr-1.5 pl-[9px] [&_[data-slot=select-icon]]:size-4"
          ariaLabel={t("workspace:hubNotifyThreads")}
          value={choice}
          disabled={!ready}
          onValueChange={(next) =>
            save(THREAD_NOTIFICATION_CHOICES[next as ThreadNotificationChoice].patch)
          }
          valueContent={t(THREAD_NOTIFICATION_CHOICES[choice].label)}
        >
          {(Object.keys(THREAD_NOTIFICATION_CHOICES) as ThreadNotificationChoice[]).map((key) => (
            <SelectItem key={key} value={key}>
              {t(THREAD_NOTIFICATION_CHOICES[key].label)}
            </SelectItem>
          ))}
        </HubSelect>
      </HubSettingsRow>
      <HubSettingsRow
        label={t("workspace:hubNotifyErrors")}
        description={t("workspace:hubNotifyErrorsDescription")}
      >
        <Switch
          className="hub-switch"
          checked={notifications.errors}
          disabled={!ready}
          onCheckedChange={(checked) => save({ errors: Boolean(checked) })}
          aria-label={t("workspace:hubNotifyErrors")}
        />
      </HubSettingsRow>
      {everyChannelIsOff ? (
        <p className="pt-1 text-hub-sm text-hub-ink-2">{t("workspace:hubNotifyChannelsOff")}</p>
      ) : null}
    </div>
  );
}
