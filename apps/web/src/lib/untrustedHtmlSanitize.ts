import type { defaultSchema } from "rehype-sanitize";

type RehypeSanitizeSchema = typeof defaultSchema;

interface HastNode {
  type?: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
}

type ValueRestorer = ((value: string) => string) | undefined;

const ASCII_WHITESPACE_PATTERN = /[\t\n\f\r ]/;
const SRCSET_DESCRIPTOR_PATTERN = /^(?:\d+(?:\.\d+)?x|\d+w)$/i;
const CITE_TAG_NAMES = new Set(["blockquote", "del", "ins", "q"]);

const STRIPPED_UNTRUSTED_TAGS = [
  "script",
  "style",
  "iframe",
  "object",
  "embed",
  "form",
  "noscript",
  "template",
  "svg",
  "math",
  "textarea",
  "select",
  "option",
  "button",
] as const;

function hasControlChar(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

function parseUrlWithProtocols(raw: string, allowed: readonly string[]): boolean {
  const trimmed = raw.trim();
  if (trimmed.length === 0 || hasControlChar(trimmed)) return false;
  try {
    return allowed.includes(new URL(trimmed).protocol);
  } catch {
    return false;
  }
}

export function isSafeHttpUrl(raw: string): boolean {
  return parseUrlWithProtocols(raw, ["http:", "https:"]);
}

export function isSafeHttpsUrl(raw: string): boolean {
  return parseUrlWithProtocols(raw, ["https:"]);
}

function skipSrcSetSeparators(raw: string, start: number): number {
  let pos = start;
  while (pos < raw.length && (ASCII_WHITESPACE_PATTERN.test(raw[pos]!) || raw[pos] === ",")) {
    pos += 1;
  }
  return pos;
}

function readSrcSetDescriptor(raw: string, start: number): { descriptor: string; nextPos: number } {
  let pos = start;
  while (pos < raw.length && ASCII_WHITESPACE_PATTERN.test(raw[pos]!)) {
    pos += 1;
  }
  const descStart = pos;
  let parenDepth = 0;
  while (pos < raw.length) {
    const ch = raw[pos]!;
    if (ch === "(") parenDepth += 1;
    else if (ch === ")" && parenDepth > 0) parenDepth -= 1;
    else if (ch === "," && parenDepth === 0) {
      return { descriptor: raw.slice(descStart, pos).trim(), nextPos: pos + 1 };
    }
    pos += 1;
  }
  return { descriptor: raw.slice(descStart, pos).replace(/,+$/, "").trim(), nextPos: pos };
}

function readNextSrcSetCandidate(
  raw: string,
  start: number,
): { url: string; descriptor: string; nextPos: number } | null {
  let pos = skipSrcSetSeparators(raw, start);
  if (pos >= raw.length) return null;

  const urlStart = pos;
  while (pos < raw.length && !ASCII_WHITESPACE_PATTERN.test(raw[pos]!)) {
    pos += 1;
  }
  const token = raw.slice(urlStart, pos);
  if (token.endsWith(",")) {
    return { url: token.replace(/,+$/, ""), descriptor: "", nextPos: pos };
  }
  const { descriptor, nextPos } = readSrcSetDescriptor(raw, pos);
  return { url: token, descriptor, nextPos };
}

export function sanitizeHttpsSrcSet(raw: string): string | null {
  const candidates: string[] = [];
  let pos = 0;

  while (pos < raw.length) {
    const entry = readNextSrcSetCandidate(raw, pos);
    if (!entry) break;
    pos = entry.nextPos;

    const validDescriptor =
      entry.descriptor.length === 0 || SRCSET_DESCRIPTOR_PATTERN.test(entry.descriptor);
    if (isSafeHttpsUrl(entry.url) && validDescriptor) {
      candidates.push(entry.descriptor.length > 0 ? `${entry.url} ${entry.descriptor}` : entry.url);
    }
  }

  return candidates.length > 0 ? candidates.join(", ") : null;
}

export function buildUntrustedHtmlSanitizeSchema(
  baseSchema: RehypeSanitizeSchema,
  options: {
    findTextTagName: string;
    imageRowClassName: string;
  },
): RehypeSanitizeSchema {
  return {
    ...baseSchema,
    ancestors: {
      ...baseSchema.ancestors,
      input: ["li"],
    },
    strip: [...new Set([...(baseSchema.strip ?? []), ...STRIPPED_UNTRUSTED_TAGS])],
    tagNames: [...(baseSchema.tagNames ?? []), options.findTextTagName],
    attributes: {
      ...baseSchema.attributes,
      [options.findTextTagName]: ["dataChatFindTextStart"],
      blockquote: [
        ...(baseSchema.attributes?.blockquote ?? []),
        ["dataGithubAlert", "note", "tip", "important", "warning", "caution"],
      ],
      img: [...(baseSchema.attributes?.img ?? []), "srcSet"],
      span: [...(baseSchema.attributes?.span ?? []), ["className", options.imageRowClassName]],
    },
    protocols: {
      cite: ["http", "https"],
      href: ["http", "https"],
      longDesc: ["https"],
      src: ["https"],
    },
  };
}

function readStringProperty(
  properties: Record<string, unknown>,
  key: string,
  restoreValue: ValueRestorer,
): string | null {
  const value = properties[key];
  if (typeof value !== "string") return null;
  return restoreValue ? restoreValue(value) : value;
}

function enforceAnchorUrls(properties: Record<string, unknown>, restoreValue: ValueRestorer): void {
  const href = readStringProperty(properties, "href", restoreValue);
  if (href === null) return;
  if (isSafeHttpUrl(href)) {
    properties.href = href.trim();
  } else {
    delete properties.href;
  }
}

function enforceImgUrls(properties: Record<string, unknown>, restoreValue: ValueRestorer): boolean {
  const src = readStringProperty(properties, "src", restoreValue);
  if (src === null || !isSafeHttpsUrl(src)) return false;
  properties.src = src.trim();

  const srcSet = readStringProperty(properties, "srcSet", restoreValue);
  if (srcSet !== null) {
    const sanitized = sanitizeHttpsSrcSet(srcSet);
    if (sanitized === null) delete properties.srcSet;
    else properties.srcSet = sanitized;
  }

  const longDesc = readStringProperty(properties, "longDesc", restoreValue);
  if (longDesc !== null && !isSafeHttpsUrl(longDesc)) {
    delete properties.longDesc;
  }
  return true;
}

function enforceSourceUrls(
  properties: Record<string, unknown>,
  restoreValue: ValueRestorer,
): boolean {
  const srcSet = readStringProperty(properties, "srcSet", restoreValue);
  const sanitized = srcSet !== null ? sanitizeHttpsSrcSet(srcSet) : null;
  if (sanitized === null) return false;
  properties.srcSet = sanitized;
  delete properties.src;
  return true;
}

function enforceElementUrls(node: HastNode, restoreValue: ValueRestorer): boolean {
  const properties = node.properties ?? {};
  const tag = node.tagName;
  if (tag === "a") {
    enforceAnchorUrls(properties, restoreValue);
    return true;
  }
  if (tag === "img") return enforceImgUrls(properties, restoreValue);
  if (tag === "source") return enforceSourceUrls(properties, restoreValue);
  if (tag && CITE_TAG_NAMES.has(tag)) {
    const cite = readStringProperty(properties, "cite", restoreValue);
    if (cite !== null && !isSafeHttpUrl(cite)) delete properties.cite;
  }
  return true;
}

function hasImgChild(children: readonly HastNode[]): boolean {
  return children.some((child) => child.type === "element" && child.tagName === "img");
}

function enforceNodeUrls(node: HastNode, restoreValue: ValueRestorer): boolean {
  if (node.type === "element" && !enforceElementUrls(node, restoreValue)) {
    return false;
  }
  if (!Array.isArray(node.children)) return true;

  node.children = node.children.filter((child) => enforceNodeUrls(child, restoreValue));
  return !(node.type === "element" && node.tagName === "picture" && !hasImgChild(node.children));
}

export function rehypeEnforceUntrustedUrls(restoreValue?: (value: string) => string) {
  return (tree: HastNode) => {
    enforceNodeUrls(tree, restoreValue);
  };
}
