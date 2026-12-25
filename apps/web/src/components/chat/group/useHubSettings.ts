import { DEFAULT_HUB_SETTINGS, type HubSettingsPatch, type ProjectId } from "@synara/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { toastManager } from "~/components/ui/toast";
import { useTranslation } from "~/i18n";
import { serverQueryKeys, serverSettingsQueryOptions } from "~/lib/serverReactQuery";
import { settleAttempt } from "~/lib/settle";
import { ensureNativeApi } from "~/nativeApi";

export function useHubSettings(projectId: ProjectId) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const settings = useQuery(serverSettingsQueryOptions());
  const [saving, setSaving] = useState(false);

  const update = (patch: HubSettingsPatch) => {
    setSaving(true);
    return settleAttempt(
      async () => {
        const next = await ensureNativeApi().server.updateSettings({
          hubs: { [projectId]: patch },
        });
        queryClient.setQueryData(serverQueryKeys.settings(), next);
        return true;
      },
      (error) => {
        toastManager.add({
          type: "error",
          title: t("workspace:hubSettingsCouldNotSave"),
          description: error instanceof Error ? error.message : undefined,
        });
        return false;
      },
      () => setSaving(false),
    );
  };

  return {
    hub: settings.data?.hubs?.[projectId] ?? DEFAULT_HUB_SETTINGS,
    ready: settings.data !== undefined && !saving,
    update,
  };
}
