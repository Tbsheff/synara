import type { ProjectId } from "@synara/contracts";
import { useState } from "react";

import { useTranslation } from "~/i18n";
import { readHostSession } from "~/lib/hostSession";
import { errorText } from "~/lib/hubActions";
import { useStore } from "~/store";
import { buildGroupDeletedNotice } from "./chat/group/groupLifecycle.logic";
import "./hub/list.css";
import { HUB_DANGER_BUTTON_CLASS, HUB_SECONDARY_BUTTON_CLASS } from "./hub/hubStyles";
import {
  AlertDialog,
  AlertDialogDescription,
  AlertDialogPopup,
  AlertDialogTitle,
} from "./ui/alert-dialog";
import { toastManager } from "./ui/toast";

interface DeletableHub {
  readonly id: ProjectId;
  readonly name: string;
}

export function HubDeleteDialog({
  hub,
  onClose,
  onDeleted,
}: {
  readonly hub: DeletableHub | null;
  readonly onClose: () => void;
  readonly onDeleted?: (() => void) | undefined;
}) {
  const [deleting, setDeleting] = useState(false);
  return (
    <AlertDialog
      open={hub !== null}
      onOpenChange={(open) => {
        if (!open && !deleting) onClose();
      }}
    >
      <AlertDialogPopup
        className="hub-dialog hub-new-dialog max-w-[440px]"
        bottomStickOnMobile={false}
      >
        {hub ? (
          <HubDeleteForm
            key={hub.id}
            hub={hub}
            deleting={deleting}
            onDeletingChange={setDeleting}
            onClose={onClose}
            onDeleted={onDeleted}
          />
        ) : null}
      </AlertDialogPopup>
    </AlertDialog>
  );
}

function HubDeleteForm({
  hub,
  deleting,
  onDeletingChange,
  onClose,
  onDeleted,
}: {
  readonly hub: DeletableHub;
  readonly deleting: boolean;
  readonly onDeletingChange: (deleting: boolean) => void;
  readonly onClose: () => void;
  readonly onDeleted: (() => void) | undefined;
}) {
  const { t } = useTranslation();
  const [confirmName, setConfirmName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const typedName = confirmName.trim();
  const nameMatches = typedName.length > 0 && typedName === hub.name.trim();

  const deleteHub = async () => {
    const session = readHostSession();
    if (!session || !nameMatches || deleting) return;
    onDeletingChange(true);
    setError(null);
    const input = { requestId: crypto.randomUUID(), projectId: hub.id, confirmName: typedName };
    const attempt = await session
      .call((api) => api.projectAgent.deleteGroup(input))
      .then(
        (result) => ({ result, cause: null }),
        (cause: unknown) => ({ result: null, cause }),
      );
    onDeletingChange(false);
    if (!attempt.result) {
      setError(errorText(attempt.cause));
      return;
    }
    useStore.getState().removeDeletedProjectFromClientState(hub.id);
    const notice = buildGroupDeletedNotice(attempt.result);
    toastManager.add({
      type: notice ? "info" : "success",
      title: t("workspace:hubDeleted"),
      ...(notice ? { description: notice.description, data: { copyItems: notice.copyItems } } : {}),
    });
    onClose();
    onDeleted?.();
  };

  return (
    <form
      className="contents"
      onSubmit={(event) => {
        event.preventDefault();
        void deleteHub();
      }}
    >
      <div className="flex min-h-0 flex-col gap-3 overflow-y-auto px-6 pt-[18px] pb-2">
        <AlertDialogTitle className="text-hub-lg leading-[calc(28/20)] font-hub-heading text-balance text-hub-ink [font-family:inherit] [overflow-wrap:anywhere]">
          {t("workspace:deleteHubNamed", { name: hub.name })}
        </AlertDialogTitle>
        <AlertDialogDescription className="text-hub text-pretty text-hub-ink-2">
          {t("workspace:deletesTheHubItsCoordinatorContextAndAutomationsThe")}
        </AlertDialogDescription>
        <div className="mt-2 flex flex-col gap-3">
          <span className="text-hub leading-none font-hub-label text-hub-ink select-text">
            {t("workspace:typeToConfirm", { value0: hub.name })}
          </span>
          <input
            autoFocus
            value={confirmName}
            disabled={deleting}
            placeholder={hub.name}
            aria-label={t("workspace:typeTheHubNameToConfirmDeletion")}
            className="hub-field h-10 w-full rounded-[10px] bg-hub-field px-4 text-hub-md text-hub-ink outline-none placeholder:text-hub-ink-3"
            onChange={(event) => setConfirmName(event.target.value)}
          />
        </div>
        <p role="alert" className="text-hub-sm text-hub-danger empty:hidden">
          {error}
        </p>
      </div>
      <div className="flex shrink-0 justify-end gap-2 px-6 pt-5 pb-6">
        <button
          type="button"
          className={HUB_SECONDARY_BUTTON_CLASS}
          disabled={deleting}
          onClick={onClose}
        >
          {t("common:form_cancel")}
        </button>
        <button
          type="submit"
          className={HUB_DANGER_BUTTON_CLASS}
          disabled={!nameMatches || deleting}
        >
          {deleting ? t("workspace:deleting") : t("workspace:deleteHub")}
        </button>
      </div>
    </form>
  );
}
