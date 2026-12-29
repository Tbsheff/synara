import type { LibraryEntry } from "@synara/contracts";
import { isSupportedLocalImagePath, lowerCaseExtensionOf } from "@synara/shared/localPreviewFiles";

export const HUB_ARTIFACTS_DIRECTORY = "Artifacts";
export const HUB_ARTIFACT_STRIP_LIMIT = 12;
export const HUB_ARTIFACT_TEXT_PREVIEW_MAX_BYTES = 256 * 1024;

const HUB_ARTIFACT_LIST_MAX_PAGES = 10;
const HUB_ARTIFACT_EXCERPT_MAX_LINES = 8;
const HTML_EXTENSIONS: ReadonlySet<string> = new Set([".html", ".htm"]);
const TEXT_EXTENSIONS: ReadonlySet<string> = new Set([
  ".csv",
  ".json",
  ".log",
  ".markdown",
  ".md",
  ".mdx",
  ".txt",
  ".yaml",
  ".yml",
]);

export type HubArtifactPreviewKind = "image" | "html" | "text" | "icon";

export interface HubArtifact {
  readonly name: string;
  readonly relativePath: string;
  readonly modifiedAt: string;
  readonly previewKind: HubArtifactPreviewKind;
}

export interface HubArtifactSeenState {
  readonly baselineAt: string;
  readonly openedVersions: Readonly<Record<string, string>>;
}

export interface HubArtifactPage {
  readonly root: string;
  readonly entries: readonly LibraryEntry[];
  readonly nextCursor?: number | null | undefined;
}

export function resolveHubArtifactPreviewKind(
  entry: Pick<LibraryEntry, "relativePath" | "sizeBytes">,
): HubArtifactPreviewKind {
  if (isSupportedLocalImagePath(entry.relativePath)) return "image";
  const extension = lowerCaseExtensionOf(entry.relativePath);
  if (extension === null || entry.sizeBytes > HUB_ARTIFACT_TEXT_PREVIEW_MAX_BYTES) return "icon";
  if (HTML_EXTENSIONS.has(extension)) return "html";
  return TEXT_EXTENSIONS.has(extension) ? "text" : "icon";
}

export function selectRecentHubArtifacts(entries: readonly LibraryEntry[]): readonly HubArtifact[] {
  return entries
    .filter(
      (entry) =>
        entry.kind === "file" &&
        !entry.name.startsWith(".") &&
        entry.relativePath.startsWith(`${HUB_ARTIFACTS_DIRECTORY}/`),
    )
    .toSorted(
      (left, right) =>
        right.modifiedAt.localeCompare(left.modifiedAt) ||
        left.relativePath.localeCompare(right.relativePath),
    )
    .slice(0, HUB_ARTIFACT_STRIP_LIMIT)
    .map((entry) => ({
      name: entry.name,
      relativePath: entry.relativePath,
      modifiedAt: entry.modifiedAt,
      previewKind: resolveHubArtifactPreviewKind(entry),
    }));
}

export function groupHubArtifactsByThreadId(
  artifacts: readonly HubArtifact[],
): ReadonlyMap<string, readonly HubArtifact[]> {
  const byThreadId = new Map<string, HubArtifact[]>();
  for (const artifact of artifacts) {
    const [, folder, ...rest] = artifact.relativePath.split("/");
    if (!folder || rest.length === 0) continue;
    const threadId = decodeArtifactFolder(folder);
    byThreadId.set(threadId, [...(byThreadId.get(threadId) ?? []), artifact]);
  }
  return byThreadId;
}

function decodeArtifactFolder(folder: string): string {
  try {
    return decodeURIComponent(folder);
  } catch {
    return folder;
  }
}

export async function loadRecentHubArtifacts(
  listPage: (cursor: number | undefined) => Promise<HubArtifactPage>,
): Promise<{ readonly root: string; readonly artifacts: readonly HubArtifact[] }> {
  let page = await listPage(undefined);
  const entries = [...page.entries];
  for (let read = 1; read < HUB_ARTIFACT_LIST_MAX_PAGES && page.nextCursor; read += 1) {
    page = await listPage(page.nextCursor);
    entries.push(...page.entries);
  }
  return { root: page.root, artifacts: selectRecentHubArtifacts(entries) };
}

export function isHubArtifactNew(
  artifact: Pick<HubArtifact, "relativePath" | "modifiedAt">,
  seen: HubArtifactSeenState | undefined,
): boolean {
  if (!seen || artifact.modifiedAt <= seen.baselineAt) return false;
  return seen.openedVersions[artifact.relativePath] !== artifact.modifiedAt;
}

export function hubArtifactTextExcerpt(contents: string): string {
  return contents
    .split("\n")
    .map((line) => line.replace(/^#+\s+/, "").trimEnd())
    .filter((line) => line.trim().length > 0)
    .slice(0, HUB_ARTIFACT_EXCERPT_MAX_LINES)
    .join("\n");
}
