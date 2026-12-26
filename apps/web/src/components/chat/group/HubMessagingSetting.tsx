import type { ProjectId } from "@synara/contracts";
import { isGroupContainerKind } from "@synara/shared/projectContainers";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  SettingsCard,
  SettingsRow,
  SettingsSectionShell,
} from "~/components/settings/SettingsPanelPrimitives";
import { Switch } from "~/components/ui/switch";
import { useTranslation } from "~/i18n";
import { ensureNativeApi } from "~/nativeApi";
import { useStore } from "~/store";

export function HubMessagingSetting({
  projectCwd,
  onSaved,
}: {
  readonly projectCwd: string;
  readonly onSaved?: (() => void) | undefined;
}) {
  const projectId = useStore(
    (state) =>
      state.projects.find(
        (project) => project.cwd === projectCwd && isGroupContainerKind(project.kind),
      )?.id ?? null,
  );
  return projectId === null ? null : <HubMessagingSwitch projectId={projectId} onSaved={onSaved} />;
}

function HubMessagingSwitch({
  projectId,
  onSaved,
}: {
  readonly projectId: ProjectId;
  readonly onSaved?: (() => void) | undefined;
}) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const queryKey = ["hub-messages", "settings", projectId] as const;
  const settings = useQuery({
    queryKey,
    queryFn: () => ensureNativeApi().hubMessaging.getSettings({ projectId }),
    retry: false,
  });
  const save = useMutation({
    mutationFn: (enabled: boolean) =>
      ensureNativeApi().hubMessaging.updateSettings({ projectId, enabled }),
    onSuccess: (saved) => {
      client.setQueryData(queryKey, saved);
      void client.invalidateQueries({ queryKey: ["hub-messages", "pending"] });
      onSaved?.();
    },
  });
  const isShownOn = save.isPending ? save.variables : (settings.data?.enabled ?? false);
  const status = settings.isError
    ? t("workspace:hubMessaging_loadError")
    : save.isError
      ? t("workspace:hubMessaging_saveError")
      : null;
  return (
    <SettingsSectionShell title="workspace:hubMessaging_section">
      <SettingsCard>
        <SettingsRow
          title="workspace:hubMessaging_title"
          description="workspace:hubMessaging_description"
          status={status ? <span role="alert">{status}</span> : undefined}
          control={
            <Switch
              aria-label={t("workspace:hubMessaging_title")}
              checked={isShownOn}
              disabled={!settings.isSuccess || save.isPending}
              onCheckedChange={(checked) => save.mutate(Boolean(checked))}
            />
          }
        />
      </SettingsCard>
    </SettingsSectionShell>
  );
}
