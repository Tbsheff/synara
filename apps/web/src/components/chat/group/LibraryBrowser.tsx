import type { LibraryCommit, LibraryEntry, ProjectId } from "@synara/contracts";
import { useQueryClient } from "@tanstack/react-query";
import {
  type ChangeEvent,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { PanelStateMessage } from "~/components/chat/PanelStateMessage";
import "~/components/hub/context.css";
import { HubIconButton } from "~/components/hub/HubIconButton";
import { HubMenuPopup } from "~/components/hub/HubMenuPopup";
import { HUB_DANGER_BUTTON_CLASS, HUB_SECONDARY_BUTTON_CLASS } from "~/components/hub/hubStyles";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from "~/components/ui/alert-dialog";
import { Menu, MenuItem, MenuTrigger } from "~/components/ui/menu";
import { Skeleton } from "~/components/ui/skeleton";
import { toastManager } from "~/components/ui/toast";
import {
  isHtmlPreviewablePath,
  isMarkdownPreviewablePath,
  WorkspaceFilePreview,
} from "~/components/WorkspaceFilePreview";
import { useTranslation } from "~/i18n";
import { hasOpenDismissibleOverlay, isEditableEventTarget } from "~/lib/editableEventTarget";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  CircleAlertIcon,
  CloudSyncIcon,
  CopyIcon,
  DownloadIcon,
  EllipsisIcon,
} from "~/lib/icons";
import { formatRelativeTimeAgo } from "~/lib/relativeTime";
import { refetchFreshProjectFileQuery } from "~/lib/projectReactQuery";
import { isTerminalFocused } from "~/lib/terminalFocus";
import { cn } from "~/lib/utils";
import { useStore } from "~/store";
import { createSidebarThreadSummariesSelector } from "~/storeSelectors";

import type { GroupSettingsSection } from "./groupSettingsDialog.logic";
import { LibraryInfoDialog, LibraryViewerDialog, type LibraryEntryInfo } from "./LibraryDialogs";
import {
  LibraryFileSheet,
  LibraryFolderGlyph,
  LibraryGridTile,
  LibraryListRow,
  LibraryRenameInput,
  LibraryTableRow,
  type LibraryRowAction,
  libraryEditedLabel,
  libraryTypeLabel,
} from "./LibraryEntryViews";
import {
  copyLibraryFile,
  copyLibraryPath,
  downloadLibraryFile,
  isLibraryBinaryPath,
  isLibraryMediaPath,
} from "./LibraryFileActions";
import { LibraryHistoryView } from "./LibraryHistoryView";
import { LibraryInstructionsCard } from "./LibraryInstructionsCard";
import { LibraryOpenInMenu } from "./LibraryOpenInMenu";
import { LibraryPanelHeader, type LibraryCrumb } from "./LibraryPanelHeader";
import { LibraryPinnedSection } from "./LibraryPinnedSection";
import { LibraryUploadStatus } from "./LibraryUploadStatus";
import {
  DEFAULT_LIBRARY_SORT,
  flattenLibraryRows,
  libraryDeliveryFolder,
  entryMatchesLibraryFilters,
  libraryEntryTypeBucket,
  nextLibrarySort,
  resolveLibraryEntrySource,
  sortLibraryEntries,
  type LibraryEntrySource,
  type LibrarySortKey,
  type LibrarySortState,
  type LibraryTypeFilter,
  type LibraryViewMode,
} from "./libraryPanel.logic";
import { useGroupLibrary, useLibrarySearch } from "./useGroupLibrary";
import { useLibraryUpload } from "./useLibraryUpload";

const NO_EXPANDED_DIRECTORIES: ReadonlySet<string> = new Set();
const SHIMMER_DELAY_MS = 500;
const DELIVERIES_DIRECTORY = "Artifacts";

export interface LibraryExtraRow {
  readonly id: string;
  readonly name: string;
  readonly suffix?: string | undefined;
  readonly kind: string;
  readonly glyph: "linked" | "document";
  readonly editedAt?: string | undefined;
  readonly actions: readonly LibraryRowAction[];
  readonly onOpen: () => void;
}

export interface LibraryBrowserProps {
  readonly open: boolean;
  readonly projectId: ProjectId | null;
  readonly memberThreadIds?: readonly string[] | undefined;
  readonly linkedRows?: readonly LibraryExtraRow[] | undefined;
  readonly documentRows?: readonly LibraryExtraRow[] | undefined;
  readonly onOpenSettings?: ((section: GroupSettingsSection | undefined) => void) | undefined;
  readonly headerTrailing?: ReactNode;
}

type LibraryArea = "pins" | "files";

const parentDirectory = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf("/")));

const isSameOrInside = (path: string, directory: string) =>
  path === directory || path.startsWith(`${directory}/`);

function useSubviewEscape(
  enabled: boolean,
  panelRef: RefObject<HTMLDivElement | null>,
  onBack: () => void,
) {
  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.key !== "Escape" ||
        event.defaultPrevented ||
        event.isComposing ||
        event.repeat ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        event.shiftKey
      ) {
        return;
      }
      const panel = panelRef.current;
      if (!panel) return;
      if (isEditableEventTarget(event) || isTerminalFocused()) return;
      if (hasOpenDismissibleOverlay(panel)) return;
      const active = document.activeElement;
      const dockHost = panel.closest("[data-right-dock-content]");
      const activeInsideLibraryOrDock =
        active === null ||
        active === document.body ||
        active === document.documentElement ||
        panel.contains(active) ||
        (dockHost !== null && dockHost.contains(active));
      if (!activeInsideLibraryOrDock) return;
      event.preventDefault();
      event.stopPropagation();
      onBack();
    };
    window.addEventListener("keydown", onKeyDown, { capture: true });
    return () => window.removeEventListener("keydown", onKeyDown, { capture: true });
  }, [enabled, onBack, panelRef]);
}

function useRelistOpenFolderAfterListingsReset({
  directory,
  loadDirectory,
  setCurrentDir,
}: {
  readonly directory: string | null;
  readonly loadDirectory: (relativePath: string) => Promise<boolean>;
  readonly setCurrentDir: (update: (current: string) => string) => void;
}) {
  const listingRef = useRef(new Set<string>());
  useEffect(() => {
    if (directory === null) return;
    const listing = listingRef.current;
    if (listing.has(directory)) return;
    listing.add(directory);
    void loadDirectory(directory).then((loaded) => {
      listing.delete(directory);
      if (loaded) return;
      setCurrentDir((current) => (current === directory ? parentDirectory(current) : current));
    });
  }, [directory, loadDirectory, setCurrentDir]);
}

function useSlowFlag(pending: boolean) {
  const [slow, setSlow] = useState(false);
  if (!pending && slow) setSlow(false);
  useEffect(() => {
    if (!pending) return;
    const timer = window.setTimeout(() => setSlow(true), SHIMMER_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [pending]);
  return pending && slow;
}

function LibraryShimmerRows() {
  return (
    <div aria-hidden className="flex flex-col gap-0.5">
      {[0, 1, 2].map((row) => (
        <div key={row} className="flex h-[59px] items-center gap-3.5 px-2">
          <Skeleton className="h-10 w-8 rounded-[4px]" />
          <div className="flex flex-col gap-2">
            <Skeleton className="h-3 w-40" />
            <Skeleton className="h-3 w-24" />
          </div>
        </div>
      ))}
    </div>
  );
}

function LibrarySortHeader({
  sort,
  onSortChange,
}: {
  readonly sort: LibrarySortState;
  readonly onSortChange: (key: LibrarySortKey) => void;
}) {
  const { t } = useTranslation();
  const column = (key: LibrarySortKey, label: string) => {
    const active = sort.key === key;
    const Arrow = sort.direction === "asc" ? ArrowUpIcon : ArrowDownIcon;
    return (
      <button
        type="button"
        className={cn(
          "hub-focus flex h-8 cursor-pointer items-center gap-1 rounded-[4px] text-hub-sm outline-hidden hover:text-hub-ink",
          active ? "text-hub-ink" : "text-hub-ink-2",
        )}
        aria-label={t("workspace:sortBy", { value0: label })}
        aria-pressed={active}
        onClick={() => onSortChange(key)}
      >
        {label}
        {active ? <Arrow aria-hidden className="size-3" /> : null}
      </button>
    );
  };
  return (
    <div
      data-library-columns
      className="flex h-[33px] shrink-0 items-start border-b border-black/8 dark:border-white/8"
    >
      {column("name", t("common:scripts_name"))}
      <span className="flex-1" />
      <span className="flex w-16">{column("modifiedAt", t("workspace:libraryEdited"))}</span>
      <span className="w-7" />
    </div>
  );
}

function LibraryRemoteStatusBar({
  status,
}: {
  readonly status: {
    readonly remoteConfigured: boolean;
    readonly lastPushAt: string | null;
    readonly lastPushError: string | null;
  } | null;
}) {
  const { t, formatLocale } = useTranslation();
  if (!status?.remoteConfigured) return null;
  const failure = status.lastPushError;
  return (
    <div className="shrink-0 px-2 pb-2">
      <div
        className={cn(
          "flex h-10 items-center gap-2 rounded-[12px] px-3 text-hub",
          failure ? "bg-hub-danger-fill text-hub-danger" : "bg-hub-field text-hub-ink",
        )}
        title={failure ?? status.lastPushAt ?? undefined}
        role="status"
      >
        <CloudSyncIcon aria-hidden className="size-4 shrink-0" />
        <span className="shrink-0">
          {failure ? t("git:pushFailed") : t("workspace:libraryRemote")}
        </span>
        <span className={cn("min-w-0 truncate", !failure && "text-hub-ink-2")}>
          {failure ??
            (status.lastPushAt
              ? `${t("workspace:pushed")} ${formatRelativeTimeAgo(status.lastPushAt, undefined, formatLocale)}`
              : t("workspace:notPushedYet"))}
        </span>
      </div>
    </div>
  );
}

export function LibraryBrowser({
  open,
  projectId,
  memberThreadIds,
  linkedRows,
  documentRows,
  onOpenSettings,
  headerTrailing,
}: LibraryBrowserProps) {
  const { t, formatLocale } = useTranslation();

  const library = useGroupLibrary({ projectId, enabled: open && projectId !== null });
  const upload = useLibraryUpload({ projectId, refresh: library.refresh });
  const busy = library.busy || upload.active;
  const [currentDir, setCurrentDir] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<LibraryTypeFilter>("all");
  const [viewMode, setViewMode] = useState<LibraryViewMode>("list");
  const [sort, setSort] = useState<LibrarySortState>(DEFAULT_LIBRARY_SORT);
  const [previewPath, setPreviewPath] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const [previewRevision, setPreviewRevision] = useState(0);
  const [previewMode, setPreviewMode] = useState<{ path: string; rendered: boolean } | null>(null);
  const [historyPath, setHistoryPath] = useState<string | null>(null);
  const [historyCommits, setHistoryCommits] = useState<readonly LibraryCommit[] | null>(null);
  const [historyScope, setHistoryScope] = useState<"entry" | "library">("entry");
  const [deleteTarget, setDeleteTarget] = useState<LibraryEntry | null>(null);
  const [infoTarget, setInfoTarget] = useState<LibraryEntry | null>(null);
  const [renameTarget, setRenameTarget] = useState<{ path: string; area: LibraryArea } | null>(
    null,
  );
  const [renameDraft, setRenameDraft] = useState("");
  const [folderDraft, setFolderDraft] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const uploadDirectoryRef = useRef<string | undefined>(undefined);
  const historyGenerationRef = useRef(0);

  const searchQuery = open ? query.trim() : "";
  const { page, more } = useLibrarySearch(projectId, searchQuery, library.entriesByDir);
  const filtering = typeFilter !== "all";
  const narrowed = searchQuery !== "" || filtering;
  const context = library.context;
  const listing = useMemo(
    () => (context ? new Map(library.entriesByDir).set("", context.entries) : library.entriesByDir),
    [context, library.entriesByDir],
  );
  const sources = useMemo(
    () => new Map(context?.sources.map((source) => [source.relativePath, source])),
    [context],
  );
  const remoteSearch = searchQuery !== "" && !page?.legacy;

  const entries = useMemo(() => {
    if (remoteSearch) {
      return sortLibraryEntries(
        (page?.entries ?? []).filter((entry) =>
          entry.kind === "file"
            ? entryMatchesLibraryFilters(entry, { typeFilter, query })
            : typeFilter === "all",
        ),
        sort,
      );
    }
    if (!narrowed) return sortLibraryEntries(listing.get(currentDir) ?? [], sort);
    return flattenLibraryRows({
      entriesByDir: listing,
      expandedDirectories: NO_EXPANDED_DIRECTORIES,
      sort,
      typeFilter,
      query,
      directory: searchQuery ? "" : currentDir,
    })
      .map((row) => row.entry)
      .filter((entry) =>
        entry.kind === "file"
          ? true
          : searchQuery
            ? entryMatchesLibraryFilters(entry, { typeFilter, query })
            : !listing.has(entry.relativePath),
      );
  }, [remoteSearch, page, listing, currentDir, narrowed, searchQuery, typeFilter, query, sort]);

  const typeCounts = useMemo(() => {
    const counted = remoteSearch
      ? (page?.entries ?? [])
      : flattenLibraryRows({
          entriesByDir: listing,
          expandedDirectories: new Set(listing.keys()),
          sort,
          typeFilter: "all",
          query: "",
          directory: currentDir,
        }).map((row) => row.entry);
    if (
      !remoteSearch &&
      counted.some((e) => e.kind === "directory" && !listing.has(e.relativePath))
    )
      return null;
    const counts = { all: 0, documents: 0, images: 0, code: 0, other: 0 };
    for (const entry of counted) {
      if (entry.kind !== "file") continue;
      counts.all += 1;
      counts[libraryEntryTypeBucket(entry)] += 1;
    }
    return counts;
  }, [remoteSearch, page, listing, sort, currentDir]);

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

  useEffect(() => {
    if (!open || !projectId) return;
    const onFocus = () => void library.load();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [open, projectId, library]);

  const rootListed = library.root !== null && library.entriesByDir.has("");
  const directoryMissing = currentDir !== "" && !library.entriesByDir.has(currentDir);
  useRelistOpenFolderAfterListingsReset({
    directory: rootListed && directoryMissing ? currentDir : null,
    loadDirectory: library.loadDirectory,
    setCurrentDir,
  });

  const directoryPending =
    open && projectId !== null && !library.error && (!rootListed || directoryMissing);
  const slow = useSlowFlag(directoryPending);

  const sourceFor = (entry: LibraryEntry): LibraryEntrySource | null =>
    resolveLibraryEntrySource(entry, sources, deliveryTitles);
  const titleFor = (entry: LibraryEntry) =>
    entry.kind === "directory" ? deliveryTitles.get(entry.relativePath) : undefined;

  const folderLabel = (path: string) => {
    const title = deliveryTitles.get(path);
    if (title) return title;
    const source = sources.get(path);
    if (source?.addedBy === "thread") {
      return source.threadTitle ?? t("workspace:libraryFromThread");
    }
    return path.slice(path.lastIndexOf("/") + 1);
  };
  const folderChain = (directory: string) => {
    const parts = directory ? directory.split("/") : [];
    return parts
      .map((_, index) => parts.slice(0, index + 1).join("/"))
      .filter((path) => !(context && path === DELIVERIES_DIRECTORY));
  };
  const whereLabel = (entry: LibraryEntry) =>
    [
      t("workspace:libraryAllFiles"),
      ...folderChain(parentDirectory(entry.relativePath)).map(folderLabel),
    ].join(" / ");

  const closeSearch = () => {
    setSearchOpen(false);
    setQuery("");
  };

  const openDirectory = (path: string) => {
    closeSearch();
    setFolderDraft(null);
    setCurrentDir(path);
    if (path && !library.entriesByDir.has(path)) return;
    void library.loadDirectory(path || undefined);
  };

  const handleEntryOpen = (entry: LibraryEntry) => {
    if (entry.kind === "directory") openDirectory(entry.relativePath);
    else setPreviewPath(entry.relativePath);
  };

  const showHistory = async (entry: LibraryEntry) => {
    const generation = ++historyGenerationRef.current;
    setPreviewPath(null);
    setHistoryPath(entry.relativePath);
    setHistoryScope("entry");
    setHistoryCommits(null);
    const commits = await library.history(entry.relativePath);
    if (historyGenerationRef.current === generation) {
      setHistoryCommits(commits);
    }
  };

  const showLibraryHistory = async () => {
    const generation = ++historyGenerationRef.current;
    setHistoryPath("");
    setHistoryScope("library");
    setHistoryCommits(null);
    const commits = await library.history();
    if (historyGenerationRef.current === generation) {
      setHistoryCommits(commits);
    }
  };

  const refreshHistory = async () => {
    if (historyPath === null) return;
    const generation = historyGenerationRef.current;
    const commits =
      historyScope === "library" ? await library.history() : await library.history(historyPath);
    if (historyGenerationRef.current === generation) {
      setHistoryCommits(commits);
    }
  };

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

  const isPinned = (path: string) =>
    context?.pins.some((pin) => pin.relativePath === path) ?? false;

  const pinAction = (entry: LibraryEntry): LibraryRowAction[] => {
    if (!context || entry.kind !== "file") return [];
    const pinned = isPinned(entry.relativePath);
    return [
      {
        id: "pin",
        label: t(pinned ? "workspace:libraryUnpin" : "workspace:libraryPin"),
        onSelect: () => void library.setPinned(entry.relativePath, !pinned),
      },
    ];
  };

  const entryActions = (entry: LibraryEntry, area: LibraryArea): LibraryRowAction[] => {
    const path = entry.relativePath;
    const root = library.root;
    const isFile = entry.kind === "file";
    return [
      ...(isFile && root
        ? [
            ...(isLibraryBinaryPath(path)
              ? []
              : [
                  {
                    id: "download",
                    label: t("workspace:libraryDownload"),
                    onSelect: () => void downloadLibraryFile(root, path, entry.name),
                  },
                ]),
            {
              id: "quick-look",
              label: t("workspace:libraryQuickLook"),
              onSelect: () => setPreviewPath(path),
            },
            ...(isLibraryMediaPath(path) || isLibraryBinaryPath(path)
              ? []
              : [
                  {
                    id: "copy",
                    label: t("workspace:libraryCopy"),
                    onSelect: () => void copyLibraryFile(root, path, entry.name),
                  },
                ]),
          ]
        : []),
      { id: "info", label: t("workspace:libraryGetInfo"), onSelect: () => setInfoTarget(entry) },
      ...(root
        ? [
            {
              id: "copy-path",
              label: t("workspace:libraryCopyPath"),
              onSelect: () => void copyLibraryPath(root, path, entry.name),
            },
          ]
        : []),
      ...pinAction(entry),
      {
        id: "rename",
        label: t("workspace:rename"),
        onSelect: () => {
          setRenameTarget({ path, area });
          setRenameDraft(entry.name);
        },
      },
      ...(isFile
        ? []
        : [
            {
              id: "upload-here",
              label: t("workspace:uploadHere"),
              children: [
                {
                  id: "upload-files",
                  label: t("workspace:libraryUploadHereFiles"),
                  onSelect: () => pickUpload("files", path),
                },
                {
                  id: "upload-folder",
                  label: t("workspace:libraryUploadHereFolder"),
                  onSelect: () => pickUpload("folder", path),
                },
              ],
            },
          ]),
      { id: "history", label: t("workspace:history"), onSelect: () => void showHistory(entry) },
      {
        id: "delete",
        label: isFile ? t("computer:detail_delete") : t("workspace:libraryDeleteFolder"),
        destructive: true,
        separatorBefore: true,
        onSelect: () => setDeleteTarget(entry),
      },
    ];
  };

  const confirmDelete = async () => {
    const target = deleteTarget;
    setDeleteTarget(null);
    if (!target) return;
    const path = target.relativePath;
    if (!(await library.deleteEntry(path))) return;
    setPreviewPath((current) => (current && isSameOrInside(current, path) ? null : current));
    setCurrentDir((current) => (isSameOrInside(current, path) ? parentDirectory(path) : current));
  };

  const commitRename = async () => {
    const target = renameTarget?.path;
    const nextName = renameDraft.trim();
    setRenameTarget(null);
    if (!target || !nextName) return;
    const slash = target.lastIndexOf("/");
    const to = slash === -1 ? nextName : `${target.slice(0, slash + 1)}${nextName}`;
    if (to === target) return;
    if (!(await library.rename(target, to))) return;
    const moved = (current: string) =>
      isSameOrInside(current, target) ? `${to}${current.slice(target.length)}` : current;
    setPreviewPath((current) => (current === null ? null : moved(current)));
    setHistoryPath((current) => (current === null ? null : moved(current)));
    setCurrentDir(moved);
  };

  const commitFolder = async () => {
    const name = folderDraft?.trim();
    setFolderDraft(null);
    if (!name) return;
    await library.mkdir(currentDir ? `${currentDir}/${name}` : name);
  };

  const handleUploadChange = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    void upload.start(uploadDirectoryRef.current, files);
  };

  const entryProps = (entry: LibraryEntry, area: LibraryArea) => ({
    entry,
    root: library.root,
    projectId,
    source: sourceFor(entry),
    deliveryTitle: titleFor(entry),
    renaming: renameTarget?.path === entry.relativePath && renameTarget.area === area,
    renameDraft,
    actions: entryActions(entry, area),
    onRenameDraftChange: setRenameDraft,
    onRenameCommit: () => void commitRename(),
    onRenameCancel: () => setRenameTarget(null),
    onOpen: handleEntryOpen,
  });

  const extraRows = (rows: readonly LibraryExtraRow[] | undefined) =>
    currentDir !== "" || filtering
      ? []
      : (rows ?? []).filter((row) => row.name.toLowerCase().includes(searchQuery.toLowerCase()));
  const linked = extraRows(linkedRows);
  const documents = extraRows(documentRows);
  const renderExtraRow = (row: LibraryExtraRow) => (
    <LibraryTableRow
      key={row.id}
      icon={row.glyph === "linked" ? <LibraryFolderGlyph linked /> : <LibraryFileSheet />}
      name={row.name}
      suffix={row.suffix}
      kind={row.kind}
      edited={
        row.editedAt
          ? { iso: row.editedAt, label: libraryEditedLabel(row.editedAt, formatLocale) }
          : undefined
      }
      actionsLabel={t("workspace:libraryActionsFor", { value0: row.name })}
      actions={row.actions}
      onOpen={row.onOpen}
    />
  );

  const inHistory = historyPath !== null;
  const exitHistory = useCallback(() => {
    setHistoryPath(null);
    setHistoryCommits(null);
  }, []);
  useSubviewEscape(
    open && inHistory && deleteTarget === null && upload.conflicts === null,
    panelRef,
    exitHistory,
  );

  const allFiles = t("workspace:libraryAllFiles");
  const chain = folderChain(currentDir);
  const crumbs: LibraryCrumb[] = inHistory
    ? [
        {
          key: "root",
          label: allFiles,
          ariaLabel: t("workspace:backToLibraryFromHistory"),
          onSelect: exitHistory,
        },
        {
          key: "history",
          label:
            historyScope === "library"
              ? t("workspace:history")
              : t("workspace:history2", { value0: historyPath }),
        },
      ]
    : [
        {
          key: "root",
          label: allFiles,
          onSelect: currentDir ? () => openDirectory("") : undefined,
        },
        ...chain.map((path, index) => ({
          key: path,
          label: folderLabel(path),
          onSelect: index < chain.length - 1 ? () => openDirectory(path) : undefined,
        })),
      ];

  const overview = currentDir === "" && !narrowed;
  const searching = searchQuery !== "" && !page;
  const hasRows = entries.length + linked.length + documents.length > 0 || folderDraft !== null;
  const loaded = !directoryPending && !searching;
  const emptyMessage = narrowed
    ? t("workspace:libraryNothingMatches")
    : currentDir
      ? t("workspace:libraryFolderEmpty")
      : null;

  const previewEntry =
    previewPath === null
      ? undefined
      : [...listing.values(), page?.entries ?? [], context?.pins ?? []]
          .flat()
          .find((entry) => entry.relativePath === previewPath);
  const previewName = previewPath?.slice(previewPath.lastIndexOf("/") + 1) ?? "";
  const previewFolder = previewPath ? parentDirectory(previewPath) : "";
  const previewRoot = library.root;
  const reloadPreview = () => {
    void refetchFreshProjectFileQuery(queryClient, {
      cwd: previewRoot,
      relativePath: previewPath,
    });
    setPreviewRevision((revision) => revision + 1);
  };
  const previewHasSource =
    previewPath !== null &&
    (isMarkdownPreviewablePath(previewPath) || isHtmlPreviewablePath(previewPath));
  const previewRendered =
    previewMode !== null && previewMode.path === previewPath
      ? previewMode.rendered
      : previewPath !== null && isMarkdownPreviewablePath(previewPath);

  const info: LibraryEntryInfo | null = infoTarget
    ? {
        entry: infoTarget,
        name: titleFor(infoTarget) ?? infoTarget.name,
        where: whereLabel(infoTarget),
        addedBy: (() => {
          const source = sourceFor(infoTarget);
          if (!source) return null;
          return source.kind === "user"
            ? t("workspace:libraryAddedByYou")
            : (source.title ?? t("workspace:libraryFromThread"));
        })(),
      }
    : null;

  return (
    <div ref={panelRef} data-hub-library className="flex min-h-0 flex-1 flex-col">
      <LibraryPanelHeader
        crumbs={crumbs}
        newMenu={
          inHistory
            ? undefined
            : {
                disabled: busy || projectId === null,
                onUpload: (kind) => pickUpload(kind, currentDir || undefined),
                onNewFolder: () => {
                  closeSearch();
                  setTypeFilter("all");
                  setViewMode("list");
                  setFolderDraft(t("workspace:libraryUntitledFolder"));
                },
                onLinkRepository: onOpenSettings ? () => onOpenSettings("environment") : undefined,
              }
        }
        search={
          inHistory
            ? undefined
            : {
                open: searchOpen,
                query,
                onOpen: () => setSearchOpen(true),
                onQueryChange: setQuery,
                onClose: closeSearch,
              }
        }
        viewMenu={
          inHistory
            ? undefined
            : {
                typeFilter,
                typeCounts,
                onTypeFilterChange: setTypeFilter,
                sortKey: sort.key,
                onSortKeyChange: (key) => setSort((current) => nextLibrarySort(current, key)),
                viewMode,
                onViewModeChange: setViewMode,
                onShowHistory: () => void showLibraryHistory(),
                onOpenSettings: onOpenSettings ? () => onOpenSettings(undefined) : undefined,
              }
        }
        trailing={headerTrailing}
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

      {library.error ? (
        <div
          className="mx-2 mt-2 flex shrink-0 items-start gap-2 rounded-[12px] bg-hub-danger-fill px-3 py-2 text-hub-danger"
          role="alert"
        >
          <CircleAlertIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
          <p className="min-w-0 flex-1 text-pretty text-hub-sm wrap-anywhere">{library.error}</p>
        </div>
      ) : null}

      {inHistory ? (
        <LibraryHistoryView
          path={historyScope === "library" ? null : historyPath}
          commits={historyCommits}
          busy={busy}
          onRestore={(path, sha) => void restoreVersion(path, sha)}
        />
      ) : (
        <div
          data-library-scroll
          className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain"
        >
          <div className={cn("flex flex-1 flex-col px-5 pb-3", overview ? "pt-[18px]" : "pt-3.5")}>
            {projectId !== null && overview ? (
              <>
                <LibraryInstructionsCard
                  projectId={projectId}
                  onOpenSettings={onOpenSettings ? () => onOpenSettings("general") : undefined}
                />
                {context ? (
                  <LibraryPinnedSection
                    onPin={(path) => void library.setPinned(path, true)}
                    projectId={projectId}
                  >
                    {context.pins.map((entry) => (
                      <LibraryListRow key={entry.relativePath} {...entryProps(entry, "pins")} />
                    ))}
                  </LibraryPinnedSection>
                ) : null}
              </>
            ) : null}
            <div
              className={cn("flex flex-col", overview && projectId !== null && "mt-3")}
              data-library-view={viewMode}
            >
              {searchQuery && (page?.legacy || page?.partial || page?.error) ? (
                <p role="status" className="pb-2 text-hub-sm text-hub-ink-2">
                  {t(
                    page.legacy ? "workspace:libraryLocalSearch" : "workspace:libraryPartialSearch",
                  )}
                </p>
              ) : null}
              {searching ? (
                <p className="flex h-9 items-center text-hub-sm text-hub-ink-2" role="status">
                  {t("workspace:librarySearching")}
                </p>
              ) : directoryPending ? (
                slow ? (
                  <div className="-mx-2">
                    <LibraryShimmerRows />
                  </div>
                ) : null
              ) : null}
              {loaded && hasRows ? (
                <>
                  {viewMode === "list" ? (
                    <LibrarySortHeader
                      sort={sort}
                      onSortChange={(key) => setSort((current) => nextLibrarySort(current, key))}
                    />
                  ) : null}
                  <div className="-mx-2 mt-0.5 flex flex-col gap-0.5">
                    {folderDraft !== null ? (
                      <LibraryRenameInput
                        icon={<LibraryFolderGlyph />}
                        label={t("workspace:libraryNewFolderName")}
                        value={folderDraft}
                        onChange={setFolderDraft}
                        onCommit={() => void commitFolder()}
                        onCancel={() => setFolderDraft(null)}
                      />
                    ) : null}
                    {viewMode === "list" ? (
                      <>
                        {linked.map(renderExtraRow)}
                        {entries.map((entry) => (
                          <LibraryListRow
                            key={entry.relativePath}
                            {...entryProps(entry, "files")}
                          />
                        ))}
                        {documents.map(renderExtraRow)}
                      </>
                    ) : (
                      <>
                        {linked.map(renderExtraRow)}
                        <div className="grid grid-cols-2 gap-2 px-2 py-1">
                          {entries.map((entry) => (
                            <LibraryGridTile
                              key={entry.relativePath}
                              {...entryProps(entry, "files")}
                            />
                          ))}
                        </div>
                        {documents.map(renderExtraRow)}
                      </>
                    )}
                  </div>
                </>
              ) : null}
              {loaded && !hasRows && emptyMessage ? (
                <p className="flex h-9 items-center text-hub-sm text-hub-ink-2">{emptyMessage}</p>
              ) : null}
              {loaded && !hasRows && !emptyMessage ? (
                <PanelStateMessage density="compact" fill="flex" className="min-h-28 py-4">
                  <div className="flex flex-col items-center gap-3">
                    <p className="max-w-[18rem] text-pretty text-hub text-hub-ink-2">
                      {t("workspace:noFilesYetAddDocumentsOrArtifactsForThis")}
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <button
                        type="button"
                        className={HUB_SECONDARY_BUTTON_CLASS}
                        disabled={busy || projectId === null}
                        onClick={() => pickUpload("files", undefined)}
                      >
                        {t("workspace:libraryUploadFiles")}
                      </button>
                      <button
                        type="button"
                        className={HUB_SECONDARY_BUTTON_CLASS}
                        disabled={busy || projectId === null}
                        onClick={() => pickUpload("folder", undefined)}
                      >
                        {t("workspace:libraryUploadFolder")}
                      </button>
                    </div>
                  </div>
                </PanelStateMessage>
              ) : null}
              {page?.cursor != null ? (
                <div className="flex justify-center pt-2">
                  <button
                    type="button"
                    className={HUB_SECONDARY_BUTTON_CLASS}
                    disabled={page.busy}
                    onClick={() => void more()}
                  >
                    {t("workspace:libraryMore")}
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      )}

      <LibraryRemoteStatusBar status={library.status} />

      <LibraryViewerDialog
        open={open && previewPath !== null && previewRoot !== null}
        onClose={() => setPreviewPath(null)}
        tag={libraryTypeLabel(previewName, t("common:file"))}
        folder={previewFolder ? folderLabel(previewFolder) : undefined}
        name={previewName}
        detail={
          previewEntry ? libraryEditedLabel(previewEntry.modifiedAt, formatLocale) : undefined
        }
        actions={
          previewPath && previewRoot ? (
            <>
              {isLibraryBinaryPath(previewPath) ? null : (
                <HubIconButton
                  label={t("workspace:libraryDownloadFile")}
                  onClick={() => void downloadLibraryFile(previewRoot, previewPath, previewName)}
                >
                  <DownloadIcon />
                </HubIconButton>
              )}
              {isLibraryMediaPath(previewPath) || isLibraryBinaryPath(previewPath) ? null : (
                <HubIconButton
                  label={t("workspace:libraryCopyContents")}
                  onClick={() => void copyLibraryFile(previewRoot, previewPath, previewName)}
                >
                  <CopyIcon />
                </HubIconButton>
              )}
              <Menu>
                <MenuTrigger
                  render={
                    <HubIconButton label={t("workspace:libraryFileActions")}>
                      <EllipsisIcon />
                    </HubIconButton>
                  }
                />
                <HubMenuPopup align="end">
                  <LibraryOpenInMenu target={`${previewRoot.replace(/\/+$/, "")}/${previewPath}`} />
                  {previewHasSource ? (
                    <MenuItem
                      onClick={() =>
                        setPreviewMode({ path: previewPath, rendered: !previewRendered })
                      }
                    >
                      {previewRendered
                        ? t("common:workspaceFilePreviewHeader_source")
                        : t("workspace:settings_gitToastPreview")}
                    </MenuItem>
                  ) : null}
                  <MenuItem
                    onClick={() => void copyLibraryPath(previewRoot, previewPath, previewName)}
                  >
                    {t("workspace:libraryCopyPath")}
                  </MenuItem>
                  {previewEntry
                    ? pinAction(previewEntry).map((action) => (
                        <MenuItem key={action.id} onClick={action.onSelect}>
                          {action.label}
                        </MenuItem>
                      ))
                    : null}
                  {previewEntry ? (
                    <MenuItem onClick={() => void showHistory(previewEntry)}>
                      {t("workspace:history")}
                    </MenuItem>
                  ) : null}
                  <MenuItem onClick={reloadPreview}>{t("workspace:libraryReload")}</MenuItem>
                </HubMenuPopup>
              </Menu>
            </>
          ) : null
        }
      >
        {previewPath && previewRoot ? (
          <div key={previewRevision} className="min-h-0 flex-1 overflow-hidden">
            <WorkspaceFilePreview
              workspaceRoot={previewRoot}
              filePath={previewPath}
              headerHidden
              markdownPreviewEnabled={previewRendered}
              htmlPreviewEnabled={previewRendered}
              editable={false}
            />
          </div>
        ) : null}
      </LibraryViewerDialog>

      <LibraryInfoDialog info={info} onClose={() => setInfoTarget(null)} />

      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(next) => {
          if (!next) setDeleteTarget(null);
        }}
      >
        <AlertDialogPopup className="hub-dialog">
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
            <AlertDialogClose
              render={<button type="button" className={HUB_SECONDARY_BUTTON_CLASS} />}
            >
              {t("common:form_cancel")}
            </AlertDialogClose>
            <button
              type="button"
              className={HUB_DANGER_BUTTON_CLASS}
              disabled={busy}
              onClick={() => void confirmDelete()}
            >
              {t("computer:detail_delete")}
            </button>
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
    </div>
  );
}
