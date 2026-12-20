import { useRef, useState } from "react";
import { createPortal } from "react-dom";

import ChatMarkdown from "~/components/ChatMarkdown";
import { ExpandedImageOverlay } from "~/components/chat/ExpandedImageOverlay";
import type { ExpandedImagePreview } from "~/components/chat/ExpandedImagePreview";
import { useExpandedImagePreview } from "~/components/chat/useExpandedImagePreview";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "~/components/ui/collapsible";
import { DisclosureChevron } from "~/components/ui/DisclosureChevron";
import { cn } from "~/lib/utils";
import {
  preparePullRequestMarkdown,
  splitPullRequestMarkdownSections,
  type PullRequestMarkdownSection,
} from "./pullRequestMarkdown.logic";
import { PR_BODY_TEXT_CLASS_NAME, PR_META_TEXT_CLASS_NAME } from "./pullRequestText";

type ImageExpandHandler = (preview: ExpandedImagePreview, sourceImage?: HTMLImageElement) => void;

function PullRequestMarkdownSections({
  sections,
  cwd,
  onImageExpand,
  className,
  defaultWrapCode,
}: {
  sections: ReadonlyArray<PullRequestMarkdownSection>;
  cwd: string | undefined;
  onImageExpand: ImageExpandHandler;
  className: string;
  defaultWrapCode: boolean;
}) {
  return (
    <>
      {sections.map((section, index) =>
        section.kind === "markdown" ? (
          <ChatMarkdown
            // oxlint-disable-next-line no-array-index-key
            key={index}
            text={section.text}
            cwd={cwd}
            isStreaming={false}
            parseHtml="untrusted"
            onImageExpand={onImageExpand}
            defaultWrapCode={defaultWrapCode}
            className={className}
          />
        ) : (
          <DetailsSection
            // oxlint-disable-next-line no-array-index-key
            key={index}
            summary={section.summary}
            body={section.body}
            cwd={cwd}
            onImageExpand={onImageExpand}
            defaultWrapCode={defaultWrapCode}
            className={className}
          />
        ),
      )}
    </>
  );
}

function DetailsSection({
  summary,
  body,
  cwd,
  onImageExpand,
  className,
  defaultWrapCode,
}: {
  defaultWrapCode: boolean;
  summary: string;
  body: string;
  cwd: string | undefined;
  onImageExpand: ImageExpandHandler;
  className: string;
}) {
  const [open, setOpen] = useState(false);
  const nestedSections = body ? splitPullRequestMarkdownSections(body) : [];
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="my-2">
      <CollapsibleTrigger
        className={cn(
          PR_META_TEXT_CLASS_NAME,
          "flex items-center gap-1 rounded px-1 py-0.5 text-left font-medium text-muted-foreground transition-colors hover:text-foreground",
        )}
      >
        <DisclosureChevron open={open} />
        <span>{summary}</span>
      </CollapsibleTrigger>
      <CollapsiblePanel>
        <div className="mt-1 border-l border-border pl-3">
          {nestedSections.length > 0 ? (
            <PullRequestMarkdownSections
              sections={nestedSections}
              cwd={cwd}
              onImageExpand={onImageExpand}
              defaultWrapCode={defaultWrapCode}
              className={className}
            />
          ) : null}
        </div>
      </CollapsiblePanel>
    </Collapsible>
  );
}

export function PullRequestMarkdown({
  text,
  fallback,
  cwd,
  appearance,
}: {
  text: string;
  fallback: string;
  cwd: string | undefined;
  appearance?: "default" | "page" | "dock";
}) {
  const dock = appearance === "dock";
  const proseClassName = cn(
    "pull-request-prose",
    appearance === "page" && "pull-request-prose--page",
    dock && "pull-request-prose--dock",
    PR_BODY_TEXT_CLASS_NAME,
  );
  const containerRef = useRef<HTMLDivElement>(null);
  const { expandedImage, setExpandedImage, closeExpandedImage, navigateExpandedImage } =
    useExpandedImagePreview();
  const expandImage: ImageExpandHandler = (preview, sourceImage) => {
    const elements = Array.from(
      containerRef.current?.querySelectorAll<HTMLImageElement>("img[data-expandable-image]") ?? [],
    );
    const index = sourceImage ? elements.indexOf(sourceImage) : -1;
    const images = elements.map((image) => ({
      src: image.getAttribute("src") ?? "",
      name: image.alt || "Image",
    }));
    setExpandedImage(index < 0 ? preview : { images, index });
  };
  const sections = splitPullRequestMarkdownSections(preparePullRequestMarkdown(text));
  if (sections.length === 0) {
    return (
      <ChatMarkdown text={fallback} cwd={cwd} isStreaming={false} className={proseClassName} />
    );
  }
  return (
    <div ref={containerRef}>
      <PullRequestMarkdownSections
        sections={sections}
        cwd={cwd}
        onImageExpand={expandImage}
        defaultWrapCode={dock}
        className={proseClassName}
      />
      {expandedImage
        ? createPortal(
            <ExpandedImageOverlay
              expandedImage={expandedImage}
              onClose={closeExpandedImage}
              onNavigate={navigateExpandedImage}
            />,
            document.body,
          )
        : null}
    </div>
  );
}
