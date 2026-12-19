// Lazy-loaded so the diff renderer and worker infrastructure never ship to users who only read the list or Summary.

import type { PullRequestDetail, PullRequestDetailInput } from "@synara/contracts";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";

import { ArcCopyButton } from "~/components/chat/arc/ArcCopyButton";
import { DiffPanelPatchViewport } from "~/components/DiffPanelPatchViewport";
import { DiffWorkerPoolProvider } from "~/components/DiffWorkerPoolProvider";
import { DiffPanelLoadingState } from "~/components/DiffPanelShell";
import { PanelStateMessage } from "~/components/chat/PanelStateMessage";
import { DisclosureChevron } from "~/components/ui/DisclosureChevron";
import { useTheme } from "~/hooks/useTheme";
import { useTranslation } from "~/i18n";
import { CheckIcon, Columns2Icon, FileIcon, FolderOpenIcon, ListChecksIcon } from "~/lib/icons";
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
  buildPullRequestFileTree,
  type InlineDiffFileModel,
  type InlineDiffHunk,
  type InlineDiffLine,
  type PullRequestFileTreeNode,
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
    gutter: "text-muted-foreground",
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
          "min-w-[5ch] shrink-0 select-none pe-2 text-end whitespace-nowrap",
          style?.gutter ?? "text-muted-foreground/35",
        )}
      >
        {lineNumber ?? ""}
      </span>
      <span className="min-w-0 whitespace-pre-wrap wrap-anywhere">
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
          "pr-dock-hunk-bar flex min-h-10 pointer-coarse:min-h-11 items-center justify-between gap-2 border-b border-border/50 px-3 py-2",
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
            className="pr-dock-ask-btn inline-visual-hit-target-y shrink-0 cursor-pointer rounded-md px-1 py-0.5 text-ui-sm font-medium transition-[background-color,scale] duration-150 ease-out hover:bg-foreground/5 motion-safe:active:scale-[0.96] focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
          >
            Ask SynMate →
          </button>
        ) : null}
      </div>
      {diffRenderMode === "split" ? (
        <div className="overflow-x-auto font-mono text-chat-code leading-relaxed tabular-nums">
          <div className="min-w-[32rem]">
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
        <div className="overflow-x-auto font-mono text-chat-code leading-relaxed tabular-nums">
          {hunk.lines.map((line) => {
            const style = diffRowClasses(line.kind);
            const lineNumber = line.newLineNumber ?? line.oldLineNumber;
            const lineKey = `${line.kind}:${line.oldLineNumber ?? ""}:${line.newLineNumber ?? ""}`;
            return (
              <div key={lineKey} className={cn("flex min-w-max px-2.5", style.row)}>
                <span
                  aria-hidden="true"
                  className={cn(
                    "min-w-[5ch] shrink-0 select-none pe-2 text-end whitespace-nowrap",
                    style.gutter,
                  )}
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
  viewed,
  diffRenderMode,
  onToggle,
  onToggleViewed,
  onAskHunk,
}: {
  file: InlineDiffFileModel;
  label: string;
  expanded: boolean;
  viewed: boolean;
  diffRenderMode: "stacked" | "split";
  onToggle: () => void;
  onToggleViewed: (nextViewed: boolean) => void;
  onAskHunk?: ((target: PullRequestHunkAskTarget) => void) | undefined;
}) {
  return (
    <section
      data-pr-diff-file={file.path}
      data-diff-mode={diffRenderMode}
      data-viewed={viewed ? "true" : "false"}
      className={cn(
        "flex flex-col overflow-hidden rounded-[10px]",
        expanded ? "pr-dock-diff-card" : "pr-dock-diff-row",
      )}
    >
      <div
        className={cn(
          "pr-dock-diff-header flex min-h-10 pointer-coarse:min-h-11 w-full min-w-0 items-center justify-between gap-2 px-3 py-1.5",
          expanded && "border-b border-border/70",
        )}
      >
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          <button
            type="button"
            aria-expanded={expanded}
            onClick={onToggle}
            className="flex min-h-7 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-sm text-start transition-colors duration-150 ease-out focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
          >
            <DisclosureChevron open={expanded} className="size-3 shrink-0 text-muted-foreground" />
            <span className="flex min-w-0 items-baseline gap-1.5 font-mono text-ui-sm">
              <span
                className={cn(
                  "shrink-0 font-semibold",
                  viewed ? "text-muted-foreground" : "text-foreground",
                )}
                title={file.path}
              >
                {label}
              </span>
              {file.directory ? (
                <span className="hidden min-w-0 truncate text-ui-xs text-muted-foreground @md:inline">
                  {file.directory}
                </span>
              ) : null}
            </span>
          </button>
          <ArcCopyButton value={file.path} label={`Copy path ${file.path}`} iconOnly size={12} />
        </div>
        <div className="flex shrink-0 items-center gap-2.5">
          <InlineDiffFileStats additions={file.additions} deletions={file.deletions} />
          <label className="inline-flex cursor-pointer select-none items-center gap-1.5 rounded-sm px-1 py-0.5 text-ui-xs font-medium text-muted-foreground transition-colors hover:text-foreground">
            <input
              type="checkbox"
              checked={viewed}
              aria-label={`Mark ${file.path} as viewed`}
              onChange={(event) => onToggleViewed(event.currentTarget.checked)}
              className="size-3.5 cursor-pointer rounded-xs accent-primary"
            />
            <span className="hidden @sm:inline">Viewed</span>
          </label>
        </div>
      </div>
      {!expanded ? null : file.hunks.length === 0 ? (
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

function DockFileTreeBranch({
  nodes,
  depth,
  viewedFiles,
  onSelectFile,
}: {
  nodes: ReadonlyArray<PullRequestFileTreeNode>;
  depth: number;
  viewedFiles: ReadonlySet<string>;
  onSelectFile: (file: InlineDiffFileModel) => void;
}) {
  return (
    <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
      {nodes.map((node) =>
        node.kind === "folder" ? (
          <li key={node.id} className="flex flex-col gap-0.5">
            <div
              style={{ paddingInlineStart: `${depth * 12 + 8}px` }}
              className="flex min-w-0 items-center gap-1.5 py-1 pe-2 text-ui-xs font-medium text-muted-foreground"
            >
              <FolderOpenIcon aria-hidden="true" className="size-3.5 shrink-0" />
              <span className="min-w-0 truncate font-mono">{node.name}</span>
            </div>
            <DockFileTreeBranch
              nodes={node.children}
              depth={depth + 1}
              viewedFiles={viewedFiles}
              onSelectFile={onSelectFile}
            />
          </li>
        ) : (
          <li key={node.id}>
            <button
              type="button"
              onClick={() => onSelectFile(node.file)}
              style={{ paddingInlineStart: `${depth * 12 + 8}px` }}
              className="flex min-h-7 w-full min-w-0 cursor-pointer items-center justify-between gap-2 rounded-md py-1 pe-2 text-start text-ui-xs transition-colors hover:bg-foreground/6 focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
            >
              <span className="flex min-w-0 items-center gap-1.5">
                {viewedFiles.has(node.file.key) ? (
                  <CheckIcon aria-hidden="true" className="size-3.5 shrink-0 text-status-success" />
                ) : (
                  <FileIcon
                    aria-hidden="true"
                    className="size-3.5 shrink-0 text-muted-foreground"
                  />
                )}
                <span
                  className={cn(
                    "min-w-0 truncate font-mono",
                    viewedFiles.has(node.file.key) ? "text-muted-foreground" : "text-foreground",
                  )}
                  title={node.file.path}
                >
                  {node.file.filename}
                </span>
              </span>
              <span className="inline-flex shrink-0 items-baseline gap-1 font-mono tabular-nums">
                {node.file.additions > 0 ? (
                  <span className="pr-dock-diff-stat-add">+{node.file.additions}</span>
                ) : null}
                {node.file.deletions > 0 ? (
                  <span className="pr-dock-diff-stat-del">-{node.file.deletions}</span>
                ) : null}
              </span>
            </button>
          </li>
        ),
      )}
    </ul>
  );
}

function DockChangesToolbar({
  fileCount,
  viewedCount,
  treeOpen,
  allExpanded,
  diffRenderMode,
  onToggleTree,
  onToggleExpandAll,
  onToggleDiffMode,
}: {
  fileCount: number;
  viewedCount: number;
  treeOpen: boolean;
  allExpanded: boolean;
  diffRenderMode: "stacked" | "split";
  onToggleTree: () => void;
  onToggleExpandAll: () => void;
  onToggleDiffMode: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex min-w-0 items-center gap-2">
        <h2 className="m-0 text-ui-lg font-semibold tracking-tight text-foreground">Changes</h2>
        {fileCount > 0 ? (
          <span className="rounded-sm bg-foreground/8 px-1.5 py-0.5 text-ui-xs font-medium tabular-nums text-muted-foreground">
            {viewedCount > 0 ? `${viewedCount}/${fileCount} viewed` : fileCount}
          </span>
        ) : null}
      </div>
      {fileCount > 0 ? (
        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-pressed={treeOpen}
            onClick={onToggleTree}
            className={cn(
              "inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-ui-xs font-medium transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring",
              treeOpen
                ? "bg-foreground/10 text-foreground"
                : "text-muted-foreground hover:bg-foreground/6 hover:text-foreground",
            )}
          >
            <ListChecksIcon aria-hidden="true" className="size-3.5" />
            <span>Files</span>
          </button>
          <button
            type="button"
            onClick={onToggleExpandAll}
            className="inline-flex min-h-7 cursor-pointer items-center rounded-md px-2 py-1 text-ui-xs font-medium text-muted-foreground transition-colors duration-150 hover:bg-foreground/6 hover:text-foreground focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
          >
            {allExpanded ? "Collapse all" : "Expand all"}
          </button>
          <button
            type="button"
            aria-label={
              diffRenderMode === "split" ? "Switch to unified diff" : "Switch to split diff"
            }
            title={diffRenderMode === "split" ? "Unified diff" : "Split diff"}
            aria-pressed={diffRenderMode === "split"}
            onClick={onToggleDiffMode}
            className={cn(
              "inline-visual-hit-target inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md transition-[background-color,color,scale] duration-150 ease-out motion-safe:active:scale-[0.96] focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring",
              diffRenderMode === "split"
                ? "bg-foreground/10 text-foreground"
                : "text-muted-foreground hover:bg-foreground/6 hover:text-foreground",
            )}
          >
            <Columns2Icon aria-hidden="true" className="size-3.5" />
          </button>
        </div>
      ) : null}
    </div>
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
  expandedFiles,
  viewedFiles,
  diffRenderMode,
  onToggleDockFile,
  onToggleViewed,
  onAskHunk,
}: {
  isPending: boolean;
  isError: boolean;
  isSuccess: boolean;
  error: unknown;
  renderablePatch: RenderablePatch | null;
  inlineDiffFiles: ReadonlyArray<InlineDiffFileModel>;
  duplicateFilenames: ReadonlySet<string>;
  expandedFiles: ReadonlySet<string>;
  viewedFiles: ReadonlySet<string>;
  diffRenderMode: "stacked" | "split";
  onToggleDockFile: (fileKey: string) => void;
  onToggleViewed: (fileKey: string, nextViewed: boolean) => void;
  onAskHunk?: ((target: PullRequestHunkAskTarget) => void) | undefined;
}) {
  const { t } = useTranslation();

  if (isPending) {
    return <DiffPanelLoadingState label={t("git:loadingPullRequestDiff")} />;
  }
  if (isError && !renderablePatch) {
    return (
      <PanelStateMessage density="compact" fill="flex" className="flex-col gap-1 py-4">
        <p role="alert" className="font-medium text-foreground">
          Could not load the diff.
        </p>
        {error instanceof Error ? (
          <p className="text-ui-sm text-pretty wrap-anywhere">{error.message}</p>
        ) : null}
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
      <div className="flex flex-col gap-2">
        <p className="m-0 text-ui-sm text-muted-foreground">{renderablePatch.reason}</p>
        <pre className="pr-dock-diff-card m-0 max-h-[72vh] overflow-auto rounded-[10px] p-3 font-mono text-chat-code leading-relaxed text-muted-foreground whitespace-pre-wrap wrap-break-word">
          {renderablePatch.text}
        </pre>
      </div>
    );
  }
  return (
    <div className="flex shrink-0 flex-col gap-2">
      {inlineDiffFiles.map((file) => (
        <InlineDiffFileCard
          key={file.key}
          file={file}
          label={displayFileLabel(file, duplicateFilenames)}
          expanded={expandedFiles.has(file.key)}
          viewed={viewedFiles.has(file.key)}
          diffRenderMode={diffRenderMode}
          onToggle={() => onToggleDockFile(file.key)}
          onToggleViewed={(nextViewed) => onToggleViewed(file.key, nextViewed)}
          onAskHunk={onAskHunk}
        />
      ))}
    </div>
  );
}

function resolveExpandedDockFileKeys(
  files: ReadonlyArray<InlineDiffFileModel>,
  overrides: ReadonlyMap<string, boolean>,
): Set<string> {
  const expanded = new Set<string>();
  for (let index = 0; index < files.length; index += 1) {
    const file = files[index]!;
    if (overrides.get(file.key) ?? index === 0) {
      expanded.add(file.key);
    }
  }
  return expanded;
}

function PullRequestDockCodeSection({
  diffQuery,
  renderablePatch,
  inlineDiffFiles,
  diffRenderMode,
  onToggleDiffMode,
  onAskHunk,
}: {
  diffQuery: {
    readonly isPending: boolean;
    readonly isError: boolean;
    readonly isSuccess: boolean;
    readonly error: unknown;
    readonly data?: { readonly truncated: boolean } | undefined;
  };
  renderablePatch: RenderablePatch | null;
  inlineDiffFiles: ReadonlyArray<InlineDiffFileModel>;
  diffRenderMode: "stacked" | "split";
  onToggleDiffMode: () => void;
  onAskHunk?: ((target: PullRequestHunkAskTarget) => void) | undefined;
}) {
  const { t } = useTranslation();
  const [dockExpandedOverride, setDockExpandedOverride] = useState<Map<string, boolean>>(
    () => new Map(),
  );
  const [viewedFiles, setViewedFiles] = useState<Set<string>>(() => new Set());
  const [treeOpen, setTreeOpen] = useState(false);

  const duplicateFilenames = useMemo(
    () => collectDuplicateFilenames(inlineDiffFiles),
    [inlineDiffFiles],
  );
  const fileTree = useMemo(() => buildPullRequestFileTree(inlineDiffFiles), [inlineDiffFiles]);
  const expandedFiles = resolveExpandedDockFileKeys(inlineDiffFiles, dockExpandedOverride);
  const allExpanded = inlineDiffFiles.length > 0 && expandedFiles.size === inlineDiffFiles.length;
  const viewedCount = inlineDiffFiles.filter((file) => viewedFiles.has(file.key)).length;

  const toggleDockFile = (fileKey: string) => {
    setDockExpandedOverride((current) => {
      const next = new Map(current);
      next.set(fileKey, !expandedFiles.has(fileKey));
      return next;
    });
  };

  const toggleViewed = (fileKey: string, nextViewed: boolean) => {
    setViewedFiles((current) => {
      const next = new Set(current);
      if (nextViewed) next.add(fileKey);
      else next.delete(fileKey);
      return next;
    });
    setDockExpandedOverride((current) => {
      const next = new Map(current);
      next.set(fileKey, !nextViewed);
      return next;
    });
  };

  const toggleExpandAll = () => {
    const targetExpanded = !allExpanded;
    const next = new Map<string, boolean>();
    for (const file of inlineDiffFiles) {
      next.set(file.key, targetExpanded);
    }
    setDockExpandedOverride(next);
  };

  const handleSelectTreeFile = (file: InlineDiffFileModel) => {
    setDockExpandedOverride((current) => {
      const next = new Map(current);
      next.set(file.key, true);
      return next;
    });
    const selector = `[data-pr-diff-file="${CSS.escape(file.path)}"]`;
    document.querySelector(selector)?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  };

  return (
    <section
      aria-label={t("git:panel_changes")}
      className="flex flex-col gap-3"
      data-testid="pr-dock-diff-viewport"
      data-diff-mode={diffRenderMode}
    >
      <DockChangesToolbar
        fileCount={inlineDiffFiles.length}
        viewedCount={viewedCount}
        treeOpen={treeOpen}
        allExpanded={allExpanded}
        diffRenderMode={diffRenderMode}
        onToggleTree={() => setTreeOpen((current) => !current)}
        onToggleExpandAll={toggleExpandAll}
        onToggleDiffMode={onToggleDiffMode}
      />
      {treeOpen && fileTree.length > 0 ? (
        <nav
          aria-label="Changed files"
          data-testid="pr-dock-file-tree"
          className="pr-dock-strip max-h-56 overflow-y-auto overscroll-contain rounded-lg p-1.5"
        >
          <DockFileTreeBranch
            nodes={fileTree}
            depth={0}
            viewedFiles={viewedFiles}
            onSelectFile={handleSelectTreeFile}
          />
        </nav>
      ) : null}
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
        expandedFiles={expandedFiles}
        viewedFiles={viewedFiles}
        diffRenderMode={diffRenderMode}
        onToggleDockFile={toggleDockFile}
        onToggleViewed={toggleViewed}
        onAskHunk={onAskHunk}
      />
    </section>
  );
}

export function PullRequestCodeTab({
  input,
  detail,
  layout: layoutProp,
  diffRenderMode: diffRenderModeProp,
  onToggleDiffMode,
  onAskHunk,
}: {
  input: PullRequestDetailInput;
  detail: PullRequestDetail;
  layout?: "dock" | "page";
  diffRenderMode?: "stacked" | "split";
  onToggleDiffMode?: (() => void) | undefined;
  onAskHunk?: ((target: PullRequestHunkAskTarget) => void) | undefined;
}) {
  const { t } = useTranslation();
  const layout = layoutProp ?? "page";

  const { resolvedTheme } = useTheme();
  const [collapsedFiles, setCollapsedFiles] = useState<Set<string>>(() => new Set());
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

  if (layout === "dock") {
    return (
      <PullRequestDockCodeSection
        diffQuery={diffQuery}
        renderablePatch={renderablePatch}
        inlineDiffFiles={inlineDiffFiles}
        diffRenderMode={diffRenderMode}
        onToggleDiffMode={() =>
          onToggleDiffMode
            ? onToggleDiffMode()
            : setDiffRenderModeOverride(diffRenderMode === "split" ? "stacked" : "split")
        }
        onAskHunk={onAskHunk}
      />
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
