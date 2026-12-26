import { useTranslation } from "~/i18n";
import { formatRelativeTime } from "~/lib/relativeTime";
import { cn } from "~/lib/utils";

import type { HubArtifact } from "./hubArtifacts.logic";

export function HubArtifactsStrip({
  root,
  artifacts,
  isNew,
  onOpen,
}: {
  readonly root: string | null;
  readonly artifacts: readonly HubArtifact[];
  readonly isNew: (artifact: HubArtifact) => boolean;
  readonly onOpen: (artifact: HubArtifact) => void;
}) {
  const { t, formatLocale } = useTranslation();
  if (root === null || artifacts.length === 0) return null;

  return (
    <section
      aria-label={t("workspace:hubArtifacts")}
      data-testid="hub-artifacts-strip"
      className="flex min-w-0 flex-col gap-1"
    >
      <h3 className="flex min-h-7 items-center justify-between gap-2 px-2 py-1 text-ui-xs font-medium text-muted-foreground">
        <span className="truncate">{t("workspace:hubArtifacts")}</span>
        <span className="shrink-0 font-normal tabular-nums text-muted-foreground/75">
          {artifacts.length}
        </span>
      </h3>
      <ul className="flex min-w-0 flex-col gap-0.5">
        {artifacts.map((artifact) => {
          const fresh = isNew(artifact);
          return (
            <li key={artifact.relativePath} className="min-w-0">
              <button
                type="button"
                data-testid="hub-artifact"
                aria-label={t(
                  fresh ? "workspace:hubOpenNewArtifact" : "workspace:hubOpenArtifact",
                  { value0: artifact.name },
                )}
                title={artifact.name}
                onClick={() => onOpen(artifact)}
                className={cn(
                  "flex min-h-8 w-full min-w-0 cursor-pointer items-center justify-between gap-3 rounded-lg px-2 py-1.5 text-start",
                  "transition-[background-color,color,scale] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none",
                  "hover:bg-foreground/[0.04] motion-safe:active:scale-[0.985]",
                  "focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring",
                )}
              >
                <span className="min-w-0 flex-1 truncate text-ui-sm font-normal text-foreground">
                  {artifact.name}
                </span>
                <span className="flex shrink-0 items-center gap-2 text-ui-xs leading-none tabular-nums text-muted-foreground">
                  {fresh ? (
                    <span data-testid="hub-artifact-new" className="font-medium text-foreground/80">
                      {t("workspace:hubArtifactNew")}
                    </span>
                  ) : null}
                  <span>{formatRelativeTime(artifact.modifiedAt, undefined, formatLocale)}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
