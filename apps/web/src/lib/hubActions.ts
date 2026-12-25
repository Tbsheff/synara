import type { ProjectId } from "@synara/contracts";

import { useProjectAgentSummariesStore } from "~/components/chat/project/useProjectAgentSummaries";
import { toastManager } from "~/components/ui/toast";
import { t } from "~/i18n";
import { useStore } from "~/store";
import { readHostSession, type HostSession } from "./hostSession";

export type HubLifecycleAction = "pause" | "resume" | "archive" | "unarchive";

const FAILURE_TITLE_KEYS = {
  pause: "workspace:hubPauseFailed",
  resume: "workspace:hubResumeFailed",
  archive: "workspace:hubArchiveFailed",
  unarchive: "workspace:hubUnarchiveFailed",
} as const;

const PROJECT_AGENT_METHODS = {
  pause: "pauseGroup",
  resume: "resumeGroup",
  archive: "archiveGroup",
  unarchive: "unarchiveGroup",
} as const;

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : t("common:proposedPlan_unknownError");
}

export function showRetryableError(input: {
  readonly title: string;
  readonly description: string;
  readonly retryLabel?: string;
  readonly retry: () => unknown;
}): void {
  const toastId = toastManager.add({
    type: "error",
    title: input.title,
    description: input.description,
    actionProps: {
      children: input.retryLabel ?? t("workspace:hubRetry"),
      onClick: () => {
        toastManager.close(toastId);
        void input.retry();
      },
    },
  });
}

export async function runHubLifecycleAction(
  action: HubLifecycleAction,
  hub: { readonly id: ProjectId; readonly name: string },
  originSession?: HostSession,
): Promise<boolean> {
  const session = originSession ?? readHostSession();
  if (!session) return false;
  const request = { requestId: crypto.randomUUID(), projectId: hub.id };
  const change = session.call((api) => api.projectAgent[PROJECT_AGENT_METHODS[action]](request));
  const done = await change.then(
    (overview) => {
      useProjectAgentSummariesStore.getState().applyOverview(overview);
      return true;
    },
    (error: unknown) => {
      showRetryableError({
        title: t(FAILURE_TITLE_KEYS[action]),
        description: errorText(error),
        retry: () => runHubLifecycleAction(action, hub, session),
      });
      return false;
    },
  );
  if (done && action === "archive") {
    const toastId = toastManager.add({
      type: "success",
      title: t("workspace:hubArchivedNamed", { name: hub.name }),
      actionProps: {
        children: t("workspace:toast_undo"),
        onClick: () => {
          toastManager.close(toastId);
          void runHubLifecycleAction("unarchive", hub, session);
        },
      },
    });
  }
  return done;
}

export async function syncShellSnapshot(session: HostSession): Promise<void> {
  const snapshot = await session.call((api) => api.orchestration.getShellSnapshot());
  useStore.getState().syncServerShellSnapshot(snapshot);
}
