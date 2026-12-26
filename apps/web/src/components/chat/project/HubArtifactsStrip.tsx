import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { ArtifactThumbnail } from "~/components/artifacts/ArtifactThumbnail";
import { FileEntryIcon } from "~/components/chat/FileEntryIcon";
import { useLocalImagePreview } from "~/components/LocalImagePreview";
import { IconButton } from "~/components/ui/icon-button";
import { useTranslation } from "~/i18n";
import { ChevronLeftIcon, ChevronRightIcon } from "~/lib/icons";
import { projectReadFileQueryOptions } from "~/lib/projectReactQuery";
import { formatRelativeTime } from "~/lib/relativeTime";
import { cn } from "~/lib/utils";

import { hubArtifactTextExcerpt, type HubArtifact } from "./hubArtifacts.logic";

function ArtifactIconPreview({ artifact }: { readonly artifact: HubArtifact }) {
  return (
    <span className="absolute inset-0 grid place-items-center text-muted-foreground">
      <FileEntryIcon pathValue={artifact.relativePath} kind="file" className="size-5" />
    </span>
  );
}

function ArtifactImagePreview({
  artifact,
  root,
}: {
  readonly artifact: HubArtifact;
  readonly root: string;
}) {
  const { status, imgProps } = useLocalImagePreview({
    src: artifact.relativePath,
    cwd: root,
    cacheKey: artifact.modifiedAt,
  });
  if (status === "error") return <ArtifactIconPreview artifact={artifact} />;
  return (
    <>
      <img {...imgProps} alt="" className="absolute inset-0 size-full object-cover" />
      <span
        aria-hidden
        className="pointer-events-none absolute inset-0 rounded-t-[inherit] ring-1 ring-inset ring-black/10 dark:ring-white/10"
      />
    </>
  );
}

function ArtifactFilePreview({
  artifact,
  root,
}: {
  readonly artifact: HubArtifact;
  readonly root: string;
}) {
  const file = useQuery(
    projectReadFileQueryOptions({ cwd: root, relativePath: artifact.relativePath }),
  );
  const { refetch } = file;
  const shownVersionRef = useRef(artifact.modifiedAt);
  useEffect(() => {
    if (shownVersionRef.current === artifact.modifiedAt) return;
    shownVersionRef.current = artifact.modifiedAt;
    void refetch();
  }, [artifact.modifiedAt, refetch]);
  const contents = file.data?.contents;
  if (!contents) return <ArtifactIconPreview artifact={artifact} />;
  if (artifact.previewKind === "html") {
    return <ArtifactThumbnail title={artifact.name} html={contents} />;
  }
  return (
    <span className="absolute start-0 top-0 h-[180%] w-[180%] origin-top-left scale-[0.555556] overflow-hidden whitespace-pre-wrap p-3 text-start text-ui-xs leading-normal text-muted-foreground rtl:origin-top-right">
      {hubArtifactTextExcerpt(contents)}
    </span>
  );
}

function ArtifactPreview(props: { readonly artifact: HubArtifact; readonly root: string }) {
  if (props.artifact.previewKind === "image") return <ArtifactImagePreview {...props} />;
  if (props.artifact.previewKind === "icon") return <ArtifactIconPreview {...props} />;
  return <ArtifactFilePreview {...props} />;
}

function useStripScroll(itemCount: number) {
  const listRef = useRef<HTMLUListElement>(null);
  const [overflow, setOverflow] = useState({ before: false, after: false });
  const measure = () => {
    const list = listRef.current;
    if (!list) return;
    const offset = Math.abs(list.scrollLeft);
    const before = offset > 1;
    const after = offset + list.clientWidth < list.scrollWidth - 1;
    setOverflow((current) =>
      current.before === before && current.after === after ? current : { before, after },
    );
  };
  useEffect(() => {
    const list = listRef.current;
    if (!list || itemCount === 0) return;
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    return () => observer.disconnect();
  }, [itemCount]);
  const scrollPage = (direction: 1 | -1) => {
    const list = listRef.current;
    if (!list) return;
    const inlineDirection = getComputedStyle(list).direction === "rtl" ? -direction : direction;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    list.scrollBy({
      left: inlineDirection * list.clientWidth * 0.8,
      behavior: reduceMotion ? "auto" : "smooth",
    });
  };
  return { listRef, overflow, measure, scrollPage };
}

function resolveStripFadeMask(overflow: {
  readonly before: boolean;
  readonly after: boolean;
}): string | undefined {
  if (overflow.before && overflow.after) {
    return "linear-gradient(to right, transparent, black 16px, black calc(100% - 24px), transparent)";
  }
  if (overflow.after) {
    return "linear-gradient(to right, black calc(100% - 24px), transparent)";
  }
  if (overflow.before) {
    return "linear-gradient(to right, transparent, black 16px)";
  }
  return undefined;
}

export function HubArtifactsStrip({
  root,
  artifacts,
  isNew,
  onOpen,
}: {
  readonly root: string | null;
  readonly artifacts: readonly HubArtifact[];
  readonly isNew: (artifact: HubArtifact) => boolean;
  readonly onOpen: (artifact: HubArtifact) => void;
}) {
  const { t, formatLocale } = useTranslation();
  const { listRef, overflow, measure, scrollPage } = useStripScroll(artifacts.length);
  if (root === null || artifacts.length === 0) return null;
  const scrollable = overflow.before || overflow.after;
  const maskImage = resolveStripFadeMask(overflow);
  return (
    <section
      aria-label={t("workspace:hubArtifacts")}
      data-testid="hub-artifacts-strip"
      className="flex min-w-0 flex-col gap-1.5"
    >
      <div className="flex min-h-7 items-center justify-between gap-2 px-2.5">
        <p className="flex items-center gap-1.5 text-ui-sm font-normal text-muted-foreground">
          <span>{t("workspace:hubArtifacts")}</span>
          <span aria-hidden>·</span>
          <span className="tabular-nums">{artifacts.length}</span>
        </p>
        {scrollable ? (
          <div className="flex shrink-0 items-center gap-0.5">
            <IconButton
              type="button"
              size="icon-xs"
              variant="chrome"
              label={t("workspace:hubPreviousArtifacts")}
              disabled={!overflow.before}
              onClick={() => scrollPage(-1)}
            >
              <ChevronLeftIcon className="size-3.5 rtl:-scale-x-100" aria-hidden />
            </IconButton>
            <IconButton
              type="button"
              size="icon-xs"
              variant="chrome"
              label={t("workspace:hubNextArtifacts")}
              disabled={!overflow.after}
              onClick={() => scrollPage(1)}
            >
              <ChevronRightIcon className="size-3.5 rtl:-scale-x-100" aria-hidden />
            </IconButton>
          </div>
        ) : null}
      </div>
      <ul
        ref={listRef}
        onScroll={measure}
        style={maskImage ? { maskImage, WebkitMaskImage: maskImage } : undefined}
        className="flex min-w-0 snap-x gap-2.5 overflow-x-auto overscroll-x-contain px-0.5 py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {artifacts.map((artifact) => {
          const fresh = isNew(artifact);
          return (
            <li key={artifact.relativePath} className="w-44 shrink-0 snap-start">
              <button
                type="button"
                data-testid="hub-artifact"
                data-interactive="true"
                aria-label={t(
                  fresh ? "workspace:hubOpenNewArtifact" : "workspace:hubOpenArtifact",
                  { value0: artifact.name },
                )}
                title={artifact.name}
                onClick={() => onOpen(artifact)}
                className={cn(
                  "hub-card flex w-full cursor-pointer flex-col overflow-hidden rounded-xl text-start",
                  "focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring",
                  "motion-safe:active:scale-[0.97] motion-reduce:transition-none",
                )}
              >
                <span
                  aria-hidden
                  className="relative block h-18 w-full overflow-hidden border-b border-[var(--app-surface-divider)] bg-[var(--color-background-elevated-secondary)]"
                >
                  <ArtifactPreview artifact={artifact} root={root} />
                </span>
                <span className="flex min-w-0 flex-col gap-0.5 px-2.5 py-2">
                  <span className="min-w-0 truncate text-ui-sm font-medium leading-snug text-foreground">
                    {artifact.name}
                  </span>
                  <span className="flex min-w-0 items-center gap-1.5 text-ui-xs leading-none tabular-nums text-muted-foreground">
                    <span>{formatRelativeTime(artifact.modifiedAt, undefined, formatLocale)}</span>
                    {fresh ? (
                      <>
                        <span aria-hidden>·</span>
                        <span
                          data-testid="hub-artifact-new"
                          className="inline-flex items-center gap-1 font-medium text-[var(--project-blue)]"
                        >
                          <span
                            aria-hidden
                            className="size-1.5 shrink-0 rounded-full bg-[var(--project-blue)]"
                          />
                          <span>{t("workspace:hubArtifactNew")}</span>
                        </span>
                      </>
                    ) : null}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
