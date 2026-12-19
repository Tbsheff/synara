import { parseDiffFromFile } from "@pierre/diffs";
import { File, FileDiff } from "@pierre/diffs/react";
import type { InlineVisualBlock } from "@synara/contracts";
import { normalizeLineEndings } from "@synara/shared/text";
import { useLayoutEffect, useMemo, useRef, useState } from "react";

import { useTheme } from "~/hooks/useTheme";
import {
  buildDiffPanelUnsafeCSS,
  fnv1a32,
  resolveDiffThemeName,
  splitRepoRelativePath,
} from "~/lib/diffRendering";
import { cn } from "~/lib/utils";
import { ArcCopyButton } from "./arc/ArcCopyButton";
import { ArcTabs } from "./arc/ArcTabs";
import { useInlineVisualState } from "./inlineVisualBlocks.logic";

type DiffBlock = Extract<InlineVisualBlock, { type: "diff" }>;
type DiffViewMode = "diff" | "original" | "revised";

const NARROW_DIFF_WRAP_BREAKPOINT_PX = 520;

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
  scrollbar-width: thin;
  scrollbar-color: color-mix(in srgb, var(--foreground) 24%, transparent) transparent;
}
[data-column-number] {
  color: var(--muted-foreground) !important;
  opacity: 0.78;
  min-width: 2.5em !important;
  padding-inline: 8px 10px !important;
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

function countWrappedVisualLines(text: string, charsPerLine: number): number {
  if (text.length === 0) return 1;
  let total = 0;
  for (const line of text.split("\n")) {
    total += Math.max(1, Math.ceil(line.length / charsPerLine));
  }
  return total;
}

function computeDiffReservedMinHeight(
  originalText: string,
  revisedText: string,
  changedLines: number,
  wrapLines: boolean,
  containerWidth: number,
): number {
  if (wrapLines && containerWidth > 0) {
    const charsPerLine = Math.max(18, Math.floor((containerWidth - 68) / 8.1));
    const origVisual = countWrappedVisualLines(originalText, charsPerLine);
    const revVisual = countWrappedVisualLines(revisedText, charsPerLine);
    const diffVisual = Math.max(origVisual, revVisual, changedLines + 2);
    return Math.min(520, Math.max(112, diffVisual * 24 + 28));
  }
  const originalLines = originalText.length === 0 ? 1 : originalText.split("\n").length;
  const revisedLines = revisedText.length === 0 ? 1 : revisedText.split("\n").length;
  const diffLines = Math.max(originalLines, revisedLines, changedLines + 2);
  return Math.min(440, Math.max(112, diffLines * 24 + 24));
}

function clearUnrenderedPierreShadowPreOnUnmount(
  host: HTMLDivElement | null,
): (() => void) | undefined {
  if (host === null) return undefined;
  return () => {
    const pre = host.querySelector("diffs-container")?.shadowRoot?.querySelector("pre");
    if (pre && pre.childNodes.length === 0 && pre.attributes.length === 0) {
      pre.remove();
    }
  };
}

function DiffFilenameLabel({ filename }: { readonly filename: string }) {
  const { dir, name } = splitRepoRelativePath(filename);
  const trimmedDir = dir.replace(/\/+$/, "");
  const segments = trimmedDir.length > 0 ? trimmedDir.split("/") : [];
  const compactDir = segments.length > 2 ? `…/${segments.slice(-2).join("/")}` : trimmedDir;
  return (
    <span title={filename} className="flex max-w-full min-w-0 items-baseline font-mono text-ui-xs">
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
  const containerRef = useRef<HTMLElement>(null);
  const [containerWidth, setContainerWidth] = useState(0);
  const [view, setView] = useInlineVisualState<DiffViewMode>(
    `${stateKey}:view`,
    block.defaultView ?? "diff",
  );
  const [wrapOverride, setWrapOverride] = useInlineVisualState<boolean | null>(
    `${stateKey}:wrap`,
    null,
  );

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (el === null) return;
    const measure = () => {
      const next = Math.round(el.clientWidth);
      if (next > 0) {
        setContainerWidth((previous) => (previous === next ? previous : next));
      }
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const isNarrow = containerWidth > 0 && containerWidth < NARROW_DIFF_WRAP_BREAKPOINT_PX;
  const wrapLines = wrapOverride ?? isNarrow;
  const overflowMode: "wrap" | "scroll" = wrapLines ? "wrap" : "scroll";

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
  const reservedMinHeight = useMemo(
    () =>
      computeDiffReservedMinHeight(
        originalText,
        revisedText,
        stats.additions + stats.deletions,
        wrapLines,
        containerWidth,
      ),
    [originalText, revisedText, stats.additions, stats.deletions, wrapLines, containerWidth],
  );

  const unsafeCSS = useMemo(() => buildInlineVisualDiffUnsafeCSS(resolvedTheme), [resolvedTheme]);
  const diffOptions = useMemo(
    () => ({
      diffStyle: "unified" as const,
      lineDiffType: "word" as const,
      overflow: overflowMode,
      disableFileHeader: true,
      theme: resolveDiffThemeName(resolvedTheme),
      themeType: resolvedTheme,
      unsafeCSS,
    }),
    [overflowMode, resolvedTheme, unsafeCSS],
  );
  const fileOptions = useMemo(
    () => ({
      overflow: overflowMode,
      disableFileHeader: true,
      theme: resolveDiffThemeName(resolvedTheme),
      themeType: resolvedTheme,
      unsafeCSS,
    }),
    [overflowMode, resolvedTheme, unsafeCSS],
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
          ref={clearUnrenderedPierreShadowPreOnUnmount}
          data-inline-visual-diff-view="diff"
          style={viewportStyle}
          className="min-w-0"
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
          ref={clearUnrenderedPierreShadowPreOnUnmount}
          data-inline-visual-diff-view="original"
          style={viewportStyle}
          className="min-w-0"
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
          ref={clearUnrenderedPierreShadowPreOnUnmount}
          data-inline-visual-diff-view="revised"
          style={viewportStyle}
          className="min-w-0"
        >
          <File file={revisedFile} options={fileOptions} />
        </div>
      ),
    },
  ];

  return (
    <section
      ref={containerRef}
      data-diff-overflow={overflowMode}
      className="min-w-0 overflow-hidden rounded-xl border border-[var(--rule)] bg-[var(--background)]"
    >
      <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-b border-[var(--rule)] bg-[var(--surface)] px-3.5 py-2.5">
        <div className="flex min-w-0 flex-[1_1_10rem] flex-col gap-0.5">
          {block.title !== undefined ? (
            <h4 className="m-0 min-w-0 text-chat-sm font-semibold tracking-[-0.01em] text-balance text-foreground">
              {block.title}
            </h4>
          ) : null}
          {block.filename !== undefined ? <DiffFilenameLabel filename={block.filename} /> : null}
        </div>
        <div className="flex shrink-0 items-center gap-1.5 text-ui-xs whitespace-nowrap">
          <span className="inline-flex items-center gap-1.5 rounded-md bg-[var(--background)] px-2 py-0.5 font-mono text-ui-xs font-medium tabular-nums ring-1 ring-[var(--rule)]">
            <span className="text-[var(--success)]">+{stats.additions}</span>
            <span className="text-[var(--destructive)]">-{stats.deletions}</span>
          </span>
          <button
            type="button"
            aria-pressed={wrapLines}
            title={wrapLines ? "Switch to horizontal scroll" : "Wrap long lines"}
            onClick={() => setWrapOverride(!wrapLines)}
            className={cn(
              "inline-visual-press inline-visual-hit-target cursor-pointer rounded-md border px-2 py-0.5 text-ui-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-[var(--ring)]",
              wrapLines
                ? "border-[color:color-mix(in_srgb,var(--chart-accent)_35%,var(--rule))] bg-[color:color-mix(in_srgb,var(--chart-accent)_9%,var(--background))] text-foreground"
                : "border-[var(--rule)] bg-[var(--background)] text-muted-foreground hover:text-foreground",
            )}
          >
            Wrap
          </button>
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
