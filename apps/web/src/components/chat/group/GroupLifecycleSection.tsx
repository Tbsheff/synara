import { useState } from "react";

import { HubDeleteDialog } from "~/components/HubDeleteDialog";
import { Button } from "~/components/ui/button";
import { SettingsCard, SettingsSectionShell } from "~/components/settings/SettingsPanelPrimitives";
import { toastManager } from "~/components/ui/toast";

import type { useProjectAgent } from "../project/useProjectAgent";
import { useTranslation } from "~/i18n";

export function GroupLifecycleSection(props: {
  readonly agent: ReturnType<typeof useProjectAgent>;
  readonly projectName: string;
  readonly onDeleted: () => void;
}) {
  const { t } = useTranslation();

  const { agent, projectName } = props;
  const [confirmOpen, setConfirmOpen] = useState(false);

  const config = agent.overview?.config ?? null;
  if (!config) return null;
  const paused = config.pausedAt != null;
  const archived = config.archivedAt != null;
  const busy = agent.busy;

  const run = async (work: () => Promise<unknown>, errorTitle: string) => {
    const result = await work();
    if (result === null || result === false) {
      toastManager.add({
        type: "error",
        title: errorTitle,
        description: agent.error ?? t("common:proposedPlan_unknownError"),
      });
    }
  };

  return (
    <div className="space-y-6">
      <SettingsSectionShell title="workspace:lifecycle">
        <SettingsCard>
          <div className="flex items-center justify-between gap-3 px-4 py-3">
            <div className="min-w-0">
              <p className="text-ui font-medium">
                {paused ? t("workspace:resumeHub") : t("workspace:pauseHub")}
              </p>
              <p className="text-ui-sm text-muted-foreground">
                {paused
                  ? t("workspace:threadsAndAutomationsAreStoppedUntilYouResume")
                  : t("workspace:interruptsRunningThreadsAndStopsNewCoordinatorWakes")}
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy || archived}
              onClick={() =>
                void run(
                  () =>
                    paused
                      ? agent.resumeGroup(config.projectId)
                      : agent.pauseGroup(config.projectId),
                  paused ? "Unable to resume hub" : "Unable to pause hub",
                )
              }
            >
              {paused ? t("chat:detail_resume") : t("workspace:detail_pause")}
            </Button>
          </div>
          <div className="flex items-center justify-between gap-3 px-4 py-3">
            <div className="min-w-0">
              <p className="text-ui font-medium">{t("workspace:restartCoordinator")}</p>
              <p className="text-ui-sm text-muted-foreground">
                {t("workspace:stopsAndRestartsTheCoordinatorSSessionTranscriptIs")}
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy || paused || archived}
              onClick={() =>
                void run(
                  () => agent.restartCoordinator(config.projectId),
                  "Unable to restart the coordinator",
                )
              }
            >
              {t("common:restart")}
            </Button>
          </div>
          <div className="flex items-center justify-between gap-3 px-4 py-3">
            <div className="min-w-0">
              <p className="text-ui font-medium">{t("workspace:archiveHub")}</p>
              <p className="text-ui-sm text-muted-foreground">
                {t("workspace:archivesEveryThreadAndHidesTheHubInThe")}
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy || archived}
              onClick={() =>
                void run(() => agent.archiveGroup(config.projectId), "Unable to archive hub")
              }
            >
              {t("workspace:detail_archive")}
            </Button>
          </div>
        </SettingsCard>
      </SettingsSectionShell>

      <SettingsSectionShell title="workspace:dangerZone">
        <SettingsCard>
          <div className="space-y-3 px-4 py-3">
            <div className="min-w-0">
              <p className="text-ui font-medium text-destructive">{t("workspace:deleteHub")}</p>
              <p className="text-ui-sm text-muted-foreground">
                {t("workspace:deletesTheHubItsCoordinatorContextAndAutomationsThe")}
              </p>
            </div>
            <Button
              type="button"
              variant="destructive-outline"
              size="sm"
              disabled={busy}
              onClick={() => setConfirmOpen(true)}
            >
              {t("workspace:deleteHub2")}
            </Button>
          </div>
        </SettingsCard>
      </SettingsSectionShell>
      <HubDeleteDialog
        hub={confirmOpen ? { id: config.projectId, name: projectName } : null}
        onClose={() => setConfirmOpen(false)}
        onDeleted={props.onDeleted}
      />
    </div>
  );
}
