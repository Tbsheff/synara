import {
  ChatBubbleIcon,
  CheckIcon,
  CopyIcon,
  GitPullRequestIcon,
  InfoIcon,
  LightbulbIcon,
  OctagonAlertIcon,
  TextWrapIcon,
  TriangleAlertIcon,
  type LucideIcon,
} from "~/lib/icons";
import {
  INLINE_VISUAL_EMBED_FENCE,
  STREAMING_INLINE_VISUAL_EMBED_FENCE,
  ThreadId,
  type ProviderMentionReference,
} from "@synara/contracts";
import { isSupportedLocalVideoPath } from "@synara/shared/localPreviewFiles";
import { isLocalAbsolutePath, isUncPath } from "@synara/shared/path";
import type { ChatAttachment } from "~/types";
import { matchWikiLinkAt, remarkWikiLinks } from "../lib/remarkWikiLinks";
import { remarkGithubAlerts, type GithubAlertKind } from "../lib/remarkGithubAlerts";
import { remarkHtmlBreaks } from "../lib/remarkHtmlBreaks";
import { MARKDOWN_IMAGE_ROW_CLASS_NAME, remarkImageRows } from "../lib/remarkImageRows";
import React, {
  Children,
  createContext,
  useContext,
  type ComponentProps,
  type CSSProperties,
  isValidElement,
  lazy,
  memo,
  Suspense,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type SyntheticEvent,
} from "react";
import type { Components } from "react-markdown";
import ReactMarkdown from "react-markdown";
import { defaultUrlTransform } from "react-markdown";
import remarkBreaks from "remark-breaks";
import remarkGfm from "remark-gfm";
import { copyTextToClipboard, useCopyToClipboard } from "../hooks/useCopyToClipboard";
import { resolveDiffThemeName, type DiffThemeName } from "../lib/diffTheme";
import { fnv1a32 } from "../lib/diffTheme";
import { registerIdleCacheReclaimer } from "../lib/rendererIdleCacheRegistry";
import { recallImageSize, rememberImageSize } from "../lib/imageSizeMemory";
import { LRUCache } from "../lib/lruCache";
import { dedentCode, parseCodeFenceInfo, type CodeFenceInfo } from "../lib/codeFence";
import {
  MAX_MERMAID_DIAGRAM_LENGTH,
  MAX_SYNTAX_HIGHLIGHT_INPUT_CHARS,
} from "../lib/syntaxHighlightingLimits";
import { getFileIconName, pathLooksLikeKnownFile } from "../file-icons";
import { CentralIcon } from "~/lib/central-icons";
import {
  isLocalImageMarkdownSrc,
  isLocalVideoMarkdownSrc,
  normalizeMarkdownImagePath,
} from "../lib/localImageUrls";
import { repairMarkdownTableDelimiters } from "../lib/markdownTableRepair";
import { resolveMarkdownTextDirection, scriptDirection } from "../lib/markdownDirection";
import { extractTableMarkdown, rehypeTableLayout } from "../lib/markdownTableLayout";
import {
  buildUntrustedHtmlSanitizeSchema,
  rehypeEnforceUntrustedUrls,
} from "../lib/untrustedHtmlSanitize";
import { showFileReferenceContextMenu } from "../lib/fileReferenceContextMenu";
import {
  ChatLinkActionsContext,
  parseGitHubItemUrl,
  resolveGitHubItemClickOpener,
  showLinkContextMenu,
  type ChatLinkActions,
} from "../lib/linkContextMenu";
import { pullRequestDetailQueryOptions } from "../lib/pullRequestQueryOptions";
import {
  selectPullRequestPillCheckStatus,
  type PullRequestPillCheckStatus,
} from "../lib/pullRequestPillStatus";
import { useTheme } from "../hooks/useTheme";
import { useSmoothStreamedText } from "../hooks/useSmoothStreamedText";
import { useStableCallback } from "../hooks/useStableCallback";
import { useStableValue } from "../hooks/useStableValue";
import { useThrottledStreamingValue } from "../hooks/useThrottledStreamingValue";
import { openWorkspaceFileReference, useWorkspaceFileOpener } from "../lib/workspaceFileOpener";
import { useQuery } from "@tanstack/react-query";
import { projectResolveWorkspaceFileReferenceQueryOptions } from "../lib/projectReactQuery";
import {
  extractAbsoluteFilesystemPaths,
  resolveChatFileChipTarget,
  resolveMarkdownFileLinkTarget,
  rewriteMarkdownFileUriHref,
} from "../markdown-links";
import type { ExpandedImagePreview } from "./chat/ExpandedImagePreview";
import { GeneratedMarkdownImage } from "./chat/GeneratedMarkdownImage";
import { GeneratedMarkdownVideo } from "./chat/GeneratedMarkdownVideo";
import { TerminalContextInlineChip } from "./chat/TerminalContextInlineChip";
import type { ParsedTerminalContextEntry } from "../lib/terminalContext";
import { formatInlineTerminalContextLabel } from "./chat/userMessageTerminalContexts";
import {
  COMPOSER_INLINE_CHIP_ICON_LABEL_GAP_CLASS_NAME,
  COMPOSER_INLINE_CHIP_TOKEN_ICON_CLASS_NAME,
} from "./composerInlineChip";
import { HubPullRequestLink, HubThreadLink } from "./hub/HubConversationLinks";
import { useHubTranscriptVariant } from "./hub/HubConversationSurface";
import { LinkChipIcon } from "./LinkChipIcon";
import { InlineAgentChip } from "./chat/InlineAgentChip";
import { readInlineVisualEmbedId } from "@synara/shared/inlineVisual";
import {
  InlineVisualEmbedContext,
  InsideInlineVisualContext,
} from "./chat/inlineVisualEmbedContext";
import { StreamingInlineVisual } from "./chat/StreamingInlineVisual";
import {
  buildStreamingInlineVisualKey,
  parseStreamingInlineVisual,
} from "./chat/streamingInlineVisual.logic";
import { InlineLinkChip } from "./InlineLinkChip";
import { InlineMentionChip } from "./chat/InlineMentionChip";
import { InlineSkillChip } from "./chat/InlineSkillChip";
import { InlineSlashCommandChip } from "./chat/InlineSlashCommandChip";
import {
  COMPOSER_CHIP_SEGMENT_ATTRIBUTE,
  COMPOSER_CHIP_TAG_NAME,
  TERMINAL_CONTEXT_CHIP_INDEX_ATTRIBUTE,
  TERMINAL_CONTEXT_CHIP_TAG_NAME,
  createComposerChipsRemarkPlugin,
  parseComposerChipSegment,
} from "../lib/remarkComposerChips";
import { IconButton } from "./ui/icon-button";
import { Skeleton } from "./ui/skeleton";
import {
  applyActiveChatFindMatch,
  normalizeFindQuery,
  type ThreadFindRange,
} from "./chat/threadFind.logic";
import {
  useStreamingMarkdownChildren,
  type StreamingMarkdownBlock,
} from "./chat/streamingMarkdownBlocks";
import {
  ChatFindRenderProvider,
  FindAwareCodeFallback,
  FindAwareMarkdownText,
  FindAwareShikiHtml,
  useChatFindActive,
} from "./ChatMarkdownFind";
import { useTranslation } from "~/i18n";

const EXTERNAL_HTTP_HREF_PATTERN = /^https?:\/\//i;
const GITHUB_PULL_REQUEST_HREF_PATTERN =
  /^https?:\/\/github\.com\/[^/]+\/[^/]+\/pull\/\d+(?:[/?#].*)?$/i;
const MARKDOWN_LINK_POSITION_SUFFIX_PATTERN = /:\d+(?::\d+)?$/;
const MARKDOWN_EXTERNAL_LINK_CLASS_NAME =
  "inline font-medium text-[var(--info-foreground)] underline-offset-2 hover:underline";
const MARKDOWN_EXTERNAL_LINK_ICON_CLASS_NAME = `${COMPOSER_INLINE_CHIP_TOKEN_ICON_CLASS_NAME} ${COMPOSER_INLINE_CHIP_ICON_LABEL_GAP_CLASS_NAME}`;
// Mermaid is heavy and only fences that need it should download it.
const LazyMermaidDiagram = lazy(() => import("./MermaidDiagram"));

// A diagram keeps its card while it renders, so the source fence does not flash first.
function MermaidDiagramSkeleton() {
  const { t } = useTranslation();
  return (
    <div className="flex justify-center p-3">
      <Skeleton className="h-28 w-full max-w-[28rem]" />
      <span className="sr-only">{t("chat:mermaidRendering")}</span>
    </div>
  );
}

function isExternalHttpHref(href: string | undefined): href is string {
  return typeof href === "string" && EXTERNAL_HTTP_HREF_PATTERN.test(href);
}

class CodeHighlightErrorBoundary extends React.Component<
  { fallback: ReactNode; children: ReactNode },
  { hasError: boolean }
> {
  constructor(props: { fallback: ReactNode; children: ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  override render() {
    if (this.state.hasError) {
      return this.props.fallback;
    }
    return this.props.children;
  }
}

interface ChatMarkdownProps {
  text: string;
  cwd: string | undefined;
  threadId?: string | null | undefined;
  messageId?: string | null | undefined;
  previewVideoLinks?: boolean;
  imageAttachments?: ReadonlyArray<ChatAttachment> | undefined;
  wikiLinkRoot?: string | undefined;
  directionMode?: "off" | "auto-blocks";
  isStreaming?: boolean;
  defaultWrapCode?: boolean | undefined;
  className?: string | undefined;
  style?: CSSProperties | undefined;
  onImageExpand?:
    | ((preview: ExpandedImagePreview, sourceImage?: HTMLImageElement) => void)
    | undefined;
  findQuery?: string | undefined;
  findActiveRange?: ThreadFindRange | null | undefined;
  variant?: "assistant" | "user";
  mentionReferences?: ReadonlyArray<ProviderMentionReference> | undefined;
  parseHtml?: boolean | "untrusted" | undefined;
  shareParse?: boolean | undefined;
  onOpenThread?: ((threadId: ThreadId) => void) | undefined;
  renderThreadLink?: ((threadId: ThreadId, label: ReactNode) => ReactNode) | undefined;
  terminalContexts?: ReadonlyArray<ParsedTerminalContextEntry> | undefined;
  /** Line numbers stay valid because the internal dollar protection is length- and newline-preserving. */
  onTaskToggle?: ((input: { sourceLine: number; checked: boolean }) => void) | undefined;
  knownAbsoluteFilePaths?: ReadonlyArray<string> | undefined;
}

// The checkbox input is synthesized by mdast-util-to-hast without position info, so it cannot read its own source line.
const TaskItemSourceLineContext = React.createContext<number | null>(null);

function MarkdownTaskCheckbox(props: {
  checked: boolean;
  onTaskToggle: ChatMarkdownProps["onTaskToggle"];
}) {
  const { checked, onTaskToggle } = props;
  const sourceLine = React.useContext(TaskItemSourceLineContext);
  const interactive = onTaskToggle !== undefined && sourceLine !== null;
  return (
    <input
      type="checkbox"
      className="chat-markdown-task-checkbox"
      checked={checked}
      disabled={!interactive}
      {...(interactive ? { onChange: () => onTaskToggle({ sourceLine, checked: !checked }) } : {})}
    />
  );
}

const CODE_FENCE_LANGUAGE_REGEX = /(?:^|\s)language-([^\s]+)/;
type MarkdownRemarkPlugins = NonNullable<
  React.ComponentProps<typeof ReactMarkdown>["remarkPlugins"]
>;
type MarkdownRehypePlugins = NonNullable<
  React.ComponentProps<typeof ReactMarkdown>["rehypePlugins"]
>;
interface ParsedMarkdownProps {
  text: string;
  splitBlocks: boolean;
  remarkPlugins: MarkdownRemarkPlugins;
  rehypePlugins: MarkdownRehypePlugins;
  components: Components;
  parseCacheScope: string | null;
}

// The LRU admits an entry larger than its whole budget by evicting everything else, so oversized messages are skipped.
// Measured ~13.5 bytes per source character; 14 is used.
const PARSED_MARKDOWN_CACHE_MAX_ENTRIES = 400;
const PARSED_MARKDOWN_CACHE_MAX_BYTES = 20 * 1024 * 1024;
const PARSED_MARKDOWN_BYTES_PER_SOURCE_CHAR = 14;
const PARSED_MARKDOWN_CACHE_MAX_SOURCE_CHARS = 64 * 1024;
const parsedMarkdownCache = new LRUCache<readonly ReactNode[]>(
  PARSED_MARKDOWN_CACHE_MAX_ENTRIES,
  PARSED_MARKDOWN_CACHE_MAX_BYTES,
);

registerIdleCacheReclaimer(() => {
  parsedMarkdownCache.clear();
});

function secondaryTextHash32(text: string): number {
  let hash = 0x9e3779b9;
  for (let i = text.length - 1; i >= 0; i -= 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x85ebca6b);
  }
  return hash >>> 0;
}

function createParsedMarkdownCacheKey(scope: string, text: string): string {
  // Compact 64-bit dual-hash key avoids pinning up to 64 KB raw markdown strings as uncounted Map keys.
  return `${scope}\u0000${text.length}\u0000${fnv1a32(text).toString(36)}:${secondaryTextHash32(text).toString(36)}`;
}

export function getSharedParseCacheSizeForTests(): number {
  return parsedMarkdownCache.size;
}

// react-markdown's `Markdown` is synchronous and hook-free, so calling it as a function yields the element tree it renders.
const renderMarkdownToElements = ReactMarkdown;

function markdownRootChildren(root: ReactNode): readonly ReactNode[] {
  if (
    isValidElement<{ children?: ReactNode }>(root) &&
    root.type === React.Fragment &&
    root.key === null
  ) {
    const children = root.props.children;
    if (Array.isArray(children)) return children;
    return children === undefined || children === null ? [] : [children];
  }
  return root === undefined || root === null ? [] : [root];
}

interface MarkdownParseOptions {
  readonly splitBlocks: boolean;
  readonly remarkPlugins: MarkdownRemarkPlugins;
  readonly rehypePlugins: MarkdownRehypePlugins;
  readonly components: Components;
  readonly parseCacheScope: string | null;
}

function parseMarkdownBlock(
  block: StreamingMarkdownBlock,
  options: MarkdownParseOptions,
): readonly ReactNode[] {
  if (
    options.parseCacheScope === null ||
    block.offset !== 0 ||
    block.text.length > PARSED_MARKDOWN_CACHE_MAX_SOURCE_CHARS
  ) {
    return parseMarkdownBlockUncached(block, options);
  }
  const cacheKey = createParsedMarkdownCacheKey(options.parseCacheScope, block.text);
  const cached = parsedMarkdownCache.get(cacheKey);
  if (cached !== null) return cached;
  const children = parseMarkdownBlockUncached(block, options);
  parsedMarkdownCache.set(
    cacheKey,
    children,
    block.text.length * PARSED_MARKDOWN_BYTES_PER_SOURCE_CHAR,
  );
  return children;
}

function parseMarkdownBlockUncached(
  block: StreamingMarkdownBlock,
  options: MarkdownParseOptions,
): readonly ReactNode[] {
  let source = block.text;
  let plugins = options.remarkPlugins;
  if (
    options.splitBlocks &&
    source.startsWith("```") &&
    !source.includes("\r") &&
    !source.includes("\0")
  ) {
    const newline = source.indexOf("\n");
    if (newline >= 0 && !source.includes("`", 3) && newline + 1 < source.length) {
      const body = source.slice(newline + 1, source.endsWith("\n") ? -1 : undefined);
      source = source.slice(0, newline + 1);
      plugins = [
        () => (tree: MarkdownParentNode) => {
          const code = tree.children?.[0];
          if (code?.type === "code" && "value" in code) code.value = body;
        },
        ...plugins,
      ];
    }
  }
  return markdownRootChildren(
    renderMarkdownToElements({
      children: source,
      remarkPlugins: block.offset === 0 ? plugins : withSourcePositionOffset(plugins, block),
      rehypePlugins: options.rehypePlugins,
      components: options.components,
      urlTransform: markdownUrlTransform,
    }),
  );
}

const ParsedMarkdown = memo(function ParsedMarkdown({
  text,
  splitBlocks,
  remarkPlugins,
  rehypePlugins,
  components,
  parseCacheScope,
}: ParsedMarkdownProps) {
  const children = useStreamingMarkdownChildren(
    text,
    splitBlocks,
    {
      remarkPlugins,
      rehypePlugins,
      components,
      splitBlocks,
      parseCacheScope: splitBlocks ? null : parseCacheScope,
    },
    parseMarkdownBlock,
  );
  return <>{children}</>;
});

const CHAT_FIND_TEXT_TAG_NAME = "chat-find-text";
const CHAT_FIND_TEXT_START_ATTRIBUTE = "data-chat-find-text-start";

// Lazy-load KaTeX (~280 KB JS + 28 KB CSS) and authored-HTML plugins in production; tests load them upfront to stay deterministic.
type MathPluginsBundle = {
  readonly remarkMath: MarkdownRemarkPlugins[number];
  readonly rehypeKatex: MarkdownRehypePlugins[number];
};
type AuthoredHtmlPluginsBundle = {
  readonly authored: MarkdownRehypePlugins;
  readonly untrusted: MarkdownRehypePlugins;
};

let cachedMathPlugins: MathPluginsBundle | null = null;
let mathPluginsPromise: Promise<MathPluginsBundle> | null = null;
let cachedAuthoredHtmlPlugins: AuthoredHtmlPluginsBundle | null = null;
let authoredHtmlPluginsPromise: Promise<AuthoredHtmlPluginsBundle> | null = null;

type RehypeSanitizeSchema = (typeof import("rehype-sanitize"))["defaultSchema"];

function buildAuthoredHtmlPlugins(
  rehypeRawPlugin: unknown,
  rehypeSanitizePlugin: unknown,
  baseSchema: RehypeSanitizeSchema,
): AuthoredHtmlPluginsBundle {
  // KaTeX runs after the sanitizer so its generated MathML/styles do not widen the allowlist.
  const authoredHtmlSchema = {
    ...baseSchema,
    tagNames: [...(baseSchema.tagNames ?? []), CHAT_FIND_TEXT_TAG_NAME],
    attributes: {
      ...baseSchema.attributes,
      [CHAT_FIND_TEXT_TAG_NAME]: ["dataChatFindTextStart"],
      blockquote: [
        ...(baseSchema.attributes?.blockquote ?? []),
        ["dataGithubAlert", "note", "tip", "important", "warning", "caution"],
      ],
      span: [...(baseSchema.attributes?.span ?? []), ["className", MARKDOWN_IMAGE_ROW_CLASS_NAME]],
    },
    protocols: {
      ...baseSchema.protocols,
      href: [...(baseSchema.protocols?.href ?? []), "file", "thread", "synara"],
    },
  };
  const untrustedHtmlSchema = buildUntrustedHtmlSanitizeSchema(baseSchema, {
    findTextTagName: CHAT_FIND_TEXT_TAG_NAME,
    imageRowClassName: MARKDOWN_IMAGE_ROW_CLASS_NAME,
  });
  return {
    authored: [
      rehypeRawPlugin as MarkdownRehypePlugins[number],
      [rehypeSanitizePlugin, authoredHtmlSchema] as MarkdownRehypePlugins[number],
    ],
    untrusted: [
      rehypeRawPlugin as MarkdownRehypePlugins[number],
      [rehypeSanitizePlugin, untrustedHtmlSchema] as MarkdownRehypePlugins[number],
      [
        rehypeEnforceUntrustedUrls,
        restoreLiteralDollarPlaceholders,
      ] as MarkdownRehypePlugins[number],
    ],
  };
}

function loadMathPlugins(): Promise<MathPluginsBundle> {
  if (cachedMathPlugins) return Promise.resolve(cachedMathPlugins);
  if (!mathPluginsPromise) {
    mathPluginsPromise = Promise.all([
      import("remark-math"),
      import("rehype-katex"),
      import("katex/dist/katex.min.css"),
    ]).then(([remarkMathMod, rehypeKatexMod]) => {
      cachedMathPlugins = {
        remarkMath: [remarkMathMod.default, { singleDollarTextMath: true }],
        rehypeKatex: [
          rehypeKatexMod.default,
          { output: "htmlAndMathml", strict: false, throwOnError: false },
        ],
      };
      return cachedMathPlugins;
    });
  }
  return mathPluginsPromise;
}

function loadAuthoredHtmlPlugins(): Promise<AuthoredHtmlPluginsBundle> {
  if (cachedAuthoredHtmlPlugins) return Promise.resolve(cachedAuthoredHtmlPlugins);
  if (!authoredHtmlPluginsPromise) {
    authoredHtmlPluginsPromise = Promise.all([
      import("rehype-raw"),
      import("rehype-sanitize"),
    ]).then(([rehypeRawMod, rehypeSanitizeMod]) => {
      cachedAuthoredHtmlPlugins = buildAuthoredHtmlPlugins(
        rehypeRawMod.default,
        rehypeSanitizeMod.default,
        rehypeSanitizeMod.defaultSchema,
      );
      return cachedAuthoredHtmlPlugins;
    });
  }
  return authoredHtmlPluginsPromise;
}

if (import.meta.env.MODE === "test") {
  await Promise.all([loadMathPlugins(), loadAuthoredHtmlPlugins()]);
}

const BASE_MARKDOWN_REMARK_PLUGINS: MarkdownRemarkPlugins = [
  remarkGfm,
  remarkGithubAlerts,
  remarkHtmlBreaks,
  remarkImageRows,
];
const USER_MARKDOWN_REMARK_PLUGINS: MarkdownRemarkPlugins = [remarkGfm, remarkBreaks];
const DEFAULT_USER_COMPOSER_CHIPS_PLUGIN = createComposerChipsRemarkPlugin([], []);
const DEFAULT_USER_MARKDOWN_REMARK_PLUGINS: MarkdownRemarkPlugins = [
  ...USER_MARKDOWN_REMARK_PLUGINS,
  DEFAULT_USER_COMPOSER_CHIPS_PLUGIN,
  remarkFindableText,
];
const USER_MARKDOWN_REHYPE_PLUGINS: MarkdownRehypePlugins = [rehypeTableLayout];
const LITERAL_DOLLAR_PLACEHOLDER = "\uE000";
// `\$` is two source characters that render as one `$`; a two-character placeholder keeps find offsets aligned.
const ESCAPED_DOLLAR_PLACEHOLDER = "\uE001\uE002";

function restoreLiteralDollarPlaceholders(value: string): string {
  return value
    .replaceAll(ESCAPED_DOLLAR_PLACEHOLDER, "$")
    .replaceAll(LITERAL_DOLLAR_PLACEHOLDER, "$")
    .replaceAll(encodeURIComponent(ESCAPED_DOLLAR_PLACEHOLDER), "$")
    .replaceAll(encodeURIComponent(LITERAL_DOLLAR_PLACEHOLDER), "$");
}

function decodeSynaraThreadLinkTarget(target: string): string {
  try {
    return decodeURIComponent(target).trim();
  } catch {
    return target.trim();
  }
}

function resolveMarkdownThreadLinkTarget(href: string | undefined): string | null {
  if (!href) return null;
  if (href.startsWith("thread://")) {
    const target = href.slice("thread://".length).trim();
    return target.length > 0 ? target : null;
  }
  if (href.startsWith("synara://threads/")) {
    const target = decodeSynaraThreadLinkTarget(href.slice("synara://threads/".length));
    return target.length > 0 ? target : null;
  }
  if (href.startsWith("synara://thread/")) {
    const target = decodeSynaraThreadLinkTarget(href.slice("synara://thread/".length));
    return target.length > 0 ? target : null;
  }
  return null;
}

function markdownUrlTransform(href: string): string {
  const restoredHref = restoreLiteralDollarPlaceholders(href);
  if (resolveMarkdownThreadLinkTarget(restoredHref) !== null) {
    return restoredHref;
  }
  return rewriteMarkdownFileUriHref(restoredHref) ?? defaultUrlTransform(restoredHref);
}

function restoreLiteralDollarsInNode(node: unknown): void {
  if (!node || typeof node !== "object") {
    return;
  }

  if ("type" in node && node.type === "text" && "value" in node && typeof node.value === "string") {
    node.value = restoreLiteralDollarPlaceholders(node.value);
  }

  if ("children" in node && Array.isArray(node.children)) {
    for (const child of node.children) {
      restoreLiteralDollarsInNode(child);
    }
  }
}

function rehypeRestoreLiteralDollars() {
  return (tree: unknown) => {
    restoreLiteralDollarsInNode(tree);
  };
}

const UNTRUSTED_URL_ENFORCEMENT_REHYPE_PLUGINS: MarkdownRehypePlugins = [
  [rehypeEnforceUntrustedUrls, restoreLiteralDollarPlaceholders] as MarkdownRehypePlugins[number],
];

function isWhitespaceOnlyHastNode(node: unknown): boolean {
  if (!node || typeof node !== "object") return false;
  const candidate = node as BidiHastNode;
  if (candidate.type === "text") {
    return (candidate.value ?? "").trim().length === 0;
  }
  if (candidate.type === "element" && candidate.tagName === CHAT_FIND_TEXT_TAG_NAME) {
    return (candidate.children ?? []).every(isWhitespaceOnlyHastNode);
  }
  return false;
}

function isImageHastNode(node: unknown): boolean {
  if (!node || typeof node !== "object") return false;
  const candidate = node as BidiHastNode;
  if (candidate.type !== "element") return false;
  if (candidate.tagName === "img") return true;
  if (candidate.tagName === "picture") {
    return (candidate.children ?? []).some(
      (child) => child.type === "element" && child.tagName === "img",
    );
  }
  return false;
}

function isImageOnlyLinkNode(node: unknown): boolean {
  if (!node || typeof node !== "object") return false;
  const children = (node as BidiHastNode).children;
  if (!Array.isArray(children) || children.length === 0) return false;
  let hasImage = false;
  for (const child of children) {
    if (isWhitespaceOnlyHastNode(child)) continue;
    if (!isImageHastNode(child)) return false;
    hasImage = true;
  }
  return hasImage;
}

const BASE_MARKDOWN_REHYPE_PLUGINS: MarkdownRehypePlugins = [
  [rehypeTableLayout, restoreLiteralDollarPlaceholders],
  rehypeRestoreLiteralDollars,
];

type BidiHastNode = {
  type?: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  value?: string;
  children?: BidiHastNode[];
};

const BIDI_OWNER_TAGS = new Set(["p", "h1", "h2", "h3", "h4", "h5", "h6", "li", "th", "td"]);
const BIDI_CONTAINER_TAGS = new Set(["ul", "ol", "blockquote"]);
const BIDI_OPAQUE_TAGS = new Set(["pre", "code", "script", "style"]);

function isBidiOpaque(node: BidiHastNode): boolean {
  if (!node.tagName) return false;
  if (BIDI_OPAQUE_TAGS.has(node.tagName)) return true;
  const className = node.properties?.className;
  return className === "katex" || (Array.isArray(className) && className.includes("katex"));
}

function ownsItsDirection(node: BidiHastNode): boolean {
  return Boolean(
    node.tagName &&
    (BIDI_OWNER_TAGS.has(node.tagName) ||
      BIDI_CONTAINER_TAGS.has(node.tagName) ||
      node.tagName === "table"),
  );
}

function isAutomaticBidiLink(node: BidiHastNode): boolean {
  const href = node.properties?.href;
  if (node.tagName !== "a" || typeof href !== "string" || node.children?.length !== 1) {
    return false;
  }
  let labelNode = node.children[0];
  if (labelNode?.tagName === CHAT_FIND_TEXT_TAG_NAME && labelNode.children?.length === 1) {
    labelNode = labelNode.children[0];
  }
  const label = labelNode?.type === "text" ? labelNode.value : undefined;
  if (!label) return false;
  return (
    (href === label && /^[a-z][a-z0-9+.-]*:\/\//i.test(label)) ||
    (/^www\./i.test(label) && href === `http://${label}`) ||
    href === `mailto:${label}`
  );
}

function collectBlockText(node: BidiHastNode): string {
  const parts: string[] = [];

  const walk = (child: BidiHastNode) => {
    if (child.type === "text") {
      parts.push(child.value ?? "");
      return;
    }
    if (isBidiOpaque(child) || ownsItsDirection(child) || isAutomaticBidiLink(child)) return;
    for (const grandchild of child.children ?? []) walk(grandchild);
  };

  for (const child of node.children ?? []) walk(child);
  return parts.join(" ");
}

function majorityDirection(directions: ReadonlyArray<"rtl" | "ltr">): "rtl" | "ltr" | undefined {
  let rtl = 0;
  let ltr = 0;
  for (const direction of directions) {
    if (direction === "rtl") rtl += 1;
    else ltr += 1;
  }
  if (rtl + ltr === 0) return undefined;
  return rtl > ltr ? "rtl" : "ltr";
}

function setBidiDirection(node: BidiHastNode, direction: "rtl" | "ltr"): void {
  node.properties = { ...node.properties, dir: direction };
}

function resolveBidiDirections(node: BidiHastNode): "rtl" | "ltr" | undefined {
  if (node.type === "text" || isBidiOpaque(node)) return undefined;

  const childDirections: Array<"rtl" | "ltr"> = [];
  for (const child of node.children ?? []) {
    const direction = resolveBidiDirections(child);
    if (direction) childDirections.push(direction);
  }

  if (node.type !== "element" || !node.tagName) {
    return majorityDirection(childDirections);
  }
  if (BIDI_OWNER_TAGS.has(node.tagName)) {
    const direction =
      scriptDirection(collectBlockText(node)) ?? majorityDirection(childDirections) ?? undefined;
    if (direction) setBidiDirection(node, direction);
    return direction;
  }
  if (BIDI_CONTAINER_TAGS.has(node.tagName)) {
    const direction = majorityDirection(childDirections);
    if (direction) setBidiDirection(node, direction);
    return direction;
  }
  return undefined;
}

/** First-strong (dir="auto") fails in technical Persian: a paragraph opening with Latin tokens would lay out LTR. */
function rehypeBidiBlockDirection() {
  return (tree: BidiHastNode) => {
    resolveBidiDirections(tree);
  };
}

type MarkdownTextNode = {
  type: "text";
  value: string;
  position?: {
    start?: { offset?: number };
    end?: { offset?: number };
  };
};
type MarkdownParentNode = {
  type?: string;
  children?: MarkdownNode[];
};
type MarkdownNode = MarkdownTextNode | MarkdownParentNode | Record<string, unknown>;
function remarkFindableText() {
  return (tree: MarkdownNode) => wrapFindableTextNodes(tree);
}

function wrapFindableTextNodes(node: MarkdownNode): void {
  if (!node || typeof node !== "object" || !("children" in node) || !Array.isArray(node.children)) {
    return;
  }
  const parent = node as MarkdownParentNode;
  parent.children = (parent.children ?? []).map((child) => {
    if (child && typeof child === "object" && "type" in child && child.type === "text") {
      return wrapFindableTextNode(child as MarkdownTextNode);
    }
    wrapFindableTextNodes(child);
    return child;
  });
}

function wrapFindableTextNode(node: MarkdownTextNode): MarkdownNode {
  const startOffset = node.position?.start?.offset;
  if (startOffset === undefined || node.value.length === 0) {
    return node;
  }
  return {
    type: "chatFindText",
    data: {
      hName: CHAT_FIND_TEXT_TAG_NAME,
      hProperties: { [CHAT_FIND_TEXT_START_ATTRIBUTE]: String(startOffset) },
    },
    children: [node],
  };
}

type SourcePoint = { line: number; column: number; offset?: number | undefined };
type SourcePositionedNode = {
  position?: { start: SourcePoint; end: SourcePoint } | undefined;
  children?: SourcePositionedNode[];
};

/** Runs after plugins that slice a block's source by offset; points are replaced, never mutated, since plugins may share them. */
function remarkSourcePositionOffset(options: { offset: number; lineOffset: number }) {
  const shiftPoint = (point: SourcePoint): SourcePoint => ({
    ...point,
    line: point.line + options.lineOffset,
    ...(point.offset === undefined ? {} : { offset: point.offset + options.offset }),
  });
  const shiftNode = (node: SourcePositionedNode): void => {
    if (node.position) {
      node.position = {
        ...node.position,
        start: shiftPoint(node.position.start),
        end: shiftPoint(node.position.end),
      };
    }
    for (const child of node.children ?? []) shiftNode(child);
  };
  return (tree: SourcePositionedNode) => shiftNode(tree);
}

function withSourcePositionOffset(
  plugins: MarkdownRemarkPlugins,
  block: StreamingMarkdownBlock,
): MarkdownRemarkPlugins {
  const offsetPlugin: MarkdownRemarkPlugins[number] = [
    remarkSourcePositionOffset,
    { offset: block.offset, lineOffset: block.line - 1 },
  ];
  const findableIndex = plugins.indexOf(remarkFindableText);
  return findableIndex < 0
    ? [...plugins, offsetPlugin]
    : [...plugins.slice(0, findableIndex), offsetPlugin, ...plugins.slice(findableIndex)];
}

const INLINE_MATH_HINT_REGEX = /[\\^_=+\-*/<>()[\]{}]/;
const ALL_CAPS_DOLLAR_IDENTIFIER_REGEX = /^[A-Z][A-Z0-9_]{1,31}$/;

function isLineStart(value: string, index: number): boolean {
  return index === 0 || value[index - 1] === "\n";
}

function matchFenceDelimiter(
  value: string,
  index: number,
): { marker: "`" | "~"; length: number } | null {
  if (!isLineStart(value, index)) {
    return null;
  }

  const marker = value[index];
  if (marker !== "`" && marker !== "~") {
    return null;
  }

  let cursor = index;
  while (value[cursor] === marker) {
    cursor += 1;
  }

  return cursor - index >= 3 ? { marker, length: cursor - index } : null;
}

function findFenceEndIndex(
  value: string,
  index: number,
  marker: "`" | "~",
  length: number,
): number {
  let cursor = value.indexOf("\n", index);
  if (cursor === -1) {
    return value.length;
  }
  cursor += 1;

  while (cursor < value.length) {
    if (isLineStart(value, cursor) && value[cursor] === marker) {
      let markerEnd = cursor;
      while (value[markerEnd] === marker) {
        markerEnd += 1;
      }
      if (markerEnd - cursor >= length) {
        const lineEnd = value.indexOf("\n", markerEnd);
        return lineEnd === -1 ? value.length : lineEnd + 1;
      }
    }

    const nextLine = value.indexOf("\n", cursor);
    if (nextLine === -1) {
      return value.length;
    }
    cursor = nextLine + 1;
  }

  return value.length;
}

function findInlineCodeEndIndex(value: string, index: number, length: number): number {
  let cursor = index + length;
  while (cursor < value.length) {
    if (value[cursor] !== "`") {
      cursor += 1;
      continue;
    }

    let markerEnd = cursor;
    while (value[markerEnd] === "`") {
      markerEnd += 1;
    }

    if (markerEnd - cursor === length) {
      return markerEnd;
    }
    cursor = markerEnd;
  }

  return -1;
}

function looksLikeInlineMath(content: string): boolean {
  const trimmed = content.trim();
  if (trimmed.length === 0) {
    return false;
  }
  if (ALL_CAPS_DOLLAR_IDENTIFIER_REGEX.test(trimmed)) {
    return false;
  }
  if (INLINE_MATH_HINT_REGEX.test(trimmed)) {
    return true;
  }
  return /^(?:\d+(?:\.\d+)?)?[A-Za-z][A-Za-z0-9]{0,15}$/.test(trimmed);
}

function canOpenInlineMath(value: string, index: number): boolean {
  const next = value[index + 1];
  if (!next || /\s/.test(next)) {
    return false;
  }
  if (/\d/.test(next)) {
    const closingIndex = findInlineMathClosingDollar(value, index + 1);
    if (closingIndex === -1 || /\d/.test(value[closingIndex + 1] ?? "")) {
      return false;
    }
    const content = value.slice(index + 1, closingIndex);
    return !/[\r\n]/.test(content) && looksLikeInlineMath(content);
  }
  return true;
}

function canCloseInlineMath(value: string, index: number): boolean {
  const previous = value[index - 1];
  if (!previous || /\s/.test(previous)) {
    return false;
  }
  return true;
}

function findInlineMathClosingDollar(value: string, index: number): number {
  let cursor = index;
  while (cursor < value.length) {
    if (value[cursor] === "\\") {
      cursor += 2;
      continue;
    }
    const linkEnd = findInlineMarkdownLinkEnd(value, cursor);
    if (linkEnd !== -1) {
      if (value.slice(cursor, linkEnd).includes("$")) {
        return -1;
      }
      cursor = linkEnd;
      continue;
    }
    if (value[cursor] === "$") {
      return canCloseInlineMath(value, cursor) ? cursor : -1;
    }
    cursor += 1;
  }
  return -1;
}

function consumeDoubleDollarSegment(
  value: string,
  cursor: number,
): { readonly text: string; readonly nextCursor: number } {
  const closingIndex = value.indexOf("$$", cursor + 2);
  if (closingIndex === -1) {
    return {
      text: `${LITERAL_DOLLAR_PLACEHOLDER}${LITERAL_DOLLAR_PLACEHOLDER}`,
      nextCursor: cursor + 2,
    };
  }
  return {
    text: value.slice(cursor, closingIndex + 2),
    nextCursor: closingIndex + 2,
  };
}

function consumeSingleDollarSegment(
  value: string,
  cursor: number,
): { readonly text: string; readonly nextCursor: number } {
  if (!canOpenInlineMath(value, cursor)) {
    return { text: LITERAL_DOLLAR_PLACEHOLDER, nextCursor: cursor + 1 };
  }
  const closingIndex = findInlineMathClosingDollar(value, cursor + 1);
  if (closingIndex === -1) {
    return { text: LITERAL_DOLLAR_PLACEHOLDER, nextCursor: cursor + 1 };
  }
  const content = value.slice(cursor + 1, closingIndex);
  return {
    text: looksLikeInlineMath(content)
      ? `$${content}$`
      : `${LITERAL_DOLLAR_PLACEHOLDER}${content}${LITERAL_DOLLAR_PLACEHOLDER}`,
    nextCursor: closingIndex + 1,
  };
}

function protectLiteralDollarsInMarkdownLinks(value: string): string {
  let result = "";
  let cursor = 0;

  while (cursor < value.length) {
    if (value[cursor] === "\\" && value[cursor + 1] === "$") {
      result += ESCAPED_DOLLAR_PLACEHOLDER;
      cursor += 2;
      continue;
    }

    const linkEnd = findInlineMarkdownLinkEnd(value, cursor);
    if (linkEnd !== -1) {
      result += value.slice(cursor, linkEnd).replaceAll("$", LITERAL_DOLLAR_PLACEHOLDER);
      cursor = linkEnd;
      continue;
    }

    if (value.startsWith("$$", cursor)) {
      const segment = consumeDoubleDollarSegment(value, cursor);
      result += segment.text;
      cursor = segment.nextCursor;
      continue;
    }

    if (value[cursor] === "$") {
      const segment = consumeSingleDollarSegment(value, cursor);
      result += segment.text;
      cursor = segment.nextCursor;
      continue;
    }

    result += value[cursor];
    cursor += 1;
  }

  return result;
}

function findMarkdownBracketEnd(value: string, startIndex: number): number {
  let depth = 0;
  let cursor = startIndex;

  while (cursor < value.length) {
    if (value[cursor] === "\\") {
      cursor += 2;
      continue;
    }
    if (value[cursor] === "[") {
      depth += 1;
    } else if (value[cursor] === "]") {
      depth -= 1;
      if (depth === 0) {
        return cursor;
      }
    }
    cursor += 1;
  }

  return -1;
}

function findMarkdownParenEnd(value: string, startIndex: number): number {
  let depth = 0;
  let cursor = startIndex;

  while (cursor < value.length) {
    if (value[cursor] === "\\") {
      cursor += 2;
      continue;
    }
    if (value[cursor] === "(") {
      depth += 1;
    } else if (value[cursor] === ")") {
      depth -= 1;
      if (depth === 0) {
        return cursor;
      }
    }
    cursor += 1;
  }

  return -1;
}

function findInlineMarkdownLinkEnd(value: string, index: number): number {
  const wikiLink = matchWikiLinkAt(value, index);
  if (wikiLink) return index + wikiLink[0].length;
  const bracketStart = value[index] === "!" && value[index + 1] === "[" ? index + 1 : index;
  if (value[bracketStart] !== "[") {
    return -1;
  }

  const bracketEnd = findMarkdownBracketEnd(value, bracketStart);
  if (bracketEnd === -1 || value[bracketEnd + 1] !== "(") {
    return -1;
  }

  const parenEnd = findMarkdownParenEnd(value, bracketEnd + 1);
  return parenEnd === -1 ? -1 : parenEnd + 1;
}

function protectLiteralMarkdownDollars(value: string): {
  readonly text: string;
  readonly hasMath: boolean;
} {
  let result = "";
  let hasMath = false;
  let cursor = 0;

  while (cursor < value.length) {
    const fenceDelimiter = matchFenceDelimiter(value, cursor);
    if (fenceDelimiter) {
      const fenceEndIndex = findFenceEndIndex(
        value,
        cursor,
        fenceDelimiter.marker,
        fenceDelimiter.length,
      );
      result += value.slice(cursor, fenceEndIndex);
      cursor = fenceEndIndex;
      continue;
    }

    if (value[cursor] === "`") {
      let markerEnd = cursor;
      while (value[markerEnd] === "`") {
        markerEnd += 1;
      }
      const inlineCodeEndIndex = findInlineCodeEndIndex(value, cursor, markerEnd - cursor);
      if (inlineCodeEndIndex === -1) {
        const remainder = value.slice(cursor);
        return { text: result + remainder, hasMath: hasMath || remainder.includes("$") };
      }
      result += value.slice(cursor, inlineCodeEndIndex);
      cursor = inlineCodeEndIndex;
      continue;
    }

    let nextCodeIndex = cursor;
    while (nextCodeIndex < value.length) {
      if (value[nextCodeIndex] === "`" || matchFenceDelimiter(value, nextCodeIndex)) {
        break;
      }
      nextCodeIndex += 1;
    }

    const prose = protectLiteralDollarsInMarkdownLinks(value.slice(cursor, nextCodeIndex));
    hasMath ||= prose.includes("$");
    result += prose;
    cursor = nextCodeIndex;
  }

  return { text: result, hasMath };
}

function extractRawFenceInfo(className: string | undefined): string {
  const match = className?.match(CODE_FENCE_LANGUAGE_REGEX);
  return match?.[1] ?? "text";
}

function nodeToPlainText(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") {
    return String(node);
  }
  if (Array.isArray(node)) {
    return node.map((child) => nodeToPlainText(child)).join("");
  }
  if (isValidElement<{ children?: ReactNode }>(node)) {
    return nodeToPlainText(node.props.children);
  }
  return "";
}

function extractCodeBlock(
  children: ReactNode,
): { className: string | undefined; code: string } | null {
  const childNodes = Children.toArray(children);
  if (childNodes.length !== 1) {
    return null;
  }

  // Once `code` is overridden the child's type is the custom component, not "code", so detect by shape.
  const onlyChild = childNodes[0];
  if (!isValidElement<{ className?: string; children?: ReactNode }>(onlyChild)) {
    return null;
  }

  return {
    className: onlyChild.props.className,
    code: nodeToPlainText(onlyChild.props.children),
  };
}

const INLINE_CODE_FILE_PATH_MAX_LENGTH = 120;

function inlineCodeFilePath(raw: string): string | null {
  const value = raw.trim().replace(/^['"`]+|['"`]+$/g, "");
  if (value.length === 0 || /\s/.test(value) || value.includes("://")) {
    return null;
  }
  const withoutPosition = value.replace(MARKDOWN_LINK_POSITION_SUFFIX_PATTERN, "");
  if (resolveMarkdownFileLinkTarget(withoutPosition)) {
    return value;
  }
  if (withoutPosition.length > INLINE_CODE_FILE_PATH_MAX_LENGTH) {
    return null;
  }
  return pathLooksLikeKnownFile(withoutPosition) ? value : null;
}

function VerifiedWorkspaceFileChip(props: {
  rawReference: string;
  cwd: string;
  theme: "light" | "dark";
  label?: ReactNode;
  href?: string;
}) {
  const relativePath = props.rawReference.replace(MARKDOWN_LINK_POSITION_SUFFIX_PATTERN, "");
  const query = useQuery(
    projectResolveWorkspaceFileReferenceQueryOptions({
      cwd: props.cwd,
      relativePath,
    }),
  );
  const fallback = <code>{props.label ?? relativePath}</code>;
  if (query.isPending || query.isError || query.data === undefined) {
    return fallback;
  }
  if (query.data === null) {
    return fallback;
  }
  return (
    <OpenableFileChip
      targetPath={query.data}
      theme={props.theme}
      {...(props.label !== undefined ? { label: props.label } : {})}
      {...(props.href ? { href: props.href } : {})}
    />
  );
}

function GitHubPullRequestPillLink({
  href,
  pullRequestTarget,
  isStreaming,
  linkActions,
  children,
  ...props
}: React.ComponentPropsWithoutRef<"a"> & {
  href: string;
  pullRequestTarget: { readonly repository: string; readonly number: number } | null;
  isStreaming: boolean;
  linkActions: ChatLinkActions | null;
}) {
  const detailInput = pullRequestTarget
    ? { repository: pullRequestTarget.repository, number: pullRequestTarget.number }
    : null;
  const checkStatusQuery = useQuery({
    ...pullRequestDetailQueryOptions(detailInput, { pollingEnabled: false }),
    enabled: detailInput !== null && !isStreaming,
    retry: false,
    select: selectPullRequestPillCheckStatus,
  });
  const checkStatus: PullRequestPillCheckStatus = checkStatusQuery.data ?? "neutral";
  return (
    <a
      {...props}
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      data-check-status={checkStatus}
      className="chat-markdown-entity-pill chat-markdown-pr-link"
      onClick={(event: React.MouseEvent) => {
        if (event.metaKey || event.ctrlKey) return;
        const openGitHubItem = resolveGitHubItemClickOpener(href, linkActions);
        if (!openGitHubItem) return;
        event.preventDefault();
        openGitHubItem(href);
      }}
      onContextMenu={(event: React.MouseEvent) => {
        event.preventDefault();
        event.stopPropagation();
        void showLinkContextMenu({
          url: href,
          position: { x: event.clientX, y: event.clientY },
          actions: linkActions,
        });
      }}
    >
      <GitPullRequestIcon className="chat-markdown-entity-pill__icon" aria-hidden />
      <span className="chat-markdown-entity-pill__label">{children}</span>
    </a>
  );
}

function OpenableFileChip(props: {
  targetPath: string;
  theme: "light" | "dark";
  label?: ReactNode;
  href?: string;
}) {
  const opener = useWorkspaceFileOpener();
  const { previewVideoLinks, cwd, threadId } = useContext(MarkdownRenderContext)!;
  const chipPath = props.targetPath.replace(MARKDOWN_LINK_POSITION_SUFFIX_PATTERN, "");
  const revealPath = isLocalAbsolutePath(chipPath) ? chipPath : undefined;
  const chip = (
    <InlineMentionChip
      path={chipPath}
      theme={props.theme}
      href={props.href ?? props.targetPath}
      onActivate={(event) => {
        event.preventDefault();
        event.stopPropagation();
        const forceExternalEditor = event.metaKey || event.ctrlKey;
        void openWorkspaceFileReference(forceExternalEditor ? null : opener, props.targetPath, {
          x: event.clientX,
          y: event.clientY,
        });
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
        void showFileReferenceContextMenu({
          path: chipPath,
          ...(revealPath ? { revealPath } : {}),
          position: { x: event.clientX, y: event.clientY },
          onReferenceInChat: undefined,
        });
      }}
      {...(opener?.prefetchFile
        ? { onHoverPrefetch: () => opener.prefetchFile?.(props.targetPath) }
        : {})}
      {...(props.label !== undefined ? { label: props.label } : {})}
    />
  );
  if (
    !previewVideoLinks ||
    !isSupportedLocalVideoPath(chipPath) ||
    chipPath.startsWith("//") ||
    isUncPath(chipPath)
  ) {
    return chip;
  }

  const label = nodeToPlainText(props.label);
  if (props.href && !label.trim()) return chip;
  return (
    <>
      {chip}
      <span className={MARKDOWN_IMAGE_ROW_CLASS_NAME}>
        {/* File targets are already decoded. Protect literal escapes like %20. */}
        <GeneratedMarkdownVideo
          src={encodeURI(chipPath)}
          alt={label}
          cwd={cwd}
          threadId={threadId}
        />
      </span>
    </>
  );
}

function ComposerChipElement(props: {
  serializedSegment: string | undefined;
  theme: "light" | "dark";
  mentionReferences: ReadonlyArray<ProviderMentionReference>;
}) {
  const segment = parseComposerChipSegment(props.serializedSegment);
  if (!segment) {
    return null;
  }
  if (segment.type === "skill") {
    return <InlineSkillChip skillName={segment.name} />;
  }
  if (segment.type === "mention") {
    return (
      <InlineMentionChip
        path={segment.path}
        theme={props.theme}
        mentionReferences={props.mentionReferences}
        {...(segment.kind ? { kind: segment.kind } : {})}
      />
    );
  }
  if (segment.type === "agent-mention") {
    return <InlineAgentChip alias={segment.alias} color={segment.color} />;
  }
  if (segment.type === "slash-command") {
    return <InlineSlashCommandChip command={segment.command} />;
  }
  return <InlineLinkChip url={segment.url} interactive />;
}

function CodeBlockHeaderTitle({ fence }: { fence: CodeFenceInfo }) {
  if (fence.isFileReference && fence.fileName) {
    return (
      <span className="chat-markdown-codeblock__file" title={fence.filePath ?? fence.fileName}>
        <CentralIcon
          name={getFileIconName(fence.filePath ?? fence.fileName)}
          className="chat-markdown-codeblock__file-icon"
        />
        <span className="chat-markdown-codeblock__file-name">{fence.fileName}</span>
        {fence.directory ? (
          <span className="chat-markdown-codeblock__file-dir">{fence.directory}</span>
        ) : null}
        {fence.lineRange ? (
          <span className="chat-markdown-codeblock__file-lines">{fence.lineRange}</span>
        ) : null}
      </span>
    );
  }

  return <span className="chat-markdown-codeblock__lang">{fence.language}</span>;
}

function MarkdownCodeBlock({
  code,
  fence,
  children,
  direction,
  defaultWrap: defaultWrapProp,
  allowWrap: allowWrapProp,
}: {
  code: string;
  fence: CodeFenceInfo;
  children: ReactNode;
  direction?: "ltr" | undefined;
  defaultWrap?: boolean | undefined;
  allowWrap?: boolean | undefined;
}) {
  const { t } = useTranslation();
  const allowWrap = allowWrapProp ?? true;

  const [copied, setCopied] = useState(false);
  const [wrap, setWrap] = useState(defaultWrapProp ?? false);
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handleCopy = () => {
    void copyTextToClipboard(code)
      .then(() => {
        if (copiedTimerRef.current != null) {
          clearTimeout(copiedTimerRef.current);
        }
        setCopied(true);
        copiedTimerRef.current = setTimeout(() => {
          setCopied(false);
          copiedTimerRef.current = null;
        }, 1200);
      })
      .catch(() => undefined);
  };
  const toggleWrap = () => setWrap((previous) => !previous);

  useEffect(
    () => () => {
      if (copiedTimerRef.current != null) {
        clearTimeout(copiedTimerRef.current);
        copiedTimerRef.current = null;
      }
    },
    [],
  );

  return (
    <div className="chat-markdown-codeblock" data-wrap={wrap ? "true" : "false"} dir={direction}>
      <div className="chat-markdown-codeblock__header">
        <CodeBlockHeaderTitle fence={fence} />
        <div className="chat-markdown-codeblock__actions">
          {allowWrap ? (
            <IconButton
              className="chat-markdown-codeblock__action"
              onClick={toggleWrap}
              title={wrap ? t("chat:disableSoftWrap") : t("chat:enableSoftWrap")}
              label={wrap ? t("chat:disableSoftWrap") : t("chat:enableSoftWrap")}
              aria-pressed={wrap}
              data-active={wrap ? "true" : "false"}
              size="icon-xs"
              variant="ghost"
            >
              <TextWrapIcon className="size-4" />
            </IconButton>
          ) : null}
          <IconButton
            className="chat-markdown-codeblock__action"
            onClick={handleCopy}
            title={copied ? t("chat:theme_copied") : t("chat:copyCode")}
            label={copied ? t("chat:theme_copied") : t("chat:copyCode")}
            size="icon-xs"
            variant="ghost"
          >
            {copied ? <CheckIcon className="size-4" /> : <CopyIcon className="size-4" />}
          </IconButton>
        </div>
      </div>
      <div className="chat-markdown-codeblock__body">{children}</div>
    </div>
  );
}

function MarkdownTable({
  source,
  children,
  ...props
}: React.ComponentProps<"table"> & {
  source: { start: number; end: number; column: number } | null;
}) {
  const { t } = useTranslation();
  const readSourceText = useContext(MarkdownSourceTextReaderContext);
  const { copyToClipboard, isCopied } = useCopyToClipboard({ timeout: 1200 });
  const copyLabel = isCopied ? t("chat:theme_copied") : t("chat:copyTable");
  const handleCopy = () => {
    if (!source) return;
    const markdown = extractTableMarkdown(readSourceText(), source);
    if (markdown) copyToClipboard(markdown);
  };

  return (
    <div className="chat-markdown-table">
      {source ? (
        <div className="chat-markdown-table__actions">
          <IconButton
            className="chat-markdown-table__action"
            onClick={handleCopy}
            title={copyLabel}
            label={copyLabel}
            size="icon-xs"
            variant="ghost"
          >
            {isCopied ? <CheckIcon className="size-3" /> : <CopyIcon className="size-3" />}
          </IconButton>
        </div>
      ) : null}
      <div className="chat-markdown-table__scroll">
        <table {...props}>{children}</table>
      </div>
    </div>
  );
}

interface AsyncShikiCodeBlockProps {
  language: string;
  code: string;
  themeName: DiffThemeName;
  isStreaming: boolean;
  sourceOffset: number;
  fallback: ReactNode;
}

type SyntaxHighlightingModule = typeof import("../lib/syntaxHighlighting");
let loadedSyntaxHighlightingModule: SyntaxHighlightingModule | null = null;
let syntaxHighlightingModulePromise: Promise<SyntaxHighlightingModule> | null = null;

// Defer the Shiki bootstrap to the first idle frame so first paint and keystrokes never block on synchronous Oniguruma tokenization.
function waitForInitialHighlightIdle(): Promise<void> {
  if (typeof window === "undefined") {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    if (typeof window.requestIdleCallback === "function") {
      window.requestIdleCallback(finish, { timeout: 250 });
    } else {
      window.setTimeout(finish, 0);
    }
  });
}

function getSyntaxHighlightingModulePromise(): Promise<SyntaxHighlightingModule> {
  syntaxHighlightingModulePromise ??= waitForInitialHighlightIdle()
    .then(() => import("../lib/syntaxHighlighting"))
    .then((mod) => {
      loadedSyntaxHighlightingModule = mod;
      return mod;
    });
  return syntaxHighlightingModulePromise;
}

// Each streaming commit re-tokenizes the open code block (quadratic), so throttle, stretching the interval with block size.
const STREAMING_CODE_HIGHLIGHT_INTERVAL_MS = 160;
const STREAMING_CODE_HIGHLIGHT_MAX_INTERVAL_MS = 1_000;
const STREAMING_CODE_HIGHLIGHT_BASE_CHARS = 8_000;
const STREAMING_CODE_HIGHLIGHT_SLOW_CHARS = 80_000;

export function streamingCodeHighlightIntervalMs(codeLength: number): number {
  if (codeLength <= STREAMING_CODE_HIGHLIGHT_BASE_CHARS) {
    return STREAMING_CODE_HIGHLIGHT_INTERVAL_MS;
  }
  const progress = Math.min(
    1,
    (codeLength - STREAMING_CODE_HIGHLIGHT_BASE_CHARS) /
      (STREAMING_CODE_HIGHLIGHT_SLOW_CHARS - STREAMING_CODE_HIGHLIGHT_BASE_CHARS),
  );
  return Math.round(
    STREAMING_CODE_HIGHLIGHT_INTERVAL_MS +
      progress * (STREAMING_CODE_HIGHLIGHT_MAX_INTERVAL_MS - STREAMING_CODE_HIGHLIGHT_INTERVAL_MS),
  );
}

function AsyncShikiCodeBlock({
  language,
  code: sourceCode,
  themeName,
  isStreaming,
  sourceOffset,
  fallback,
}: AsyncShikiCodeBlockProps) {
  // An open fence always ends in a newline that moves as code arrives, so it is not a stable prefix.
  const liveCode = isStreaming ? sourceCode.replace(/\n$/, "") : sourceCode;
  const chatFindActive = useChatFindActive();
  const code = useThrottledStreamingValue(
    liveCode,
    isStreaming,
    streamingCodeHighlightIntervalMs(liveCode.length),
  );
  const syncCacheKey = loadedSyntaxHighlightingModule
    ? loadedSyntaxHighlightingModule.createSyntaxHighlightCacheKey(code, language, themeName)
    : null;
  const cachedHighlightedHtml =
    syncCacheKey !== null && !isStreaming
      ? (loadedSyntaxHighlightingModule?.getCachedSyntaxHighlightedHtml(syncCacheKey) ?? null)
      : null;

  const [asyncResult, setAsyncResult] = useState<{
    readonly language: string;
    readonly themeName: DiffThemeName;
    readonly code: string;
    readonly html: string;
  } | null>(null);

  useEffect(() => {
    if (cachedHighlightedHtml !== null) {
      return;
    }
    let disposed = false;
    let cancelScheduled: (() => void) | null = null;

    const scheduleWithModule = (mod: SyntaxHighlightingModule) => {
      if (disposed) return;
      const cacheKey = mod.createSyntaxHighlightCacheKey(code, language, themeName);
      if (!isStreaming) {
        const hit = mod.getCachedSyntaxHighlightedHtml(cacheKey);
        if (hit !== null) {
          setAsyncResult({ language, themeName, code, html: hit });
          return;
        }
      }
      cancelScheduled = mod.scheduleSyntaxHighlight({
        cacheKey,
        code,
        language,
        themeName,
        cacheResult: !isStreaming,
        onHighlighted: (html) => {
          if (!disposed) {
            setAsyncResult({ language, themeName, code, html });
          }
        },
      });
    };

    if (loadedSyntaxHighlightingModule) {
      scheduleWithModule(loadedSyntaxHighlightingModule);
    } else {
      void getSyntaxHighlightingModulePromise()
        .then(scheduleWithModule)
        .catch(() => undefined);
    }

    return () => {
      disposed = true;
      cancelScheduled?.();
    };
  }, [cachedHighlightedHtml, code, isStreaming, language, themeName]);

  if (cachedHighlightedHtml !== null) {
    return (
      <FindAwareShikiHtml html={cachedHighlightedHtml} sourceOffset={sourceOffset} pendingCode="" />
    );
  }
  // Falling back between highlights would flash unstyled code and change the block's height on every streamed update.
  if (
    asyncResult?.language === language &&
    asyncResult.themeName === themeName &&
    (chatFindActive ? liveCode === asyncResult.code : liveCode.startsWith(asyncResult.code))
  ) {
    return (
      <FindAwareShikiHtml
        html={asyncResult.html}
        sourceOffset={sourceOffset}
        pendingCode={liveCode.slice(asyncResult.code.length)}
      />
    );
  }
  return <>{fallback}</>;
}

interface MarkdownRenderContextValue {
  isInsideLink: boolean;
  previewVideoLinks: boolean;
  cwd: ChatMarkdownProps["cwd"];
  threadId: ChatMarkdownProps["threadId"];
  messageId: ChatMarkdownProps["messageId"];
  imageAttachmentIdsBySource: ReadonlyMap<string, string>;
  knownAbsoluteFilePaths: string[] | undefined;
  diffThemeName: DiffThemeName;
  isStreaming: boolean;
  defaultWrapCode: boolean;
  isUserVariant: boolean;
  usesAutomaticBlockDirection: boolean;
  mentionReferences: ChatMarkdownProps["mentionReferences"];
  onImageExpand: ChatMarkdownProps["onImageExpand"];
  onOpenThread: ChatMarkdownProps["onOpenThread"];
  renderThreadLink: ChatMarkdownProps["renderThreadLink"];
  onTaskToggle: ChatMarkdownProps["onTaskToggle"];
  resolvedTheme: ReturnType<typeof useTheme>["resolvedTheme"];
  terminalContexts: ChatMarkdownProps["terminalContexts"];
}

const MarkdownRenderContext = createContext<MarkdownRenderContextValue | null>(null);
// Raw text changes every token; keeping it out of MarkdownRenderContext avoids re-rendering settled links, images and chips.
const MarkdownSourceTextContext = createContext("");
const MarkdownSourceTextReaderContext = createContext<() => string>(() => "");

const GITHUB_ALERTS: Record<GithubAlertKind, { titleKey: string; icon: LucideIcon }> = {
  note: { titleKey: "chat:note", icon: InfoIcon },
  tip: { titleKey: "chat:tip", icon: LightbulbIcon },
  important: { titleKey: "chat:important", icon: InfoIcon },
  warning: { titleKey: "chat:warning", icon: TriangleAlertIcon },
  caution: { titleKey: "chat:caution", icon: OctagonAlertIcon },
};

function TechnicalBidiIsolate(props: { active: boolean; children: ReactNode }) {
  if (!props.active) {
    return <>{props.children}</>;
  }
  return (
    <bdi className="chat-markdown-technical-isolate" dir="ltr">
      {props.children}
    </bdi>
  );
}

function isBareExternalLinkText(plainText: string, href: string): boolean {
  return plainText === href || href === `http://${plainText}` || href === `https://${plainText}`;
}

function resolveGitHubPullRequestTarget(
  restoredHref: string | undefined,
  isImageOnlyLink: boolean,
) {
  if (!isExternalHttpHref(restoredHref) || isImageOnlyLink) {
    return { isGitHubPullRequest: false, pullRequestTarget: null };
  }
  const parsedGitHubItem = parseGitHubItemUrl(restoredHref);
  const pullRequestTarget =
    parsedGitHubItem?.kind === "pullRequest" && parsedGitHubItem.number > 0
      ? parsedGitHubItem
      : null;
  return {
    isGitHubPullRequest:
      pullRequestTarget !== null || GITHUB_PULL_REQUEST_HREF_PATTERN.test(restoredHref),
    pullRequestTarget,
  };
}

function MarkdownAnchorElement(props: {
  readonly anchorProps: Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, "children" | "href">;
  readonly restoredHref: string | undefined;
  readonly isExternalHttp: boolean;
  readonly isImageOnlyLink: boolean;
  readonly isStreaming: boolean;
  readonly linkActions: ChatLinkActions | null;
  readonly children: ReactNode;
  readonly linkedChildren: ReactNode;
}) {
  const {
    anchorProps,
    restoredHref,
    isExternalHttp,
    isImageOnlyLink,
    isStreaming,
    linkActions,
    children,
    linkedChildren,
  } = props;
  const hubVariant = useHubTranscriptVariant();
  const { isGitHubPullRequest, pullRequestTarget } = resolveGitHubPullRequestTarget(
    restoredHref,
    isImageOnlyLink,
  );
  if (isGitHubPullRequest && restoredHref) {
    if (hubVariant) {
      return (
        <HubPullRequestLink
          {...anchorProps}
          href={restoredHref}
          pullRequestTarget={pullRequestTarget}
          isStreaming={isStreaming}
          linkActions={linkActions}
        >
          {linkedChildren}
        </HubPullRequestLink>
      );
    }
    const prTitle = nodeToPlainText(children).trim();
    return (
      <GitHubPullRequestPillLink
        {...anchorProps}
        href={restoredHref}
        pullRequestTarget={pullRequestTarget}
        isStreaming={isStreaming}
        linkActions={linkActions}
        {...(prTitle && !anchorProps.title ? { title: prTitle } : {})}
      >
        {linkedChildren}
      </GitHubPullRequestPillLink>
    );
  }
  const className = isImageOnlyLink
    ? "chat-markdown-image-link"
    : isExternalHttp
      ? hubVariant
        ? "hub-external-link"
        : MARKDOWN_EXTERNAL_LINK_CLASS_NAME
      : anchorProps.className;
  const externalHandlers =
    isExternalHttp && restoredHref
      ? {
          onClick: (event: React.MouseEvent) => {
            if (event.metaKey || event.ctrlKey) return;
            const openGitHubItem = resolveGitHubItemClickOpener(restoredHref, linkActions);
            if (!openGitHubItem) return;
            event.preventDefault();
            openGitHubItem(restoredHref);
          },
          onContextMenu: (event: React.MouseEvent) => {
            event.preventDefault();
            event.stopPropagation();
            void showLinkContextMenu({
              url: restoredHref,
              position: { x: event.clientX, y: event.clientY },
              actions: linkActions,
            });
          },
        }
      : {};
  return (
    <a
      {...anchorProps}
      href={restoredHref}
      {...(restoredHref ? { target: "_blank", rel: "noopener noreferrer" } : {})}
      className={className}
      {...externalHandlers}
    >
      {isExternalHttp && !isImageOnlyLink && restoredHref && !hubVariant ? (
        <LinkChipIcon url={restoredHref} className={MARKDOWN_EXTERNAL_LINK_ICON_CLASS_NAME} />
      ) : null}
      {linkedChildren}
    </a>
  );
}

function MarkdownCodeBlockContent(props: {
  readonly code: string;
  readonly fence: CodeFenceInfo;
  readonly diffThemeName: DiffThemeName;
  readonly resolvedTheme: ReturnType<typeof useTheme>["resolvedTheme"];
  readonly isStreaming: boolean;
  readonly chatFindActive: boolean;
  readonly sourceOffset: number;
  readonly highlightedFallback: ReactNode;
}) {
  const {
    code,
    fence,
    diffThemeName,
    resolvedTheme,
    isStreaming,
    chatFindActive,
    sourceOffset,
    highlightedFallback,
  } = props;
  const rendersDiagram =
    fence.language.toLowerCase() === "mermaid" &&
    !fence.isFileReference &&
    code.trim().length > 0 &&
    !isStreaming &&
    !chatFindActive &&
    code.length <= MAX_MERMAID_DIAGRAM_LENGTH;

  if (rendersDiagram) {
    return (
      <CodeHighlightErrorBoundary fallback={highlightedFallback}>
        <Suspense fallback={<MermaidDiagramSkeleton />}>
          <LazyMermaidDiagram
            code={code}
            theme={resolvedTheme === "dark" ? "dark" : "light"}
            fallback={highlightedFallback}
            pending={<MermaidDiagramSkeleton />}
          />
        </Suspense>
      </CodeHighlightErrorBoundary>
    );
  }
  if (code.length > MAX_SYNTAX_HIGHLIGHT_INPUT_CHARS) {
    return highlightedFallback;
  }
  return (
    <CodeHighlightErrorBoundary fallback={highlightedFallback}>
      <AsyncShikiCodeBlock
        language={fence.language}
        code={code}
        themeName={diffThemeName}
        isStreaming={isStreaming}
        sourceOffset={sourceOffset}
        fallback={highlightedFallback}
      />
    </CodeHighlightErrorBoundary>
  );
}

function shouldRenderMermaidDiagram(
  fence: CodeFenceInfo,
  code: string,
  isStreaming: boolean,
  chatFindActive: boolean,
): boolean {
  return (
    fence.language.toLowerCase() === "mermaid" &&
    !fence.isFileReference &&
    code.trim().length > 0 &&
    !isStreaming &&
    !chatFindActive &&
    code.length <= MAX_MERMAID_DIAGRAM_LENGTH
  );
}

function renderEmbeddedVisualPre(
  code: string,
  isStreaming: boolean,
  renderInlineVisual: (visualId: string) => ReactNode,
): { readonly handled: true; readonly element: ReactNode } | { readonly handled: false } {
  const visualId = readInlineVisualEmbedId(code);
  const visual = visualId === null ? null : renderInlineVisual(visualId);
  if (visual !== null) {
    return { handled: true, element: <div className="my-4 first:mt-0 last:mb-0">{visual}</div> };
  }
  if (isStreaming && visualId === null) {
    return { handled: true, element: null };
  }
  return { handled: false };
}

function renderStreamingVisualPre(props: {
  readonly code: string;
  readonly cwd: string | undefined;
  readonly threadId: string | null | undefined;
  readonly messageId: string | null | undefined;
  readonly fenceOffset: number | undefined;
  readonly isStreaming: boolean;
}): { readonly handled: true; readonly element: ReactNode } | { readonly handled: false } {
  const settledParsed = props.isStreaming
    ? undefined
    : parseStreamingInlineVisual(props.code, false);
  if (!props.isStreaming && settledParsed === null) {
    return { handled: false };
  }
  const visualKey = buildStreamingInlineVisualKey({
    threadId: props.threadId,
    messageId: props.messageId,
    fenceOffset: props.fenceOffset,
  });
  return {
    handled: true,
    element: (
      <div className="my-4 first:mt-0 last:mb-0">
        <StreamingInlineVisual
          code={props.code}
          isStreaming={props.isStreaming}
          cwd={props.cwd}
          {...(visualKey !== undefined ? { visualKey } : {})}
          {...(settledParsed !== undefined ? { settledParsed } : {})}
        />
      </div>
    ),
  };
}

function renderSpecialVisualPre(props: {
  readonly rawFenceInfo: string;
  readonly code: string;
  readonly cwd: string | undefined;
  readonly threadId: string | null | undefined;
  readonly messageId: string | null | undefined;
  readonly fenceOffset: number | undefined;
  readonly isStreaming: boolean;
  readonly isUserVariant: boolean;
  readonly insideInlineVisual: boolean;
  readonly renderInlineVisual: ((visualId: string) => ReactNode) | null;
}): { readonly handled: true; readonly element: ReactNode } | { readonly handled: false } {
  if (props.isUserVariant) return { handled: false };
  if (props.rawFenceInfo === INLINE_VISUAL_EMBED_FENCE && props.renderInlineVisual) {
    const embedded = renderEmbeddedVisualPre(
      props.code,
      props.isStreaming,
      props.renderInlineVisual,
    );
    if (embedded.handled) return embedded;
  }
  if (
    props.rawFenceInfo.toLowerCase() === STREAMING_INLINE_VISUAL_EMBED_FENCE &&
    !props.insideInlineVisual
  ) {
    return renderStreamingVisualPre(props);
  }
  return { handled: false };
}

function RemoteMarkdownImage(props: ComponentProps<"img"> & { src: string }) {
  const { src, alt, ...imgProps } = props;
  const [reservedSize, setReservedSize] = useState(() =>
    imgProps.width === undefined && imgProps.height === undefined ? recallImageSize(src) : null,
  );
  return (
    <img
      {...reservedSize}
      {...imgProps}
      src={src}
      alt={alt}
      loading="lazy"
      onLoad={(event) => {
        rememberImageSize(src, event.currentTarget);
        setReservedSize(null);
      }}
      onError={() => setReservedSize(null)}
    />
  );
}

const MARKDOWN_COMPONENTS: Components = {
  blockquote: function MarkdownBlockquote({ node: _node, children, ...props }) {
    const { t } = useTranslation();
    const kind = (props as { "data-github-alert"?: GithubAlertKind })["data-github-alert"];
    const alert = kind ? GITHUB_ALERTS[kind] : undefined;
    if (!alert) return <blockquote {...props}>{children}</blockquote>;
    const Icon = alert.icon;
    return (
      <blockquote {...props}>
        <p className="markdown-alert-title">
          <Icon aria-hidden className="size-[1.1em] shrink-0" />
          {t(alert.titleKey)}
        </p>
        {children}
      </blockquote>
    );
  },
  a: function MarkdownLink({ node, href, children, ...props }) {
    const context = useContext(MarkdownRenderContext)!;
    const {
      isUserVariant,
      usesAutomaticBlockDirection,
      isStreaming,
      cwd,
      knownAbsoluteFilePaths,
      resolvedTheme,
      onOpenThread,
      renderThreadLink,
    } = context;
    const linkedContext = useMemo(
      () => ({ ...context, onImageExpand: undefined, isInsideLink: true }),
      [context],
    );
    const linkedChildren = (
      <MarkdownRenderContext.Provider value={linkedContext}>
        {children}
      </MarkdownRenderContext.Provider>
    );
    const linkActions = useContext(ChatLinkActionsContext);
    const hubVariant = useHubTranscriptVariant();
    const restoredHref = href ? restoreLiteralDollarPlaceholders(href) : href;
    const threadHref = resolveMarkdownThreadLinkTarget(restoredHref);
    const customThreadLink = threadHref
      ? (renderThreadLink?.(ThreadId.makeUnsafe(threadHref), linkedChildren) ?? null)
      : null;
    if (customThreadLink !== null) return customThreadLink;
    if (threadHref && onOpenThread && hubVariant) {
      const linkedThreadId = ThreadId.makeUnsafe(threadHref);
      return (
        <HubThreadLink threadId={linkedThreadId} onOpen={() => onOpenThread(linkedThreadId)}>
          {linkedChildren}
        </HubThreadLink>
      );
    }
    if (threadHref && onOpenThread) {
      const threadTitle = nodeToPlainText(children).trim();
      return (
        <button
          type="button"
          title={threadTitle || undefined}
          className="chat-markdown-entity-pill chat-markdown-thread-link"
          onClick={() => onOpenThread(ThreadId.makeUnsafe(threadHref))}
        >
          <ChatBubbleIcon className="chat-markdown-entity-pill__icon" aria-hidden />
          <span className="chat-markdown-entity-pill__label">{linkedChildren}</span>
        </button>
      );
    }
    const isExternalHttp = isExternalHttpHref(restoredHref);
    if (
      isUserVariant &&
      isExternalHttp &&
      isBareExternalLinkText(nodeToPlainText(children), restoredHref)
    ) {
      return (
        <TechnicalBidiIsolate active={usesAutomaticBlockDirection}>
          <InlineLinkChip url={restoredHref} interactive />
        </TechnicalBidiIsolate>
      );
    }
    const targetPath = isExternalHttp
      ? null
      : resolveChatFileChipTarget(restoredHref, cwd, knownAbsoluteFilePaths);
    if (!targetPath) {
      return (
        <MarkdownAnchorElement
          anchorProps={props}
          restoredHref={restoredHref}
          isExternalHttp={isExternalHttp}
          isImageOnlyLink={isImageOnlyLinkNode(node)}
          isStreaming={isStreaming}
          linkActions={linkActions}
          linkedChildren={linkedChildren}
        >
          {children}
        </MarkdownAnchorElement>
      );
    }

    return (
      <TechnicalBidiIsolate active={usesAutomaticBlockDirection}>
        <OpenableFileChip
          targetPath={targetPath}
          theme={resolvedTheme}
          label={
            usesAutomaticBlockDirection ? <bdi dir="auto">{linkedChildren}</bdi> : linkedChildren
          }
          {...(restoredHref ? { href: restoredHref } : {})}
        />
      </TechnicalBidiIsolate>
    );
  },
  table: function MarkdownTableElement({ node, children, ...props }) {
    const { usesAutomaticBlockDirection } = useContext(MarkdownRenderContext)!;
    const start = node?.position?.start;
    const end = node?.position?.end;
    const source =
      start?.offset === undefined || end?.offset === undefined
        ? null
        : { start: start.offset, end: end.offset, column: start.column };
    return (
      <MarkdownTable
        source={source}
        {...props}
        dir={usesAutomaticBlockDirection ? "ltr" : undefined}
      >
        {children}
      </MarkdownTable>
    );
  },
  pre: function MarkdownPre({ node, children, ...props }) {
    const {
      cwd,
      threadId,
      messageId,
      diffThemeName,
      isStreaming,
      defaultWrapCode,
      isUserVariant,
      usesAutomaticBlockDirection,
      resolvedTheme,
    } = useContext(MarkdownRenderContext)!;
    const chatFindActive = useChatFindActive();
    const sourceText = useContext(MarkdownSourceTextContext);
    const renderInlineVisual = useContext(InlineVisualEmbedContext);
    const insideInlineVisual = useContext(InsideInlineVisualContext);
    const codeBlock = extractCodeBlock(children);
    if (!codeBlock) {
      return (
        <pre {...props} dir={usesAutomaticBlockDirection ? "ltr" : undefined}>
          {children}
        </pre>
      );
    }

    const rawFenceInfo = extractRawFenceInfo(codeBlock.className);
    const specialVisual = renderSpecialVisualPre({
      rawFenceInfo,
      code: codeBlock.code,
      cwd,
      threadId,
      messageId,
      fenceOffset: node?.position?.start?.offset,
      isStreaming,
      isUserVariant,
      insideInlineVisual,
      renderInlineVisual,
    });
    if (specialVisual.handled) {
      return specialVisual.element;
    }

    const fence = parseCodeFenceInfo(rawFenceInfo);
    const code = dedentCode(codeBlock.code);
    const blockStart = node?.position?.start?.offset ?? 0;
    const codeOffsetInSource = sourceText.indexOf(code, blockStart);
    const sourceOffset = codeOffsetInSource < 0 ? blockStart : codeOffsetInSource;
    const highlightedFallback = (
      <pre {...props}>
        <FindAwareCodeFallback code={code} sourceOffset={sourceOffset}>
          {children}
        </FindAwareCodeFallback>
      </pre>
    );
    const rendersDiagram = shouldRenderMermaidDiagram(fence, code, isStreaming, chatFindActive);

    return (
      <MarkdownCodeBlock
        code={code}
        fence={fence}
        direction={usesAutomaticBlockDirection ? "ltr" : undefined}
        defaultWrap={defaultWrapCode}
        allowWrap={!rendersDiagram}
      >
        <MarkdownCodeBlockContent
          code={code}
          fence={fence}
          diffThemeName={diffThemeName}
          resolvedTheme={resolvedTheme}
          isStreaming={isStreaming}
          chatFindActive={chatFindActive}
          sourceOffset={sourceOffset}
          highlightedFallback={highlightedFallback}
        />
      </MarkdownCodeBlock>
    );
  },
  code: function MarkdownInlineCode({ node, className, children, ...props }) {
    const {
      knownAbsoluteFilePaths,
      cwd,
      resolvedTheme,
      usesAutomaticBlockDirection,
      isInsideLink,
    } = useContext(MarkdownRenderContext)!;
    const sourceText = useContext(MarkdownSourceTextContext);
    if (!className && !isInsideLink) {
      const filePath = inlineCodeFilePath(nodeToPlainText(children));
      if (filePath) {
        const nodeStart = node?.position?.start?.offset ?? 0;
        const filePathOffset = sourceText.indexOf(filePath, nodeStart);
        const sourceOffset = filePathOffset < 0 ? nodeStart : filePathOffset;
        const findLabelProps = {
          label: <FindAwareMarkdownText text={filePath} sourceOffset={sourceOffset} />,
        };
        const knownTarget = resolveChatFileChipTarget(filePath, undefined, knownAbsoluteFilePaths);
        if (knownTarget) {
          return (
            <TechnicalBidiIsolate active={usesAutomaticBlockDirection}>
              <OpenableFileChip
                targetPath={knownTarget}
                theme={resolvedTheme}
                {...findLabelProps}
              />
            </TechnicalBidiIsolate>
          );
        }
        if (resolveMarkdownFileLinkTarget(filePath, cwd) && cwd) {
          return (
            <TechnicalBidiIsolate active={usesAutomaticBlockDirection}>
              <VerifiedWorkspaceFileChip
                rawReference={filePath}
                cwd={cwd}
                theme={resolvedTheme}
                {...findLabelProps}
              />
            </TechnicalBidiIsolate>
          );
        }
      }
    }
    return (
      <code className={className} {...props} dir={usesAutomaticBlockDirection ? "ltr" : undefined}>
        {children}
      </code>
    );
  },
  img: function MarkdownImage({ node: _node, src, alt: altProp, ...props }) {
    const { cwd, threadId, imageAttachmentIdsBySource, onImageExpand, isInsideLink } =
      useContext(MarkdownRenderContext)!;
    const alt = altProp ?? "";
    const restoredSrc = src ? restoreLiteralDollarPlaceholders(src) : "";
    const attachmentId = imageAttachmentIdsBySource.get(normalizeMarkdownImagePath(restoredSrc));
    if (attachmentId || isLocalImageMarkdownSrc(restoredSrc)) {
      return (
        <GeneratedMarkdownImage
          src={restoredSrc}
          alt={alt}
          cwd={cwd}
          threadId={threadId}
          attachmentId={attachmentId}
          onImageExpand={onImageExpand}
          isLinked={isInsideLink}
        />
      );
    }
    if (isLocalVideoMarkdownSrc(restoredSrc)) {
      return (
        <GeneratedMarkdownVideo
          src={restoredSrc}
          alt={alt}
          cwd={cwd}
          threadId={threadId}
          isLinked={isInsideLink}
        />
      );
    }
    if (!restoredSrc) {
      return null;
    }
    if (!onImageExpand) {
      return <RemoteMarkdownImage key={restoredSrc} {...props} src={restoredSrc} alt={alt} />;
    }
    const expandImage = (event: SyntheticEvent<HTMLImageElement>) => {
      event.preventDefault();
      onImageExpand(
        { images: [{ src: restoredSrc, name: alt || "Image" }], index: 0 },
        event.currentTarget,
      );
    };
    return (
      <RemoteMarkdownImage
        key={restoredSrc}
        {...props}
        src={restoredSrc}
        alt={alt}
        role="button"
        tabIndex={0}
        data-expandable-image=""
        onClick={expandImage}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") expandImage(event);
        }}
      />
    );
  },
  li: function MarkdownListItem({ node, children, ...props }) {
    const isTaskItem =
      typeof props.className === "string" && props.className.includes("task-list-item");
    const sourceLine = node?.position?.start.line ?? null;
    if (!isTaskItem || sourceLine === null) {
      return <li {...props}>{children}</li>;
    }
    return (
      <li {...props}>
        <TaskItemSourceLineContext.Provider value={sourceLine}>
          {children}
        </TaskItemSourceLineContext.Provider>
      </li>
    );
  },
  input: function MarkdownInput({ node: _node, ...props }) {
    const { onTaskToggle } = useContext(MarkdownRenderContext)!;
    if (props.type === "checkbox") {
      return <MarkdownTaskCheckbox checked={props.checked === true} onTaskToggle={onTaskToggle} />;
    }
    return <input {...props} />;
  },
  // `Components` only models intrinsic tags, so these custom elements are typed separately and cast into the map.
  ...({
    [COMPOSER_CHIP_TAG_NAME]: function MarkdownComposerChip(props: {
      className?: string | undefined;
      [COMPOSER_CHIP_SEGMENT_ATTRIBUTE]?: string | undefined;
    }) {
      const { resolvedTheme, mentionReferences, usesAutomaticBlockDirection } =
        useContext(MarkdownRenderContext)!;
      return (
        <TechnicalBidiIsolate active={usesAutomaticBlockDirection}>
          <ComposerChipElement
            serializedSegment={props[COMPOSER_CHIP_SEGMENT_ATTRIBUTE]}
            theme={resolvedTheme}
            mentionReferences={mentionReferences ?? []}
          />
        </TechnicalBidiIsolate>
      );
    },
    [TERMINAL_CONTEXT_CHIP_TAG_NAME]: function MarkdownTerminalChip(props: {
      [TERMINAL_CONTEXT_CHIP_INDEX_ATTRIBUTE]?: string | undefined;
    }) {
      const { terminalContexts, usesAutomaticBlockDirection } = useContext(MarkdownRenderContext)!;
      const rawIndex = props[TERMINAL_CONTEXT_CHIP_INDEX_ATTRIBUTE];
      const index = rawIndex === undefined ? Number.NaN : Number.parseInt(rawIndex, 10);
      const context = Number.isInteger(index) ? terminalContexts?.[index] : undefined;
      if (!context) {
        return null;
      }
      const tooltipText =
        context.body.length > 0 ? `${context.header}\n${context.body}` : context.header;
      return (
        <TechnicalBidiIsolate active={usesAutomaticBlockDirection}>
          <TerminalContextInlineChip label={context.header} tooltipText={tooltipText} />
        </TechnicalBidiIsolate>
      );
    },
    [CHAT_FIND_TEXT_TAG_NAME]: function MarkdownFindText(props: {
      children?: ReactNode;
      [CHAT_FIND_TEXT_START_ATTRIBUTE]?: string | undefined;
    }) {
      const rawSourceOffset = props[CHAT_FIND_TEXT_START_ATTRIBUTE];
      const sourceOffset =
        rawSourceOffset === undefined ? Number.NaN : Number.parseInt(rawSourceOffset, 10);
      const text = nodeToPlainText(props.children);
      if (!Number.isFinite(sourceOffset) || text.length === 0) {
        return <>{props.children}</>;
      }
      return <FindAwareMarkdownText text={text} sourceOffset={sourceOffset} />;
    },
  } as unknown as Components),
};

function stringArraysEqual(previous: readonly string[], next: readonly string[]): boolean {
  return previous.length === next.length && previous.every((value, index) => value === next[index]);
}

function buildImageAttachmentIdsBySource(
  imageAttachments: ReadonlyArray<ChatAttachment> | undefined,
  isUserVariant: boolean,
): Map<string, string> {
  const aliases = new Map<string, string>();
  if (!isUserVariant) {
    for (const attachment of imageAttachments ?? []) {
      if (attachment.type === "image" && attachment.sourcePath) {
        aliases.set(attachment.sourcePath, attachment.id);
      }
    }
  }
  return aliases;
}

function mergeKnownAbsoluteFilePaths(
  knownAbsoluteFilePathsProp: ReadonlyArray<string> | undefined,
  extractedAbsoluteFilePaths: ReadonlyArray<string>,
): string[] | undefined {
  if (
    (knownAbsoluteFilePathsProp === undefined || knownAbsoluteFilePathsProp.length === 0) &&
    extractedAbsoluteFilePaths.length === 0
  ) {
    return undefined;
  }
  return [...new Set([...(knownAbsoluteFilePathsProp ?? []), ...extractedAbsoluteFilePaths])];
}

function normalizeChatMarkdownText(
  isUserVariant: boolean,
  smoothedText: string,
  text: string,
  sourceText: string,
): { readonly text: string; readonly hasMath: boolean } {
  if (isUserVariant) return { text: smoothedText, hasMath: false };
  const repairedText =
    smoothedText === text
      ? sourceText
      : smoothedText.includes("|")
        ? repairMarkdownTableDelimiters(smoothedText)
        : smoothedText;
  if (repairedText.includes("$") || repairedText.includes("\\(") || repairedText.includes("\\[")) {
    return protectLiteralMarkdownDollars(repairedText);
  }
  return { text: repairedText, hasMath: false };
}

function buildMarkdownRemarkPlugins(
  isUserVariant: boolean,
  isUntrustedHtml: boolean,
  composerChipsRemarkPlugin: MarkdownRemarkPlugins[number] | null,
  activeMathPlugin: MathPluginsBundle | null,
  wikiLinkRoot: string | undefined,
  cwd: string | undefined,
): MarkdownRemarkPlugins {
  if (isUserVariant) {
    if (composerChipsRemarkPlugin) {
      return [...USER_MARKDOWN_REMARK_PLUGINS, composerChipsRemarkPlugin, remarkFindableText];
    }
    return DEFAULT_USER_MARKDOWN_REMARK_PLUGINS;
  }
  const basePlugins: MarkdownRemarkPlugins = activeMathPlugin
    ? [
        remarkGfm,
        activeMathPlugin.remarkMath,
        remarkGithubAlerts,
        remarkHtmlBreaks,
        remarkImageRows,
      ]
    : BASE_MARKDOWN_REMARK_PLUGINS;
  const wikiPlugins: MarkdownRemarkPlugins = isUntrustedHtml
    ? []
    : [[remarkWikiLinks, { root: wikiLinkRoot ?? cwd }]];
  return [...basePlugins, ...wikiPlugins, remarkFindableText];
}

function resolveActiveAuthoredHtmlPlugins(
  isUserVariant: boolean,
  parseHtml: boolean | "untrusted",
  isUntrustedHtml: boolean,
  authoredHtmlPlugins: AuthoredHtmlPluginsBundle | null,
): MarkdownRehypePlugins | null {
  if (isUserVariant || !parseHtml) return null;
  if (isUntrustedHtml) {
    return authoredHtmlPlugins?.untrusted ?? UNTRUSTED_URL_ENFORCEMENT_REHYPE_PLUGINS;
  }
  return authoredHtmlPlugins?.authored ?? null;
}

function buildMarkdownRehypePlugins(
  isUserVariant: boolean,
  activeAuthoredHtmlPlugins: MarkdownRehypePlugins | null,
  activeMathPlugin: MathPluginsBundle | null,
  usesAutomaticBlockDirection: boolean,
): MarkdownRehypePlugins {
  const mathAndLiteralRehype: MarkdownRehypePlugins = activeMathPlugin
    ? [
        [rehypeTableLayout, restoreLiteralDollarPlaceholders],
        activeMathPlugin.rehypeKatex,
        rehypeRestoreLiteralDollars,
      ]
    : BASE_MARKDOWN_REHYPE_PLUGINS;
  const basePlugins: MarkdownRehypePlugins = isUserVariant
    ? USER_MARKDOWN_REHYPE_PLUGINS
    : activeAuthoredHtmlPlugins
      ? [...activeAuthoredHtmlPlugins, ...mathAndLiteralRehype]
      : mathAndLiteralRehype;
  return usesAutomaticBlockDirection ? [...basePlugins, rehypeBidiBlockDirection] : basePlugins;
}

function resolveHtmlCacheScopeKey(
  isUserVariant: boolean,
  parseHtml: boolean | "untrusted",
  isUntrustedHtml: boolean,
  authoredHtmlPlugins: AuthoredHtmlPluginsBundle | null,
): number {
  if (isUserVariant || !parseHtml) return 0;
  if (isUntrustedHtml) return authoredHtmlPlugins ? 2 : 3;
  return authoredHtmlPlugins ? 1 : 0;
}

function resolveParseCacheScope(input: {
  readonly shareParseProp: boolean | undefined;
  readonly isStreaming: boolean;
  readonly hasCustomComposerChips: boolean;
  readonly isUserVariant: boolean;
  readonly usesAutomaticBlockDirection: boolean;
  readonly htmlCacheScopeKey: number;
  readonly hasActiveMathPlugin: boolean;
  readonly wikiLinkRoot: string | undefined;
  readonly cwd: string | undefined;
}): string | null {
  if (!input.shareParseProp || input.isStreaming || input.hasCustomComposerChips) {
    return null;
  }
  if (input.isUserVariant) {
    return `u:${input.usesAutomaticBlockDirection ? 1 : 0}`;
  }
  return `${input.htmlCacheScopeKey}${input.hasActiveMathPlugin ? 1 : 0}${input.usesAutomaticBlockDirection ? 1 : 0}:${input.wikiLinkRoot ?? input.cwd ?? ""}`;
}

function useLazyMarkdownPlugins(
  needsMathPlugins: boolean,
  parseHtml: boolean | "untrusted",
  isUserVariant: boolean,
) {
  const [mathPlugins, setMathPlugins] = useState<MathPluginsBundle | null>(() => cachedMathPlugins);
  const [authoredHtmlPlugins, setAuthoredHtmlPlugins] = useState<AuthoredHtmlPluginsBundle | null>(
    () => cachedAuthoredHtmlPlugins,
  );
  useEffect(() => {
    if (!needsMathPlugins || mathPlugins !== null) return;
    let cancelled = false;
    void loadMathPlugins().then((loaded) => {
      if (!cancelled) setMathPlugins(loaded);
    });
    return () => {
      cancelled = true;
    };
  }, [needsMathPlugins, mathPlugins]);
  useEffect(() => {
    if (!parseHtml || isUserVariant || authoredHtmlPlugins !== null) return;
    let cancelled = false;
    void loadAuthoredHtmlPlugins().then((loaded) => {
      if (!cancelled) setAuthoredHtmlPlugins(loaded);
    });
    return () => {
      cancelled = true;
    };
  }, [parseHtml, isUserVariant, authoredHtmlPlugins]);
  return { mathPlugins, authoredHtmlPlugins };
}

function shouldRepairSourceTextNow(
  isUserVariant: boolean,
  text: string,
  isStreaming: boolean,
  smoothedText: string,
  normalizedFindQuery: string,
): boolean {
  return (
    !isUserVariant &&
    text.includes("|") &&
    (!isStreaming || smoothedText === text || normalizedFindQuery.length > 0)
  );
}

function hasCustomUserComposerChips(
  isUserVariant: boolean,
  mentionReferences: ReadonlyArray<ProviderMentionReference> | undefined,
  terminalContexts: ReadonlyArray<ParsedTerminalContextEntry> | undefined,
): boolean {
  return (
    isUserVariant && ((mentionReferences?.length ?? 0) > 0 || (terminalContexts?.length ?? 0) > 0)
  );
}

function resolveCurrentSourceText(
  isUserVariant: boolean,
  text: string,
  needsSourceRepairNow: boolean,
  sourceText: string,
): string {
  if (isUserVariant || !text.includes("|")) return text;
  return needsSourceRepairNow ? sourceText : repairMarkdownTableDelimiters(text);
}

function ChatMarkdown({
  text,
  cwd,
  threadId,
  messageId,
  previewVideoLinks,
  imageAttachments,
  directionMode: directionModeProp,
  wikiLinkRoot,
  isStreaming: isStreamingProp,
  defaultWrapCode: defaultWrapCodeProp,
  className: classNameProp,
  style,
  onImageExpand,
  findQuery: findQueryProp,
  findActiveRange: findActiveRangeProp,
  onTaskToggle,
  knownAbsoluteFilePaths: knownAbsoluteFilePathsProp,
  variant: variantProp,
  mentionReferences,
  terminalContexts,
  onOpenThread,
  renderThreadLink,
  parseHtml: parseHtmlProp,
  shareParse: shareParseProp,
}: ChatMarkdownProps) {
  // Defaults go in the body: destructuring defaults make React Compiler 1.0.0 bail on the component (BuildHIR AssignmentPattern).
  const isStreaming = Boolean(isStreamingProp);
  const defaultWrapCode = Boolean(defaultWrapCodeProp);
  const className = classNameProp ?? "text-chat leading-relaxed";
  const usesAutomaticBlockDirection = directionModeProp === "auto-blocks";
  const parseHtml = parseHtmlProp ?? false;
  const isUntrustedHtml = parseHtml === "untrusted";
  const findQuery = findQueryProp ?? "";
  const findActiveRange = findActiveRangeProp ?? null;
  const isUserVariant = variantProp === "user";
  const splitBlocks = isStreaming && !isUserVariant && !parseHtml;
  const textDirection = useMemo(
    () => (usesAutomaticBlockDirection ? resolveMarkdownTextDirection(text) : undefined),
    [text, usesAutomaticBlockDirection],
  );
  const { resolvedTheme } = useTheme();
  const diffThemeName = resolveDiffThemeName(resolvedTheme);
  const imageAttachmentIdsBySource = useMemo(
    () => buildImageAttachmentIdsBySource(imageAttachments, isUserVariant),
    [imageAttachments, isUserVariant],
  );
  const smoothedText = useSmoothStreamedText(text, isStreaming);
  // A fresh array per streamed token would rebuild the render context and re-render every link and code node.
  const extractedAbsoluteFilePaths = useStableValue(
    useMemo(() => extractAbsoluteFilesystemPaths(smoothedText), [smoothedText]),
    stringArraysEqual,
  );
  const knownAbsoluteFilePaths = useMemo(
    () => mergeKnownAbsoluteFilePaths(knownAbsoluteFilePathsProp, extractedAbsoluteFilePaths),
    [extractedAbsoluteFilePaths, knownAbsoluteFilePathsProp],
  );
  const normalizedFindQuery = normalizeFindQuery(findQuery);
  const needsSourceRepairNow = shouldRepairSourceTextNow(
    isUserVariant,
    text,
    isStreaming,
    smoothedText,
    normalizedFindQuery,
  );
  const sourceText = useMemo(
    () => (needsSourceRepairNow ? repairMarkdownTableDelimiters(text) : text),
    [needsSourceRepairNow, text],
  );
  const normalizedMarkdown = useMemo(
    () => normalizeChatMarkdownText(isUserVariant, smoothedText, text, sourceText),
    [isUserVariant, smoothedText, text, sourceText],
  );
  const { text: renderedText, hasMath: needsMathPlugins } = normalizedMarkdown;
  const { mathPlugins, authoredHtmlPlugins } = useLazyMarkdownPlugins(
    needsMathPlugins,
    parseHtml,
    isUserVariant,
  );
  const findSourceText = normalizedFindQuery.length > 0 ? sourceText : "";
  const readSourceText = useStableCallback(() =>
    resolveCurrentSourceText(isUserVariant, text, needsSourceRepairNow, sourceText),
  );
  const hasCustomComposerChips = hasCustomUserComposerChips(
    isUserVariant,
    mentionReferences,
    terminalContexts,
  );
  const composerChipsRemarkPlugin = useMemo(
    () =>
      hasCustomComposerChips
        ? createComposerChipsRemarkPlugin(
            mentionReferences ?? [],
            (terminalContexts ?? []).map((context, index) => ({
              label: formatInlineTerminalContextLabel(context.header),
              index,
            })),
          )
        : null,
    [hasCustomComposerChips, mentionReferences, terminalContexts],
  );
  const activeMathPlugin = needsMathPlugins ? mathPlugins : null;
  const remarkPlugins = useMemo<MarkdownRemarkPlugins>(
    () =>
      buildMarkdownRemarkPlugins(
        isUserVariant,
        isUntrustedHtml,
        composerChipsRemarkPlugin,
        activeMathPlugin,
        wikiLinkRoot,
        cwd,
      ),
    [
      isUserVariant,
      isUntrustedHtml,
      composerChipsRemarkPlugin,
      activeMathPlugin,
      wikiLinkRoot,
      cwd,
    ],
  );
  const activeAuthoredHtmlPlugins = resolveActiveAuthoredHtmlPlugins(
    isUserVariant,
    parseHtml,
    isUntrustedHtml,
    authoredHtmlPlugins,
  );
  const rehypePlugins = useMemo<MarkdownRehypePlugins>(
    () =>
      buildMarkdownRehypePlugins(
        isUserVariant,
        activeAuthoredHtmlPlugins,
        activeMathPlugin,
        usesAutomaticBlockDirection,
      ),
    [isUserVariant, activeAuthoredHtmlPlugins, activeMathPlugin, usesAutomaticBlockDirection],
  );
  const htmlCacheScopeKey = resolveHtmlCacheScopeKey(
    isUserVariant,
    parseHtml,
    isUntrustedHtml,
    authoredHtmlPlugins,
  );
  const parseCacheScope = resolveParseCacheScope({
    shareParseProp,
    isStreaming,
    hasCustomComposerChips,
    isUserVariant,
    usesAutomaticBlockDirection,
    htmlCacheScopeKey,
    hasActiveMathPlugin: activeMathPlugin !== null,
    wikiLinkRoot,
    cwd,
  });
  const rootRef = useRef<HTMLDivElement | null>(null);
  const hadFindHighlightRef = useRef(false);
  useLayoutEffect(() => {
    const hasFind = normalizedFindQuery.length > 0 || findActiveRange !== null;
    if (!hasFind && !hadFindHighlightRef.current) return;
    hadFindHighlightRef.current = hasFind;
    applyActiveChatFindMatch(rootRef.current, findActiveRange);
  }, [findActiveRange, normalizedFindQuery, renderedText]);
  const renderContext = useMemo<MarkdownRenderContextValue>(
    () => ({
      isInsideLink: false,
      previewVideoLinks: !isUserVariant && !!previewVideoLinks,
      cwd,
      threadId,
      messageId,
      imageAttachmentIdsBySource,
      knownAbsoluteFilePaths,
      diffThemeName,
      isStreaming,
      defaultWrapCode,
      isUserVariant,
      usesAutomaticBlockDirection,
      mentionReferences,
      onImageExpand,
      onOpenThread,
      renderThreadLink,
      onTaskToggle,
      resolvedTheme,
      terminalContexts,
    }),
    [
      cwd,
      threadId,
      messageId,
      previewVideoLinks,
      imageAttachmentIdsBySource,
      knownAbsoluteFilePaths,
      diffThemeName,
      isStreaming,
      defaultWrapCode,
      isUserVariant,
      usesAutomaticBlockDirection,
      mentionReferences,
      onImageExpand,
      onOpenThread,
      renderThreadLink,
      onTaskToggle,
      resolvedTheme,
      terminalContexts,
    ],
  );

  return (
    <div
      ref={rootRef}
      className={`chat-markdown ${isUserVariant ? "chat-markdown--user " : ""}w-full min-w-0 ${className} text-foreground`}
      {...(usesAutomaticBlockDirection ? { "data-direction-mode": "auto-blocks" } : {})}
      dir={textDirection}
      style={style}
    >
      <ChatFindRenderProvider
        query={findQuery}
        sourceText={findSourceText}
        activeRange={findActiveRange}
      >
        <MarkdownRenderContext.Provider value={renderContext}>
          <MarkdownSourceTextContext.Provider value={findSourceText}>
            <MarkdownSourceTextReaderContext.Provider value={readSourceText}>
              <ParsedMarkdown
                text={renderedText}
                splitBlocks={splitBlocks}
                remarkPlugins={remarkPlugins}
                rehypePlugins={rehypePlugins}
                components={MARKDOWN_COMPONENTS}
                parseCacheScope={parseCacheScope}
              />
            </MarkdownSourceTextReaderContext.Provider>
          </MarkdownSourceTextContext.Provider>
        </MarkdownRenderContext.Provider>
      </ChatFindRenderProvider>
    </div>
  );
}

export default memo(ChatMarkdown);
