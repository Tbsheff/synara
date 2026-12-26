import type { LibraryCommit } from "@synara/contracts";

import { PanelStateMessage } from "~/components/chat/PanelStateMessage";
import { Button } from "~/components/ui/button";
import { useTranslation } from "~/i18n";
import { formatRelativeTime } from "~/lib/relativeTime";
import { cn } from "~/lib/utils";

function deletedPathFromCommitMessage(message: string): string | null {
  return message.startsWith("Delete ") ? message.slice("Delete ".length) : null;
}

export function LibraryHistoryView({
  path,
  commits,
  busy,
  onRestore,
}: {
  readonly path: string | null;
  readonly commits: readonly LibraryCommit[] | null;
  readonly busy: boolean;
  readonly onRestore: (path: string, sha: string) => void;
}) {
  const { t, formatLocale } = useTranslation();
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-3">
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
                  className="flex items-center gap-2.5 rounded-lg px-2 py-2 text-ui transition-colors duration-150 motion-reduce:transition-none hover:bg-[var(--color-background-button-secondary-hover)]"
                >
                  <span
                    aria-hidden
                    className={cn(
                      "size-1.5 shrink-0 rounded-full",
                      index === 0 ? "bg-foreground/70" : "bg-muted-foreground/40",
                    )}
                  />
                  <div className="min-w-0 flex-1">
                    <p
                      className="truncate text-ui-sm font-medium leading-snug text-foreground"
                      title={commit.message}
                    >
                      {commit.message}
                    </p>
                    <p className="mt-0.5 flex items-center gap-1.5 text-ui-xs text-[var(--color-text-foreground-tertiary)]">
                      <span className="font-mono">{commit.sha.slice(0, 7)}</span>
                      <span aria-hidden>·</span>
                      <time dateTime={commit.at} className="tabular-nums">
                        {formatRelativeTime(commit.at, undefined, formatLocale)}
                      </time>
                    </p>
                  </div>
                  {restorePath !== null && restoreSha !== undefined ? (
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      className="shrink-0"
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
