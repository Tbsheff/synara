import type { LibraryCommit } from "@synara/contracts";

import { PanelStateMessage } from "~/components/chat/PanelStateMessage";
import { Button } from "~/components/ui/button";
import { useTranslation } from "~/i18n";
import { ArrowLeftIcon } from "~/lib/icons";
import { formatRelativeTime } from "~/lib/relativeTime";

function deletedPathFromCommitMessage(message: string): string | null {
  return message.startsWith("Delete ") ? message.slice("Delete ".length) : null;
}

export function LibraryHistoryView({
  path,
  commits,
  busy,
  onBack,
  onRestore,
}: {
  readonly path: string | null;
  readonly commits: readonly LibraryCommit[] | null;
  readonly busy: boolean;
  readonly onBack: () => void;
  readonly onRestore: (path: string, sha: string) => void;
}) {
  const { t, formatLocale } = useTranslation();
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center px-2 pb-1">
        <button
          type="button"
          aria-label={t("workspace:backToLibraryFromHistory")}
          title={t("workspace:backToLibrary")}
          className="flex min-w-0 flex-1 items-center gap-1 rounded-md px-1.5 py-0.5 text-left text-ui-sm text-muted-foreground transition-colors hover:bg-[var(--color-background-button-secondary-hover)] hover:text-foreground focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
          onClick={onBack}
        >
          <ArrowLeftIcon className="size-3.5 shrink-0" />
          <span className="min-w-0 truncate" title={path ?? t("chat:library")}>
            {path === null ? t("workspace:history") : t("workspace:history2", { value0: path })}
          </span>
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-1">
        {commits === null ? (
          <PanelStateMessage density="compact" fill="flex">
            <p>{t("workspace:loadingHistory")}</p>
          </PanelStateMessage>
        ) : commits.length === 0 ? (
          <PanelStateMessage density="compact" fill="flex">
            <p>{t("workspace:noVersionsYet")}</p>
          </PanelStateMessage>
        ) : (
          <ul className="flex flex-col gap-0.5">
            {commits.map((commit, index) => {
              const deletedPath = deletedPathFromCommitMessage(commit.message);
              const shaBeforeDelete = deletedPath !== null ? commits[index + 1]?.sha : undefined;
              const restorePath = path ?? deletedPath;
              const restoreSha = path === null ? shaBeforeDelete : commit.sha;
              return (
                <li
                  key={commit.sha}
                  className="flex items-center gap-1.5 rounded-md px-2 py-1 text-ui"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium text-foreground" title={commit.message}>
                      {commit.message}
                    </p>
                    <p className="text-ui-xs text-muted-foreground">
                      {commit.sha.slice(0, 7)} ·{" "}
                      {formatRelativeTime(commit.at, undefined, formatLocale)}
                    </p>
                  </div>
                  {restorePath !== null && restoreSha !== undefined ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() => onRestore(restorePath, restoreSha)}
                    >
                      {t("common:app_restore")}
                    </Button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
