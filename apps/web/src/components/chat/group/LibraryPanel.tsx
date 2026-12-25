import { SidePanelOverlay } from "~/components/chat/SidePanelOverlay";
import type { LibraryCommit, LibraryEntry, ProjectId } from "@synara/contracts";
import { type ChangeEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from "~/components/ui/alert-dialog";
import { Button } from "~/components/ui/button";
import { toastManager } from "~/components/ui/toast";
import { PanelStateMessage } from "~/components/chat/PanelStateMessage";
import { WorkspaceFilePreview } from "~/components/WorkspaceFilePreview";
import { ArrowLeftIcon, ArrowUpIcon, ArrowDownIcon, CloudSyncIcon } from "~/lib/icons";
import { contextMenuGroup } from "~/lib/contextMenuGroup";
import { cn } from "~/lib/utils";
import { readNativeApi } from "~/nativeApi";
import { useStore } from "~/store";
import { createSidebarThreadSummariesSelector } from "~/storeSelectors";

import {
  DEFAULT_EXPANDED_DIRECTORIES,
  DEFAULT_LIBRARY_SORT,
  flattenLibraryRows,
  libraryDeliveryFolder,
  entryMatchesLibraryFilters,
  sortLibraryEntries,
  type LibraryRow,
  type LibrarySortKey,
  type LibrarySortState,
  type LibraryTypeFilter,
  type LibraryViewMode,
  nextLibrarySort,
  resolveLibraryEntrySource,
  toggleLibraryDirectory,
} from "./libraryPanel.logic";
import { LibraryGridTile, LibraryListRow } from "./LibraryEntryViews";
import { LibraryHistoryView } from "./LibraryHistoryView";
import { LibraryInstructionsCard } from "./LibraryInstructionsCard";
import { LibraryPanelHeader } from "./LibraryPanelHeader";
import { LibraryPinnedSection } from "./LibraryPinnedSection";
import { LibraryUploadStatus } from "./LibraryUploadStatus";
import { useGroupLibrary, useLibrarySearch } from "./useGroupLibrary";
import { useLibraryUpload } from "./useLibraryUpload";
import { useTranslation } from "~/i18n";

export interface LibraryPanelProps {
  open: boolean;
  variant: "docked" | "floating";
  memberThreadIds?: readonly string[];
  projectId: ProjectId | null;
  onClose: () => void;
  readonly fixedHeight?: boolean;
}

type LibraryArea = "pins" | "files";

export function LibraryPanel({
  open,
  variant,
  projectId,
  memberThreadIds,
  onClose,
  fixedHeight,
}: LibraryPanelProps) {
  const { t } = useTranslation();

  const library = useGroupLibrary({ projectId, enabled: open && projectId !== null });
  const upload = useLibraryUpload({ projectId, refresh: library.refresh });
  const busy = library.busy || upload.active;
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<LibraryTypeFilter>("all");
  const [viewMode, setViewMode] = useState<LibraryViewMode>("list");
  const [sort, setSort] = useState<LibrarySortState>(DEFAULT_LIBRARY_SORT);
  const [expandedDirectories, setExpandedDirectories] = useState<ReadonlySet<string>>(
    DEFAULT_EXPANDED_DIRECTORIES,
  );
  const [fullHeight, setFullHeight] = useState(false);
  const [previewPath, setPreviewPath] = useState<string | null>(null);
  const [historyPath, setHistoryPath] = useState<string | null>(null);
  const [historyCommits, setHistoryCommits] = useState<readonly LibraryCommit[] | null>(null);
  const [historyScope, setHistoryScope] = useState<"entry" | "library">("entry");
  const [deleteTarget, setDeleteTarget] = useState<LibraryEntry | null>(null);
  const [renameTarget, setRenameTarget] = useState<{ path: string; area: LibraryArea } | null>(
    null,
  );
  const [renameDraft, setRenameDraft] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const uploadDirectoryRef = useRef<string | undefined>(undefined);
  const historyGenerationRef = useRef(0);

  const searchQuery = open ? query.trim() : "";
  const { page, more } = useLibrarySearch(projectId, searchQuery, library.entriesByDir);
  const narrowed = searchQuery !== "" || typeFilter !== "all";
  const context = library.context;
  const listing = useMemo(
    () => (context ? new Map(library.entriesByDir).set("", context.entries) : library.entriesByDir),
    [context, library.entriesByDir],
  );
  const sources = useMemo(
    () => new Map(context?.sources.map((source) => [source.relativePath, source])),
    [context],
  );
  const rows = useMemo(
    () =>
      searchQuery && !page?.legacy
        ? sortLibraryEntries(
            (page?.entries ?? []).filter((entry) =>
              entry.kind === "file"
                ? entryMatchesLibraryFilters(entry, { typeFilter, query })
                : typeFilter === "all",
            ),
            sort,
          ).map((entry) => ({ entry, depth: 0 }))
        : flattenLibraryRows({
            entriesByDir: listing,
            expandedDirectories,
            sort,
            typeFilter,
            query,
          }),
    [listing, expandedDirectories, sort, typeFilter, query, page, searchQuery],
  );

  const openFile = useCallback((entry: LibraryEntry) => {
    setPreviewPath(entry.relativePath);
  }, []);

  const toggleDirectory = useCallback(
    (entry: LibraryEntry) => {
      const expanding = !expandedDirectories.has(entry.relativePath);
      setExpandedDirectories((current) => toggleLibraryDirectory(current, entry.relativePath));
      if (expanding && !library.entriesByDir.has(entry.relativePath)) {
        void library.loadDirectory(entry.relativePath);
      }
    },
    [expandedDirectories, library],
  );

  const handleEntryClick = useCallback(
    (entry: LibraryEntry) => {
      if (entry.kind === "directory") {
        if (searchQuery) {
          setSearchOpen(false);
          setQuery("");
          const parts = entry.relativePath.split("/");
          const parents = parts.map((_, i) => parts.slice(0, i + 1).join("/"));
          setExpandedDirectories((previous) => new Set([...previous, ...parents]));
          for (const dir of parents) void library.loadDirectory(dir);
        } else toggleDirectory(entry);
      } else {
        openFile(entry);
      }
    },
    [openFile, toggleDirectory, searchQuery, library],
  );

  const showHistory = useCallback(
    async (entry: LibraryEntry) => {
      const generation = ++historyGenerationRef.current;
      setHistoryPath(entry.relativePath);
      setHistoryScope("entry");
      setHistoryCommits(null);
      const commits = await library.history(entry.relativePath);
      if (historyGenerationRef.current === generation) {
        setHistoryCommits(commits);
      }
    },
    [library],
  );

  const showLibraryHistory = useCallback(async () => {
    const generation = ++historyGenerationRef.current;
    setHistoryPath("");
    setHistoryScope("library");
    setHistoryCommits(null);
    const commits = await library.history();
    if (historyGenerationRef.current === generation) {
      setHistoryCommits(commits);
    }
  }, [library]);

  const refreshHistory = useCallback(async () => {
    if (historyPath === null) return;
    const generation = historyGenerationRef.current;
    const commits =
      historyScope === "library" ? await library.history() : await library.history(historyPath);
    if (historyGenerationRef.current === generation) {
      setHistoryCommits(commits);
    }
  }, [historyPath, historyScope, library]);

  const restoreVersion = async (path: string, sha: string) => {
    if (!(await library.restore(path, sha))) return;
    toastManager.add({
      type: "success",
      title: t("workspace:restored"),
      description: t("workspace:wasRestoredFrom", { value0: path, value1: sha.slice(0, 7) }),
    });
    void refreshHistory();
  };

  const pickUpload = (kind: "files" | "folder", directory: string | undefined) => {
    uploadDirectoryRef.current = directory;
    (kind === "files" ? fileInputRef : folderInputRef).current?.click();
  };

  const openEntryMenu = async (
    entry: LibraryEntry,
    area: LibraryArea,
    position: { x: number; y: number },
  ) => {
    const api = readNativeApi();
    if (!api) return;
    const pinned = context?.pins.some((pin) => pin.relativePath === entry.relativePath) ?? false;
    const clicked = await api.contextMenu.show(
      [
        ...(context && entry.kind === "file"
          ? [
              {
                id: "toggle-pin" as const,
                label: t(pinned ? "workspace:libraryUnpin" : "workspace:libraryPin"),
              },
            ]
          : []),
        { id: "rename" as const, label: t("workspace:rename") },
        ...(entry.kind === "directory"
          ? contextMenuGroup({ id: "upload-here" as const, label: t("workspace:uploadHere") }, [
              { id: "upload-files" as const, label: t("workspace:libraryUploadHereFiles") },
              { id: "upload-folder" as const, label: t("workspace:libraryUploadHereFolder") },
            ])
          : []),
        { id: "delete" as const, label: t("computer:detail_delete") },
        { id: "history" as const, label: t("workspace:history") },
      ],
      position,
    );
    if (clicked === "toggle-pin") {
      void library.setPinned(entry.relativePath, !pinned);
    } else if (clicked === "upload-files") {
      pickUpload("files", entry.relativePath);
    } else if (clicked === "upload-folder") {
      pickUpload("folder", entry.relativePath);
    } else if (clicked === "rename") {
      setRenameTarget({ path: entry.relativePath, area });
      setRenameDraft(entry.name);
    } else if (clicked === "delete") {
      setDeleteTarget(entry);
    } else if (clicked === "history") {
      void showHistory(entry);
    }
  };

  const confirmDelete = useCallback(async () => {
    const target = deleteTarget;
    setDeleteTarget(null);
    if (!target) return;
    const deleted = await library.deleteEntry(target.relativePath);
    if (deleted && previewPath === target.relativePath) setPreviewPath(null);
  }, [deleteTarget, library, previewPath]);

  const commitRename = useCallback(async () => {
    const target = renameTarget?.path;
    const nextName = renameDraft.trim();
    setRenameTarget(null);
    if (!target || !nextName) return;
    const slash = target.lastIndexOf("/");
    const to = slash === -1 ? nextName : `${target.slice(0, slash + 1)}${nextName}`;
    if (to === target) return;
    const renamed = await library.rename(target, to);
    if (renamed) {
      setPreviewPath((current) => (current === target ? to : current));
      setHistoryPath((current) => (current === target ? to : current));
    }
  }, [library, renameDraft, renameTarget]);

  const handleUploadChange = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    void upload.start(uploadDirectoryRef.current, files);
  };

  useEffect(() => {
    if (!open || !projectId) return;
    const onFocus = () => void library.load();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [open, projectId, library]);

  const selectSidebarThreads = useMemo(() => createSidebarThreadSummariesSelector(), []);
  const sidebarThreads = useStore(selectSidebarThreads);
  const deliveryTitles = useMemo(() => {
    const titles = new Map<string, string>();
    const members = new Set(memberThreadIds);
    for (const thread of sidebarThreads) {
      if ((thread.projectId === projectId || members.has(thread.id)) && thread.title.trim()) {
        titles.set(libraryDeliveryFolder(thread.id), thread.title.trim());
      }
    }
    return titles;
  }, [sidebarThreads, projectId, memberThreadIds]);
  const previewFolder = previewPath?.slice(0, previewPath.lastIndexOf("/"));
  const deliveryTitle = previewFolder && deliveryTitles.get(previewFolder);
  const turnCompleteSignature = useMemo(
    () =>
      sidebarThreads
        .filter(
          (thread) =>
            (thread.projectId === projectId || memberThreadIds?.includes(thread.id)) &&
            thread.latestTurn?.state === "completed",
        )
        .map((thread) => `${thread.id}:${thread.latestTurn?.turnId ?? ""}`)
        .join(","),
    [sidebarThreads, projectId, memberThreadIds],
  );
  const lastTurnCompleteSignatureRef = useRef(turnCompleteSignature);
  useEffect(() => {
    const changed = lastTurnCompleteSignatureRef.current !== turnCompleteSignature;
    lastTurnCompleteSignatureRef.current = turnCompleteSignature;
    if (changed && open && projectId) {
      void library.load();
    }
  }, [turnCompleteSignature, open, projectId, library]);

  const remoteStatus = library.status;
  const emptyLibrary = rows.length === 0;
  const entryProps = (row: LibraryRow, area: LibraryArea) => ({
    row,
    projectId,
    source: resolveLibraryEntrySource(row.entry, sources, deliveryTitles),
    deliveryTitle:
      row.entry.kind === "directory" ? deliveryTitles.get(row.entry.relativePath) : undefined,
    renaming: renameTarget?.path === row.entry.relativePath && renameTarget.area === area,
    renameDraft,
    onRenameDraftChange: setRenameDraft,
    onRenameCommit: () => void commitRename(),
    onRenameCancel: () => setRenameTarget(null),
    onOpen: handleEntryClick,
    onMenu: (entry: LibraryEntry, position: { x: number; y: number }) =>
      void openEntryMenu(entry, area, position),
  });

  const content = (
    <div className="flex min-h-0 flex-1 flex-col">
      <LibraryPanelHeader
        typeFilter={typeFilter}
        onTypeFilterChange={setTypeFilter}
        viewMode={viewMode}
        onViewModeChange={setViewMode}
        addDisabled={busy || projectId === null}
        onAdd={(kind) => pickUpload(kind, undefined)}
        query={query}
        onQueryChange={setQuery}
        searchOpen={searchOpen}
        onSearchOpenChange={setSearchOpen}
        onShowHistory={() => void showLibraryHistory()}
        fullHeight={fullHeight}
        onFullHeightChange={fixedHeight ? undefined : setFullHeight}
        onClose={onClose}
      />
      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="hidden"
        aria-label={t("workspace:uploadFilesToTheLibrary")}
        onChange={handleUploadChange}
      />
      <input
        ref={folderInputRef}
        type="file"
        className="hidden"
        aria-label={t("workspace:libraryAddFolder")}
        onChange={handleUploadChange}
        {...{ webkitdirectory: "" }}
      />

      <LibraryUploadStatus upload={upload} />

      {remoteStatus?.remoteConfigured ? (
        <div className="flex items-center gap-1.5 px-3 pb-2">
          <span
            className={cn(
              "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-ui-xs",
              remoteStatus.lastPushError
                ? "border-destructive/40 text-destructive"
                : "border-[color:var(--color-border)] text-muted-foreground",
            )}
            title={
              remoteStatus.lastPushError ?? remoteStatus.lastPushAt ?? t("workspace:notPushedYet")
            }
          >
            <CloudSyncIcon className="size-3" />
            {remoteStatus.lastPushError
              ? t("git:pushFailed")
              : remoteStatus.lastPushAt
                ? t("workspace:pushed")
                : t("workspace:notPushedYet")}
          </span>
        </div>
      ) : null}

      {library.error ? (
        <p className="px-2 pb-1 text-ui-sm text-destructive" role="alert">
          {library.error}
        </p>
      ) : null}

      {previewPath !== null && library.root ? (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex items-center px-2 pb-1">
            <button
              type="button"
              aria-label={t("workspace:backToLibraryFrom", { value0: previewPath })}
              title={t("workspace:backToLibrary")}
              className="flex min-w-0 flex-1 items-center gap-1 rounded-md px-1.5 py-0.5 text-left text-ui-sm text-muted-foreground transition-colors hover:bg-[var(--color-background-button-secondary-hover)] hover:text-foreground focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
              onClick={() => setPreviewPath(null)}
            >
              <ArrowLeftIcon className="size-3.5 shrink-0" />
              <span className="min-w-0 truncate" title={previewPath}>
                {deliveryTitle
                  ? `${deliveryTitle} / ${previewPath.split("/").at(-1)}`
                  : previewPath}
              </span>
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-hidden">
            <WorkspaceFilePreview
              workspaceRoot={library.root}
              filePath={previewPath}
              markdownPreviewDefault
              editable={false}
            />
          </div>
        </div>
      ) : historyPath !== null ? (
        <LibraryHistoryView
          path={historyScope === "library" ? null : historyPath}
          commits={historyCommits}
          busy={busy}
          onBack={() => {
            setHistoryPath(null);
            setHistoryCommits(null);
          }}
          onRestore={(path, sha) => void restoreVersion(path, sha)}
        />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain px-3 pb-3">
          {projectId !== null && !narrowed ? (
            <>
              <LibraryInstructionsCard projectId={projectId} />
              {library.context ? (
                <LibraryPinnedSection
                  onPin={(path) => void library.setPinned(path, true)}
                  projectId={projectId}
                >
                  {library.context.pins.map((entry) => (
                    <LibraryListRow
                      key={entry.relativePath}
                      {...entryProps({ entry, depth: 0 }, "pins")}
                      expanded={false}
                    />
                  ))}
                </LibraryPinnedSection>
              ) : null}
            </>
          ) : null}
          <div className="flex flex-1 flex-col" data-library-view={viewMode}>
            {viewMode === "list" ? (
              <div className="flex items-center justify-between gap-2 border-b border-[color:var(--color-border-light)] pr-8 pb-1.5 pl-2 text-ui-sm text-muted-foreground">
                {(
                  [
                    ["name", "common:scripts_name"],
                    ["modifiedAt", "workspace:libraryEdited"],
                  ] as ReadonlyArray<readonly [LibrarySortKey, string]>
                ).map(([key, labelKey]) => (
                  <button
                    key={key}
                    type="button"
                    className="flex items-center gap-0.5 rounded-sm text-left outline-hidden transition-colors hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring motion-reduce:transition-none"
                    aria-label={t("workspace:sortBy", { value0: t(labelKey) })}
                    onClick={() => setSort((current) => nextLibrarySort(current, key))}
                  >
                    {t(labelKey)}
                    {sort.key === key ? (
                      sort.direction === "asc" ? (
                        <ArrowUpIcon className="size-2.5" />
                      ) : (
                        <ArrowDownIcon className="size-2.5" />
                      )
                    ) : null}
                  </button>
                ))}
              </div>
            ) : null}
            {searchQuery && (page?.legacy || page?.partial || page?.error) ? (
              <p role="status" className="px-2 py-1 text-ui-sm text-muted-foreground">
                {t(page.legacy ? "workspace:libraryLocalSearch" : "workspace:libraryPartialSearch")}
              </p>
            ) : null}
            {page?.cursor != null ? (
              <Button size="sm" variant="ghost" disabled={page.busy} onClick={() => void more()}>
                {t("workspace:libraryMore")}
              </Button>
            ) : null}
            {searchQuery && !page ? (
              <p className="p-2 text-ui-sm text-muted-foreground" role="status">
                {t("workspace:librarySearching")}
              </p>
            ) : emptyLibrary ? (
              <PanelStateMessage density="compact" fill="flex" className="min-h-24">
                {narrowed ? (
                  <p>{t("workspace:noFilesMatch")}</p>
                ) : (
                  <p>{t("workspace:noFilesYetAddDocumentsOrArtifactsForThis")}</p>
                )}
              </PanelStateMessage>
            ) : viewMode === "grid" ? (
              <div className="grid grid-cols-2 gap-2">
                {rows.map((row) => (
                  <LibraryGridTile key={row.entry.relativePath} {...entryProps(row, "files")} />
                ))}
              </div>
            ) : (
              <div className="flex flex-col">
                {rows.map((row) => (
                  <LibraryListRow
                    key={row.entry.relativePath}
                    {...entryProps(row, "files")}
                    expanded={expandedDirectories.has(row.entry.relativePath)}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );

  return (
    <>
      <SidePanelOverlay
        open={open}
        variant={variant}
        className="left-0 items-end"
        cardClassName={cn(
          fullHeight ? "h-full w-[48rem] max-w-full" : "w-[22rem] max-w-full max-h-[85%]",
        )}
      >
        {content}
      </SidePanelOverlay>
      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(next) => {
          if (!next) setDeleteTarget(null);
        }}
      >
        <AlertDialogPopup>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("computer:detail_delete")}{" "}
              {deleteTarget?.kind === "directory" ? t("workspace:folder2") : t("common:file")} "
              {deleteTarget?.name}
              "?
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t("workspace:thisRemovesItFromTheLibraryItCanBe")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose render={<Button variant="outline" size="sm" />}>
              {t("common:form_cancel")}
            </AlertDialogClose>
            <Button
              size="sm"
              variant="destructive"
              disabled={busy}
              onClick={() => void confirmDelete()}
            >
              {t("computer:detail_delete")}
            </Button>
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
    </>
  );
}
