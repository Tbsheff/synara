import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from "~/components/ui/alert-dialog";
import { Button } from "~/components/ui/button";
import { useTranslation } from "~/i18n";

import type { HubOnboarding } from "./useHubOnboarding";

export function GroupDiscardHubDialog(props: {
  readonly discard: HubOnboarding["discard"];
  readonly projectName: string;
  readonly onKeep: () => void;
}) {
  const { t } = useTranslation();
  const { discard } = props;
  return (
    <AlertDialog
      open={discard.open}
      onOpenChange={(next) => {
        if (!next && !discard.busy) discard.dismiss();
      }}
    >
      <AlertDialogPopup>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("settings:discardThisHub")}</AlertDialogTitle>
          <AlertDialogDescription>
            "{props.projectName}
            {t("settings:hasNoThreadsFilesOrLinkedRepositoriesYetDeleting")}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {discard.error ? (
          <p className="px-5 text-ui-sm text-destructive" role="alert">
            {discard.error}
          </p>
        ) : null}
        <AlertDialogFooter>
          <AlertDialogClose render={<Button variant="outline" size="sm" onClick={props.onKeep} />}>
            {t("settings:keepHub")}
          </AlertDialogClose>
          <Button
            size="sm"
            variant="destructive"
            disabled={discard.busy}
            onClick={() => void discard.confirm()}
          >
            {t("settings:discardHub")}
          </Button>
        </AlertDialogFooter>
      </AlertDialogPopup>
    </AlertDialog>
  );
}
