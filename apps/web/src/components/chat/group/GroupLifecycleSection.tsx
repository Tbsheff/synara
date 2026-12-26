import { useRef, useState } from "react";

import { HubDeleteDialog } from "~/components/HubDeleteDialog";
import { SettingsRow, SettingsSectionShell } from "~/components/settings/SettingsPanelPrimitives";
import { Button } from "~/components/ui/button";
import { toastManager } from "~/components/ui/toast";
import { useTranslation } from "~/i18n";

import type { useProjectAgent } from "../project/useProjectAgent";

export function GroupLifecycleSection(props: {
  readonly agent: ReturnType<typeof useProjectAgent>;
  readonly projectName: string;
  readonly onDeleted: () => void;
}) {
  const { t } = useTranslation();

  const { agent, projectName } = props;
  const [confirmOpen, setConfirmOpen] = useState(false);
  const deleteButtonRef = useRef<HTMLButtonElement>(null);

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
        description: agent.readError() ?? t("common:proposedPlan_unknownError"),
      });
    }
  };

  return (
    <div className="space-y-8">
      <SettingsSectionShell title="workspace:lifecycle">
        <div className="divide-y divide-[var(--app-surface-divider)] border-t border-[var(--app-surface-divider)] [&>[data-slot=settings-row]]:px-0">
          <SettingsRow
            title={paused ? "workspace:resumeHub" : "workspace:pauseHub"}
            description={
              paused
                ? "workspace:threadsAndAutomationsAreStoppedUntilYouResume"
                : "workspace:interruptsRunningThreadsAndStopsNewCoordinatorWakes"
            }
            control={
              <Button
                type="button"
                variant={paused ? "default" : "outline"}
                size="sm"
                disabled={busy || archived}
                onClick={() =>
                  void run(
                    () =>
                      paused
                        ? agent.resumeGroup(config.projectId)
                        : agent.pauseGroup(config.projectId),
                    t(paused ? "workspace:hubResumeFailed" : "workspace:hubPauseFailed"),
                  )
                }
              >
                {paused ? t("chat:detail_resume") : t("workspace:detail_pause")}
              </Button>
            }
          />
          <SettingsRow
            title="workspace:restartCoordinator"
            description="workspace:stopsAndRestartsTheCoordinatorSSessionTranscriptIs"
            control={
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy || paused || archived}
                onClick={() =>
                  void run(
                    () => agent.restartCoordinator(config.projectId),
                    t("workspace:hubRestartCoordinatorFailed"),
                  )
                }
              >
                {t("common:restart")}
              </Button>
            }
          />
          <SettingsRow
            title="workspace:archiveHub"
            description="workspace:archivesEveryThreadAndHidesTheHubInThe"
            control={
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy || archived}
                onClick={() =>
                  void run(
                    () => agent.archiveGroup(config.projectId),
                    t("workspace:hubArchiveFailed"),
                  )
                }
              >
                {t("workspace:detail_archive")}
              </Button>
            }
          />
        </div>
      </SettingsSectionShell>

      <SettingsSectionShell title="workspace:dangerZone">
        <div className="divide-y divide-[var(--app-surface-divider)] border-t border-destructive/30 [&>[data-slot=settings-row]]:px-0">
          <SettingsRow
            title={<span className="text-destructive">{t("workspace:deleteHub")}</span>}
            description="workspace:deletesTheHubItsCoordinatorContextAndAutomationsThe"
            control={
              <Button
                ref={deleteButtonRef}
                type="button"
                variant="destructive-outline"
                size="sm"
                disabled={busy}
                onClick={() => setConfirmOpen(true)}
              >
                {t("workspace:deleteHub2")}
              </Button>
            }
          />
        </div>
      </SettingsSectionShell>
      <HubDeleteDialog
        hub={confirmOpen ? { id: config.projectId, name: projectName } : null}
        onClose={() => {
          setConfirmOpen(false);
          requestAnimationFrame(() => deleteButtonRef.current?.focus());
        }}
        onDeleted={props.onDeleted}
      />
    </div>
  );
}
