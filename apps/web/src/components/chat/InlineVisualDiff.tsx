import { parseDiffFromFile } from "@pierre/diffs";
import { File, FileDiff } from "@pierre/diffs/react";
import type { InlineVisualBlock } from "@synara/contracts";
import { normalizeLineEndings } from "@synara/shared/text";
import { useMemo } from "react";

import { useTheme } from "~/hooks/useTheme";
import { buildDiffPanelUnsafeCSS, fnv1a32, resolveDiffThemeName } from "~/lib/diffRendering";
import { ArcCopyButton } from "./arc/ArcCopyButton";
import { ArcTabs } from "./arc/ArcTabs";
import { useInlineVisualState } from "./inlineVisualBlocks.logic";
import { InlineVisualSurface } from "./InlineVisualSurface";

type DiffBlock = Extract<InlineVisualBlock, { type: "diff" }>;
type DiffViewMode = "diff" | "original" | "revised";

const LANGUAGE_EXTENSIONS: Readonly<Record<string, string>> = {
  typescript: "ts",
  ts: "ts",
  tsx: "tsx",
  javascript: "js",
  js: "js",
  jsx: "jsx",
  python: "py",
  py: "py",
  rust: "rs",
  rs: "rs",
  go: "go",
  json: "json",
  css: "css",
  html: "html",
  sql: "sql",
  bash: "sh",
  sh: "sh",
  shell: "sh",
  yaml: "yaml",
  yml: "yaml",
  markdown: "md",
  md: "md",
  text: "txt",
  txt: "txt",
};

function resolveDiffFilename(filename: string | undefined, language: string | undefined): string {
  if (filename !== undefined) return filename;
  const normalizedLang = language?.trim().toLowerCase();
  const ext = normalizedLang ? (LANGUAGE_EXTENSIONS[normalizedLang] ?? normalizedLang) : "txt";
  return `snippet.${ext}`;
}

function summarizeDiffHunks(
  hunks: ReadonlyArray<{ readonly additionLines: number; readonly deletionLines: number }>,
): { readonly additions: number; readonly deletions: number } {
  let additions = 0;
  let deletions = 0;
  for (const hunk of hunks) {
    additions += hunk.additionLines;
    deletions += hunk.deletionLines;
  }
  return { additions, deletions };
}

function ensureTrailingNewline(text: string): string {
  return text.length > 0 && !text.endsWith("\n") ? `${text}\n` : text;
}

export function InlineVisualDiff({
  block,
  stateKey,
}: {
  readonly block: DiffBlock;
  readonly stateKey: string;
}) {
  const { resolvedTheme } = useTheme();
  const [view, setView] = useInlineVisualState<DiffViewMode>(
    `${stateKey}:view`,
    block.defaultView ?? "diff",
  );

  const displayName = resolveDiffFilename(block.filename, block.language);
  const originalText = useMemo(() => normalizeLineEndings(block.original), [block.original]);
  const revisedText = useMemo(() => normalizeLineEndings(block.revised), [block.revised]);
  const contentHash = useMemo(
    () => `${fnv1a32(originalText).toString(36)}:${fnv1a32(revisedText).toString(36)}`,
    [originalText, revisedText],
  );

  const originalFile = useMemo(
    () => ({
      name: displayName,
      contents: ensureTrailingNewline(originalText),
      cacheKey: `inline-visual-diff:orig:${displayName}:${contentHash}`,
    }),
    [displayName, originalText, contentHash],
  );
  const revisedFile = useMemo(
    () => ({
      name: displayName,
      contents: ensureTrailingNewline(revisedText),
      cacheKey: `inline-visual-diff:rev:${displayName}:${contentHash}`,
    }),
    [displayName, revisedText, contentHash],
  );
  const fileDiff = useMemo(
    () => parseDiffFromFile(originalFile, revisedFile),
    [originalFile, revisedFile],
  );
  const stats = useMemo(() => summarizeDiffHunks(fileDiff.hunks), [fileDiff.hunks]);
  const reservedMinHeight = useMemo(() => {
    const originalLines = originalText.length === 0 ? 1 : originalText.split("\n").length;
    const revisedLines = revisedText.length === 0 ? 1 : revisedText.split("\n").length;
    const diffLines = Math.max(originalLines, revisedLines, stats.additions + stats.deletions + 2);
    return Math.min(420, Math.max(96, diffLines * 22 + 24));
  }, [originalText, revisedText, stats.additions, stats.deletions]);

  const diffOptions = useMemo(
    () => ({
      diffStyle: "unified" as const,
      lineDiffType: "word" as const,
      overflow: "scroll" as const,
      disableFileHeader: true,
      theme: resolveDiffThemeName(resolvedTheme),
      themeType: resolvedTheme,
      unsafeCSS: buildDiffPanelUnsafeCSS(resolvedTheme),
    }),
    [resolvedTheme],
  );
  const fileOptions = useMemo(
    () => ({
      overflow: "scroll" as const,
      disableFileHeader: true,
      theme: resolveDiffThemeName(resolvedTheme),
      themeType: resolvedTheme,
      unsafeCSS: buildDiffPanelUnsafeCSS(resolvedTheme),
    }),
    [resolvedTheme],
  );

  const heading = block.title ?? block.filename;
  const copyValue = view === "original" ? originalText : revisedText;
  const viewportStyle = useMemo(() => ({ minHeight: reservedMinHeight }), [reservedMinHeight]);
  const tabs = [
    {
      value: "diff",
      label: block.diffLabel ?? "Diff",
      content: (
        <div
          data-inline-visual-diff-view="diff"
          style={viewportStyle}
          className="min-w-0 overflow-hidden rounded-lg border border-[var(--rule)] bg-[var(--background)]"
        >
          <FileDiff fileDiff={fileDiff} options={diffOptions} />
        </div>
      ),
    },
    {
      value: "original",
      label: block.originalLabel ?? "Original",
      content: (
        <div
          data-inline-visual-diff-view="original"
          style={viewportStyle}
          className="min-w-0 overflow-hidden rounded-lg border border-[var(--rule)] bg-[var(--background)]"
        >
          <File file={originalFile} options={fileOptions} />
        </div>
      ),
    },
    {
      value: "revised",
      label: block.revisedLabel ?? "Revised",
      content: (
        <div
          data-inline-visual-diff-view="revised"
          style={viewportStyle}
          className="min-w-0 overflow-hidden rounded-lg border border-[var(--rule)] bg-[var(--background)]"
        >
          <File file={revisedFile} options={fileOptions} />
        </div>
      ),
    },
  ];

  return (
    <InlineVisualSurface
      title={heading}
      className="overflow-x-clip"
      aside={
        <div className="flex shrink-0 items-center gap-2 text-ui-xs whitespace-nowrap">
          {block.filename !== undefined && block.title !== undefined ? (
            <code className="max-w-48 truncate rounded bg-[var(--surface)] px-1.5 py-0.5 font-mono text-ui-2xs text-muted-foreground">
              {block.filename}
            </code>
          ) : null}
          <span className="inline-flex items-center gap-1.5 font-mono text-ui-xs tabular-nums">
            <span className="text-[var(--success)]">+{stats.additions}</span>
            <span className="text-[var(--destructive)]">-{stats.deletions}</span>
          </span>
          <ArcCopyButton
            value={copyValue}
            label={view === "original" ? "Copy original" : "Copy revised"}
            copiedLabel="Copied"
            iconOnly
            size={14}
          />
        </div>
      }
    >
      <ArcTabs
        value={view}
        onValueChange={(next) => {
          if (next === "diff" || next === "original" || next === "revised") {
            setView(next);
          }
        }}
        tabs={tabs}
        keepMounted
        ariaLabel={heading ? `${heading} view` : "Diff view"}
      />
    </InlineVisualSurface>
  );
}
