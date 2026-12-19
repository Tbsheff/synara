import { getNavigatorPlatform, isMacPlatform } from "./lib/utils";

export type TerminalLinkKind = "url" | "path";

export interface TerminalLinkMatch {
  kind: TerminalLinkKind;
  text: string;
  start: number;
  end: number;
}

export interface TerminalLinkBufferPosition {
  x: number;
  y: number;
}

export interface TerminalLinkBufferRange {
  start: TerminalLinkBufferPosition;
  end: TerminalLinkBufferPosition;
}

export interface TerminalBufferCellLike {
  getChars(): string;
  getWidth(): number;
}

export interface TerminalBufferLineLike {
  readonly isWrapped?: boolean;
  readonly length?: number;
  getCell?(x: number): TerminalBufferCellLike | undefined;
  translateToString(trimRight?: boolean): string;
}

export interface WrappedTerminalLinkLineSegment {
  bufferLineNumber: number;
  text: string;
  startIndex: number;
  endIndex: number;
}

export interface WrappedTerminalLinkLine {
  text: string;
  segments: ReadonlyArray<WrappedTerminalLinkLineSegment>;
}

const URL_PATTERN = /https?:\/\/[^\s"'`<>]+/gi;
const QUOTED_FILE_PATH_PATTERN =
  /"((?:~\/|\.{1,2}\/|\/(?!\/)|[A-Za-z]:[\\/]|\\\\)[^\s"\r\n<>](?:[^"\r\n<>]*[^\s"\r\n<>])?)"|'((?:~\/|\.{1,2}\/|\/(?!\/)|[A-Za-z]:[\\/]|\\\\)[^\s'\r\n<>](?:[^'\r\n<>]*[^\s'\r\n<>])?)'/g;
// A forward-slash drive (`C:/`) must not follow a word, `@`, `.` or `-`, so `host:/path` and `web-a:/path` still link `/path`.
const FILE_PATH_PATTERN =
  /(?:~\/|\.{1,2}\/|\/|[A-Za-z]:\\|(?<![\w@.-])[A-Za-z]:\/|\\\\)[^\s"'`<>]+|(?<![A-Za-z0-9._@/-])@?[A-Za-z0-9._-]+(?:\/@?[A-Za-z0-9._-]+)+(?::\d+){0,2}/g;
const TRAILING_PUNCTUATION_PATTERN = /[.,;:!?]+$/;
const ZERO_WIDTH_MARK_PATTERN = /^\p{Mn}|\p{Me}$/u;

interface SegmentCellBounds {
  readonly starts: ReadonlyArray<number>;
  readonly ends: ReadonlyArray<number>;
  readonly totalWidth: number;
}

const segmentCellBoundsCache = new WeakMap<WrappedTerminalLinkLineSegment, SegmentCellBounds>();

const WIDE_CODE_POINT_RANGES: ReadonlyArray<readonly [number, number]> = [
  [0x1100, 0x115f],
  [0x231a, 0x231b],
  [0x2329, 0x232a],
  [0x23e9, 0x23ec],
  [0x23f0, 0x23f0],
  [0x23f3, 0x23f3],
  [0x25fd, 0x25fe],
  [0x2614, 0x2615],
  [0x2648, 0x2653],
  [0x267f, 0x267f],
  [0x2693, 0x2693],
  [0x26a1, 0x26a1],
  [0x26aa, 0x26ab],
  [0x26bd, 0x26be],
  [0x26c4, 0x26c5],
  [0x26ce, 0x26ce],
  [0x26d4, 0x26d4],
  [0x26ea, 0x26ea],
  [0x26f2, 0x26f3],
  [0x26f5, 0x26f5],
  [0x26fa, 0x26fa],
  [0x26fd, 0x26fd],
  [0x2705, 0x2705],
  [0x270a, 0x270b],
  [0x2728, 0x2728],
  [0x274c, 0x274c],
  [0x274e, 0x274e],
  [0x2753, 0x2755],
  [0x2757, 0x2757],
  [0x2795, 0x2797],
  [0x27b0, 0x27b0],
  [0x27bf, 0x27bf],
  [0x2b1b, 0x2b1c],
  [0x2b50, 0x2b50],
  [0x2b55, 0x2b55],
  [0x2e80, 0x303e],
  [0x3041, 0x33ff],
  [0x3400, 0x4dbf],
  [0x4e00, 0xa4cf],
  [0xa960, 0xa97f],
  [0xac00, 0xd7a3],
  [0xf900, 0xfaff],
  [0xfe10, 0xfe19],
  [0xfe30, 0xfe6f],
  [0xff00, 0xff60],
  [0xffe0, 0xffe6],
  [0x1f004, 0x1f004],
  [0x1f0cf, 0x1f0cf],
  [0x1f18e, 0x1f18e],
  [0x1f191, 0x1f19a],
  [0x1f200, 0x1f2ff],
  [0x1f300, 0x1f64f],
  [0x1f680, 0x1f6ff],
  [0x1f900, 0x1f9ff],
  [0x1fa70, 0x1faff],
  [0x20000, 0x2fffd],
  [0x30000, 0x3fffd],
];

function isWideCodePoint(codePoint: number): boolean {
  if (codePoint < 0x1100) return false;
  for (const [start, end] of WIDE_CODE_POINT_RANGES) {
    if (codePoint < start) return false;
    if (codePoint <= end) return true;
  }
  return false;
}

function terminalCodePointWidth(codePoint: number): number {
  if (
    codePoint <= 0x1f ||
    (codePoint >= 0x7f && codePoint <= 0x9f) ||
    codePoint === 0x00ad ||
    (codePoint >= 0x200b && codePoint <= 0x200f) ||
    (codePoint >= 0x2028 && codePoint <= 0x202e) ||
    (codePoint >= 0x2060 && codePoint <= 0x206f) ||
    (codePoint >= 0xfe00 && codePoint <= 0xfe0f) ||
    codePoint === 0xfeff ||
    (codePoint >= 0xe0100 && codePoint <= 0xe01ef)
  ) {
    return 0;
  }
  if (codePoint >= 0x0300 && ZERO_WIDTH_MARK_PATTERN.test(String.fromCodePoint(codePoint))) {
    return 0;
  }
  return isWideCodePoint(codePoint) ? 2 : 1;
}

function computeSegmentCellBounds(text: string): SegmentCellBounds {
  const starts: number[] = Array.from({ length: text.length });
  const ends: number[] = Array.from({ length: text.length });
  let nextCol = 1;
  let lastStart = 1;
  let lastEnd = 1;

  for (let index = 0; index < text.length; ) {
    const codePoint = text.codePointAt(index)!;
    const codeUnitLength = codePoint > 0xffff ? 2 : 1;
    const width = terminalCodePointWidth(codePoint);
    if (width === 0) {
      for (let offset = 0; offset < codeUnitLength; offset += 1) {
        starts[index + offset] = lastStart;
        ends[index + offset] = lastEnd;
      }
    } else {
      const startCol = nextCol;
      const endCol = nextCol + width - 1;
      for (let offset = 0; offset < codeUnitLength; offset += 1) {
        starts[index + offset] = startCol;
        ends[index + offset] = endCol;
      }
      lastStart = startCol;
      lastEnd = endCol;
      nextCol += width;
    }
    index += codeUnitLength;
  }

  return { starts, ends, totalWidth: nextCol - 1 };
}

function buildSegmentCellBoundsFromBufferLine(
  line: TerminalBufferLineLike,
  text: string,
): SegmentCellBounds | null {
  if (typeof line.getCell !== "function" || typeof line.length !== "number") {
    return null;
  }
  const starts: number[] = Array.from({ length: text.length });
  const ends: number[] = Array.from({ length: text.length });
  let textOffset = 0;
  let totalWidth = 0;

  for (let col = 0; col < line.length && textOffset < text.length; col += 1) {
    const cell = line.getCell(col);
    if (!cell) break;
    const width = cell.getWidth();
    if (width === 0) continue;
    const rawChars = cell.getChars();
    const emitted = rawChars.length === 0 ? " " : rawChars;
    if (!text.startsWith(emitted, textOffset)) {
      return null;
    }
    const startCol = col + 1;
    const endCol = col + width;
    for (let i = 0; i < emitted.length; i += 1) {
      starts[textOffset + i] = startCol;
      ends[textOffset + i] = endCol;
    }
    textOffset += emitted.length;
    totalWidth = endCol;
  }

  if (textOffset !== text.length) {
    return null;
  }
  return { starts, ends, totalWidth };
}

function readSegmentCellBounds(segment: WrappedTerminalLinkLineSegment): SegmentCellBounds {
  const cached = segmentCellBoundsCache.get(segment);
  if (cached) return cached;
  const computed = computeSegmentCellBounds(segment.text);
  segmentCellBoundsCache.set(segment, computed);
  return computed;
}

function trimClosingDelimiters(value: string): string {
  let output = value;

  const trimUnbalanced = (open: string, close: string): boolean => {
    let changed = false;
    while (output.endsWith(close)) {
      const opens = output.split(open).length - 1;
      const closes = output.split(close).length - 1;
      if (opens >= closes) break;
      output = output.slice(0, -1);
      changed = true;
    }
    return changed;
  };

  while (output.length > 0) {
    const withoutPunctuation = output.replace(TRAILING_PUNCTUATION_PATTERN, "");
    let changed = withoutPunctuation !== output;
    output = withoutPunctuation;
    if (trimUnbalanced("(", ")")) changed = true;
    if (trimUnbalanced("[", "]")) changed = true;
    if (trimUnbalanced("{", "}")) changed = true;
    if (!changed) break;
  }

  return output;
}

function collectQuotedPathMatches(
  line: string,
  existing: TerminalLinkMatch[],
): TerminalLinkMatch[] {
  const matches: TerminalLinkMatch[] = [];
  QUOTED_FILE_PATH_PATTERN.lastIndex = 0;

  for (const rawMatch of line.matchAll(QUOTED_FILE_PATH_PATTERN)) {
    const captured = rawMatch[1] ?? rawMatch[2];
    const matchIndex = rawMatch.index ?? -1;
    if (!captured || matchIndex < 0) continue;

    const trimmed = trimClosingDelimiters(captured);
    if (trimmed.length === 0 || /^https?:\/\//i.test(trimmed)) continue;

    const start = matchIndex + 1;
    const candidate: TerminalLinkMatch = {
      kind: "path",
      text: trimmed,
      start,
      end: start + trimmed.length,
    };

    if ([...existing, ...matches].some((other) => overlaps(candidate, other))) continue;
    matches.push(candidate);
  }

  return matches;
}

function overlaps(a: { start: number; end: number }, b: { start: number; end: number }): boolean {
  return a.start < b.end && b.start < a.end;
}

function collectMatches(
  line: string,
  kind: TerminalLinkKind,
  pattern: RegExp,
  existing: TerminalLinkMatch[],
): TerminalLinkMatch[] {
  const matches: TerminalLinkMatch[] = [];
  pattern.lastIndex = 0;

  for (const rawMatch of line.matchAll(pattern)) {
    const raw = rawMatch[0];
    const start = rawMatch.index ?? -1;
    if (start < 0 || raw.length === 0) continue;

    const trimmed = trimClosingDelimiters(raw);
    if (trimmed.length === 0) continue;
    if (kind === "path" && /^https?:\/\//i.test(trimmed)) continue;

    const candidate: TerminalLinkMatch = {
      kind,
      text: trimmed,
      start,
      end: start + trimmed.length,
    };

    const collides = [...existing, ...matches].some((other) => overlaps(candidate, other));
    if (collides) continue;

    matches.push(candidate);
  }

  return matches;
}

function isWindowsAbsolutePath(value: string): boolean {
  return /^[A-Za-z]:[\\/]/.test(value) || value.startsWith("\\\\");
}

function isAbsolutePath(value: string): boolean {
  return value.startsWith("/") || isWindowsAbsolutePath(value);
}

function isWindowsPathStyle(value: string): boolean {
  return isWindowsAbsolutePath(value) || /[A-Za-z]:\\/.test(value);
}

function joinPath(base: string, next: string, separator: "/" | "\\"): string {
  const cleanBase = base.replace(/[\\/]+$/, "");
  if (separator === "\\") {
    return `${cleanBase}\\${next.replaceAll("/", "\\")}`;
  }
  return `${cleanBase}/${next.replace(/^\/+/, "")}`;
}

function inferHomeFromCwd(cwd: string): string | undefined {
  const posixUser = cwd.match(/^\/Users\/([^/]+)/);
  if (posixUser?.[1]) {
    return `/Users/${posixUser[1]}`;
  }

  const posixHome = cwd.match(/^\/home\/([^/]+)/);
  if (posixHome?.[1]) {
    return `/home/${posixHome[1]}`;
  }

  const windowsUser = cwd.match(/^([A-Za-z]:\\Users\\[^\\]+)/);
  if (windowsUser?.[1]) {
    return windowsUser[1];
  }

  return undefined;
}

function splitPathAndPosition(value: string): {
  path: string;
  line: string | undefined;
  column: string | undefined;
} {
  let path = value;
  let column: string | undefined;
  let line: string | undefined;

  const columnMatch = path.match(/:(\d+)$/);
  if (!columnMatch?.[1]) {
    return { path, line: undefined, column: undefined };
  }

  column = columnMatch[1];
  path = path.slice(0, -columnMatch[0].length);

  const lineMatch = path.match(/:(\d+)$/);
  if (lineMatch?.[1]) {
    line = lineMatch[1];
    path = path.slice(0, -lineMatch[0].length);
  } else {
    line = column;
    column = undefined;
  }

  return { path, line, column };
}

export function extractTerminalLinks(line: string): TerminalLinkMatch[] {
  const urlMatches = collectMatches(line, "url", URL_PATTERN, []);
  const quotedPathMatches = collectQuotedPathMatches(line, urlMatches);
  const pathMatches = collectMatches(line, "path", FILE_PATH_PATTERN, [
    ...urlMatches,
    ...quotedPathMatches,
  ]);
  return [...urlMatches, ...quotedPathMatches, ...pathMatches].toSorted(
    (a, b) => a.start - b.start,
  );
}

export function collectWrappedTerminalLinkLine(
  bufferLineNumber: number,
  getLine: (bufferLineIndex: number) => TerminalBufferLineLike | null | undefined,
): WrappedTerminalLinkLine | null {
  const anchorLine = getLine(bufferLineNumber - 1);
  if (!anchorLine) return null;

  let startBufferLineNumber = bufferLineNumber;
  let startLine = anchorLine;

  while (startBufferLineNumber > 1 && startLine.isWrapped) {
    const previousLine = getLine(startBufferLineNumber - 2);
    if (!previousLine) return null;
    startBufferLineNumber -= 1;
    startLine = previousLine;
  }

  const segments: WrappedTerminalLinkLineSegment[] = [];
  let nextStartIndex = 0;
  let currentBufferLineNumber = startBufferLineNumber;

  while (true) {
    const currentLine = getLine(currentBufferLineNumber - 1);
    if (!currentLine) break;

    const nextLine = getLine(currentBufferLineNumber);
    const hasWrappedContinuation = nextLine?.isWrapped === true;
    const text = currentLine.translateToString(!hasWrappedContinuation);

    const segment: WrappedTerminalLinkLineSegment = {
      bufferLineNumber: currentBufferLineNumber,
      text,
      startIndex: nextStartIndex,
      endIndex: nextStartIndex + text.length,
    };
    const cellBounds = buildSegmentCellBoundsFromBufferLine(currentLine, text);
    if (cellBounds) {
      segmentCellBoundsCache.set(segment, cellBounds);
    }
    segments.push(segment);
    nextStartIndex += text.length;

    if (!hasWrappedContinuation) break;
    currentBufferLineNumber += 1;
  }

  return {
    text: segments.map((segment) => segment.text).join(""),
    segments,
  };
}

function resolveCharacterPosition(
  segments: ReadonlyArray<WrappedTerminalLinkLineSegment>,
  characterIndex: number,
  boundary: "start" | "end",
): TerminalLinkBufferPosition {
  for (const segment of segments) {
    if (characterIndex < segment.endIndex) {
      const bounds = readSegmentCellBounds(segment);
      const localIndex = characterIndex - segment.startIndex;
      const x =
        boundary === "start"
          ? (bounds.starts[localIndex] ?? localIndex + 1)
          : (bounds.ends[localIndex] ?? localIndex + 1);
      return {
        x,
        y: segment.bufferLineNumber,
      };
    }
  }

  const lastSegment = segments[segments.length - 1];
  const lastWidth = lastSegment ? readSegmentCellBounds(lastSegment).totalWidth : 0;
  return {
    x: Math.max(lastWidth, 1),
    y: lastSegment?.bufferLineNumber ?? 1,
  };
}

export function resolveWrappedTerminalLinkRange(
  wrappedLine: WrappedTerminalLinkLine,
  match: Pick<TerminalLinkMatch, "start" | "end">,
): TerminalLinkBufferRange {
  return {
    start: resolveCharacterPosition(wrappedLine.segments, match.start, "start"),
    end: resolveCharacterPosition(wrappedLine.segments, match.end - 1, "end"),
  };
}

export function wrappedTerminalLinkRangeIntersectsBufferLine(
  range: TerminalLinkBufferRange,
  bufferLineNumber: number,
): boolean {
  return range.start.y <= bufferLineNumber && bufferLineNumber <= range.end.y;
}

export function isTerminalLinkActivation(
  event: Pick<MouseEvent, "metaKey" | "ctrlKey">,
  platform = getNavigatorPlatform(),
): boolean {
  if (platform.length === 0) return false;
  return isMacPlatform(platform)
    ? event.metaKey && !event.ctrlKey
    : event.ctrlKey && !event.metaKey;
}

export function resolvePathLinkTarget(rawPath: string, cwd: string): string {
  const { path, line, column } = splitPathAndPosition(rawPath);

  let resolvedPath = path;
  if (path.startsWith("~/")) {
    const home = inferHomeFromCwd(cwd);
    if (home) {
      const separator: "/" | "\\" = isWindowsPathStyle(home) ? "\\" : "/";
      resolvedPath = joinPath(home, path.slice(2), separator);
    }
  } else if (!isAbsolutePath(path)) {
    const separator: "/" | "\\" = isWindowsPathStyle(cwd) ? "\\" : "/";
    resolvedPath = joinPath(cwd, path, separator);
  }

  if (!line) return resolvedPath;
  return `${resolvedPath}:${line}${column ? `:${column}` : ""}`;
}
