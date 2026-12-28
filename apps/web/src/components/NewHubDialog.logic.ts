import type { ProjectId } from "@synara/contracts";
import { threadHasInFlightTurn } from "@synara/shared/groupThreadState";
import { isSidechatThread } from "@synara/shared/sidechatThread";

import type { SidebarThreadSummary } from "~/types";

export interface AddableChat {
  readonly thread: SidebarThreadSummary;
  readonly running: boolean;
}

export function addableChats(input: {
  readonly threads: readonly SidebarThreadSummary[];
  readonly repositoryIds: ReadonlySet<ProjectId>;
  readonly belongsToHub: (thread: SidebarThreadSummary) => boolean;
}): AddableChat[] {
  return input.threads
    .filter(
      (thread) =>
        thread.archivedAt == null &&
        !thread.parentThreadId &&
        !isSidechatThread(thread) &&
        input.repositoryIds.has(thread.projectId) &&
        !input.belongsToHub(thread),
    )
    .map((thread) => ({
      thread,
      running:
        threadHasInFlightTurn(thread) ||
        thread.hasLiveTailWork === true ||
        thread.hasPendingApprovals === true ||
        thread.hasPendingUserInput === true,
    }))
    .toSorted((left, right) => activityAt(right.thread).localeCompare(activityAt(left.thread)));
}

export const activityAt = (thread: SidebarThreadSummary) => thread.updatedAt ?? thread.createdAt;

const readFile = (entry: FileSystemFileEntry) =>
  new Promise<File>((resolve, reject) => entry.file(resolve, reject));

const readBatch = (reader: FileSystemDirectoryReader) =>
  new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));

async function readDirectory(entry: FileSystemDirectoryEntry): Promise<FileSystemEntry[]> {
  const reader = entry.createReader();
  const entries: FileSystemEntry[] = [];
  for (let batch = await readBatch(reader); batch.length > 0; batch = await readBatch(reader)) {
    entries.push(...batch);
  }
  return entries;
}

async function readEntry(entry: FileSystemEntry): Promise<File[]> {
  if (entry.isDirectory) {
    const children = await readDirectory(entry as FileSystemDirectoryEntry);
    return (await Promise.all(children.map(readEntry))).flat();
  }
  const file = await readFile(entry as FileSystemFileEntry);
  const path = entry.fullPath.replace(/^\//, "");
  if (path.includes("/")) Object.defineProperty(file, "webkitRelativePath", { value: path });
  return [file];
}

export function readDroppedFiles(transfer: DataTransfer): Promise<File[]> {
  const entriesReadDuringEvent = [...transfer.items].flatMap(
    (item) => item.webkitGetAsEntry?.() ?? [],
  );
  if (entriesReadDuringEvent.length === 0) return Promise.resolve([...transfer.files]);
  return Promise.all(entriesReadDuringEvent.map(readEntry)).then((files) => files.flat());
}
