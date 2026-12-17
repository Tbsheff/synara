import type { FileDiffMetadata } from "@pierre/diffs/react";

import { formatLineRangeLabel } from "~/lib/chatReferences";
import { formatComposerMentionToken } from "~/lib/composerMentions";
import { buildFileDiffRenderKey, resolveFileDiffPath } from "~/lib/diffRendering";

export interface InlineDiffLine {
  readonly kind: "context" | "addition" | "deletion";
  readonly oldLineNumber: number | null;
  readonly newLineNumber: number | null;
  readonly text: string;
}

export interface InlineDiffSplitRow {
  readonly left: InlineDiffLine | null;
  readonly right: InlineDiffLine | null;
}

export interface InlineDiffHunk {
  readonly key: string;
  readonly header: string;
  readonly startLine: number;
  readonly endLine: number;
  readonly lines: ReadonlyArray<InlineDiffLine>;
  readonly splitRows: ReadonlyArray<InlineDiffSplitRow>;
}

export interface InlineDiffFileModel {
  readonly key: string;
  readonly path: string;
  readonly directory: string | null;
  readonly filename: string;
  readonly additions: number;
  readonly deletions: number;
  readonly type: FileDiffMetadata["type"];
  readonly hunks: ReadonlyArray<InlineDiffHunk>;
}

function stripTrailingNewline(line: string | undefined): string {
  if (!line) return "";
  if (line.endsWith("\r\n")) return line.slice(0, -2);
  if (line.endsWith("\n")) return line.slice(0, -1);
  return line;
}

function splitDirectoryAndFilename(path: string): { directory: string | null; filename: string } {
  const slashIndex = path.lastIndexOf("/");
  if (slashIndex <= 0) {
    return { directory: null, filename: path };
  }
  return {
    directory: path.slice(0, slashIndex),
    filename: path.slice(slashIndex + 1),
  };
}

interface HunkCursor {
  oldLine: number;
  newLine: number;
  readonly lines: InlineDiffLine[];
  readonly splitRows: InlineDiffSplitRow[];
}

function appendContextPart(
  file: FileDiffMetadata,
  part: { lines: number; additionLineIndex: number; deletionLineIndex: number },
  cursor: HunkCursor,
): void {
  for (let offset = 0; offset < part.lines; offset += 1) {
    const raw =
      file.additionLines[part.additionLineIndex + offset] ??
      file.deletionLines[part.deletionLineIndex + offset];
    const line: InlineDiffLine = {
      kind: "context",
      oldLineNumber: cursor.oldLine,
      newLineNumber: cursor.newLine,
      text: stripTrailingNewline(raw),
    };
    cursor.lines.push(line);
    cursor.splitRows.push({ left: line, right: line });
    cursor.oldLine += 1;
    cursor.newLine += 1;
  }
}

function appendChangePart(
  file: FileDiffMetadata,
  part: {
    additions: number;
    deletions: number;
    additionLineIndex: number;
    deletionLineIndex: number;
  },
  cursor: HunkCursor,
): void {
  const deletedChunk: InlineDiffLine[] = [];
  for (let offset = 0; offset < part.deletions; offset += 1) {
    const line: InlineDiffLine = {
      kind: "deletion",
      oldLineNumber: cursor.oldLine,
      newLineNumber: null,
      text: stripTrailingNewline(file.deletionLines[part.deletionLineIndex + offset]),
    };
    cursor.lines.push(line);
    deletedChunk.push(line);
    cursor.oldLine += 1;
  }
  const addedChunk: InlineDiffLine[] = [];
  for (let offset = 0; offset < part.additions; offset += 1) {
    const line: InlineDiffLine = {
      kind: "addition",
      oldLineNumber: null,
      newLineNumber: cursor.newLine,
      text: stripTrailingNewline(file.additionLines[part.additionLineIndex + offset]),
    };
    cursor.lines.push(line);
    addedChunk.push(line);
    cursor.newLine += 1;
  }
  const pairedCount = Math.max(deletedChunk.length, addedChunk.length);
  for (let index = 0; index < pairedCount; index += 1) {
    cursor.splitRows.push({
      left: deletedChunk[index] ?? null,
      right: addedChunk[index] ?? null,
    });
  }
}

function buildInlineDiffHunk(
  file: FileDiffMetadata,
  hunk: FileDiffMetadata["hunks"][number],
  hunkIndex: number,
): InlineDiffHunk {
  const cursor: HunkCursor = {
    oldLine: hunk.deletionStart,
    newLine: hunk.additionStart,
    lines: [],
    splitRows: [],
  };
  for (const part of hunk.hunkContent) {
    if (part.type === "context") {
      appendContextPart(file, part, cursor);
    } else {
      appendChangePart(file, part, cursor);
    }
  }
  const suffix = hunk.hunkContext ? ` ${hunk.hunkContext}` : "";
  const fallbackHeader = `@@ -${hunk.deletionStart},${hunk.deletionCount} +${hunk.additionStart},${hunk.additionCount} @@${suffix}`;
  const header = stripTrailingNewline(hunk.hunkSpecs).trim() || fallbackHeader;
  const startLine = hunk.additionCount > 0 ? hunk.additionStart : hunk.deletionStart;
  const spanCount = hunk.additionCount > 0 ? hunk.additionCount : hunk.deletionCount;
  const endLine = Math.max(startLine, startLine + Math.max(spanCount, 1) - 1);

  return {
    key: `${hunkIndex}:${hunk.deletionStart}:${hunk.additionStart}`,
    header,
    startLine,
    endLine,
    lines: cursor.lines,
    splitRows: cursor.splitRows,
  };
}

export function buildInlineDiffFileModel(file: FileDiffMetadata): InlineDiffFileModel {
  const path = resolveFileDiffPath(file);
  const { directory, filename } = splitDirectoryAndFilename(path);
  let additions = 0;
  let deletions = 0;
  for (const hunk of file.hunks) {
    additions += hunk.additionLines;
    deletions += hunk.deletionLines;
  }

  return {
    key: buildFileDiffRenderKey(file),
    path,
    directory,
    filename,
    additions,
    deletions,
    type: file.type,
    hunks: file.hunks.map((hunk, hunkIndex) => buildInlineDiffHunk(file, hunk, hunkIndex)),
  };
}

export function formatPullRequestHunkReference(input: {
  prNumber: number;
  path: string;
  header: string;
  startLine: number;
  endLine: number;
}): string {
  const mention = formatComposerMentionToken(input.path);
  const range = formatLineRangeLabel(input.startLine, input.endLine);
  return `PR #${input.prNumber} ${mention} (${range}, \`${input.header}\`)`;
}
