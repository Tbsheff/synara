// Browser shutdown cannot await an RPC, so keep the native unsaved-changes warning while any buffer is dirty.
import { useBlocker } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { flushWorkspaceEditors, hasUnsavedWorkspaceEditors } from "~/lib/workspaceEditorSession";
import { toastManager } from "./ui/toast";
import { useTranslation } from "~/i18n";

export function EditorDirtyRouteGuard() {
  const { t } = useTranslation();

  const client = useQueryClient();
  useBlocker({
    shouldBlockFn: async () => {
      if (!hasUnsavedWorkspaceEditors(client)) return false;
      const saved = await flushWorkspaceEditors(client);
      const stillUnsaved = !saved || hasUnsavedWorkspaceEditors(client);
      if (stillUnsaved)
        toastManager.add({
          type: "error",
          title: t("common:couldNotSaveEditorChanges"),
          description: t("common:yourDraftIsPreservedResolveTheSaveErrorIn"),
        });
      return stillUnsaved;
    },
    enableBeforeUnload: () => hasUnsavedWorkspaceEditors(client),
  });
  return null;
}
