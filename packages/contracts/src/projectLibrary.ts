import { Schema } from "effect";

import { NonNegativeInt, ProjectId, ThreadId, TrimmedNonEmptyString } from "./baseSchemas";
import { LibraryEntry } from "./projectAgent";

export const LIBRARY_UPLOAD_MAX_FILES = 1_000;
export const LIBRARY_UPLOAD_MAX_TOTAL_BYTES = 2 * 1024 * 1024 * 1024;
export const LIBRARY_MAX_PINS = 50;

const LibraryPath = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(4_096));

export const LibrarySource = Schema.Struct({
  relativePath: TrimmedNonEmptyString,
  addedBy: Schema.Literals(["user", "thread"]),
  threadId: Schema.NullOr(ThreadId),
  threadTitle: Schema.NullOr(TrimmedNonEmptyString),
});
export type LibrarySource = typeof LibrarySource.Type;

export const ProjectAgentLibraryContextInput = Schema.Struct({ projectId: ProjectId });
export type ProjectAgentLibraryContextInput = typeof ProjectAgentLibraryContextInput.Type;

export const ProjectAgentLibraryContextResult = Schema.Struct({
  root: TrimmedNonEmptyString,
  entries: Schema.Array(LibraryEntry),
  pins: Schema.Array(LibraryEntry),
  sources: Schema.Array(LibrarySource),
});
export type ProjectAgentLibraryContextResult = typeof ProjectAgentLibraryContextResult.Type;

export const ProjectAgentLibrarySetPinnedInput = Schema.Struct({
  projectId: ProjectId,
  relativePath: LibraryPath,
  pinned: Schema.Boolean,
});
export type ProjectAgentLibrarySetPinnedInput = typeof ProjectAgentLibrarySetPinnedInput.Type;

export const ProjectAgentLibrarySetPinnedResult = Schema.Struct({
  pins: Schema.Array(LibraryEntry),
});
export type ProjectAgentLibrarySetPinnedResult = typeof ProjectAgentLibrarySetPinnedResult.Type;

export const LibraryUploadFile = Schema.Struct({ path: LibraryPath, sizeBytes: NonNegativeInt });
export type LibraryUploadFile = typeof LibraryUploadFile.Type;

export const ProjectAgentLibraryPlanUploadInput = Schema.Struct({
  projectId: ProjectId,
  relativeDirectory: Schema.optional(LibraryPath),
  files: Schema.Array(LibraryUploadFile).check(Schema.isMaxLength(LIBRARY_UPLOAD_MAX_FILES)),
});
export type ProjectAgentLibraryPlanUploadInput = typeof ProjectAgentLibraryPlanUploadInput.Type;

export const LibraryUploadConflict = Schema.Struct({
  name: Schema.String,
  kind: Schema.Literals(["file", "directory"]),
  keepBothName: Schema.String,
  replaceable: Schema.Boolean,
});
export type LibraryUploadConflict = typeof LibraryUploadConflict.Type;

export const ProjectAgentLibraryPlanUploadResult = Schema.Struct({
  accepted: Schema.Array(Schema.String),
  skipped: Schema.Array(Schema.String),
  oversized: Schema.Array(Schema.String),
  maxFileBytes: NonNegativeInt,
  conflicts: Schema.Array(LibraryUploadConflict),
});
export type ProjectAgentLibraryPlanUploadResult = typeof ProjectAgentLibraryPlanUploadResult.Type;

export function isSkippedLibraryUploadPath(path: string): boolean {
  const segments = path.split("/");
  const insidePickedFolder = segments.slice(1);
  return (
    segments.some((segment) => /^(\.git|node_modules)$/i.test(segment)) ||
    insidePickedFolder.some((segment) => segment.startsWith(".") || /^thumbs\.db$/i.test(segment))
  );
}
