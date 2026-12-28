import type { ProjectId } from "@synara/contracts";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { HubIconButton } from "~/components/hub/HubIconButton";
import { HubMenuPopup } from "~/components/hub/HubMenuPopup";
import { Menu, MenuItem, MenuSeparator, MenuTrigger } from "~/components/ui/menu";
import { toastManager } from "~/components/ui/toast";
import { useCopyPathToClipboard } from "~/hooks/useCopyToClipboard";
import { useTranslation } from "~/i18n";
import { ChevronLeftIcon, ChevronRightIcon, CopyIcon, EllipsisIcon, DeleteIcon } from "~/lib/icons";
import { readNativeApi } from "~/nativeApi";

import { HubArtifactPreview } from "./HubArtifactPreview";
import type { HubArtifact } from "./hubArtifacts.logic";
import { HubThreadsSection } from "./HubThreadsSection";
import { formatHubDate } from "./hubThreads.logic";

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

function resolveStripFade({ before, after }: { before: boolean; after: boolean }) {
  if (!before && !after) return undefined;
  const start = before ? "transparent 36px, black 56px" : "black 0";
  const end = after ? "black calc(100% - 56px), transparent calc(100% - 36px)" : "black 100%";
  return `linear-gradient(to right, ${start}, ${end})`;
}

export function HubArtifactsStrip({
  projectId,
  root,
  artifacts,
  isNew,
  open,
  onToggle,
  onOpen,
}: {
  readonly projectId: ProjectId;
  readonly root: string | null;
  readonly artifacts: readonly HubArtifact[];
  readonly isNew: (artifact: HubArtifact) => boolean;
  readonly open: boolean;
  readonly onToggle: () => void;
  readonly onOpen: (artifact: HubArtifact) => void;
}) {
  const { t } = useTranslation();
  if (root === null || artifacts.length === 0) return null;
  return (
    <HubThreadsSection
      id="artifacts"
      testId="hub-artifacts-strip"
      label={t("workspace:hubArtifacts")}
      open={open}
      onToggle={onToggle}
    >
      <HubArtifactCards
        projectId={projectId}
        root={root}
        artifacts={artifacts}
        isNew={isNew}
        onOpen={onOpen}
      />
    </HubThreadsSection>
  );
}

function HubArtifactCards({
  projectId,
  root,
  artifacts,
  isNew,
  onOpen,
}: {
  readonly projectId: ProjectId;
  readonly root: string;
  readonly artifacts: readonly HubArtifact[];
  readonly isNew: (artifact: HubArtifact) => boolean;
  readonly onOpen: (artifact: HubArtifact) => void;
}) {
  const { t } = useTranslation();
  const { listRef, overflow, measure, scrollPage } = useStripScroll(artifacts.length);
  const fade = resolveStripFade(overflow);
  return (
    <div className="relative pt-0.5">
      <ul
        ref={listRef}
        onScroll={measure}
        style={fade ? { maskImage: fade } : undefined}
        className="flex min-w-0 snap-x scroll-px-5 gap-3 overflow-x-auto overscroll-x-contain px-5 pt-3 pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {artifacts.map((artifact) => (
          <li key={artifact.relativePath} className="shrink-0 snap-start">
            <HubArtifactCard
              projectId={projectId}
              root={root}
              artifact={artifact}
              fresh={isNew(artifact)}
              onOpen={onOpen}
            />
          </li>
        ))}
      </ul>
      {overflow.before ? (
        <HubIconButton
          label={t("workspace:hubPreviousArtifacts")}
          className="absolute! start-2 top-[50px]"
          onClick={() => scrollPage(-1)}
        >
          <ChevronLeftIcon
            className="size-[22px]! rtl:-scale-x-100"
            strokeWidth={1.65}
            aria-hidden
          />
        </HubIconButton>
      ) : null}
      {overflow.after ? (
        <HubIconButton
          label={t("workspace:hubNextArtifacts")}
          className="absolute! end-2 top-[50px]"
          onClick={() => scrollPage(1)}
        >
          <ChevronRightIcon
            className="size-[22px]! rtl:-scale-x-100"
            strokeWidth={1.65}
            aria-hidden
          />
        </HubIconButton>
      ) : null}
    </div>
  );
}

function HubArtifactCard({
  projectId,
  root,
  artifact,
  fresh,
  onOpen,
}: {
  readonly projectId: ProjectId;
  readonly root: string;
  readonly artifact: HubArtifact;
  readonly fresh: boolean;
  readonly onOpen: (artifact: HubArtifact) => void;
}) {
  const { t, formatLocale } = useTranslation();
  const paged = artifact.previewKind === "text" || artifact.previewKind === "html";
  return (
    <div
      data-ground={paged ? undefined : "plain"}
      className="hub-artifact-card relative h-[104px] w-36 rounded-[12px]"
    >
      <button
        type="button"
        data-testid="hub-artifact"
        title={artifact.name}
        aria-label={t(fresh ? "workspace:hubOpenNewArtifact" : "workspace:hubOpenArtifact", {
          value0: artifact.name,
        })}
        onClick={() => onOpen(artifact)}
        className="hub-focus flex size-full cursor-pointer flex-col overflow-hidden rounded-[inherit] text-start"
      >
        <span
          aria-hidden
          className="hub-artifact-ground relative block h-18 w-full shrink-0 overflow-hidden border-b border-hub-line"
        >
          {paged ? (
            <span
              data-back=""
              className="hub-artifact-sheet absolute start-[19px] top-[10.5px] h-18 w-[109.4px]"
            />
          ) : null}
          <span className="hub-artifact-sheet absolute start-[17.3px] top-[14.4px] h-18 w-[109.4px] overflow-hidden">
            <HubArtifactPreview artifact={artifact} root={root} />
          </span>
        </span>
        <span className="flex w-full min-w-0 flex-1 items-center gap-1.5 ps-2.5 pe-1.5 text-hub-sm leading-[17px]">
          <span className="min-w-0 flex-1 truncate text-hub-ink">{artifact.name}</span>
          <time dateTime={artifact.modifiedAt} className="shrink-0 text-hub-ink-2">
            {formatHubDate(artifact.modifiedAt, Date.now(), formatLocale)}
          </time>
        </span>
      </button>
      {fresh ? (
        <span
          data-testid="hub-artifact-new"
          className="hub-artifact-new pointer-events-none absolute start-1.5 top-1.5 z-4 px-1.5 font-hub-label"
        >
          {t("workspace:hubArtifactNew")}
        </span>
      ) : null}
      <HubArtifactMenu projectId={projectId} root={root} artifact={artifact} />
    </div>
  );
}

function HubArtifactMenu({
  projectId,
  root,
  artifact,
}: {
  readonly projectId: ProjectId;
  readonly root: string;
  readonly artifact: HubArtifact;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const copyPath = useCopyPathToClipboard();
  const deleteArtifact = async () => {
    const api = readNativeApi();
    if (!api?.projectAgent) return;
    const confirmed = await api.dialogs.confirm(
      t("workspace:hubDeleteArtifact", { name: artifact.name }),
    );
    if (!confirmed) return;
    await api.projectAgent.library.delete({ projectId, relativePath: artifact.relativePath });
    await queryClient.invalidateQueries({ queryKey: ["hub-artifacts", projectId] });
  };
  const handleDelete = () => {
    void deleteArtifact().catch((cause: unknown) => {
      toastManager.add({
        type: "error",
        title: t("workspace:hubDeleteArtifactFailed"),
        description: cause instanceof Error ? cause.message : undefined,
      });
    });
  };
  return (
    <Menu>
      <MenuTrigger
        render={
          <HubIconButton
            label={t("workspace:hubActionsFor", { name: artifact.name })}
            className="hub-artifact-more absolute! end-1.5 top-1.5 z-4 !size-6 rounded-[6px]"
          >
            <EllipsisIcon className="size-[13px]!" strokeWidth={2.6} aria-hidden />
          </HubIconButton>
        }
      />
      <HubMenuPopup align="end" className="hub-threads-menu">
        <MenuItem onClick={() => copyPath(`${root}/${artifact.relativePath}`)}>
          <CopyIcon className="mx-0! size-[18px]!" aria-hidden />
          {t("workspace:libraryCopyPath")}
        </MenuItem>
        <MenuSeparator />
        <MenuItem variant="destructive" onClick={handleDelete}>
          <DeleteIcon className="mx-0! size-[18px]!" aria-hidden />
          {t("workspace:hubRowDelete")}
        </MenuItem>
      </HubMenuPopup>
    </Menu>
  );
}
