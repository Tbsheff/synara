import { constants } from "node:fs";
import { fileURLToPath } from "node:url";
import * as fs from "node:fs/promises";
import * as path from "node:path";

import { pngDimensions } from "../pngHeader.ts";
import {
  isSkippedLibraryUploadPath,
  LIBRARY_MAX_PINS,
  LIBRARY_UPLOAD_MAX_FILES,
  LIBRARY_UPLOAD_MAX_TOTAL_BYTES,
  PROVIDER_SEND_TURN_MAX_FILE_BYTES,
  PROVIDER_SEND_TURN_MAX_IMAGE_BYTES,
  type LibraryEntry,
  type LibrarySource,
  type LibraryUploadConflict,
  type LibraryUploadFile,
  type ProjectAgentLibraryPlanUploadResult,
  type ProjectId,
} from "@synara/contracts";
import { normalizeProjectDocumentPath } from "@synara/shared/projectAgent";
import { Effect } from "effect";

import type { GitCoreShape } from "../git/Services/GitCore.ts";
import type { GitCommandError } from "../git/Errors.ts";
import {
  isContainedPath,
  prepareRealPathForWriteWithinRoot,
  resolveRealPathForCreateWithinRoot,
  resolveRealPathWithinRoot,
} from "../workspace/realPathContainment.ts";
import { LibraryError } from "./Errors.ts";
import { commitLibraryChange, initLibraryRepo, readLibrarySources } from "./libraryGit.ts";
import { projectContextRoot } from "./materializer.ts";

const fail = (message: string, code: "not-found" | "forbidden" | "invalid" | "conflict") =>
  new LibraryError({ message, code });

// A stray ".git" segment would hand callers raw control over history plumbing.
const GIT_DIR_SEGMENT = ".git";
const LIBRARY_MARKER_NAME = ".synara-library";
const LIBRARY_MARKER_HEADING = "synara-library";

interface LibraryMarker {
  readonly owner: string | null;
}

const readLibraryMarker = (root: string) =>
  Effect.promise(async (): Promise<LibraryMarker | null> => {
    try {
      const text = await fs.readFile(path.join(root, LIBRARY_MARKER_NAME), "utf8");
      const lines = text.split("\n");
      if (lines[0] !== LIBRARY_MARKER_HEADING) return null;
      return { owner: lines[1]?.trim() || null };
    } catch {
      return null;
    }
  });

const writeLibraryMarker = (root: string, projectId: ProjectId) =>
  Effect.tryPromise({
    try: () =>
      fs.writeFile(
        path.join(root, LIBRARY_MARKER_NAME),
        `${LIBRARY_MARKER_HEADING}\n${projectId}\n`,
        "utf8",
      ),
    catch: toPathError("Could not write the library marker."),
  });
// .git is skipped case-insensitively so case-insensitive filesystems cannot surface a differently-cased repo dir.
const IGNORED_ENTRY_NAMES = new Set([
  ".DS_Store",
  "Thumbs.db",
  ".gitkeep",
  ".gitignore",
  ".gitattributes",
  LIBRARY_MARKER_NAME,
]);

export const isGitDirName = (name: string) => name.toLowerCase() === GIT_DIR_SEGMENT;

// Reserved everywhere: an upload or rename onto .gitignore would rewrite repo policy, and .GITIGNORE hits it on case-insensitive filesystems.
export const isReservedEntryName = (name: string) =>
  [...IGNORED_ENTRY_NAMES].some((reserved) => reserved.toLowerCase() === name.toLowerCase());

const hasGitMetadataSegment = (target: string) =>
  target.split(/[\\/]/).some((segment) => isGitDirName(segment));

// On case-insensitive filesystems `.GIT/config` resolves inside the root while addressing .git, so check the resolved path.
const rejectGitMetadata = (root: string, resolved: string, displayPath: string) =>
  Effect.gen(function* () {
    const realRoot = yield* Effect.tryPromise({
      try: () => fs.realpath(root),
      catch: toPathError(`Could not resolve the library root.`),
    });
    const relative = path.relative(realRoot, resolved);
    if (hasGitMetadataSegment(relative)) {
      return yield* fail(
        `Library path "${displayPath}" addresses repository metadata.`,
        "forbidden",
      );
    }
    return resolved;
  });

export function resolveLibraryRoot(input: {
  readonly stateDir: string;
  readonly projectId: ProjectId;
  readonly libraryPath?: string | undefined;
}): Effect.Effect<string, LibraryError> {
  return Effect.suspend(() => {
    if (input.libraryPath === undefined) {
      return Effect.succeed(
        path.join(projectContextRoot(input.stateDir, input.projectId), "library"),
      );
    }
    if (!path.isAbsolute(input.libraryPath) || input.libraryPath.split(/[\\/]/).includes("..")) {
      return Effect.fail(
        fail("libraryPath must be an absolute path without '..' segments.", "invalid"),
      );
    }
    return Effect.succeed(path.normalize(input.libraryPath));
  });
}

export function normalizeLibraryRelativePath(rawPath: string) {
  return Effect.try({
    try: () => normalizeProjectDocumentPath(rawPath),
    catch: () => fail(`Library path "${rawPath}" is not a valid relative path.`, "invalid"),
  }).pipe(
    Effect.flatMap((normalized) =>
      normalized.split("/").some(isGitDirName)
        ? Effect.fail(fail("Library paths cannot address repository metadata.", "forbidden"))
        : normalized.split("/").some(isReservedEntryName)
          ? Effect.fail(fail(`Library path "${rawPath}" is reserved for Synara.`, "forbidden"))
          : Effect.succeed(normalized),
    ),
  );
}

const toPathError = (message: string) => (cause: unknown) =>
  new LibraryError({ message, code: "invalid", cause });

export function resolveLibraryDir(
  root: string,
  relativePath?: string | undefined,
): Effect.Effect<string, LibraryError> {
  return Effect.gen(function* () {
    const normalized =
      relativePath === undefined || relativePath === ""
        ? ""
        : yield* normalizeLibraryRelativePath(relativePath);
    const candidate = path.resolve(root, ...normalized.split("/").filter(Boolean));
    const resolved = yield* Effect.tryPromise({
      try: () => resolveRealPathWithinRoot(root, candidate),
      catch: toPathError(`Could not resolve "${normalized || "."}" inside the library.`),
    });
    if (resolved === null) {
      return yield* fail(
        `Library path "${normalized || "."}" escapes the library root.`,
        "forbidden",
      );
    }
    yield* rejectGitMetadata(root, resolved, normalized || ".");
    const stat = yield* Effect.tryPromise({
      try: () => fs.stat(resolved),
      catch: () => fail(`Library path "${normalized || "."}" was not found.`, "not-found"),
    });
    if (!stat.isDirectory()) {
      return yield* fail(`Library path "${normalized}" is not a directory.`, "invalid");
    }
    return resolved;
  });
}

export function resolveLibraryTarget(
  root: string,
  relativePath: string,
): Effect.Effect<string, LibraryError> {
  return Effect.gen(function* () {
    const normalized = yield* normalizeLibraryRelativePath(relativePath);
    const candidate = path.resolve(root, ...normalized.split("/"));
    const resolved = yield* Effect.tryPromise({
      try: () => resolveRealPathWithinRoot(root, candidate),
      catch: toPathError(`Could not resolve "${normalized}" inside the library.`),
    });
    if (resolved === null) {
      return yield* fail(`Library path "${normalized}" escapes the library root.`, "forbidden");
    }
    return yield* rejectGitMetadata(root, resolved, normalized);
  });
}

export function readLibraryScreenshot(root: string, source: string, managedStateDir?: string) {
  return Effect.gen(function* () {
    const invalid = fail("Screenshot unavailable.", "not-found");
    const requested = yield* Effect.try({
      try: () => {
        if (
          !/^file:\/\/\/[^/]/i.test(source) ||
          /[?#\\]|%2f|%5c/i.test(source) ||
          decodeURIComponent(source)
            .split("/")
            .some((part) => part === "." || part === "..")
        )
          throw invalid;
        return fileURLToPath(source);
      },
      catch: () => invalid,
    });
    if (!isContainedPath(root, requested) || path.extname(requested).toLowerCase() !== ".png")
      return yield* invalid;
    const relative = path.relative(root, requested);
    const target = yield* resolveLibraryTarget(root, relative);
    return yield* Effect.tryPromise({
      try: async () => {
        const realRoot = await fs.realpath(root);
        if (
          managedStateDir &&
          realRoot !==
            path.resolve(await fs.realpath(managedStateDir), path.relative(managedStateDir, root))
        )
          throw invalid;
        if (target !== path.join(realRoot, relative)) throw invalid;
        const file = await fs.open(
          target,
          constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
        );
        try {
          const stat = await file.stat();
          if (!stat.isFile() || stat.nlink !== 1 || stat.size > PROVIDER_SEND_TURN_MAX_IMAGE_BYTES)
            throw invalid;
          const current = await fs.lstat(target);
          if (
            stat.dev !== current.dev ||
            stat.ino !== current.ino ||
            (await fs.realpath(target)) !== target
          )
            throw invalid;
          const bytes = Buffer.alloc(stat.size);
          const read = await file.read(bytes);
          if (read.bytesRead !== stat.size || !pngDimensions(bytes)) throw invalid;
          return bytes;
        } finally {
          await file.close();
        }
      },
      catch: () => invalid,
    });
  });
}

export function resolveLibraryCreateTarget(
  root: string,
  relativePath: string,
): Effect.Effect<string, LibraryError> {
  return Effect.gen(function* () {
    const normalized = yield* normalizeLibraryRelativePath(relativePath);
    const candidate = path.resolve(root, ...normalized.split("/"));
    const resolved = yield* Effect.tryPromise({
      try: () => resolveRealPathForCreateWithinRoot(root, candidate),
      catch: toPathError(`Could not resolve "${normalized}" inside the library.`),
    });
    if (resolved === null) {
      return yield* fail(`Library path "${normalized}" escapes the library root.`, "forbidden");
    }
    return yield* rejectGitMetadata(root, resolved, normalized);
  });
}

export function resolveLibraryWriteTarget(
  root: string,
  relativePath: string,
): Effect.Effect<string, LibraryError> {
  return Effect.gen(function* () {
    const normalized = yield* normalizeLibraryRelativePath(relativePath);
    const candidate = path.resolve(root, ...normalized.split("/"));
    const resolved = yield* Effect.tryPromise({
      try: () => prepareRealPathForWriteWithinRoot(root, candidate),
      catch: toPathError(`Could not resolve "${normalized}" inside the library.`),
    });
    if (resolved === null) {
      return yield* fail(`Library path "${normalized}" escapes the library root.`, "forbidden");
    }
    return yield* rejectGitMetadata(root, resolved, normalized);
  });
}

// Git tracks no empty directories, so a fresh folder gets a .gitkeep that persists in the commit and stays hidden.
export function createLibraryDirectory(
  root: string,
  relativePath: string,
): Effect.Effect<{ readonly dir: string }, LibraryError> {
  return Effect.gen(function* () {
    const target = yield* resolveLibraryCreateTarget(root, relativePath);
    yield* Effect.tryPromise({
      try: async () => {
        await fs.mkdir(target, { recursive: true });
        if ((await fs.readdir(target)).length === 0) {
          await fs.writeFile(path.join(target, ".gitkeep"), "", "utf8");
        }
      },
      catch: toPathError(`Could not create library directory "${relativePath}".`),
    });
    return { dir: target };
  });
}

const lstatLibraryEntry = (root: string, relativePath: string) =>
  Effect.gen(function* () {
    const normalized = yield* normalizeLibraryRelativePath(relativePath);
    const parentRelative = path.posix.dirname(normalized);
    const leaf = path.posix.basename(normalized);
    const parentDir = yield* resolveLibraryDir(
      root,
      parentRelative === "." ? undefined : parentRelative,
    );
    const target = path.join(parentDir, leaf);
    const stat = yield* Effect.tryPromise({
      try: () => fs.lstat(target),
      catch: () => fail(`Library path "${normalized}" was not found.`, "not-found"),
    });
    return { normalized, leaf, target, stat };
  });

const libraryPinsPath = (root: string) => path.join(root, GIT_DIR_SEGMENT, "synara-pins.json");

const readPinnedPaths = (root: string) =>
  Effect.promise(async (): Promise<readonly string[]> => {
    try {
      const parsed: unknown = JSON.parse(await fs.readFile(libraryPinsPath(root), "utf8"));
      return Array.isArray(parsed)
        ? parsed.filter((entry): entry is string => typeof entry === "string")
        : [];
    } catch {
      return [];
    }
  });

const writePinnedPaths = (root: string, pins: readonly string[]) =>
  Effect.tryPromise({
    try: async () => {
      const temporary = `${libraryPinsPath(root)}.tmp`;
      await fs.writeFile(temporary, JSON.stringify(pins), "utf8");
      await fs.rename(temporary, libraryPinsPath(root));
    },
    catch: toPathError("Could not save the pinned files."),
  });

const updatePinsWithoutFailingTheFileChange = (
  root: string,
  next: (pin: string) => string | null,
) =>
  Effect.gen(function* () {
    const pins = yield* readPinnedPaths(root);
    const updated = pins.flatMap((pin) => next(pin) ?? []);
    if (updated.length === pins.length && updated.every((pin, index) => pin === pins[index])) {
      return;
    }
    yield* writePinnedPaths(root, updated).pipe(
      Effect.catch((cause) => Effect.logWarning("failed to update library pins", { cause })),
    );
  });

const isAtOrInside = (candidate: string, parent: string) =>
  candidate === parent || candidate.startsWith(`${parent}/`);

export function listLibraryPins(root: string): Effect.Effect<LibraryEntry[]> {
  return Effect.gen(function* () {
    const pins: LibraryEntry[] = [];
    for (const pin of yield* readPinnedPaths(root)) {
      const found = yield* lstatLibraryEntry(root, pin).pipe(
        Effect.catch(() => Effect.succeed(null)),
      );
      if (!found?.stat.isFile()) continue;
      pins.push({
        name: found.leaf,
        relativePath: found.normalized,
        kind: "file",
        sizeBytes: found.stat.size,
        modifiedAt: found.stat.mtime.toISOString(),
      });
    }
    return pins;
  });
}

export function setLibraryPin(
  root: string,
  relativePath: string,
  pinned: boolean,
): Effect.Effect<LibraryEntry[], LibraryError> {
  return Effect.gen(function* () {
    const normalized = yield* normalizeLibraryRelativePath(relativePath);
    const others = (yield* listLibraryPins(root))
      .map((pin) => pin.relativePath)
      .filter((pin) => pin !== normalized);
    if (pinned) {
      const { stat } = yield* lstatLibraryEntry(root, normalized);
      if (!stat.isFile()) return yield* fail("Only files can be pinned.", "invalid");
      if (others.length >= LIBRARY_MAX_PINS) {
        return yield* fail(`You can pin up to ${LIBRARY_MAX_PINS} files.`, "invalid");
      }
    }
    yield* writePinnedPaths(root, pinned ? [...others, normalized] : others);
    return yield* listLibraryPins(root);
  });
}

export function deleteLibraryEntry(
  root: string,
  relativePath: string,
): Effect.Effect<void, LibraryError> {
  return Effect.gen(function* () {
    const { normalized, target, stat } = yield* lstatLibraryEntry(root, relativePath);
    yield* Effect.tryPromise({
      try: () =>
        stat.isDirectory() && !stat.isSymbolicLink()
          ? fs.rm(target, { recursive: true })
          : fs.rm(target),
      catch: toPathError(`Could not delete library entry "${normalized}".`),
    });
    yield* updatePinsWithoutFailingTheFileChange(root, (pin) =>
      isAtOrInside(pin, normalized) ? null : pin,
    );
  });
}

// POSIX rename would silently clobber an existing file, losing an uncommitted entry.
export function renameLibraryEntry(
  root: string,
  from: string,
  to: string,
): Effect.Effect<void, LibraryError> {
  return Effect.gen(function* () {
    const source = yield* resolveLibraryTarget(root, from);
    const destination = yield* resolveLibraryCreateTarget(root, to);
    const existing = yield* Effect.tryPromise({
      try: () => fs.stat(destination),
      catch: () => fail("missing", "invalid"),
    }).pipe(Effect.catch(() => Effect.succeed(null)));
    if (existing !== null) {
      return yield* fail(`A library entry already exists at "${to}".`, "conflict");
    }
    yield* Effect.tryPromise({
      try: () => fs.rename(source, destination),
      catch: toPathError(`Could not rename "${from}" to "${to}".`),
    });
    const fromPath = yield* normalizeLibraryRelativePath(from);
    const toPath = yield* normalizeLibraryRelativePath(to);
    yield* updatePinsWithoutFailingTheFileChange(root, (pin) =>
      isAtOrInside(pin, fromPath) ? `${toPath}${pin.slice(fromPath.length)}` : pin,
    );
  });
}

export function listLibraryEntries(
  root: string,
  relativePath?: string | undefined,
  budget?: { remaining: number; truncated: boolean },
): Effect.Effect<LibraryEntry[], LibraryError> {
  return Effect.gen(function* () {
    const normalizedParent =
      relativePath === undefined || relativePath === ""
        ? ""
        : yield* normalizeLibraryRelativePath(relativePath);
    const dir = yield* resolveLibraryDir(root, normalizedParent);
    const dirents = yield* Effect.tryPromise({
      try: async () => {
        if (!budget) return fs.readdir(dir, { withFileTypes: true });
        const entries = [];
        for await (const entry of await fs.opendir(dir)) {
          if (budget.remaining === 0) {
            budget.truncated = true;
            break;
          }
          budget.remaining--;
          entries.push(entry);
        }
        return entries;
      },
      catch: toPathError("Failed to list the library directory."),
    });
    const entries: LibraryEntry[] = [];
    for (const dirent of dirents) {
      if (
        IGNORED_ENTRY_NAMES.has(dirent.name) ||
        isGitDirName(dirent.name) ||
        isReservedEntryName(dirent.name)
      )
        continue;
      const absolutePath = path.join(dir, dirent.name);
      const stat = yield* Effect.tryPromise({
        try: () => fs.lstat(absolutePath),
        catch: toPathError(`Failed to inspect library entry "${dirent.name}".`),
      });
      if (stat.isSymbolicLink()) {
        // Never follow links into the listing; surfacing them as files would let a later preview read escape the root.
        continue;
      }
      const kind = stat.isDirectory() ? "directory" : stat.isFile() ? "file" : null;
      if (kind === null) continue;
      entries.push({
        name: dirent.name,
        // Report against the caller's parent path: the resolved dir may differ when the state dir is a symlink (/var vs /private/var).
        relativePath: normalizedParent ? `${normalizedParent}/${dirent.name}` : dirent.name,
        kind,
        sizeBytes: kind === "file" ? stat.size : 0,
        modifiedAt: stat.mtime.toISOString(),
      });
    }
    entries.sort((a, b) =>
      a.kind !== b.kind ? (a.kind === "directory" ? -1 : 1) : a.name.localeCompare(b.name),
    );
    return entries;
  });
}

export function searchLibraryEntries(
  root: string,
  input: { query: string; cursor?: number | undefined; relativePath?: string | undefined },
  limit = 50,
  maxEntries = 5000,
) {
  return Effect.gen(function* () {
    const matches: LibraryEntry[] = [];
    const needle = input.query.trim().toLowerCase();
    const budget = { remaining: maxEntries, truncated: false };
    const pending = [{ dir: input.relativePath ?? "", depth: 0 }];
    const offset = input.cursor ?? 0;
    let skipped = 0;
    while (pending.length) {
      const current = pending.pop()!;
      const listing = listLibraryEntries(root, current.dir, budget);
      const entries = yield* current.depth === 0
        ? listing
        : listing.pipe(
            Effect.catch(() => {
              budget.truncated = true;
              return Effect.succeed([] as LibraryEntry[]);
            }),
          );
      for (const entry of entries) {
        if (entry.kind === "directory") {
          if (current.depth < 24)
            pending.push({ dir: entry.relativePath, depth: current.depth + 1 });
          else budget.truncated = true;
        }
        if (!entry.relativePath.toLowerCase().includes(needle)) continue;
        if (skipped < offset) {
          skipped++;
          continue;
        }
        if (matches.length === limit)
          return { entries: matches, nextCursor: offset + limit, truncated: budget.truncated };
        matches.push(entry);
      }
      if (budget.remaining === 0 && pending.length) {
        budget.truncated = true;
        break;
      }
    }
    return { entries: matches, nextCursor: null, truncated: budget.truncated };
  });
}

const LIBRARY_DELIVERIES_DIR = "Artifacts";

const libraryFolderSource = (
  folder: string,
  sources: readonly LibrarySource[],
): LibrarySource | null => {
  const inside = sources.filter((source) => source.relativePath.startsWith(`${folder}/`));
  const first = inside[0];
  if (!first) return null;
  return inside.every(
    (source) =>
      source.addedBy === first.addedBy &&
      source.threadId === first.threadId &&
      source.threadTitle === first.threadTitle,
  )
    ? { ...first, relativePath: folder }
    : null;
};

export function listLibraryContext(git: GitCoreShape, root: string) {
  return Effect.gen(function* () {
    const fileSources = yield* readLibrarySources(git, root);
    const entries: LibraryEntry[] = [];
    for (const entry of yield* listLibraryEntries(root)) {
      if (entry.kind !== "directory" || entry.name !== LIBRARY_DELIVERIES_DIR) {
        entries.push(entry);
        continue;
      }
      for (const delivery of yield* listLibraryEntries(root, entry.relativePath)) {
        const madeByThread =
          delivery.kind === "directory" &&
          fileSources.some(
            (source) =>
              source.addedBy === "thread" &&
              source.threadId !== null &&
              encodeURIComponent(source.threadId) === delivery.name &&
              source.relativePath.startsWith(`${delivery.relativePath}/`),
          );
        if (madeByThread) entries.push(...(yield* listLibraryEntries(root, delivery.relativePath)));
        else entries.push(delivery);
      }
    }
    const folderSources = entries.flatMap((entry) =>
      entry.kind === "directory"
        ? (libraryFolderSource(entry.relativePath, fileSources) ?? [])
        : [],
    );
    return {
      entries,
      pins: yield* listLibraryPins(root),
      sources: [...fileSources, ...folderSources],
    };
  });
}

const lstatOrNull = (target: string) => Effect.promise(() => fs.lstat(target).catch(() => null));

const keepBothName = (name: string, kind: "file" | "directory", taken: ReadonlySet<string>) => {
  const parsed = path.posix.parse(name);
  const [stem, extension] = kind === "file" ? [parsed.name, parsed.ext] : [name, ""];
  let candidate = name;
  for (let copy = 2; taken.has(candidate.toLowerCase()); copy += 1) {
    candidate = `${stem} (${copy})${extension}`;
  }
  return candidate;
};

const canReplaceUploadTarget = (parent: string, uploadPaths: readonly string[]) =>
  Effect.gen(function* () {
    for (const uploadPath of uploadPaths) {
      const segments = uploadPath.split("/");
      for (let length = 1; length <= segments.length; length += 1) {
        const stat = yield* lstatOrNull(path.join(parent, ...segments.slice(0, length)));
        if (stat === null) break;
        if (length === segments.length ? !stat.isFile() : !stat.isDirectory()) return false;
      }
    }
    return true;
  });

const leavesLibraryRoot = (uploadPath: string) =>
  /^([a-z]:)?[\\/]/i.test(uploadPath) || uploadPath.split(/[\\/]/).includes("..");

const sortUploadFiles = (files: readonly LibraryUploadFile[]) =>
  Effect.gen(function* () {
    const accepted: string[] = [];
    const skipped: string[] = [];
    const oversized: string[] = [];
    let totalBytes = 0;
    for (const file of files) {
      if (leavesLibraryRoot(file.path)) {
        return yield* fail(`Upload path "${file.path}" escapes the library root.`, "forbidden");
      }
      const normalized = yield* normalizeLibraryRelativePath(file.path).pipe(
        Effect.catch(() => Effect.succeed(null)),
      );
      if (normalized !== file.path || isSkippedLibraryUploadPath(file.path)) {
        skipped.push(file.path);
      } else if (file.sizeBytes > PROVIDER_SEND_TURN_MAX_FILE_BYTES) {
        oversized.push(file.path);
      } else {
        accepted.push(file.path);
        totalBytes += file.sizeBytes;
      }
    }
    if (accepted.length > LIBRARY_UPLOAD_MAX_FILES) {
      return yield* fail(
        `You can add up to ${LIBRARY_UPLOAD_MAX_FILES} files at a time.`,
        "invalid",
      );
    }
    if (totalBytes > LIBRARY_UPLOAD_MAX_TOTAL_BYTES) {
      return yield* fail("You can add up to 2 GB at a time.", "invalid");
    }
    return { accepted, skipped, oversized };
  });

const findUploadConflicts = (parent: string, accepted: readonly string[]) =>
  Effect.gen(function* () {
    const pathsByTopName = new Map<string, string[]>();
    for (const file of accepted) {
      const name = file.split("/")[0]!;
      const group = pathsByTopName.get(name);
      if (group) group.push(file);
      else pathsByTopName.set(name, [file]);
    }
    const siblings = yield* Effect.tryPromise({
      try: () => fs.readdir(parent),
      catch: toPathError("Failed to list the library directory."),
    });
    const taken = new Set(
      [...siblings, ...pathsByTopName.keys()].map((name) => name.toLowerCase()),
    );
    const conflicts: LibraryUploadConflict[] = [];
    for (const [name, paths] of pathsByTopName) {
      if ((yield* lstatOrNull(path.join(parent, name))) === null) continue;
      const kind = paths.some((file) => file.includes("/")) ? "directory" : "file";
      const copyName = keepBothName(name, kind, taken);
      taken.add(copyName.toLowerCase());
      conflicts.push({
        name,
        kind,
        keepBothName: copyName,
        replaceable: yield* canReplaceUploadTarget(parent, paths),
      });
    }
    return conflicts;
  });

export function planLibraryUpload(
  root: string,
  input: {
    readonly relativeDirectory?: string | undefined;
    readonly files: readonly LibraryUploadFile[];
  },
): Effect.Effect<ProjectAgentLibraryPlanUploadResult, LibraryError> {
  return Effect.gen(function* () {
    const parent = yield* resolveLibraryDir(root, input.relativeDirectory);
    const sorted = yield* sortUploadFiles(input.files);
    return {
      ...sorted,
      maxFileBytes: PROVIDER_SEND_TURN_MAX_FILE_BYTES,
      conflicts: yield* findUploadConflicts(parent, sorted.accepted),
    };
  });
}

const LIBRARY_GITIGNORE = ".DS_Store\nThumbs.db\n";
const LIBRARY_GITATTRIBUTES =
  [
    "*.png binary",
    "*.jpg binary",
    "*.jpeg binary",
    "*.gif binary",
    "*.webp binary",
    "*.bmp binary",
    "*.ico binary",
    "*.pdf binary",
    "*.zip binary",
    "*.tar binary",
    "*.gz binary",
    "*.7z binary",
    "*.mp4 binary",
    "*.mp3 binary",
    "*.wav binary",
  ].join("\n") + "\n";

const pathExists = (target: string) =>
  Effect.tryPromise({
    try: async () => {
      await fs.access(target);
      return true;
    },
    catch: () => fail("access failed", "invalid"),
  }).pipe(Effect.catch(() => Effect.succeed(false)));

export function ensureLibraryRepo(
  git: GitCoreShape,
  root: string,
  projectId: ProjectId,
  options?: { readonly isManaged?: boolean | undefined },
): Effect.Effect<void, LibraryError | GitCommandError> {
  return Effect.gen(function* () {
    yield* Effect.tryPromise({
      try: () => fs.mkdir(root, { recursive: true }),
      catch: (cause) => new LibraryError({ message: "Failed to create the library root.", cause }),
    });
    if (yield* pathExists(path.join(root, GIT_DIR_SEGMENT))) {
      const marker = yield* readLibraryMarker(root);
      if (marker === null) {
        if (options?.isManaged !== true) {
          return yield* fail(
            `Library root "${root}" is a git repository that was not created by Synara.`,
            "forbidden",
          );
        }
        yield* writeLibraryMarker(root, projectId);
        return;
      }
      if (marker.owner !== null && marker.owner !== projectId) {
        return yield* fail(`Library root "${root}" already belongs to another hub.`, "forbidden");
      }
      if (marker.owner === null) yield* writeLibraryMarker(root, projectId);
      return;
    }
    yield* initLibraryRepo(git, root);
    yield* Effect.tryPromise({
      try: async () => {
        await fs.writeFile(path.join(root, ".gitignore"), LIBRARY_GITIGNORE, "utf8");
        await fs.writeFile(path.join(root, ".gitattributes"), LIBRARY_GITATTRIBUTES, "utf8");
        await fs.mkdir(path.join(root, "Artifacts"), { recursive: true });
        // Git tracks no empty directories; a keep file makes Artifacts appear in the initial commit and in fresh clones.
        await fs.writeFile(path.join(root, "Artifacts", ".gitkeep"), "", "utf8");
      },
      catch: (cause) =>
        new LibraryError({ message: "Failed to seed the library repository.", cause }),
    });
    yield* writeLibraryMarker(root, projectId);
    yield* commitLibraryChange(git, root, "Initialize library");
  });
}

// The old location is never deleted, so a failed or partial move leaves a usable copy behind.
export function moveLibraryRoot(input: {
  readonly fromRoot: string;
  readonly toRoot: string;
  readonly projectId: ProjectId;
}): Effect.Effect<{ readonly moved: boolean }, LibraryError> {
  return Effect.gen(function* () {
    const fromRoot = path.resolve(input.fromRoot);
    const toRoot = path.resolve(input.toRoot);
    if (fromRoot === toRoot) return { moved: false };
    const [fromReal, toReal] = yield* Effect.all([canonicalize(fromRoot), canonicalize(toRoot)]);
    if (fromReal === toReal) return { moved: false };
    if (isContainedPath(fromRoot, toRoot)) {
      return yield* fail(
        `Library destination "${toRoot}" is nested inside the current library.`,
        "invalid",
      );
    }
    // Validate the destination even when the source was never created, so configure cannot point at an occupied or foreign directory.
    const destinationExists = yield* pathExists(toRoot);
    if (destinationExists) {
      const destinationHasRepo = yield* pathExists(path.join(toRoot, GIT_DIR_SEGMENT));
      if (destinationHasRepo) {
        const marker = yield* readLibraryMarker(toRoot);
        if (marker !== null) {
          if (marker.owner !== null && marker.owner !== input.projectId) {
            return yield* fail(
              `Library destination "${toRoot}" already belongs to another hub.`,
              "conflict",
            );
          }
          return { moved: true };
        }
        return yield* fail(
          `Library destination "${toRoot}" is a git repository that was not created by Synara.`,
          "conflict",
        );
      }
      const remaining = yield* Effect.tryPromise({
        try: () => fs.readdir(toRoot),
        catch: (cause) =>
          new LibraryError({ message: "Failed to inspect the destination library.", cause }),
      });
      if (remaining.length > 0) {
        return yield* fail(
          `Library destination "${toRoot}" already exists and is not empty.`,
          "conflict",
        );
      }
    }
    if (!(yield* pathExists(fromRoot))) return { moved: false };
    yield* Effect.tryPromise({
      try: () => fs.cp(fromRoot, toRoot, { recursive: true, verbatimSymlinks: true }),
      catch: (cause) =>
        new LibraryError({
          message: `Failed to copy the library to "${toRoot}".`,
          code: "invalid",
          cause,
        }),
    });
    const sourceHadRepo = yield* pathExists(path.join(fromRoot, GIT_DIR_SEGMENT));
    const destinationHasRepo = yield* pathExists(path.join(toRoot, GIT_DIR_SEGMENT));
    if (sourceHadRepo && !destinationHasRepo) {
      return yield* fail(
        `Library copy at "${toRoot}" is missing its git metadata; the move was not applied.`,
        "invalid",
      );
    }
    return { moved: true };
  });
}

const canonicalize = (target: string) =>
  Effect.tryPromise({
    try: () => fs.realpath(target),
    catch: () => fail("unresolvable", "invalid"),
  }).pipe(Effect.catch(() => Effect.succeed(path.resolve(target))));

export function assertLibraryRootLocation(input: {
  readonly root: string;
  readonly stateDir: string;
  readonly groupsWorkspaceRoot: string;
  readonly studioWorkspaceRoot: string;
  readonly isCustomPath: boolean;
  readonly projectId: ProjectId;
}): Effect.Effect<void, LibraryError> {
  return Effect.gen(function* () {
    const realRoot = yield* canonicalize(input.root);
    const realStateDir = yield* canonicalize(input.stateDir);
    if (realRoot === realStateDir || isContainedPath(realRoot, realStateDir)) {
      return yield* fail(
        `Library path "${input.root}" cannot be the state directory or one of its ancestors.`,
        "forbidden",
      );
    }
    if (input.isCustomPath) {
      for (const allowed of [input.groupsWorkspaceRoot, input.studioWorkspaceRoot]) {
        const realAllowed = yield* canonicalize(allowed);
        if (realRoot === realAllowed || path.dirname(realRoot) === realAllowed) {
          return yield* fail(
            `Library path "${input.root}" cannot be a workspace folder.`,
            "forbidden",
          );
        }
      }
      const realContextHome = yield* canonicalize(path.join(input.stateDir, "project-context"));
      const relative = path.relative(realContextHome, realRoot);
      const firstSegment = relative.split(path.sep).find((segment) => segment.length > 0);
      if (
        relative === "" ||
        (!relative.startsWith("..") &&
          firstSegment !== undefined &&
          firstSegment !== input.projectId)
      ) {
        return yield* fail(
          `Library path "${input.root}" is inside another hub's managed area.`,
          "forbidden",
        );
      }
    }
    const stat = yield* Effect.tryPromise({
      try: () => fs.stat(realRoot),
      catch: () => fail("missing", "invalid"),
    }).pipe(Effect.catch(() => Effect.succeed(null)));
    if (stat === null) return;
    if (!stat.isDirectory()) {
      return yield* fail(`Library path "${input.root}" is not a directory.`, "invalid");
    }
    const marker = yield* readLibraryMarker(realRoot);
    if (marker !== null) {
      if (marker.owner !== null && marker.owner !== input.projectId) {
        return yield* fail(
          `Library path "${input.root}" already belongs to another hub.`,
          "forbidden",
        );
      }
      return;
    }
    if (yield* pathExists(path.join(realRoot, GIT_DIR_SEGMENT))) {
      if (!input.isCustomPath) return;
      return yield* fail(
        `Library path "${input.root}" is a git repository that was not created by Synara.`,
        "forbidden",
      );
    }
    const remaining = yield* Effect.tryPromise({
      try: () => fs.readdir(realRoot),
      catch: (cause) => new LibraryError({ message: "Failed to inspect the library path.", cause }),
    });
    if (remaining.length > 0) {
      return yield* fail(
        `Library path "${input.root}" is not empty; pick an empty folder or a Synara-managed location.`,
        "forbidden",
      );
    }
  });
}
