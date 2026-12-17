// Lazy-loaded so the diff renderer and worker infrastructure never ship to users who only read the list or Summary.

import type { PullRequestDetail, PullRequestDetailInput } from "@synara/contracts";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";

import { DiffPanelPatchViewport } from "~/components/DiffPanelPatchViewport";
import { DiffWorkerPoolProvider } from "~/components/DiffWorkerPoolProvider";
import { DiffPanelLoadingState } from "~/components/DiffPanelShell";
import { PanelStateMessage } from "~/components/chat/PanelStateMessage";
import { DisclosureChevron } from "~/components/ui/DisclosureChevron";
import { useTheme } from "~/hooks/useTheme";
import { useTranslation } from "~/i18n";
import {
  getRenderablePatch,
  sortFileDiffsByPath,
  summarizeRenderablePatchStats,
  type RenderablePatch,
} from "~/lib/diffRendering";
import { pullRequestDiffQueryOptions } from "~/lib/pullRequestReactQuery";
import { cn } from "~/lib/utils";
import { PullRequestDiffStat } from "./PullRequestDiffStat";
import { PullRequestMetaLine } from "./PullRequestMetaLine";
import { PullRequestWarningNote } from "./PullRequestWarningNote";
import {
  buildInlineDiffFileModel,
  type InlineDiffFileModel,
  type InlineDiffHunk,
  type InlineDiffLine,
} from "./pullRequestDiff.logic";
import { PR_META_TEXT_CLASS_NAME } from "./pullRequestText";

export interface PullRequestHunkAskTarget {
  readonly path: string;
  readonly header: string;
  readonly startLine: number;
  readonly endLine: number;
}

function diffRowClasses(kind: InlineDiffLine["kind"]): {
  row: string;
  gutter: string;
  prefix: string;
} {
  if (kind === "deletion") {
    return {
      row: "pr-dock-diff-line-del",
      gutter: "pr-dock-diff-gutter-del",
      prefix: "-",
    };
  }
  if (kind === "addition") {
    return {
      row: "pr-dock-diff-line-add",
      gutter: "pr-dock-diff-gutter-add",
      prefix: "+",
    };
  }
  return {
    row: "pr-dock-diff-line-ctx",
    gutter: "text-muted-foreground/55",
    prefix: " ",
  };
}

function displayFileLabel(
  file: InlineDiffFileModel,
  duplicateFilenames: ReadonlySet<string>,
): string {
  if (!file.directory || !duplicateFilenames.has(file.filename)) {
    return file.filename;
  }
  const parent = file.directory.split("/").pop();
  return parent ? `${parent}/${file.filename}` : file.path;
}

function InlineDiffSplitCell({
  line,
  lineNumber,
  withDivider,
}: {
  line: InlineDiffLine | null;
  lineNumber: number | null;
  withDivider: boolean;
}) {
  const style = line ? diffRowClasses(line.kind) : null;
  return (
    <div
      className={cn(
        "flex min-w-0 px-2",
        withDivider && "border-r border-border/50",
        style ? style.row : "border-l-2 border-l-transparent",
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "w-7 shrink-0 select-none pr-2 text-right",
          style?.gutter ?? "text-muted-foreground/35",
        )}
      >
        {lineNumber ?? ""}
      </span>
      <span className="min-w-0 whitespace-pre">
        {line ? `${style?.prefix ?? " "} ${line.text}` : ""}
      </span>
    </div>
  );
}

function InlineDiffHunkSection({
  filePath,
  hunk,
  hunkIndex,
  diffRenderMode,
  onAskHunk,
}: {
  filePath: string;
  hunk: InlineDiffHunk;
  hunkIndex: number;
  diffRenderMode: "stacked" | "split";
  onAskHunk?: ((target: PullRequestHunkAskTarget) => void) | undefined;
}) {
  return (
    <div>
      <div
        className={cn(
          "pr-dock-hunk-bar flex items-center justify-between gap-2 border-b border-border/50 px-3 py-[5px]",
          hunkIndex > 0 && "border-t border-t-border/60",
        )}
      >
        <span
          className="min-w-0 truncate font-mono text-ui-xs text-muted-foreground"
          title={hunk.header}
        >
          {hunk.header}
        </span>
        {onAskHunk ? (
          <button
            type="button"
            onClick={() =>
              onAskHunk({
                path: filePath,
                header: hunk.header,
                startLine: hunk.startLine,
                endLine: hunk.endLine,
              })
            }
            className="pr-dock-ask-btn shrink-0 cursor-pointer rounded-xs px-1 py-0.5 text-ui-xs font-medium transition-[opacity,transform] duration-150 ease-out hover:opacity-80 motion-safe:active:scale-[0.96] focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
          >
            Ask SynMate →
          </button>
        ) : null}
      </div>
      {diffRenderMode === "split" ? (
        <div className="overflow-x-auto font-mono text-chat-code leading-[20px] tabular-nums">
          <div className="min-w-[36rem]">
            {hunk.splitRows.map((row) => {
              const rowKey = `${row.left?.kind ?? "empty"}:${row.left?.oldLineNumber ?? ""}:${row.right?.kind ?? "empty"}:${row.right?.newLineNumber ?? ""}`;
              return (
                <div key={rowKey} className="grid grid-cols-2">
                  <InlineDiffSplitCell
                    line={row.left}
                    lineNumber={row.left?.oldLineNumber ?? null}
                    withDivider
                  />
                  <InlineDiffSplitCell
                    line={row.right}
                    lineNumber={row.right?.newLineNumber ?? null}
                    withDivider={false}
                  />
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="overflow-x-auto font-mono text-chat-code leading-[20px] tabular-nums">
          {hunk.lines.map((line) => {
            const style = diffRowClasses(line.kind);
            const lineNumber = line.newLineNumber ?? line.oldLineNumber;
            const lineKey = `${line.kind}:${line.oldLineNumber ?? ""}:${line.newLineNumber ?? ""}`;
            return (
              <div key={lineKey} className={cn("flex min-w-max px-2.5", style.row)}>
                <span
                  aria-hidden="true"
                  className={cn("w-7 shrink-0 select-none pr-2 text-right", style.gutter)}
                >
                  {lineNumber ?? ""}
                </span>
                <span className="whitespace-pre">
                  {style.prefix} {line.text}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function InlineDiffFileStats({ additions, deletions }: { additions: number; deletions: number }) {
  return (
    <span className="inline-flex shrink-0 items-baseline gap-2 font-mono text-ui-sm tabular-nums">
      <span className="pr-dock-diff-stat-add">+{additions.toLocaleString("en-US")}</span>
      <span className="pr-dock-diff-stat-del">-{deletions.toLocaleString("en-US")}</span>
    </span>
  );
}

function InlineDiffFileCard({
  file,
  label,
  expanded,
  diffRenderMode,
  onToggle,
  onAskHunk,
}: {
  file: InlineDiffFileModel;
  label: string;
  expanded: boolean;
  diffRenderMode: "stacked" | "split";
  onToggle: () => void;
  onAskHunk?: ((target: PullRequestHunkAskTarget) => void) | undefined;
}) {
  if (!expanded) {
    return (
      <button
        type="button"
        aria-expanded={false}
        onClick={onToggle}
        data-pr-diff-file={file.path}
        className="pr-dock-diff-row flex w-full min-w-0 cursor-pointer items-center justify-between gap-2 rounded-[8px] px-3 py-[9px] text-left transition-[background-color,transform] duration-150 ease-out focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
      >
        <span className="flex min-w-0 items-center gap-[7px]">
          <DisclosureChevron open={false} className="size-3 shrink-0 text-muted-foreground" />
          <span
            className="min-w-0 truncate font-mono text-ui-sm font-medium text-foreground/85"
            title={file.path}
          >
            {label}
          </span>
        </span>
        <InlineDiffFileStats additions={file.additions} deletions={file.deletions} />
      </button>
    );
  }

  return (
    <section
      data-pr-diff-file={file.path}
      data-diff-mode={diffRenderMode}
      className="pr-dock-diff-card flex flex-col overflow-hidden rounded-[10px]"
    >
      <button
        type="button"
        aria-expanded={true}
        onClick={onToggle}
        className="pr-dock-diff-header flex w-full min-w-0 cursor-pointer items-center justify-between gap-2 border-b border-border/70 px-3 py-[9px] text-left transition-colors duration-150 ease-out focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
      >
        <span className="flex min-w-0 items-center gap-[7px]">
          <DisclosureChevron open={true} className="size-3 shrink-0 text-muted-foreground" />
          <span
            className="min-w-0 truncate font-mono text-ui-sm font-semibold text-foreground"
            title={file.path}
          >
            {label}
          </span>
        </span>
        <InlineDiffFileStats additions={file.additions} deletions={file.deletions} />
      </button>
      {file.hunks.length === 0 ? (
        <p className="m-0 px-3 py-2.5 text-ui-sm text-muted-foreground">
          {file.type === "rename-pure"
            ? "File renamed without content changes."
            : "Binary file or no textual diff available."}
        </p>
      ) : (
        file.hunks.map((hunk, hunkIndex) => (
          <InlineDiffHunkSection
            key={hunk.key}
            filePath={file.path}
            hunk={hunk}
            hunkIndex={hunkIndex}
            diffRenderMode={diffRenderMode}
            onAskHunk={onAskHunk}
          />
        ))
      )}
    </section>
  );
}

function collectDuplicateFilenames(files: ReadonlyArray<InlineDiffFileModel>): Set<string> {
  const counts = new Map<string, number>();
  for (const file of files) {
    counts.set(file.filename, (counts.get(file.filename) ?? 0) + 1);
  }
  const duplicates = new Set<string>();
  for (const [name, count] of counts) {
    if (count > 1) duplicates.add(name);
  }
  return duplicates;
}

function DockDiffViewportContent({
  isPending,
  isError,
  isSuccess,
  error,
  renderablePatch,
  inlineDiffFiles,
  duplicateFilenames,
  toggledDockFiles,
  diffRenderMode,
  onToggleDockFile,
  onAskHunk,
}: {
  isPending: boolean;
  isError: boolean;
  isSuccess: boolean;
  error: unknown;
  renderablePatch: RenderablePatch | null;
  inlineDiffFiles: ReadonlyArray<InlineDiffFileModel>;
  duplicateFilenames: ReadonlySet<string>;
  toggledDockFiles: ReadonlySet<string>;
  diffRenderMode: "stacked" | "split";
  onToggleDockFile: (fileKey: string) => void;
  onAskHunk?: ((target: PullRequestHunkAskTarget) => void) | undefined;
}) {
  const { t } = useTranslation();

  if (isPending) {
    return <DiffPanelLoadingState label={t("git:loadingPullRequestDiff")} />;
  }
  if (isError && !renderablePatch) {
    return (
      <PanelStateMessage density="compact" fill="flex" className="items-start justify-start p-5">
        <p className="text-left text-ui-sm text-destructive">
          {error instanceof Error ? error.message : "Could not load diff."}
        </p>
      </PanelStateMessage>
    );
  }
  if (!renderablePatch) {
    return (
      <PanelStateMessage density="compact" fill="flex">
        <p>
          {isSuccess
            ? "This pull request has no file changes."
            : "The pull request diff is unavailable."}
        </p>
      </PanelStateMessage>
    );
  }
  if (renderablePatch.kind === "raw") {
    return (
      <div className="flex flex-col gap-2 px-5 py-4">
        <p className="m-0 text-ui-sm text-muted-foreground">{renderablePatch.reason}</p>
        <pre className="pr-dock-diff-card m-0 max-h-[72vh] overflow-auto rounded-[10px] p-3 font-mono text-chat-code leading-relaxed text-muted-foreground whitespace-pre-wrap wrap-break-word">
          {renderablePatch.text}
        </pre>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2.5 px-5 py-4">
      {inlineDiffFiles.map((file, index) => (
        <InlineDiffFileCard
          key={file.key}
          file={file}
          label={displayFileLabel(file, duplicateFilenames)}
          expanded={(index === 0) !== toggledDockFiles.has(file.key)}
          diffRenderMode={diffRenderMode}
          onToggle={() => onToggleDockFile(file.key)}
          onAskHunk={onAskHunk}
        />
      ))}
    </div>
  );
}

export function PullRequestCodeTab({
  input,
  detail,
  layout: layoutProp,
  diffRenderMode: diffRenderModeProp,
  onAskHunk,
}: {
  input: PullRequestDetailInput;
  detail: PullRequestDetail;
  layout?: "dock" | "page";
  diffRenderMode?: "stacked" | "split";
  onAskHunk?: ((target: PullRequestHunkAskTarget) => void) | undefined;
}) {
  const { t } = useTranslation();
  const layout = layoutProp ?? "page";

  const { resolvedTheme } = useTheme();
  const [collapsedFiles, setCollapsedFiles] = useState<Set<string>>(() => new Set());
  const [toggledDockFiles, setToggledDockFiles] = useState<Set<string>>(() => new Set());
  const [diffRenderModeOverride, setDiffRenderModeOverride] = useState<"stacked" | "split" | null>(
    null,
  );
  const diffRenderMode =
    diffRenderModeProp ?? diffRenderModeOverride ?? (layout === "dock" ? "stacked" : "split");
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
  const inlineDiffFiles = useMemo(
    () => (layout === "dock" ? renderableFiles.map(buildInlineDiffFileModel) : []),
    [layout, renderableFiles],
  );
  const duplicateFilenames = useMemo(
    () => collectDuplicateFilenames(inlineDiffFiles),
    [inlineDiffFiles],
  );

  if (layout === "dock") {
    const toggleDockFile = (fileKey: string) => {
      setToggledDockFiles((current) => {
        const next = new Set(current);
        if (next.has(fileKey)) next.delete(fileKey);
        else next.add(fileKey);
        return next;
      });
    };

    return (
      <div
        className="flex h-full min-h-0 flex-col overflow-y-auto overscroll-contain"
        data-testid="pr-dock-diff-viewport"
        data-diff-mode={diffRenderMode}
      >
        {diffQuery.data?.truncated ? (
          <PullRequestWarningNote shape="banner">
            {t("git:diffExceeded8MiBAndWasTruncated")}
          </PullRequestWarningNote>
        ) : null}
        <DockDiffViewportContent
          isPending={diffQuery.isPending}
          isError={diffQuery.isError}
          isSuccess={diffQuery.isSuccess}
          error={diffQuery.error}
          renderablePatch={renderablePatch}
          inlineDiffFiles={inlineDiffFiles}
          duplicateFilenames={duplicateFilenames}
          toggledDockFiles={toggledDockFiles}
          diffRenderMode={diffRenderMode}
          onToggleDockFile={toggleDockFile}
          onAskHunk={onAskHunk}
        />
      </div>
    );
  }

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
