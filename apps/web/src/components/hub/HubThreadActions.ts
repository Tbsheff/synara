import type { ThreadId } from "@synara/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { useAppSettings } from "~/appSettings";
import { toastManager } from "~/components/ui/toast";
import { useComposerDraftStore } from "~/composerDraftStore";
import { copyTextToClipboard, useCopyThreadIdToClipboard } from "~/hooks/useCopyToClipboard";
import { useTranslation } from "~/i18n";
import { deleteActiveThreadFromClient } from "~/lib/activeThreadDelete";
import { gitRemoveWorktreeMutationOptions } from "~/lib/gitReactQuery";
import { dispatchThreadRename } from "~/lib/threadRename";
import { newCommandId } from "~/lib/utils";
import { readNativeApi } from "~/nativeApi";
import { usePinnedThreadsStore } from "~/pinnedThreadsStore";
import { useSplitViewStore } from "~/splitViewStore";
import { useTemporaryThreadStore } from "~/temporaryThreadStore";
import { useTerminalStateStore } from "~/terminalStateStore";

const errorDescription = (cause: unknown) => (cause instanceof Error ? cause.message : undefined);

function forgetDeletedThread(input: { readonly id: ThreadId; readonly projectId: string }) {
  usePinnedThreadsStore.getState().unpinThread(input.id);
  useComposerDraftStore.getState().clearDraftThread(input.id);
  useTerminalStateStore.getState().clearTerminalState(input.id);
  useSplitViewStore.getState().removeThreadFromSplitViews(input.id);
  useTemporaryThreadStore.getState().clearTemporaryThread(input.id);
}

export function useHubThreadActions(input: {
  readonly threadId: ThreadId;
  readonly title: string;
  readonly onDeleted: () => void;
}) {
  const { threadId, title, onDeleted } = input;
  const { t } = useTranslation();
  const { settings } = useAppSettings();
  const queryClient = useQueryClient();
  const removeWorktree = useMutation(gitRemoveWorktreeMutationOptions({ queryClient }));
  const copyThreadId = useCopyThreadIdToClipboard();

  const rename = async (newTitle: string) => {
    const outcome = await dispatchThreadRename({
      threadId,
      newTitle,
      unchangedTitles: [title],
    }).catch((cause: unknown) => {
      toastManager.add({
        type: "error",
        title: t("chat:toast_failedToRenameThread"),
        description: errorDescription(cause),
      });
      return null;
    });
    if (outcome === "empty") {
      toastManager.add({ type: "warning", title: t("chat:toast_threadTitleCannotBeEmpty") });
    }
  };

  const copyLink = () => {
    void copyTextToClipboard(`synara://thread/${encodeURIComponent(threadId)}`).then(
      () => toastManager.add({ type: "success", title: t("workspace:hubThreadLinkCopied") }),
      (cause: unknown) =>
        toastManager.add({
          type: "error",
          title: t("workspace:hubThreadLinkCopyFailed"),
          description: errorDescription(cause),
        }),
    );
  };

  const confirmAndDelete = async () => {
    const api = readNativeApi();
    if (!api) return;
    if (settings.confirmThreadDelete) {
      const confirmed = await api.dialogs.confirm(
        [
          t("workspace:deleteThread", { value0: title }),
          t("common:thisPermanentlyClearsConversationHistoryForThisThread"),
        ].join("\n"),
      );
      if (!confirmed) return;
    }
    await deleteActiveThreadFromClient({
      threadId,
      onDeleted: ({ thread }) => {
        forgetDeletedThread(thread);
        useComposerDraftStore.getState().clearProjectDraftThreadById(thread.projectId, thread.id);
        onDeleted();
      },
      removeWorktree: (worktree) => removeWorktree.mutateAsync(worktree),
    });
  };

  const deleteThread = () => {
    void confirmAndDelete().catch((cause: unknown) =>
      toastManager.add({
        type: "error",
        title: t("workspace:hubThreadDeleteFailed"),
        description: errorDescription(cause),
      }),
    );
  };

  const dismissPullRequest = (url: string) => {
    const api = readNativeApi();
    if (!api) return;
    void api.orchestration
      .dispatchCommand({
        type: "thread.pull-request.unlink",
        commandId: newCommandId(),
        threadId,
        url,
      })
      .catch((cause: unknown) =>
        toastManager.add({
          type: "error",
          title: t("workspace:hubThreadPrDismissFailed"),
          description: errorDescription(cause),
        }),
      );
  };

  return {
    rename,
    copyLink,
    copyThreadId: () => copyThreadId(threadId),
    deleteThread,
    dismissPullRequest,
  };
}
