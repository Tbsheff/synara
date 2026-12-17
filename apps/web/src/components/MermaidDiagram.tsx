// FILE: MermaidDiagram.tsx
// Purpose: Render a settled Mermaid fence as a passive SVG image.
// Layer: Web markdown presentation component
// Exports: default MermaidDiagram

// Mermaid stays in this lazy chunk; ordinary markdown never loads its renderers.
import mermaid from "mermaid";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "~/i18n";
import { LRUCache } from "../lib/lruCache";
import { MAX_MERMAID_DIAGRAM_LENGTH } from "../lib/syntaxHighlightingLimits";
import { settleAfter } from "../lib/settle";

// Mermaid keeps its configuration in module state, so initialization and rendering
// run through one queue; two diagrams with different themes must not exchange them.
let renderQueue: Promise<void> = Promise.resolve();
let nextDiagramId = 0;

function allocateMermaidDiagramId(): string {
  nextDiagramId += 1;
  return `synara-mermaid-${nextDiagramId}`;
}

type MermaidTheme = "light" | "dark";

interface DiagramImage {
  code: string;
  theme: MermaidTheme;
  url: string;
  widthEm: number;
  aspectRatio: number | undefined;
  title: string;
}

const MERMAID_CACHE_MAX_ENTRIES = 64;
const MERMAID_CACHE_MAX_BYTES = 6 * 1024 * 1024;
const mermaidImageCache = new LRUCache<DiagramImage>(
  MERMAID_CACHE_MAX_ENTRIES,
  MERMAID_CACHE_MAX_BYTES,
);

function readMermaidFontKey(): string {
  if (typeof document === "undefined") return "";
  const style = document.documentElement?.style;
  return `${style?.getPropertyValue?.("--theme-font-ui-family") ?? ""}:${style?.getPropertyValue?.("--app-font-size-ui") ?? ""}`;
}

function mermaidCacheKey(theme: MermaidTheme, code: string): string {
  return `${theme}:${readMermaidFontKey()}:${code}`;
}

// Mermaid loads images during layout, before we turn the SVG into a passive image.
// Keep diagrams with image URLs as source. Embedded sequence icons reference
// symbols inside the diagram instead of loading an image.
function hasImageSource(type: string, db: unknown): boolean {
  if (typeof db !== "object" || db === null) {
    return false;
  }
  if (type === "sequence") {
    const sequenceDb = db as {
      getActors?: () => ReadonlyMap<string, { properties?: { icon?: unknown } }>;
    };
    return (
      typeof sequenceDb.getActors === "function" &&
      Array.from(sequenceDb.getActors().values()).some(({ properties }) => {
        const icon = properties?.icon;
        return typeof icon === "string" && icon.length > 0 && !icon.trimStart().startsWith("@");
      })
    );
  }
  if (type === "flowchart-v2" || type === "flowchart-elk") {
    const flowchartDb = db as { getVertices?: () => ReadonlyMap<string, { img?: string }> };
    return (
      typeof flowchartDb.getVertices === "function" &&
      Array.from(flowchartDb.getVertices().values()).some((vertex) => Boolean(vertex.img))
    );
  }
  return false;
}

export default function MermaidDiagram({
  code,
  theme,
  fallback,
}: {
  code: string;
  theme: MermaidTheme;
  fallback: ReactNode;
}) {
  const { t } = useTranslation();
  const fallbackTitle = t("chat:mermaidDiagram");
  const hostRef = useRef<HTMLDivElement>(null);
  const fallbackTitleRef = useRef(fallbackTitle);
  useEffect(() => {
    fallbackTitleRef.current = fallbackTitle;
  }, [fallbackTitle]);
  const [image, setImage] = useState<DiagramImage | null>(null);
  const [visible, setVisible] = useState(false);

  // Mermaid layout is main-thread work. Wait until the card is near the viewport
  // so a collapsed card or a long transcript does not render off-screen diagrams.
  useEffect(() => {
    const node = hostRef.current;
    if (!node || typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: "200px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const cacheKey = mermaidCacheKey(theme, code);
  const cachedImage = visible ? mermaidImageCache.get(cacheKey) : null;

  useEffect(() => {
    if (
      !visible ||
      cachedImage !== null ||
      !code.trim() ||
      code.length > MAX_MERMAID_DIAGRAM_LENGTH
    ) {
      return;
    }
    let cancelled = false;

    const renderDiagram = async () => {
      const host = hostRef.current;
      if (cancelled || !host) {
        return;
      }
      const existing = mermaidImageCache.get(cacheKey);
      if (existing) {
        setImage(existing);
        return;
      }
      const style = getComputedStyle(host);
      const fontSize = Number.parseFloat(style.fontSize) || 16;
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: "strict",
        theme: theme === "dark" ? "dark" : "default",
        fontFamily: style.fontFamily,
        fontSize,
        htmlLabels: false,
        layout: "elk",
        flowchart: { htmlLabels: false },
        maxTextSize: MAX_MERMAID_DIAGRAM_LENGTH,
        maxEdges: 500,
        suppressErrorRendering: true,
        // Diagram directives and frontmatter cannot override application-owned
        // settings: themes, layout, sanitizer options or resource limits. The root
        // htmlLabels key is not part of defaultConfig, so it is named explicitly.
        secure: [...Object.keys(mermaid.mermaidAPI.defaultConfig), "htmlLabels"],
      });
      const parsed = await mermaid.mermaidAPI.getDiagramFromText(code);
      if (cancelled || hasImageSource(parsed.type, parsed.db)) {
        return;
      }
      const container = document.createElement("div");
      container.setAttribute("aria-hidden", "true");
      Object.assign(container.style, {
        position: "fixed",
        left: "-100000px",
        top: "0",
        visibility: "hidden",
        pointerEvents: "none",
      });
      document.body.append(container);
      await settleAfter(
        async () => {
          const { svg } = await mermaid.render(allocateMermaidDiagramId(), code, container);
          if (cancelled) {
            return;
          }
          const svgDocument = new DOMParser().parseFromString(svg, "image/svg+xml");
          const root = svgDocument.documentElement;
          const viewBoxParts = root.getAttribute("viewBox")?.trim().split(/\s+/);
          const width = Number(viewBoxParts?.[2]);
          const height = Number(viewBoxParts?.[3]);
          if (root.localName !== "svg" || !Number.isFinite(width) || width <= 0) {
            return;
          }
          const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
          const rendered: DiagramImage = {
            code,
            theme,
            url: dataUrl,
            widthEm: width / fontSize,
            aspectRatio: Number.isFinite(height) && height > 0 ? width / height : undefined,
            title: root.querySelector("title")?.textContent?.trim() || fallbackTitleRef.current,
          };
          mermaidImageCache.set(cacheKey, rendered, dataUrl.length * 2);
          setImage(rendered);
        },
        () => {
          container.remove();
        },
      );
    };

    // A parse or render failure keeps the copyable source and must not poison the queue.
    renderQueue = renderQueue.then(renderDiagram).catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [cacheKey, cachedImage, code, theme, visible]);

  const currentImage =
    cachedImage ?? (image?.code === code && image.theme === theme ? image : null);
  return (
    <div ref={hostRef}>
      {currentImage ? (
        <div className="flex justify-center p-3">
          {/* An SVG image is passive: no injected DOM, click handlers or scripts. */}
          <img
            src={currentImage.url}
            alt={currentImage.title}
            className="block h-auto max-w-full"
            style={{
              width: `${currentImage.widthEm}em`,
              ...(currentImage.aspectRatio ? { aspectRatio: currentImage.aspectRatio } : {}),
            }}
            onError={() => setImage(null)}
          />
        </div>
      ) : (
        fallback
      )}
    </div>
  );
}
