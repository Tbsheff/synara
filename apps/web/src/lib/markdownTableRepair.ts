// GFM rejects a table whose delimiter cell count differs from the header and models emit this often, so repair only the delimiter row.

const DELIMITER_CELL_REGEX = /^:?-+:?$/;
const CODE_FENCE_REGEX = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const BLOCKQUOTE_PREFIX_REGEX = /^ {0,3}>[ \t]?/;
const LIST_MARKER_PREFIX_REGEX = /^( {0,3}(?:[-+*]|\d{1,9}[.)]))([ \t]+)(.*)$/;

type FenceContainer =
  | { readonly kind: "blockquote" }
  | { readonly kind: "indent"; readonly width: number };

type FenceState = {
  readonly marker: string;
  readonly length: number;
  readonly containers: readonly FenceContainer[];
};

function columnWidth(text: string): number {
  let width = 0;
  for (const char of text) {
    width += char === "\t" ? 4 : 1;
  }
  return width;
}

function consumeLeadingColumns(line: string, required: number): string | null {
  let width = 0;
  let index = 0;
  while (index < line.length && width < required) {
    const char = line[index];
    if (char === " ") {
      width += 1;
      index += 1;
    } else if (char === "\t") {
      width += 4;
      index += 1;
    } else {
      return null;
    }
  }
  return width >= required ? line.slice(index) : null;
}

function stripFenceContainers(line: string, containers: readonly FenceContainer[]): string | null {
  let rest = line;
  for (const container of containers) {
    if (container.kind === "blockquote") {
      const match = BLOCKQUOTE_PREFIX_REGEX.exec(rest);
      if (!match) {
        return null;
      }
      rest = rest.slice(match[0].length);
    } else {
      const next = consumeLeadingColumns(rest, container.width);
      if (next === null) {
        return null;
      }
      rest = next;
    }
  }
  return rest;
}

function matchCodeFenceLine(line: string): {
  readonly marker: string;
  readonly length: number;
  readonly info: string;
} | null {
  const match = CODE_FENCE_REGEX.exec(line);
  if (!match) {
    return null;
  }
  const delimiter = match[1] ?? "";
  const marker = delimiter[0] ?? "`";
  const info = (match[2] ?? "").trim();
  if (marker === "`" && info.includes("`")) {
    return null;
  }
  return {
    marker,
    length: delimiter.length,
    info,
  };
}

function matchOpeningCodeFence(line: string): FenceState | null {
  let rest = line;
  const containers: FenceContainer[] = [];

  for (;;) {
    const blockquoteMatch = BLOCKQUOTE_PREFIX_REGEX.exec(rest);
    if (blockquoteMatch) {
      containers.push({ kind: "blockquote" });
      rest = rest.slice(blockquoteMatch[0].length);
      continue;
    }
    const listMatch = LIST_MARKER_PREFIX_REGEX.exec(rest);
    if (listMatch) {
      const markerText = listMatch[1] ?? "";
      const spaces = listMatch[2] ?? "";
      const spaceWidth = columnWidth(spaces);
      if (spaceWidth >= 5) {
        break;
      }
      containers.push({ kind: "indent", width: columnWidth(markerText) + spaceWidth });
      rest = listMatch[3] ?? "";
      continue;
    }
    break;
  }

  const fenceMatch = matchCodeFenceLine(rest);
  if (!fenceMatch) {
    return null;
  }
  return {
    marker: fenceMatch.marker,
    length: fenceMatch.length,
    containers,
  };
}

function leadingIndentWidth(line: string): number {
  let width = 0;
  for (const char of line) {
    if (char === " ") {
      width += 1;
    } else if (char === "\t") {
      width += 4;
    } else {
      break;
    }
  }
  return width;
}

// GFM splits on any unescaped pipe, even inside inline code, and leading/trailing pipes do not delimit extra empty cells.
function splitRowCells(line: string): string[] | null {
  const trimmed = line.trim();
  if (!trimmed.includes("|")) {
    return null;
  }
  const cells: string[] = [];
  let current = "";
  for (let index = 0; index < trimmed.length; index += 1) {
    const char = trimmed[index];
    if (char === "\\" && (trimmed[index + 1] === "\\" || trimmed[index + 1] === "|")) {
      current += `\\${trimmed[index + 1]}`;
      index += 1;
      continue;
    }
    if (char === "|") {
      cells.push(current);
      current = "";
      continue;
    }
    current += char;
  }
  cells.push(current);
  if (trimmed.startsWith("|")) {
    cells.shift();
  }
  if (cells.length > 1 && cells[cells.length - 1] === "") {
    cells.pop();
  }
  return cells.length > 0 ? cells : null;
}

function parseDelimiterCells(line: string): string[] | null {
  const cells = splitRowCells(line);
  if (!cells) {
    return null;
  }
  const trimmedCells = cells.map((cell) => cell.trim());
  return trimmedCells.every((cell) => DELIMITER_CELL_REGEX.test(cell)) ? trimmedCells : null;
}

function isClosingCodeFence(line: string, fence: FenceState): boolean {
  const closingMatch = matchCodeFenceLine(line);
  return (
    closingMatch !== null &&
    closingMatch.marker === fence.marker &&
    closingMatch.length >= fence.length &&
    closingMatch.info === ""
  );
}

function advanceFenceState(
  line: string,
  fence: FenceState | null,
): { readonly nextFence: FenceState | null; readonly lineIsFence: boolean } {
  if (fence) {
    if (line.trim() === "") {
      return { nextFence: fence, lineIsFence: true };
    }
    const insideContainer = stripFenceContainers(line, fence.containers);
    if (insideContainer !== null) {
      return {
        nextFence: isClosingCodeFence(insideContainer, fence) ? null : fence,
        lineIsFence: true,
      };
    }
  }
  const openingFence = matchOpeningCodeFence(line);
  return openingFence
    ? { nextFence: openingFence, lineIsFence: true }
    : { nextFence: null, lineIsFence: false };
}

function repairDelimiterLine(
  lines: readonly string[],
  index: number,
  precedingWasFence: boolean,
): string | null {
  const line = lines[index] ?? "";
  if (index === 0 || leadingIndentWidth(line) >= 4) {
    return null;
  }
  const delimiterCells = parseDelimiterCells(line);
  if (!delimiterCells) {
    return null;
  }

  const header = lines[index - 1] ?? "";
  if (leadingIndentWidth(header) >= 4 || header.trimStart().startsWith(">")) {
    return null;
  }
  const headerCells = splitRowCells(header);
  if (
    !headerCells ||
    headerCells.every((cell) => DELIMITER_CELL_REGEX.test(cell.trim())) ||
    headerCells.length === delimiterCells.length
  ) {
    return null;
  }
  const preceding = index >= 2 ? (lines[index - 2] ?? "") : "";
  const isBodyRowOfOngoingTable =
    !precedingWasFence && preceding.trim() !== "" && preceding.includes("|");
  if (isBodyRowOfOngoingTable) {
    return null;
  }

  const rebuiltCells = delimiterCells.slice(0, headerCells.length);
  while (rebuiltCells.length < headerCells.length) {
    rebuiltCells.push("---");
  }
  const indent = line.slice(0, line.length - line.trimStart().length);
  return `${indent}| ${rebuiltCells.join(" | ")} |`;
}

export function repairMarkdownTableDelimiters(value: string): string {
  if (!value.includes("|") || !value.includes("-")) {
    return value;
  }

  const lines = value.split("\n");
  let repaired = false;
  let fence: FenceState | null = null;
  let prevLineWasFence = false;
  let prevPrevLineWasFence = false;

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? "";
    const headerWasFence = prevLineWasFence;
    const precedingWasFence = prevPrevLineWasFence;
    const { nextFence, lineIsFence } = advanceFenceState(line, fence);
    fence = nextFence;

    prevPrevLineWasFence = prevLineWasFence;
    prevLineWasFence = lineIsFence;

    if (lineIsFence || headerWasFence) {
      continue;
    }

    const updated = repairDelimiterLine(lines, index, precedingWasFence);
    if (updated !== null) {
      lines[index] = updated;
      repaired = true;
    }
  }

  return repaired ? lines.join("\n") : value;
}
