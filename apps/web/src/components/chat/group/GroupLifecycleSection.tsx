import { useRef, useState } from "react";

import { HubDeleteDialog } from "~/components/HubDeleteDialog";
import { HUB_DANGER_BUTTON_CLASS, HUB_SECONDARY_BUTTON_CLASS } from "~/components/hub/hubStyles";
import { toastManager } from "~/components/ui/toast";
import { useTranslation } from "~/i18n";
import { ArchiveIcon, MoonIcon, PlayIcon, RefreshCwIcon, TrashCanIcon } from "~/lib/icons";
import { cn } from "~/lib/utils";

import type { useProjectAgent } from "../project/useProjectAgent";
import { HubSettingsHeading, HubSettingsRow } from "./HubSettingsRow";

const SECONDARY_ICON_BUTTON_CLASS = cn(HUB_SECONDARY_BUTTON_CLASS, "gap-1");
const DANGER_ICON_BUTTON_CLASS = cn(HUB_DANGER_BUTTON_CLASS, "gap-1");
const BUTTON_ICON_CLASS = "-ml-1 size-5 shrink-0";

interface GroupLifecycleProps {
  readonly agent: ReturnType<typeof useProjectAgent>;
  readonly projectName: string;
  readonly onDeleted: () => void;
}

function useLifecycleAction(agent: GroupLifecycleProps["agent"]) {
  const { t } = useTranslation();
  return async (work: () => Promise<unknown>, errorTitle: string) => {
    const result = await work();
    if (result === null || result === false) {
      toastManager.add({
        type: "error",
        title: errorTitle,
        description: agent.readError() ?? t("common:proposedPlan_unknownError"),
      });
    }
  };
}

export function GroupLifecycleSection({ agent }: GroupLifecycleProps) {
  const { t } = useTranslation();
  const run = useLifecycleAction(agent);

  const config = agent.overview?.config ?? null;
  if (!config) return null;
  const paused = config.pausedAt != null;
  const archived = config.archivedAt != null;
  const busy = agent.busy;

  return (
    <div>
      <HubSettingsRow
        label={t(paused ? "workspace:resumeHub" : "workspace:pauseHub")}
        description={t(
          paused
            ? "workspace:threadsAndAutomationsAreStoppedUntilYouResume"
            : "workspace:hubPauseDescription",
        )}
      >
        <button
          type="button"
          className={SECONDARY_ICON_BUTTON_CLASS}
          disabled={busy || archived}
          onClick={() =>
            void run(
              () =>
                paused ? agent.resumeGroup(config.projectId) : agent.pauseGroup(config.projectId),
              t(paused ? "workspace:hubResumeFailed" : "workspace:hubPauseFailed"),
            )
          }
        >
          {paused ? (
            <PlayIcon className="size-4 shrink-0" aria-hidden />
          ) : (
            <MoonIcon className={BUTTON_ICON_CLASS} aria-hidden />
          )}
          {paused ? t("chat:detail_resume") : t("workspace:detail_pause")}
        </button>
      </HubSettingsRow>
      <HubSettingsRow
        label={t("workspace:restartCoordinator")}
        description={t("workspace:hubRestartDescription")}
      >
        <button
          type="button"
          className={SECONDARY_ICON_BUTTON_CLASS}
          disabled={busy || paused || archived}
          onClick={() =>
            void run(
              () => agent.restartCoordinator(config.projectId),
              t("workspace:hubRestartCoordinatorFailed"),
            )
          }
        >
          <RefreshCwIcon className={BUTTON_ICON_CLASS} aria-hidden />
          {t("common:restart")}
        </button>
      </HubSettingsRow>
    </div>
  );
}

export function GroupArchiveSection({ agent, projectName, onDeleted }: GroupLifecycleProps) {
  const { t } = useTranslation();
  const run = useLifecycleAction(agent);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const deleteButtonRef = useRef<HTMLButtonElement>(null);

  const config = agent.overview?.config ?? null;
  if (!config) return null;
  const archived = config.archivedAt != null;
  const busy = agent.busy;

  return (
    <div>
      <HubSettingsRow label={t("workspace:archiveHub")}>
        <button
          type="button"
          className={SECONDARY_ICON_BUTTON_CLASS}
          title={t("workspace:archivesEveryThreadAndHidesTheHubInThe")}
          disabled={busy || archived}
          onClick={() =>
            void run(() => agent.archiveGroup(config.projectId), t("workspace:hubArchiveFailed"))
          }
        >
          <ArchiveIcon className={BUTTON_ICON_CLASS} aria-hidden />
          {t("workspace:detail_archive")}
        </button>
      </HubSettingsRow>
      <HubSettingsHeading className="pt-3" titleClassName="font-hub-label">
        {t("workspace:dangerZone")}
      </HubSettingsHeading>
      <HubSettingsRow
        label={t("workspace:deleteHub")}
        description={t("workspace:hubDeleteRowDescription")}
      >
        <button
          ref={deleteButtonRef}
          type="button"
          className={DANGER_ICON_BUTTON_CLASS}
          disabled={busy}
          onClick={() => setConfirmOpen(true)}
        >
          <TrashCanIcon className={BUTTON_ICON_CLASS} aria-hidden />
          {t("workspace:hubNoteDelete")}
        </button>
      </HubSettingsRow>
      <HubDeleteDialog
        hub={confirmOpen ? { id: config.projectId, name: projectName } : null}
        onClose={() => {
          setConfirmOpen(false);
          requestAnimationFrame(() => deleteButtonRef.current?.focus());
        }}
        onDeleted={onDeleted}
      />
    </div>
  );
}
