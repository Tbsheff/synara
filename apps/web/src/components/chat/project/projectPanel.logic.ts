import type { ProjectDigestFocusItem, ThreadId } from "@synara/contracts";
import {
  sanitizeProjectDigestFocusTitle,
  sanitizeProjectDigestSummary,
} from "@synara/shared/projectAgent";

export { sanitizeProjectDigestFocusTitle, sanitizeProjectDigestSummary };

export type ProjectFocusRowState = "open" | "done" | "archived";

export type ProjectFocusRow = {
  readonly id: string;
  readonly title: string;
  readonly detail: string | null;
  readonly threadId: ThreadId | null;
  readonly state: ProjectFocusRowState;
};

export function projectDigestFocusRows(
  items: ReadonlyArray<ProjectDigestFocusItem>,
): ReadonlyArray<ProjectFocusRow> {
  return items.map((item) => ({
    id: item.id,
    title: sanitizeProjectDigestFocusTitle(item.title),
    detail: null,
    threadId: item.sourceThreadId ?? null,
    state: "open",
  }));
}

function escapeMarkdownLinkLabel(label: string): string {
  return label
    .replace(/\\/g, "\\\\")
    .replace(/\[/g, "\\[")
    .replace(/\]/g, "\\]")
    .replace(/\r?\n+/g, " ");
}

function formatThreadMarkdownLink(thread: { readonly id: string; readonly title: string }): string {
  const rawLabel = thread.title.trim().length > 0 ? thread.title.trim() : "Thread";
  return `[${escapeMarkdownLinkLabel(rawLabel)}](thread://${thread.id})`;
}

function splitMarkdownCodeSegments(
  text: string,
): Array<{ readonly isCode: boolean; readonly value: string }> {
  const segments: Array<{ readonly isCode: boolean; readonly value: string }> = [];
  const push = (isCode: boolean, value: string) => {
    if (value.length === 0) return;
    const prev = segments[segments.length - 1];
    if (prev && prev.isCode === isCode) {
      segments[segments.length - 1] = { isCode, value: prev.value + value };
    } else {
      segments.push({ isCode, value });
    }
  };

  const splitInlineCode = (prose: string) => {
    let index = 0;
    let cursor = 0;
    while (index < prose.length) {
      if (prose[index] !== "`") {
        index += 1;
        continue;
      }
      let ticks = 0;
      while (prose[index + ticks] === "`") {
        ticks += 1;
      }
      const delimiter = "`".repeat(ticks);
      let searchFrom = index + ticks;
      let closingIndex = -1;
      while (searchFrom < prose.length) {
        const candidate = prose.indexOf(delimiter, searchFrom);
        if (candidate === -1) break;
        const beforeIsTick = candidate > 0 && prose[candidate - 1] === "`";
        const afterIsTick = prose[candidate + ticks] === "`";
        if (!beforeIsTick && !afterIsTick) {
          closingIndex = candidate;
          break;
        }
        searchFrom = candidate + 1;
      }
      if (closingIndex !== -1) {
        push(false, prose.slice(cursor, index));
        push(true, prose.slice(index, closingIndex + ticks));
        index = closingIndex + ticks;
        cursor = index;
      } else {
        index += ticks;
      }
    }
    push(false, prose.slice(cursor));
  };

  const lines = text.split(/(?<=\n)/);
  let activeFence: { readonly char: "`" | "~"; readonly length: number } | null = null;
  let proseBuffer = "";

  for (const line of lines) {
    const trimmedLine = line.replace(/\r?\n$/, "");
    if (activeFence === null) {
      const openMatch =
        /^[ \t]{0,3}(?:(?:>[ \t]*)|(?:(?:[-*+]|\d+[.)])[ \t]+))*(`{3,}|~{3,})(.*)$/.exec(
          trimmedLine,
        );
      const fenceToken = openMatch?.[1];
      const infoString = openMatch?.[2] ?? "";
      if (fenceToken && (fenceToken[0] !== "`" || !infoString.includes("`"))) {
        if (proseBuffer.length > 0) {
          splitInlineCode(proseBuffer);
          proseBuffer = "";
        }
        activeFence = { char: fenceToken[0] as "`" | "~", length: fenceToken.length };
        push(true, line);
        continue;
      }
      proseBuffer += line;
      continue;
    }

    push(true, line);
    const closeMatch = /^[ \t]*(?:>[ \t]*)*(`{3,}|~{3,})[ \t]*$/.exec(trimmedLine);
    const closeToken = closeMatch?.[1];
    if (
      closeToken &&
      closeToken[0] === activeFence.char &&
      closeToken.length >= activeFence.length
    ) {
      activeFence = null;
    }
  }

  if (proseBuffer.length > 0) {
    splitInlineCode(proseBuffer);
  }
  return segments;
}

export function rewriteThreadIdsAsMarkdownLinks(
  text: string,
  threads: ReadonlyArray<{ readonly id: string; readonly title: string }>,
): string {
  if (text.length === 0) return text;
  // Coordinator messages sometimes cite threads as `synara://thread/<title>` with raw spaces, which markdown cannot parse.
  const threadById = new Map<string, { readonly id: string; readonly title: string }>();
  const threadByTitle = new Map<string, { readonly id: string; readonly title: string }>();
  for (const thread of threads) {
    threadById.set(thread.id.toLowerCase(), thread);
    const title = thread.title.trim();
    if (title.length > 0 && !threadByTitle.has(title.toLowerCase())) {
      threadByTitle.set(title.toLowerCase(), thread);
    }
  }

  const escapedIds = [...threadById.values()]
    .map((thread) => thread.id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .toSorted((left, right) => right.length - left.length);
  const idAlternation = escapedIds.join("|");
  const combinedThreadPattern =
    escapedIds.length > 0
      ? new RegExp(
          `\\[(?:\\\\.|[^\\]])+\\]\\(thread://(${idAlternation})\\)|thread://(${idAlternation})(?!\\))|(?<!\\[|thread://)\\b(${idAlternation})\\b`,
          "g",
        )
      : null;

  return splitMarkdownCodeSegments(text)
    .map((segment) => {
      if (segment.isCode) return segment.value;
      let next = segment.value.replace(
        /\[((?:\\.|[^\]])+)\]\(synara:\/\/threads?\/([^)\s]+(?:\s[^)\s]+)*)\)/g,
        (_match, label: string, target: string) => {
          let decoded = target;
          try {
            decoded = decodeURIComponent(target).trim();
          } catch {}
          const key = decoded.toLowerCase();
          const thread = threadById.get(key) ?? threadByTitle.get(key);
          return thread
            ? `[${label}](thread://${thread.id})`
            : `[${label}](synara://thread/${encodeURIComponent(decoded)})`;
        },
      );
      if (combinedThreadPattern) {
        next = next.replace(
          combinedThreadPattern,
          (match, linkedId?: string, urlId?: string, bareId?: string) => {
            const matchedId = linkedId ?? urlId ?? bareId;
            if (!matchedId) return match;
            const thread = threadById.get(matchedId.toLowerCase());
            return thread ? formatThreadMarkdownLink(thread) : match;
          },
        );
      }
      return next;
    })
    .join("");
}
