// Lazy-loaded so the diff renderer and worker infrastructure never ship to users who only read the list or Summary.

import type { PullRequestDetail, PullRequestDetailInput } from "@synara/contracts";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";

import { DiffPanelPatchViewport } from "~/components/DiffPanelPatchViewport";
import { DiffWorkerPoolProvider } from "~/components/DiffWorkerPoolProvider";
import { DiffPanelLoadingState } from "~/components/DiffPanelShell";
import { useTheme } from "~/hooks/useTheme";
import {
  getRenderablePatch,
  sortFileDiffsByPath,
  summarizeRenderablePatchStats,
} from "~/lib/diffRendering";
import { pullRequestDiffQueryOptions } from "~/lib/pullRequestReactQuery";
import { cn } from "~/lib/utils";
import { PullRequestDiffStat } from "./PullRequestDiffStat";
import { PullRequestMetaLine } from "./PullRequestMetaLine";
import { PR_META_TEXT_CLASS_NAME } from "./pullRequestText";
import { PullRequestWarningNote } from "./PullRequestWarningNote";
import { useTranslation } from "~/i18n";

export function PullRequestCodeTab({
  input,
  detail,
  layout: layoutProp,
}: {
  input: PullRequestDetailInput;
  detail: PullRequestDetail;
  layout?: "dock" | "page";
}) {
  const { t } = useTranslation();
  const layout = layoutProp ?? "page";

  const { resolvedTheme } = useTheme();
  const [collapsedFiles, setCollapsedFiles] = useState<Set<string>>(() => new Set());
  const [diffRenderModeOverride, setDiffRenderModeOverride] = useState<"stacked" | "split" | null>(
    null,
  );
  const diffRenderMode = diffRenderModeOverride ?? (layout === "dock" ? "stacked" : "split");
  const diffQuery = useQuery(pullRequestDiffQueryOptions(input));

  // Parse once per distinct patch: every collapse toggle or theme change re-renders this tab and a patch can be 8 MiB.
  const patch = diffQuery.data?.patch;
  const renderablePatch = useMemo(
    () =>
      getRenderablePatch(
        patch,
        `pull-request:${input.projectId ?? ""}:${input.repository}:${input.number}`,
      ),
    [input.number, input.projectId, input.repository, patch],
  );
  const renderableFiles = useMemo(
    () => (renderablePatch?.kind === "files" ? sortFileDiffsByPath(renderablePatch.files) : []),
    [renderablePatch],
  );
  const patchTotals = useMemo(
    () => summarizeRenderablePatchStats(renderablePatch),
    [renderablePatch],
  );

  return (
    <DiffWorkerPoolProvider>
      <div className="flex h-full min-h-0 flex-col">
        {diffQuery.data?.truncated ? (
          <PullRequestWarningNote shape="banner">
            {t("git:diffExceeded8MiBAndWasTruncated")}
          </PullRequestWarningNote>
        ) : null}
        {patchTotals ? (
          <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
            <PullRequestMetaLine className={cn(PR_META_TEXT_CLASS_NAME, "text-muted-foreground")}>
              <span className="tabular-nums">
                {patchTotals.fileCount} {t("chat:files")}
              </span>
              <PullRequestDiffStat
                additions={patchTotals.additions}
                deletions={patchTotals.deletions}
                tone="diff"
              />
            </PullRequestMetaLine>
            <div
              role="group"
              aria-label={t("git:panel_changes")}
              className="inline-flex shrink-0 items-center rounded-md bg-foreground/6 p-0.5 text-ui-xs"
            >
              {(["stacked", "split"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={diffRenderMode === mode}
                  onClick={() => setDiffRenderModeOverride(mode)}
                  className={cn(
                    "cursor-pointer rounded-sm px-2 py-0.5 capitalize transition-[background-color,color,transform] duration-150 ease-out motion-safe:active:scale-[0.96] focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring",
                    diffRenderMode === mode
                      ? "bg-background font-medium text-foreground shadow-2xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {mode === "stacked" ? "Unified" : "Split"}
                </button>
              ))}
            </div>
          </div>
        ) : null}
        {diffQuery.isPending ? (
          <DiffPanelLoadingState label={t("git:loadingPullRequestDiff")} />
        ) : (
          <DiffPanelPatchViewport
            renderablePatch={renderablePatch}
            renderableFiles={renderableFiles}
            resolvedTheme={resolvedTheme}
            diffRenderMode={diffRenderMode}
            diffWordWrap
            workspaceRoot={detail.workspaceRoot}
            collapsedFiles={collapsedFiles}
            onToggleFileCollapsed={(key) =>
              setCollapsedFiles((current) => {
                const next = new Set(current);
                if (next.has(key)) next.delete(key);
                else next.add(key);
                return next;
              })
            }
            isLoading={diffQuery.isFetching}
            hasNoChanges={diffQuery.isSuccess && !renderablePatch}
            error={
              diffQuery.isError
                ? diffQuery.error instanceof Error
                  ? diffQuery.error.message
                  : "Could not load diff."
                : null
            }
            loadingLabel={t("git:loadingPullRequestDiff")}
            emptyLabel="This pull request has no file changes."
            unavailableLabel="The pull request diff is unavailable."
            viewKind="repo"
          />
        )}
      </div>
    </DiffWorkerPoolProvider>
  );
}

export default PullRequestCodeTab;
