import type { InlineVisualSpec } from "@synara/contracts";
import { decodeInlineVisualSpec } from "./inlineVisualBlocks.logic";

export interface ParsedStreamingInlineVisual {
  readonly title: string;
  readonly spec: InlineVisualSpec;
  readonly partial: boolean;
}

function normalizeLeafBlock(raw: unknown): unknown {
  if (!raw || typeof raw !== "object") return raw;
  const block = raw as Record<string, unknown>;
  if (block.type === "stats" && Array.isArray(block.items)) {
    return {
      ...block,
      items: block.items.map((item) => {
        if (!item || typeof item !== "object") return item;
        const entry = item as Record<string, unknown>;
        return {
          ...entry,
          ...(typeof entry.value === "number" ? { value: String(entry.value) } : {}),
        };
      }),
    };
  }
  if (block.type === "table" && Array.isArray(block.columns)) {
    return {
      ...block,
      columns: block.columns.map((col) => (typeof col === "string" ? { label: col } : col)),
    };
  }
  if (block.type === "diagram") {
    const clamp = (value: unknown, max: number) =>
      typeof value === "string" && value.length > max ? `${value.slice(0, max - 1)}…` : value;
    return {
      ...block,
      ...(Array.isArray(block.nodes)
        ? {
            nodes: block.nodes.slice(0, 20).map((node) => {
              if (!node || typeof node !== "object") return node;
              const entry = node as Record<string, unknown>;
              return {
                ...entry,
                ...(entry.label !== undefined ? { label: clamp(entry.label, 80) } : {}),
                ...(entry.detail !== undefined ? { detail: clamp(entry.detail, 160) } : {}),
              };
            }),
          }
        : {}),
      ...(Array.isArray(block.edges)
        ? {
            edges: block.edges.slice(0, 40).map((edge) => {
              if (!edge || typeof edge !== "object") return edge;
              const entry = edge as Record<string, unknown>;
              return {
                ...entry,
                ...(entry.label !== undefined ? { label: clamp(entry.label, 80) } : {}),
              };
            }),
          }
        : {}),
    };
  }
  if (block.type === "tabs" && Array.isArray(block.tabs)) {
    return {
      ...block,
      tabs: block.tabs.map((tab) => {
        if (!tab || typeof tab !== "object") return tab;
        const entry = tab as Record<string, unknown>;
        return {
          ...entry,
          ...(Array.isArray(entry.blocks) ? { blocks: entry.blocks.map(normalizeLeafBlock) } : {}),
        };
      }),
    };
  }
  return block;
}

function normalizeStreamingVisualObject(raw: unknown): {
  title: string;
  spec: InlineVisualSpec;
} | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.blocks) || obj.blocks.length === 0) return null;
  const title =
    typeof obj.title === "string" && obj.title.trim().length > 0 ? obj.title.trim() : "Visual";
  const normalized = {
    ...(typeof obj.subtitle === "string" && obj.subtitle.trim().length > 0
      ? { subtitle: obj.subtitle.trim() }
      : {}),
    ...(typeof obj.footnote === "string" && obj.footnote.trim().length > 0
      ? { footnote: obj.footnote.trim() }
      : {}),
    blocks: obj.blocks.map(normalizeLeafBlock),
  };
  const spec = decodeInlineVisualSpec(JSON.stringify(normalized));
  if (!spec) return null;
  return { title, spec };
}

function unescapeJsonString(raw: string): string {
  try {
    return JSON.parse(`"${raw}"`) as string;
  } catch {
    return raw;
  }
}

function extractCompletedBlocksFromPartialJson(trimmed: string): unknown[] {
  const blocksMatch = /"blocks"\s*:\s*\[/.exec(trimmed);
  if (!blocksMatch) return [];
  const startIdx = blocksMatch.index + blocksMatch[0].length;
  const completed: unknown[] = [];
  let depth = 0;
  let inString = false;
  let escape = false;
  let objStart = -1;

  for (let i = startIdx; i < trimmed.length; i += 1) {
    const ch = trimmed[i]!;
    if (escape) {
      escape = false;
      continue;
    }
    if (ch === "\\" && inString) {
      escape = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;
    if (ch === "{") {
      if (depth === 0) objStart = i;
      depth += 1;
    } else if (ch === "}") {
      depth -= 1;
      if (depth === 0 && objStart !== -1) {
        try {
          completed.push(JSON.parse(trimmed.slice(objStart, i + 1)));
        } catch {
          // skip malformed partial block
        }
        objStart = -1;
      }
    } else if (ch === "]" && depth === 0) {
      break;
    }
  }
  return completed;
}

const SETTLED_VISUAL_CACHE_LIMIT = 200;
const settledVisualCache = new Map<string, ParsedStreamingInlineVisual | null>();

export function parseStreamingInlineVisual(
  code: string,
  isStreaming: boolean,
): ParsedStreamingInlineVisual | null {
  if (!isStreaming) {
    const cached = settledVisualCache.get(code);
    if (cached !== undefined) {
      return cached;
    }
  }
  const trimmed = code.trim();
  if (!trimmed.startsWith("{")) {
    if (!isStreaming) {
      if (settledVisualCache.size >= SETTLED_VISUAL_CACHE_LIMIT) {
        const oldest = settledVisualCache.keys().next().value;
        if (oldest !== undefined) settledVisualCache.delete(oldest);
      }
      settledVisualCache.set(code, null);
    }
    return null;
  }

  try {
    const parsed = JSON.parse(trimmed);
    const result = normalizeStreamingVisualObject(parsed);
    if (result) {
      const resolved: ParsedStreamingInlineVisual = { ...result, partial: false };
      if (!isStreaming) {
        if (settledVisualCache.size >= SETTLED_VISUAL_CACHE_LIMIT) {
          const oldest = settledVisualCache.keys().next().value;
          if (oldest !== undefined) settledVisualCache.delete(oldest);
        }
        settledVisualCache.set(code, resolved);
      }
      return resolved;
    }
  } catch {
    if (!isStreaming) {
      if (settledVisualCache.size >= SETTLED_VISUAL_CACHE_LIMIT) {
        const oldest = settledVisualCache.keys().next().value;
        if (oldest !== undefined) settledVisualCache.delete(oldest);
      }
      settledVisualCache.set(code, null);
      return null;
    }
  }

  if (!isStreaming) {
    if (settledVisualCache.size >= SETTLED_VISUAL_CACHE_LIMIT) {
      const oldest = settledVisualCache.keys().next().value;
      if (oldest !== undefined) settledVisualCache.delete(oldest);
    }
    settledVisualCache.set(code, null);
    return null;
  }

  const titleMatch = /"title"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(trimmed);
  const subtitleMatch = /"subtitle"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(trimmed);
  const completedBlocks = extractCompletedBlocksFromPartialJson(trimmed);
  if (completedBlocks.length === 0) return null;

  const result = normalizeStreamingVisualObject({
    ...(titleMatch?.[1] ? { title: unescapeJsonString(titleMatch[1]) } : {}),
    ...(subtitleMatch?.[1] ? { subtitle: unescapeJsonString(subtitleMatch[1]) } : {}),
    blocks: completedBlocks,
  });
  return result ? { ...result, partial: true } : null;
}
