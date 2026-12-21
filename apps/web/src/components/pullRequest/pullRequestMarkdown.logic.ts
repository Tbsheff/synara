const FENCE_PATTERN = /```[\s\S]*?```|~~~[\s\S]*?~~~/g;
const HTML_COMMENT_PATTERN = /<!--[\s\S]*?-->/g;
const FORMATTING_TAG_PATTERN = /<\/?(?:sub|sup|ins|kbd|samp)>/gi;
const HTML_LINE_BREAK_PATTERN = /<br\s*\/?>/gi;
const DETAILS_TAG_PATTERN = /<(\/)?details(?:\s[^>]*)?>/gi;
const LEADING_SUMMARY_PATTERN = /^\s*<summary(?:\s[^>]*)?>([\s\S]*?)<\/summary>/i;
const HTML_TAG_PATTERN = /<[^>]+>/g;

export type PullRequestMarkdownSection =
  | { kind: "markdown"; text: string }
  | { kind: "details"; summary: string; body: string };

function countRun(text: string, start: number, char: string): number {
  let end = start;
  while (end < text.length && text[end] === char) end += 1;
  return end - start;
}

function findMatchingBacktickRun(text: string, from: number, runLength: number): number {
  let search = from;
  while (search < text.length) {
    const nextTick = text.indexOf("`", search);
    if (nextTick === -1) return -1;
    const matched = countRun(text, nextTick, "`");
    if (matched === runLength) return nextTick + matched;
    search = nextTick + matched;
  }
  return -1;
}

function findFenceCloseEnd(text: string, from: number, char: string, runLength: number): number {
  const closePattern = new RegExp(`${char}{${runLength},}`);
  const closeMatch = closePattern.exec(text.slice(from));
  return closeMatch ? from + closeMatch.index + closeMatch[0].length : -1;
}

function findCodeSpanEnd(markdown: string, index: number): number {
  const ch = markdown[index];
  if (ch === "`") {
    const runLength = countRun(markdown, index, "`");
    const runEnd = index + runLength;
    if (runLength >= 3) {
      const fenceEnd = findFenceCloseEnd(markdown, runEnd, "`", runLength);
      if (fenceEnd !== -1) return fenceEnd;
    }
    return findMatchingBacktickRun(markdown, runEnd, runLength);
  }
  if (ch === "~") {
    const runLength = countRun(markdown, index, "~");
    return runLength >= 3 ? findFenceCloseEnd(markdown, index + runLength, "~", runLength) : -1;
  }
  return -1;
}

function findCodeRanges(markdown: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  let index = 0;
  while (index < markdown.length) {
    const ch = markdown[index];
    if (ch === "`" || ch === "~") {
      const spanEnd = findCodeSpanEnd(markdown, index);
      if (spanEnd !== -1) {
        ranges.push([index, spanEnd]);
        index = spanEnd;
        continue;
      }
      index += countRun(markdown, index, ch);
      continue;
    }
    index += 1;
  }
  return ranges;
}

function insideAnyRange(index: number, ranges: ReadonlyArray<[number, number]>): boolean {
  return ranges.some(([start, end]) => index >= start && index < end);
}

function transformOutsideCode(markdown: string, transform: (segment: string) => string): string {
  const ranges = findCodeRanges(markdown);
  if (ranges.length === 0) return transform(markdown);
  let output = "";
  let cursor = 0;
  for (const [start, end] of ranges) {
    if (start > cursor) {
      output += transform(markdown.slice(cursor, start));
    }
    output += markdown.slice(start, end);
    cursor = end;
  }
  if (cursor < markdown.length) {
    output += transform(markdown.slice(cursor));
  }
  return output;
}

export function stripHtmlComments(markdown: string): string {
  return transformOutsideCode(markdown, (segment) =>
    segment.replace(HTML_COMMENT_PATTERN, ""),
  ).trim();
}

export function preparePullRequestMarkdown(markdown: string): string {
  return transformOutsideCode(markdown, (segment) =>
    segment
      .replace(HTML_COMMENT_PATTERN, "")
      .replace(HTML_LINE_BREAK_PATTERN, "\n")
      .replace(FORMATTING_TAG_PATTERN, ""),
  ).trim();
}

export function pullRequestMarkdownPreview(markdown: string): string {
  const sections = splitPullRequestMarkdownSections(preparePullRequestMarkdown(markdown));
  const text = sections
    .filter((section) => section.kind === "markdown")
    .map((section) => section.text)
    .join("\n");
  return text
    .replace(FENCE_PATTERN, "[code]")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(HTML_TAG_PATTERN, "")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^>\s?/gm, "")
    .replace(/\*\*([^*\n]+?)\*\*/g, "$1")
    .replace(/(^|[^\w])__([^_\n]+?)__(?=[^\w]|$)/g, "$1$2")
    .replace(/~~([^~\n]+?)~~/g, "$1")
    .replace(/(^|[^\w*])\*([^\s*](?:[^*\n]*?[^\s*])?)\*(?=[^\w*]|$)/g, "$1$2")
    .replace(/(^|[^\w])_([^_\n]+?)_(?=[^\w]|$)/g, "$1$2")
    .replace(/`/g, "")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

function parseDetailsSection(inner: string): PullRequestMarkdownSection {
  const summaryMatch = LEADING_SUMMARY_PATTERN.exec(inner);
  const summary = (summaryMatch?.[1] ?? "").replace(HTML_TAG_PATTERN, "").trim() || "Details";
  const body = (summaryMatch ? inner.slice(summaryMatch[0].length) : inner).trim();
  return { kind: "details", summary, body };
}

export function splitPullRequestMarkdownSections(markdown: string): PullRequestMarkdownSection[] {
  const ranges = findCodeRanges(markdown);
  const sections: PullRequestMarkdownSection[] = [];
  let cursor = 0;
  let depth = 0;
  let openStart = -1;
  let contentStart = -1;

  for (const match of markdown.matchAll(DETAILS_TAG_PATTERN)) {
    if (insideAnyRange(match.index, ranges)) continue;
    if (match[1] !== "/") {
      if (depth === 0) {
        openStart = match.index;
        contentStart = match.index + match[0].length;
      }
      depth += 1;
      continue;
    }
    if (depth === 0) continue;
    depth -= 1;
    if (depth !== 0) continue;
    const leading = markdown.slice(cursor, openStart).trim();
    if (leading.length > 0) sections.push({ kind: "markdown", text: leading });
    sections.push(parseDetailsSection(markdown.slice(contentStart, match.index)));
    cursor = match.index + match[0].length;
    openStart = -1;
    contentStart = -1;
  }

  const trailing = markdown.slice(cursor).trim();
  if (trailing.length > 0) sections.push({ kind: "markdown", text: trailing });
  return sections;
}
