import type { LibraryEntry } from "@synara/contracts";
import { formatBytes } from "@synara/shared/formatBytes";
import type { ReactNode } from "react";

import "~/components/hub/context.css";
import { HubIconButton } from "~/components/hub/HubIconButton";
import { HUB_PRIMARY_BUTTON_CLASS } from "~/components/hub/hubStyles";
import { Dialog, DialogPopup, DialogTitle } from "~/components/ui/dialog";
import { useTranslation } from "~/i18n";
import { XIcon } from "~/lib/icons";
import { formatRelativeTimeAgo } from "~/lib/relativeTime";

import { libraryTypeLabel } from "./LibraryEntryViews";

export function LibraryViewerDialog({
  open,
  onClose,
  tag,
  folder,
  name,
  detail,
  actions,
  children,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly tag: string;
  readonly folder?: string | undefined;
  readonly name: string;
  readonly detail?: string | undefined;
  readonly actions?: ReactNode;
  readonly children: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogPopup
        showCloseButton={false}
        bottomStickOnMobile={false}
        backdropClassName="bg-[var(--hub-scrim)]"
        className="hub-dialog hub-viewer-dialog overflow-hidden"
      >
        <div className="flex h-[45px] shrink-0 items-center gap-1 border-b border-hub-line px-2">
          <span className="flex h-5 shrink-0 items-center rounded-full bg-hub-field px-2 text-hub-xs text-hub-ink-2">
            {tag}
          </span>
          <DialogTitle className="ml-2 flex min-w-0 items-center text-hub font-hub-label text-hub-ink">
            {folder ? <span className="truncate text-hub-ink-2">{folder} /&nbsp;</span> : null}
            <span className="truncate">{name}</span>
          </DialogTitle>
          {detail ? (
            <span className="ml-2 shrink-0 text-hub-sm text-hub-ink-2">{detail}</span>
          ) : null}
          <div className="min-w-0 flex-1" />
          {actions}
          <HubIconButton label={t("common:app_close")} onClick={onClose}>
            <XIcon />
          </HubIconButton>
        </div>
        <div className="flex min-h-0 flex-1 flex-col">{children}</div>
      </DialogPopup>
    </Dialog>
  );
}

export interface LibraryEntryInfo {
  readonly entry: LibraryEntry;
  readonly name: string;
  readonly where: string;
  readonly addedBy: string | null;
}

export function LibraryInfoDialog({
  info,
  onClose,
}: {
  readonly info: LibraryEntryInfo | null;
  readonly onClose: () => void;
}) {
  const { t, formatLocale } = useTranslation();
  const rows: ReadonlyArray<readonly [string, string]> = info
    ? [
        [
          t("workspace:libraryKind"),
          info.entry.kind === "directory"
            ? t("workspace:folder")
            : libraryTypeLabel(info.entry.name, t("common:file")),
        ],
        ...(info.entry.kind === "file"
          ? ([[t("workspace:librarySize"), formatBytes(info.entry.sizeBytes)]] as const)
          : []),
        [t("workspace:libraryWhere"), info.where],
        [
          t("workspace:libraryModified"),
          formatRelativeTimeAgo(info.entry.modifiedAt, undefined, formatLocale),
        ],
        ...(info.addedBy ? ([[t("workspace:libraryAddedBy"), info.addedBy]] as const) : []),
      ]
    : [];
  return (
    <Dialog
      open={info !== null}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogPopup
        showCloseButton={false}
        bottomStickOnMobile={false}
        backdropClassName="bg-[var(--hub-scrim)]"
        className="hub-dialog hub-info-dialog"
      >
        <div className="-mt-1.5 -mr-1.5 mb-[22px] flex items-start gap-1">
          <DialogTitle className="min-w-0 flex-1 pt-px text-hub-lg font-hub-heading text-hub-ink wrap-anywhere">
            {info?.name}
          </DialogTitle>
          <HubIconButton label={t("common:app_close")} onClick={onClose}>
            <XIcon className="size-5!" />
          </HubIconButton>
        </div>
        <dl className="grid grid-cols-[minmax(58px,auto)_1fr] gap-x-7 gap-y-3 text-hub">
          {rows.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-hub-ink-2">{label}</dt>
              <dd className="min-w-0 text-hub-ink wrap-anywhere">{value}</dd>
            </div>
          ))}
        </dl>
        <div className="mt-6 flex justify-end">
          <button type="button" className={HUB_PRIMARY_BUTTON_CLASS} onClick={onClose}>
            {t("workspace:libraryDone")}
          </button>
        </div>
      </DialogPopup>
    </Dialog>
  );
}
