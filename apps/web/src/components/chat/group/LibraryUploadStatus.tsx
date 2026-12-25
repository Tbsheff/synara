import type { LibraryUploadConflict } from "@synara/contracts";

import { UsageProgressTrack } from "~/components/UsageProgressTrack";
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
import { IconButton } from "~/components/ui/icon-button";
import { useTranslation } from "~/i18n";
import { XIcon } from "~/lib/icons";

import type { LibraryUploadResolution, useLibraryUpload } from "./useLibraryUpload";

export function LibraryUploadStatus({ upload }: { upload: ReturnType<typeof useLibraryUpload> }) {
  const { t } = useTranslation();
  const { progress } = upload;
  const checking = upload.active && !progress && !upload.conflicts;
  return (
    <>
      {progress || checking ? (
        <div className="flex items-center gap-2 px-3 pb-2">
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <p className="truncate text-ui-sm tabular-nums text-muted-foreground" role="status">
              {progress
                ? t("workspace:libraryUploading", { done: progress.done, total: progress.total })
                : t("workspace:libraryUploadChecking")}
            </p>
            {progress ? (
              <UsageProgressTrack
                label={t("workspace:libraryUploading", {
                  done: progress.done,
                  total: progress.total,
                })}
                remainingPercent={(progress.done / progress.total) * 100}
                className="h-1"
                fillClassName="bg-primary motion-reduce:transition-none"
                markerClassName=""
              />
            ) : null}
          </div>
          {progress ? (
            <Button type="button" size="xs" variant="ghost" onClick={upload.stop}>
              {t("workspace:libraryUploadStop")}
            </Button>
          ) : null}
        </div>
      ) : null}
      {upload.message ? (
        <div className="flex items-start gap-1 px-3 pb-2">
          <p
            className="min-w-0 flex-1 text-pretty text-ui-sm text-destructive wrap-anywhere"
            role="alert"
          >
            {upload.message}
          </p>
          <IconButton
            type="button"
            label={t("workspace:libraryUploadDismiss")}
            onClick={upload.dismissMessage}
          >
            <XIcon className="size-3" />
          </IconButton>
        </div>
      ) : null}
      <LibraryConflictDialog conflicts={upload.conflicts} onResolve={upload.resolveConflicts} />
    </>
  );
}

function LibraryConflictDialog({
  conflicts,
  onResolve,
}: {
  conflicts: readonly LibraryUploadConflict[] | null;
  onResolve: (resolution: LibraryUploadResolution | null) => void;
}) {
  const { t } = useTranslation();
  const blocked = conflicts?.some((conflict) => !conflict.replaceable) ?? false;
  const hasFolder = conflicts?.some((conflict) => conflict.kind === "directory") ?? false;
  return (
    <AlertDialog
      open={conflicts !== null}
      onOpenChange={(open) => {
        if (!open) onResolve(null);
      }}
    >
      <AlertDialogPopup>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {t("workspace:libraryConflictTitle", {
              count: conflicts?.length ?? 0,
              name: conflicts?.[0]?.name ?? "",
            })}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {blocked
              ? t("workspace:libraryConflictBlocked")
              : hasFolder
                ? t("workspace:libraryConflictFolder")
                : t("workspace:libraryConflictFile")}
          </AlertDialogDescription>
          <ul className="flex max-h-40 flex-col gap-1 overflow-y-auto text-ui-sm text-muted-foreground">
            {conflicts?.map((conflict) => (
              <li key={conflict.name} className="wrap-anywhere">
                {conflicts.length > 1 ? (
                  <span className="font-medium text-foreground">{conflict.name} </span>
                ) : null}
                {t("workspace:libraryConflictSavedAs", { name: conflict.keepBothName })}
              </li>
            ))}
          </ul>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogClose render={<Button variant="ghost" size="sm" />}>
            {t("common:form_cancel")}
          </AlertDialogClose>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={blocked}
            onClick={() => onResolve("replace")}
          >
            {t("workspace:libraryReplace")}
          </Button>
          <Button type="button" size="sm" onClick={() => onResolve("keep-both")}>
            {t("workspace:libraryKeepBoth")}
          </Button>
        </AlertDialogFooter>
      </AlertDialogPopup>
    </AlertDialog>
  );
}
