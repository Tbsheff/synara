import type { LibraryEntry, LibrarySource } from "@synara/contracts";

import { getFileIconName } from "~/file-icons";

export type LibraryViewMode = "list" | "grid";
export type LibraryTypeFilter = "all" | "documents" | "images" | "code" | "other";
export type LibrarySortKey = "name" | "modifiedAt";
export type LibrarySortDirection = "asc" | "desc";

export interface LibrarySortState {
  readonly key: LibrarySortKey;
  readonly direction: LibrarySortDirection;
}

export const DEFAULT_LIBRARY_SORT: LibrarySortState = { key: "modifiedAt", direction: "desc" };

export interface LibraryRow {
  readonly entry: LibraryEntry;
  readonly depth: number;
}

const DOCUMENT_ICON_NAMES = new Set([
  "file-pdf",
  "page-text",
  "file-text",
  "file-chart",
  "markdown",
  "calendar-days",
]);
const IMAGE_ICON_NAMES = new Set(["file-png", "file-jpg", "image-alt-text"]);
const CODE_ICON_NAMES = new Set([
  "typescript",
  "react",
  "javascript",
  "json",
  "phyton",
  "rust",
  "php",
  "java",
  "c",
  "vue",
  "svelte",
  "cmd",
  "settings-gear-1",
]);

export function libraryEntryTypeBucket(
  entry: Pick<LibraryEntry, "name" | "kind">,
): Exclude<LibraryTypeFilter, "all"> {
  const iconName = getFileIconName(entry.name);
  if (IMAGE_ICON_NAMES.has(iconName)) return "images";
  if (DOCUMENT_ICON_NAMES.has(iconName)) return "documents";
  if (CODE_ICON_NAMES.has(iconName)) return "code";
  return "other";
}

export function compareLibraryEntries(
  a: LibraryEntry,
  b: LibraryEntry,
  sort: LibrarySortState,
): number {
  const direction = sort.direction === "asc" ? 1 : -1;
  const primary =
    sort.key === "name" ? a.name.localeCompare(b.name) : a.modifiedAt.localeCompare(b.modifiedAt);
  if (primary !== 0) return primary * direction;
  return a.name.localeCompare(b.name);
}

export function sortLibraryEntries(
  entries: readonly LibraryEntry[],
  sort: LibrarySortState,
): LibraryEntry[] {
  const directories = entries.filter((entry) => entry.kind === "directory");
  const files = entries.filter((entry) => entry.kind !== "directory");
  return [
    ...directories.toSorted((a, b) => compareLibraryEntries(a, b, sort)),
    ...files.toSorted((a, b) => compareLibraryEntries(a, b, sort)),
  ];
}

export function entryMatchesLibraryFilters(
  entry: LibraryEntry,
  filter: { readonly typeFilter: LibraryTypeFilter; readonly query: string },
): boolean {
  const query = filter.query.trim().toLowerCase();
  if (query.length > 0) {
    const haystack = `${entry.relativePath}`.toLowerCase();
    if (!haystack.includes(query)) return false;
  }
  if (filter.typeFilter !== "all" && entry.kind === "file") {
    if (libraryEntryTypeBucket(entry) !== filter.typeFilter) return false;
  }
  return true;
}

export function nextLibrarySort(current: LibrarySortState, key: LibrarySortKey): LibrarySortState {
  if (current.key !== key) return { key, direction: key === "name" ? "asc" : "desc" };
  return { key, direction: current.direction === "asc" ? "desc" : "asc" };
}

export function toggleLibraryDirectory(
  expanded: ReadonlySet<string>,
  relativePath: string,
): ReadonlySet<string> {
  const next = new Set(expanded);
  if (next.has(relativePath)) {
    next.delete(relativePath);
  } else {
    next.add(relativePath);
  }
  return next;
}

export type LibraryEntriesByDirectory = ReadonlyMap<string, readonly LibraryEntry[]>;

function flattenInto(
  rows: LibraryRow[],
  dirPath: string,
  depth: number,
  input: {
    entriesByDir: LibraryEntriesByDirectory;
    expandedDirectories: ReadonlySet<string>;
    sort: LibrarySortState;
    typeFilter: LibraryTypeFilter;
    query: string;
  },
): void {
  const entries = input.entriesByDir.get(dirPath);
  if (!entries) return;
  const searching = input.query.trim().length > 0;
  const filtering = input.typeFilter !== "all";
  for (const entry of sortLibraryEntries(entries, input.sort)) {
    if (entry.kind === "directory") {
      const descend = searching || filtering || input.expandedDirectories.has(entry.relativePath);
      const childRows: LibraryRow[] = [];
      if (descend) {
        flattenInto(childRows, entry.relativePath, depth + 1, input);
      }
      const unopened = !input.entriesByDir.has(entry.relativePath);
      const visible = filtering
        ? childRows.length > 0 || unopened
        : searching
          ? entryMatchesLibraryFilters(entry, input) || childRows.length > 0
          : true;
      if (visible) {
        rows.push({ entry, depth });
        rows.push(...childRows);
      }
      continue;
    }
    if (entryMatchesLibraryFilters(entry, input)) {
      rows.push({ entry, depth });
    }
  }
}

export function flattenLibraryRows(input: {
  readonly entriesByDir: LibraryEntriesByDirectory;
  readonly expandedDirectories: ReadonlySet<string>;
  readonly sort: LibrarySortState;
  readonly typeFilter: LibraryTypeFilter;
  readonly query: string;
}): LibraryRow[] {
  const rows: LibraryRow[] = [];
  flattenInto(rows, "", 0, input);
  return rows;
}

export type LiveTitleByDeliveryFolder = ReadonlyMap<string, string>;

export type LibraryEntrySource =
  | { readonly kind: "user" }
  | { readonly kind: "thread"; readonly title: string | null };

export const libraryDeliveryFolder = (threadId: string) =>
  `Artifacts/${encodeURIComponent(threadId)}`;

export function resolveLibraryEntrySource(
  entry: Pick<LibraryEntry, "relativePath">,
  sources: ReadonlyMap<string, LibrarySource>,
  deliveryTitles: LiveTitleByDeliveryFolder,
): LibraryEntrySource | null {
  const source = sources.get(entry.relativePath);
  if (source?.addedBy === "user") return { kind: "user" };
  const [parent, thread, ...rest] = entry.relativePath.split("/");
  const folderTitle = rest.length > 0 ? deliveryTitles.get(`${parent}/${thread}`) : undefined;
  if (!source) return folderTitle ? { kind: "thread", title: folderTitle } : null;
  const liveTitle = source.threadId
    ? deliveryTitles.get(libraryDeliveryFolder(source.threadId))
    : folderTitle;
  return { kind: "thread", title: liveTitle ?? source.threadTitle };
}

export const DEFAULT_EXPANDED_DIRECTORIES: ReadonlySet<string> = new Set(["Artifacts"]);
