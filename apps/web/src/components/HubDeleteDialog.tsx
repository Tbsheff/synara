import type { ProjectId } from "@synara/contracts";
import { useState } from "react";

import { useTranslation } from "~/i18n";
import { readHostSession } from "~/lib/hostSession";
import { errorText } from "~/lib/hubActions";
import { useStore } from "~/store";
import { buildGroupDeletedNotice } from "./chat/group/groupLifecycle.logic";
import {
  AlertDialog,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from "./ui/alert-dialog";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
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
      <AlertDialogPopup>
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
      <AlertDialogHeader>
        <AlertDialogTitle className="text-balance">
          {t("workspace:deleteHubNamed", { name: hub.name })}
        </AlertDialogTitle>
        <AlertDialogDescription className="text-pretty">
          {t("workspace:deletesTheHubItsCoordinatorContextAndAutomationsThe")}
        </AlertDialogDescription>
        <div className="mt-3 grid gap-1.5 text-left">
          <span className="select-text text-ui-sm font-medium text-foreground">
            {t("workspace:typeToConfirm", { value0: hub.name })}
          </span>
          <Input
            autoFocus
            value={confirmName}
            disabled={deleting}
            placeholder={hub.name}
            aria-label={t("workspace:typeTheHubNameToConfirmDeletion")}
            onChange={(event) => setConfirmName(event.target.value)}
          />
        </div>
        <p
          role="alert"
          className="mt-2 rounded-lg border border-destructive/25 bg-destructive/10 px-3 py-2 text-left text-ui-sm text-destructive empty:hidden"
        >
          {error}
        </p>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <Button size="sm" type="button" variant="outline" disabled={deleting} onClick={onClose}>
          {t("common:form_cancel")}
        </Button>
        <Button size="sm" type="submit" variant="destructive" disabled={!nameMatches || deleting}>
          {deleting ? t("workspace:deleting") : t("workspace:deleteHub")}
        </Button>
      </AlertDialogFooter>
    </form>
  );
}
