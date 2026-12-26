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
import { CircleAlertIcon, XIcon } from "~/lib/icons";

import type { LibraryUploadResolution, useLibraryUpload } from "./useLibraryUpload";

export function LibraryUploadStatus({ upload }: { upload: ReturnType<typeof useLibraryUpload> }) {
  const { t } = useTranslation();
  const { progress } = upload;
  const checking = upload.active && !progress && !upload.conflicts;
  return (
    <>
      {progress || checking ? (
        <div
          data-tone="quiet"
          className="hub-card mx-3 mb-2 flex flex-col gap-1.5 rounded-xl px-3 py-2"
        >
          <div className="flex items-center justify-between gap-2">
            <p
              className="min-w-0 truncate text-ui-xs font-medium tabular-nums text-foreground"
              role="status"
            >
              {progress
                ? t("workspace:libraryUploading", { done: progress.done, total: progress.total })
                : t("workspace:libraryUploadChecking")}
            </p>
            {progress ? (
              <Button
                type="button"
                size="xs"
                variant="ghost"
                className="-mr-1.5 h-5 px-1.5"
                onClick={upload.stop}
              >
                {t("workspace:libraryUploadStop")}
              </Button>
            ) : null}
          </div>
          {progress ? (
            <UsageProgressTrack
              label={t("workspace:libraryUploading", {
                done: progress.done,
                total: progress.total,
              })}
              remainingPercent={(progress.done / progress.total) * 100}
              className="h-1.5"
              fillClassName="bg-primary motion-reduce:transition-none"
              markerClassName=""
            />
          ) : null}
        </div>
      ) : null}
      {upload.message ? (
        <div className="mx-3 mb-2 flex items-start gap-2 rounded-xl border border-destructive/25 bg-destructive/[0.06] px-3 py-2 text-destructive">
          <CircleAlertIcon aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          <p
            className="min-w-0 flex-1 text-pretty text-ui-xs leading-snug wrap-anywhere"
            role="alert"
          >
            {upload.message}
          </p>
          <IconButton
            type="button"
            label={t("workspace:libraryUploadDismiss")}
            className="-mt-0.5 -mr-1.5 size-5 shrink-0 text-destructive/80 hover:text-destructive sm:size-5"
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
