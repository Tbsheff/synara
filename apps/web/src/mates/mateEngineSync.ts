import type { ModelSelection, ProjectId, ThreadId } from "@synara/contracts";

import { useProjectAgentSummariesStore } from "~/components/chat/project/useProjectAgentSummaries";
import { createThreadModelSelectionSync } from "~/components/chat/threadModelSelectionSync";
import { toastManager } from "~/components/ui/toast";
import { useComposerDraftStore } from "~/composerDraftStore";
import { t } from "~/i18n";
import { hasActiveComposerSend, subscribeComposerSends } from "~/lib/composerSendOwnership";
import { readNativeApi } from "~/nativeApi";
import { useStore } from "~/store";

import { messageOf, useMatesStore } from "./matesStore";

const saving = new Map<ThreadId, Promise<void>>();

function resolveCoordinatorProjectId(threadId: ThreadId): ProjectId | undefined {
  for (const summary of useProjectAgentSummariesStore.getState().summariesByProjectId.values()) {
    if (summary.coordinatorThreadId === threadId) {
      return summary.projectId;
    }
  }
  return useStore.getState().threadShellById?.[threadId]?.projectId;
}

async function saveMateEngine(threadId: ThreadId, modelSelection: ModelSelection): Promise<void> {
  const api = readNativeApi();
  if (!api) return;
  const mate = useMatesStore.getState().data.mates.find((entry) => entry.threadId === threadId);
  if (mate) {
    const next = await api.mates.update({ id: mate.id, modelSelection });
    useMatesStore.getState().applyEvent({ type: "mate-upserted", mate: next });
    return;
  }
  if (!api.projectAgent) return;
  const projectId = resolveCoordinatorProjectId(threadId);
  if (!projectId) return;
  const overview = await api.projectAgent.getOverview({ projectId });
  const existing = overview.config;
  const updated = await api.projectAgent.configure({
    requestId: crypto.randomUUID(),
    projectId,
    coordinatorModelSelection: modelSelection,
    ...(existing
      ? {
          coordinatorName: existing.coordinatorName,
          limits: existing.limits,
          captureEnabled: existing.captureEnabled,
          expectedRevision: existing.revision,
        }
      : {}),
  });
  useProjectAgentSummariesStore.getState().applyOverview(updated);
}

export function saveMateEngineNow(
  threadId: ThreadId,
  modelSelection: ModelSelection,
): Promise<void> {
  const previous = saving.get(threadId) ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(() => saveMateEngine(threadId, modelSelection));
  saving.set(threadId, next);
  const forget = () => {
    if (saving.get(threadId) === next) saving.delete(threadId);
  };
  next.then(forget, forget);
  return next;
}

export const mateEngineSync = createThreadModelSelectionSync({
  acrossProviders: true,
  persist: saveMateEngineNow,
  showSelection: (threadId, modelSelection) =>
    useComposerDraftStore.getState().setModelSelection(threadId, modelSelection),
  reportFailure: (error) =>
    toastManager.add({
      type: "error",
      title: t("mates:engineSaveFailed"),
      description: messageOf(error),
    }),
  isSending: hasActiveComposerSend,
  subscribeSends: subscribeComposerSends,
});
