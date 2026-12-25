import {
  isSkippedLibraryUploadPath,
  LIBRARY_UPLOAD_MAX_FILES,
  LIBRARY_UPLOAD_MAX_TOTAL_BYTES,
  type ProjectId,
  PROVIDER_SEND_TURN_MAX_FILE_BYTES,
} from "@synara/contracts";
import { LIBRARY_UPLOAD_ROUTE_PATH } from "@synara/shared/binaryTransfer";
import { formatBytes } from "@synara/shared/formatBytes";

import { getFormatLocale, t } from "~/i18n";
import { resolveWsHttpUrl } from "./wsHttpUrl";

export interface LibraryUploadItem {
  readonly path: string;
  readonly file: File;
}

const MAX_NAMED_FILES = 3;

const isOversized = ({ file }: LibraryUploadItem) => file.size > PROVIDER_SEND_TURN_MAX_FILE_BYTES;

export function libraryUploadItems(files: Iterable<File>): LibraryUploadItem[] {
  return Array.from(files, (file) => ({ path: file.webkitRelativePath || file.name, file })).filter(
    ({ path }) => !isSkippedLibraryUploadPath(path),
  );
}

export function splitOversizedLibraryItems(items: readonly LibraryUploadItem[]) {
  const oversizedPaths = items.filter(isOversized).map(({ path }) => path);
  return {
    accepted: items.filter((item) => !isOversized(item)),
    oversizedMessage:
      oversizedPaths.length > 0
        ? oversizedLibraryFilesMessage(oversizedPaths, PROVIDER_SEND_TURN_MAX_FILE_BYTES)
        : null,
  };
}

export function oversizedLibraryFilesMessage(
  paths: readonly string[],
  maxFileBytes: number,
): string {
  const names = paths
    .slice(0, MAX_NAMED_FILES)
    .map((path) => path.split("/").at(-1))
    .join(", ");
  const more = paths.length - MAX_NAMED_FILES;
  return t("workspace:libraryUploadTooLarge", {
    count: paths.length,
    limit: formatBytes(maxFileBytes),
    names: more > 0 ? t("workspace:libraryUploadTooLargeMore", { names, more }) : names,
  });
}

export function libraryUploadLimitMessage(items: readonly LibraryUploadItem[]): string | null {
  if (items.length > LIBRARY_UPLOAD_MAX_FILES) {
    const locale = getFormatLocale();
    return t("workspace:libraryUploadTooMany", {
      total: items.length.toLocaleString(locale),
      limit: LIBRARY_UPLOAD_MAX_FILES.toLocaleString(locale),
    });
  }
  const totalBytes = items.reduce(
    (total, item) => (isOversized(item) ? total : total + item.file.size),
    0,
  );
  return totalBytes > LIBRARY_UPLOAD_MAX_TOTAL_BYTES
    ? t("workspace:libraryUploadTotalTooLarge", {
        limit: formatBytes(LIBRARY_UPLOAD_MAX_TOTAL_BYTES),
      })
    : null;
}

export async function uploadLibraryFile(
  projectId: ProjectId,
  relativePath: string,
  file: File,
  signal?: AbortSignal,
): Promise<void> {
  const nameStart = relativePath.lastIndexOf("/") + 1;
  const params = new URLSearchParams({ projectId, name: relativePath.slice(nameStart) });
  if (nameStart > 0) params.set("relativePath", relativePath.slice(0, nameStart - 1));
  const url = resolveWsHttpUrl(`${LIBRARY_UPLOAD_ROUTE_PATH}?${params.toString()}`, {
    requireBackend: true,
  });
  const response = await fetch(url, {
    method: "POST",
    credentials: "include",
    body: file,
    signal: signal ?? null,
  });
  if (response.ok) return;
  const payload = (await response.json().catch(() => null)) as { readonly error?: unknown } | null;
  throw new Error(
    typeof payload?.error === "string"
      ? payload.error
      : t("workspace:hubFileNotAdded", { name: file.name }),
  );
}
