import { parseDiffFromFile } from "@pierre/diffs";
import { File, FileDiff } from "@pierre/diffs/react";
import type { InlineVisualBlock } from "@synara/contracts";
import { normalizeLineEndings } from "@synara/shared/text";
import { useMemo } from "react";

import { useTheme } from "~/hooks/useTheme";
import {
  buildDiffPanelUnsafeCSS,
  fnv1a32,
  resolveDiffThemeName,
  splitRepoRelativePath,
} from "~/lib/diffRendering";
import { ArcCopyButton } from "./arc/ArcCopyButton";
import { ArcTabs } from "./arc/ArcTabs";
import { useInlineVisualState } from "./inlineVisualBlocks.logic";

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

const inlineVisualDiffCssCache = new Map<"light" | "dark", string>();

function buildInlineVisualDiffUnsafeCSS(theme: "light" | "dark"): string {
  const cached = inlineVisualDiffCssCache.get(theme);
  if (cached) return cached;
  const additionTint = theme === "dark" ? "18%" : "11%";
  const deletionTint = theme === "dark" ? "18%" : "11%";
  const additionEmphasis = theme === "dark" ? "34%" : "24%";
  const deletionEmphasis = theme === "dark" ? "34%" : "24%";
  const css = `${buildDiffPanelUnsafeCSS(theme)}
:host {
  --diffs-font-size: var(--app-font-size-chat-code, 13px) !important;
  --diffs-line-height: 1.6 !important;
  --diffs-bg-addition-override: color-mix(in srgb, var(--success) ${additionTint}, var(--background)) !important;
  --diffs-bg-addition: color-mix(in srgb, var(--success) ${additionTint}, var(--background)) !important;
  --diffs-bg-addition-number-override: color-mix(in srgb, var(--success) ${additionTint}, var(--background)) !important;
  --diffs-bg-addition-number: color-mix(in srgb, var(--success) ${additionTint}, var(--background)) !important;
  --diffs-bg-addition-emphasis-override: color-mix(in srgb, var(--success) ${additionEmphasis}, var(--background)) !important;
  --diffs-bg-addition-emphasis: color-mix(in srgb, var(--success) ${additionEmphasis}, var(--background)) !important;
  --diffs-bg-deletion-override: color-mix(in srgb, var(--destructive) ${deletionTint}, var(--background)) !important;
  --diffs-bg-deletion: color-mix(in srgb, var(--destructive) ${deletionTint}, var(--background)) !important;
  --diffs-bg-deletion-number-override: color-mix(in srgb, var(--destructive) ${deletionTint}, var(--background)) !important;
  --diffs-bg-deletion-number: color-mix(in srgb, var(--destructive) ${deletionTint}, var(--background)) !important;
  --diffs-bg-deletion-emphasis-override: color-mix(in srgb, var(--destructive) ${deletionEmphasis}, var(--background)) !important;
  --diffs-bg-deletion-emphasis: color-mix(in srgb, var(--destructive) ${deletionEmphasis}, var(--background)) !important;
  font-size: var(--app-font-size-chat-code, 13px) !important;
  line-height: 1.6 !important;
}
[data-diff],
[data-file],
[data-error-wrapper],
[data-virtualizer-buffer] {
  --diffs-font-size: var(--app-font-size-chat-code, 13px) !important;
  --diffs-line-height: 1.6 !important;
  font-size: var(--app-font-size-chat-code, 13px) !important;
  line-height: 1.6 !important;
}
[data-code] {
  padding-block: 6px !important;
}
[data-column-number] {
  color: var(--muted-foreground) !important;
  opacity: 0.78;
  min-width: 2.6em !important;
  padding-inline: 10px 10px !important;
  font-variant-numeric: tabular-nums;
}
`;
  inlineVisualDiffCssCache.set(theme, css);
  return css;
}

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

function DiffFilenameLabel({ filename }: { readonly filename: string }) {
  const { dir, name } = splitRepoRelativePath(filename);
  const trimmedDir = dir.replace(/\/+$/, "");
  const segments = trimmedDir.length > 0 ? trimmedDir.split("/") : [];
  const compactDir = segments.length > 2 ? `…/${segments.slice(-2).join("/")}` : trimmedDir;
  return (
    <span title={filename} className="flex min-w-0 max-w-full items-baseline font-mono text-ui-xs">
      {compactDir.length > 0 ? (
        <span className="hidden min-w-0 shrink truncate text-muted-foreground @sm/visual:inline">
          {compactDir}/
        </span>
      ) : null}
      <span className="min-w-0 truncate font-medium text-foreground">{name}</span>
    </span>
  );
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
    return Math.min(440, Math.max(112, diffLines * 24 + 24));
  }, [originalText, revisedText, stats.additions, stats.deletions]);

  const unsafeCSS = useMemo(() => buildInlineVisualDiffUnsafeCSS(resolvedTheme), [resolvedTheme]);
  const diffOptions = useMemo(
    () => ({
      diffStyle: "unified" as const,
      lineDiffType: "word" as const,
      overflow: "scroll" as const,
      disableFileHeader: true,
      theme: resolveDiffThemeName(resolvedTheme),
      themeType: resolvedTheme,
      unsafeCSS,
    }),
    [resolvedTheme, unsafeCSS],
  );
  const fileOptions = useMemo(
    () => ({
      overflow: "scroll" as const,
      disableFileHeader: true,
      theme: resolveDiffThemeName(resolvedTheme),
      themeType: resolvedTheme,
      unsafeCSS,
    }),
    [resolvedTheme, unsafeCSS],
  );

  const heading = block.title ?? block.filename;
  const copyValue = view === "original" ? originalText : revisedText;
  const viewportStyle = useMemo(() => ({ minHeight: reservedMinHeight }), [reservedMinHeight]);
  const tabs = [
    {
      value: "diff",
      label: block.diffLabel ?? "Diff",
      content: (
        <div data-inline-visual-diff-view="diff" style={viewportStyle} className="min-w-0">
          <FileDiff fileDiff={fileDiff} options={diffOptions} />
        </div>
      ),
    },
    {
      value: "original",
      label: block.originalLabel ?? "Original",
      content: (
        <div data-inline-visual-diff-view="original" style={viewportStyle} className="min-w-0">
          <File file={originalFile} options={fileOptions} />
        </div>
      ),
    },
    {
      value: "revised",
      label: block.revisedLabel ?? "Revised",
      content: (
        <div data-inline-visual-diff-view="revised" style={viewportStyle} className="min-w-0">
          <File file={revisedFile} options={fileOptions} />
        </div>
      ),
    },
  ];

  return (
    <section className="min-w-0 overflow-hidden rounded-xl border border-[var(--rule)] bg-[var(--background)]">
      <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-b border-[var(--rule)] bg-[var(--surface)] px-3.5 py-2.5">
        <div className="flex min-w-0 flex-[1_1_11rem] flex-col gap-0.5">
          {block.title !== undefined ? (
            <h4 className="m-0 min-w-0 text-chat-sm font-semibold tracking-[-0.01em] text-balance text-foreground">
              {block.title}
            </h4>
          ) : null}
          {block.filename !== undefined ? <DiffFilenameLabel filename={block.filename} /> : null}
        </div>
        <div className="flex shrink-0 items-center gap-2 text-ui-xs whitespace-nowrap">
          <span className="inline-flex items-center gap-1.5 rounded-md bg-[var(--background)] px-2 py-0.5 font-mono text-ui-xs font-medium tabular-nums ring-1 ring-[var(--rule)]">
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
      </header>
      <div className="min-w-0">
        <ArcTabs
          value={view}
          onValueChange={(next) => {
            if (next === "diff" || next === "original" || next === "revised") {
              setView(next);
            }
          }}
          tabs={tabs}
          keepMounted
          listClassName="bg-[color:color-mix(in_srgb,var(--surface)_60%,var(--background))] px-3.5 pt-1"
          panelHostClassName="!mt-0"
          ariaLabel={heading ? `${heading} view` : "Diff view"}
        />
      </div>
    </section>
  );
}
