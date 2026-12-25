import { createHash, randomUUID } from "node:crypto";
import * as fs from "node:fs/promises";
import * as path from "node:path";

import type {
  ProjectActivity,
  ProjectAgentConfig,
  ProjectId,
  ThreadId,
  TurnId,
} from "@synara/contracts";
import { Effect } from "effect";

import type { GitCoreShape } from "../git/Services/GitCore.ts";
import type {
  ProjectionThreadMessage,
  ProjectionThreadMessageRepositoryShape,
} from "../persistence/Services/ProjectionThreadMessages.ts";
import type {
  ProjectionTurn,
  ProjectionTurnRepositoryShape,
} from "../persistence/Services/ProjectionTurns.ts";
import { isSensitiveKey } from "../sensitiveKeys.ts";
import { ProjectAgentServiceError } from "./Errors.ts";
import type { HubContextPacketRole } from "./hubContextPacket.ts";
import { commitLibraryChange, withLibraryQueue, withLibraryRootLock } from "./libraryGit.ts";
import { libraryDeliveryOwner, saveLibraryEdits } from "./libraryOwnership.ts";
import {
  ensureLibraryRepo,
  isGitDirName,
  isReservedEntryName,
  normalizeLibraryRelativePath,
  resolveLibraryWriteTarget,
} from "./libraryStore.ts";
import type { ProjectAgentPrincipal } from "./principal.ts";
import type { ProjectAgentServiceShape } from "./Services/ProjectAgentService.ts";

const MAX_FILES = 10_000;
const MAX_BYTES = 256 * 1024 * 1024;
const MAX_OUTPUT_FILES = 32;
const MAX_OUTPUT_BYTES = 2 * 1024 * 1024;
const OUTPUT_DIRECTORY = /^\.synara-output-[a-f0-9]{64}(?:\/|$)/;
const OUTPUT_FILE = /^[a-z0-9][a-z0-9 ._-]{0,150}\.(md|txt|csv)$/i;
const SECRET_TEXT =
  /-----BEGIN [A-Z ]*PRIVATE KEY-----|:\/\/[^\s/:]+:[^\s/]+@|\bBearer\s+\S+|\b(?:gh[pousr]_|github_pat_|sk-|xox[baprs]-|AKIA)[a-z0-9_-]{12,}/i;

type DeliveryInput = Parameters<ProjectAgentServiceShape["libraryAdd"]>[0];
type DeliveryResult = { readonly path: string; readonly commitSha: string };
type HubThreadPrincipal = Exclude<ProjectAgentPrincipal, { kind: "user" | "unmanaged" }>;
type CallerSource = {
  readonly source: string;
  readonly relative: string;
  readonly threadTitle: string;
};
type SourceFile = {
  readonly source: string;
  readonly destination: string;
  readonly size: number;
  readonly dev: number;
  readonly ino: number;
};
type TargetFile = SourceFile & { readonly target: string };

const fail = (message: string, code: ProjectAgentServiceError["code"]) =>
  new ProjectAgentServiceError({ message, code });
const wrap = (message: string) => (cause: unknown) =>
  cause instanceof ProjectAgentServiceError
    ? cause
    : new ProjectAgentServiceError({ message, code: "invalid", cause });
const digest = (...parts: readonly string[]) =>
  createHash("sha256").update(JSON.stringify(parts)).digest("hex");

const outputReceipt = (threadId: ThreadId, relative: string) =>
  `output:${digest(threadId, relative)}`;

export const workerOutputDirectory = (threadId: ThreadId, messageId: string) =>
  `.synara-output-${digest(threadId, messageId)}`;

export const collectsWorkerOutput = (config: ProjectAgentConfig | null) =>
  Boolean(
    config?.enabled &&
    !config.pausedAt &&
    !config.archivedAt &&
    !config.libraryRemoteUrl &&
    config.libraryPath === undefined,
  );

export function libraryDeliveryGuidance(role: HubContextPacketRole, directory?: string): string {
  if (role !== "worker") return "";
  const guidance = directory
    ? ` For requested local Library deliverables only, write finished .md, .txt or .csv files directly inside ${directory}/ in your workspace. Do not commit that folder. Synara collects the files after successful completion (up to ${MAX_OUTPUT_FILES} files, 2 MiB each). Use synara_project_library_add instead for other formats or specific destinations.`
    : " For requested deliverables use synara_project_library_add during this turn.";
  return `${guidance} Exclude credentials, private data and scratch files.`;
}

function assertSafeOutput(bytes: Buffer) {
  const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  const namesASecret = [...text.matchAll(/([a-zA-Z_][\w.-]{0,100})["']?\s*[:=]/g)].some((match) =>
    isSensitiveKey(match[1]!),
  );
  if (namesASecret || text.includes("\0") || SECRET_TEXT.test(text))
    throw fail("A worker file looks like it holds a secret, so it was not collected.", "invalid");
}

const isDuringTurn = (turn: ProjectionTurn, createdAt: string) =>
  turn.requestedAt <= createdAt && turn.completedAt !== null && createdAt <= turn.completedAt;

function completedTurnMessageIds(
  turns: readonly ProjectionTurn[],
  messages: readonly ProjectionThreadMessage[],
  unsettledTurnId: TurnId | null,
): readonly string[] {
  const completed = turns.filter(
    (turn) => turn.state === "completed" && turn.turnId !== null && turn.turnId !== unsettledTurnId,
  );
  const starters = completed.flatMap((turn) =>
    turn.pendingMessageId === null
      ? []
      : [{ messageId: turn.pendingMessageId, at: turn.requestedAt }],
  );
  const steered = messages
    .filter(
      (message) =>
        message.role === "user" &&
        message.startsNewTurn === false &&
        completed.some((turn) =>
          message.turnId === null
            ? isDuringTurn(turn, message.createdAt)
            : message.turnId === turn.turnId,
        ),
    )
    .map((message) => ({ messageId: message.messageId, at: message.createdAt }));
  return [...starters, ...steered]
    .toSorted((a, b) => a.at.localeCompare(b.at))
    .map(({ messageId }) => messageId);
}

async function listOutputNames(directory: string): Promise<readonly string[]> {
  const names: string[] = [];
  for await (const entry of await fs.opendir(directory)) {
    const allowed =
      names.length < MAX_OUTPUT_FILES &&
      entry.isFile() &&
      OUTPUT_FILE.test(entry.name) &&
      !isSensitiveKey(path.parse(entry.name).name);
    if (!allowed) throw new Error("Invalid output");
    names.push(entry.name);
  }
  return names;
}

async function inspectSource(
  source: string,
  destination: string,
  automatic: boolean,
): Promise<readonly SourceFile[]> {
  const files: SourceFile[] = [];
  let totalBytes = 0;
  const visitDirectory = async (src: string, dst: string) => {
    for (const entry of await fs.readdir(src)) {
      if (isGitDirName(entry) || isReservedEntryName(entry) || entry === "node_modules") continue;
      if (entry.includes("\\") || entry.trim() !== entry) throw new Error("Invalid file name");
      await visit(path.join(src, entry), `${dst}/${entry}`);
    }
  };
  const visit = async (src: string, dst: string): Promise<void> => {
    const stat = await fs.lstat(src);
    if (automatic && (!stat.isFile() || stat.size > MAX_OUTPUT_BYTES))
      throw new Error("Invalid worker output");
    if (stat.isDirectory()) return visitDirectory(src, dst);
    if (!stat.isFile()) return;
    if (stat.nlink !== 1) throw new Error("Cannot deliver linked files");
    totalBytes += stat.size;
    if (files.length >= MAX_FILES || totalBytes > MAX_BYTES)
      throw fail("A library add is limited to 10,000 files and 256 MB.", "invalid");
    files.push({ source: src, destination: dst, size: stat.size, dev: stat.dev, ino: stat.ino });
  };
  await visit(source, destination);
  if (!files.length) throw new Error("No files to deliver");
  return files;
}

async function openUnchangedSource(file: SourceFile) {
  const handle = await fs.open(
    file.source,
    fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0) | (fs.constants.O_NONBLOCK ?? 0),
  );
  const current = await handle.stat();
  const unchanged =
    current.isFile() &&
    current.nlink === 1 &&
    current.dev === file.dev &&
    current.ino === file.ino &&
    current.size === file.size &&
    (await fs.realpath(file.source)) === file.source;
  if (unchanged) return handle;
  await handle.close();
  throw new Error("Library source changed during delivery");
}

async function writeCopy(
  input: fs.FileHandle,
  output: fs.FileHandle,
  size: number,
  automatic: boolean,
) {
  if (automatic) {
    const bytes = Buffer.alloc(size);
    const { bytesRead } = await input.read(bytes, 0, size, 0);
    if (bytesRead !== size || (await input.stat()).size !== size)
      throw new Error("Incomplete worker output");
    assertSafeOutput(bytes);
    await output.writeFile(bytes);
    return;
  }
  if (size === 0) return;
  const stream = input.createReadStream({ end: size - 1, autoClose: false });
  for await (const chunk of stream) await output.writeFile(chunk);
  if ((await output.stat()).size !== size) throw new Error("Incomplete Library file");
}

async function copyFile(file: TargetFile, automatic: boolean) {
  const temp = path.join(path.dirname(file.target), `.delivery-${randomUUID()}`);
  const input = await openUnchangedSource(file);
  try {
    const output = await fs.open(temp, "wx");
    try {
      await writeCopy(input, output, file.size, automatic).finally(() => output.close());
      await fs.rename(temp, file.target);
    } finally {
      await fs.rm(temp, { force: true });
    }
  } finally {
    await input.close();
  }
}

const isExisting = (target: string) =>
  Effect.promise(() =>
    fs.lstat(target).then(
      () => true,
      () => false,
    ),
  );

function resolveTargets(root: string, files: readonly SourceFile[]) {
  return Effect.gen(function* () {
    const physicalRoot = yield* Effect.tryPromise({
      try: () => fs.realpath(root),
      catch: wrap("Failed to resolve the Library root."),
    });
    return yield* Effect.forEach(files, (file) =>
      Effect.gen(function* () {
        const target = yield* resolveLibraryWriteTarget(root, file.destination).pipe(
          Effect.mapError(wrap("Failed to resolve the library destination.")),
        );
        if (target !== path.resolve(physicalRoot, file.destination))
          return yield* fail("Library delivery cannot follow destination links.", "forbidden");
        return { ...file, target };
      }),
    );
  });
}

function protectExistingFiles(
  git: GitCoreShape,
  root: string,
  destination: string,
  files: readonly TargetFile[],
  principal: HubThreadPrincipal,
) {
  return Effect.gen(function* () {
    const existing = yield* Effect.filter(files, (file) => isExisting(file.target), {
      concurrency: 16,
    });
    if (existing.length === 0) return;
    if (principal.kind !== "coordinator") {
      yield* Effect.forEach(
        existing,
        (file) =>
          libraryDeliveryOwner(git, root, file.destination).pipe(
            Effect.flatMap((owner) =>
              owner === null || owner === principal.threadId
                ? Effect.void
                : Effect.fail(
                    fail(
                      `"${file.destination}" was delivered by another thread. Choose a different destinationPath.`,
                      "conflict",
                    ),
                  ),
            ),
          ),
        { concurrency: 8, discard: true },
      );
    }
    yield* saveLibraryEdits(git, root, destination);
  }).pipe(Effect.mapError(wrap("Failed to check existing Library files.")));
}

function copySourceTree(input: {
  readonly git: GitCoreShape;
  readonly root: string;
  readonly source: string;
  readonly destination: string;
  readonly principal: HubThreadPrincipal;
  readonly automatic: boolean;
}) {
  return Effect.gen(function* () {
    const files = yield* Effect.tryPromise({
      try: () => inspectSource(input.source, input.destination, input.automatic),
      catch: wrap("Failed to inspect Library files."),
    });
    const targets = yield* resolveTargets(input.root, files);
    yield* protectExistingFiles(input.git, input.root, input.destination, targets, input.principal);
    yield* Effect.tryPromise({
      try: async () => {
        for (const file of targets) await copyFile(file, input.automatic);
      },
      catch: wrap("Failed to copy into the hub library."),
    });
  });
}

function resolveDestination(
  root: string,
  input: DeliveryInput,
  principal: HubThreadPrincipal,
  caller: CallerSource,
) {
  return Effect.gen(function* () {
    const baseName = path.basename(caller.source);
    const artifact = OUTPUT_DIRECTORY.test(caller.relative)
      ? caller.relative.split("/").slice(1).join("/")
      : caller.relative;
    const workerFolder = `Artifacts/${encodeURIComponent(principal.threadId)}`;
    const byDefault =
      principal.kind === "worker" ? [workerFolder, artifact].filter(Boolean).join("/") : baseName;
    const requested = yield* normalizeLibraryRelativePath(input.destinationPath ?? byDefault).pipe(
      Effect.mapError(wrap("Failed to resolve the library destination.")),
    );
    if (input.destinationPath === undefined) return requested;
    const existing = yield* Effect.promise(() =>
      fs.lstat(path.resolve(root, requested)).catch(() => null),
    );
    return existing?.isDirectory() ? `${requested}/${baseName}` : requested;
  });
}

export function makeLibraryDelivery(dependencies: {
  readonly git: GitCoreShape;
  readonly projectionTurns: Pick<ProjectionTurnRepositoryShape, "listByThreadId">;
  readonly projectionMessages: Pick<ProjectionThreadMessageRepositoryShape, "listByThreadId">;
  readonly requireProjectAccess: (
    principal: ProjectAgentPrincipal,
    projectId: ProjectId,
  ) => Effect.Effect<void, ProjectAgentServiceError>;
  readonly resolvePrincipal: (
    threadId: ThreadId,
  ) => Effect.Effect<ProjectAgentPrincipal, ProjectAgentServiceError>;
  readonly resolveWorkspace: (
    threadId: ThreadId,
  ) => Effect.Effect<{ readonly workspaceRoot: string }, ProjectAgentServiceError>;
  readonly resolveSource: (
    principal: ProjectAgentPrincipal,
    sourcePath: string,
  ) => Effect.Effect<CallerSource, ProjectAgentServiceError>;
  readonly resolveRoot: (projectId: ProjectId) => Effect.Effect<
    {
      readonly root: string;
      readonly agentConfig: ProjectAgentConfig | null;
      readonly libraryIsManaged: boolean;
    },
    ProjectAgentServiceError
  >;
  readonly push: (root: string, config: ProjectAgentConfig | null) => Effect.Effect<unknown>;
  readonly readReceipt: (
    requestId: string,
    projectId: ProjectId,
  ) => Effect.Effect<string | null, ProjectAgentServiceError>;
  readonly storeReceipt: (
    requestId: string,
    projectId: ProjectId,
    operation: string,
    result: unknown,
  ) => Effect.Effect<unknown, ProjectAgentServiceError>;
  readonly appendActivity: (
    activity: Omit<ProjectActivity, "id" | "sequence">,
  ) => Effect.Effect<unknown, ProjectAgentServiceError>;
}) {
  const { git, projectionTurns, projectionMessages } = dependencies;

  const resolveAndCommitUnderLock = (
    input: DeliveryInput,
    principal: HubThreadPrincipal,
    automatic: boolean,
    library: { readonly root: string; readonly libraryIsManaged: boolean },
  ) =>
    Effect.gen(function* () {
      const { root } = library;
      const caller = yield* dependencies.resolveSource(principal, input.sourcePath);
      if (automatic && caller.relative !== input.sourcePath)
        return yield* fail("Cannot collect linked output.", "forbidden");
      yield* ensureLibraryRepo(git, root, input.projectId, {
        isManaged: library.libraryIsManaged,
      }).pipe(Effect.mapError(wrap("Failed to prepare the hub library.")));
      const destination = yield* resolveDestination(root, input, principal, caller);
      yield* copySourceTree({
        git,
        root,
        source: caller.source,
        destination,
        principal,
        automatic,
      });
      const { commitSha } = yield* commitLibraryChange(
        git,
        root,
        `Add ${destination} from ${caller.threadTitle} [${principal.threadId}]`,
        automatic ? destination : undefined,
      ).pipe(Effect.mapError(wrap("Failed to commit the hub library.")));
      return { caller, result: { path: destination, commitSha } satisfies DeliveryResult };
    });

  const deliver = (input: DeliveryInput, principal: ProjectAgentPrincipal, automatic: boolean) =>
    Effect.gen(function* () {
      yield* dependencies.requireProjectAccess(principal, input.projectId);
      if (principal.kind === "user" || principal.kind === "unmanaged")
        return yield* fail("Library delivery requires a hub thread.", "forbidden");
      const requestId =
        automatic || principal.kind !== "worker"
          ? input.requestId
          : `delivery:${digest(principal.threadId, input.requestId)}`;
      return yield* withLibraryRootLock(
        input.projectId,
        Effect.gen(function* () {
          const receipt = yield* dependencies.readReceipt(requestId, input.projectId);
          if (receipt !== null) return JSON.parse(receipt) as DeliveryResult;
          const library = yield* dependencies.resolveRoot(input.projectId);
          if (automatic && !collectsWorkerOutput(library.agentConfig))
            return yield* fail("Local Library collection unavailable.", "forbidden");
          const { caller, result } = yield* withLibraryQueue(
            library.root,
            resolveAndCommitUnderLock(input, principal, automatic, library),
          );
          if (!automatic) {
            if (principal.kind === "worker" && OUTPUT_DIRECTORY.test(caller.relative))
              yield* dependencies.storeReceipt(
                outputReceipt(principal.threadId, caller.relative),
                input.projectId,
                "libraryAdd",
                result,
              );
            yield* dependencies.push(library.root, library.agentConfig);
          }
          yield* dependencies.appendActivity({
            projectId: input.projectId,
            kind: "document-written",
            actorKind: principal.kind === "coordinator" ? "coordinator" : "worker",
            actorThreadId: principal.threadId,
            goalId: null,
            taskId: principal.kind === "worker" ? principal.taskId : null,
            source: result.path.length <= 504 ? { path: `library/${result.path}` } : null,
            summary: `Added ${result.path} to the library from ${caller.threadTitle}`,
            createdAt: new Date().toISOString(),
          });
          yield* dependencies.storeReceipt(requestId, input.projectId, "libraryAdd", result);
          return result;
        }),
      );
    });

  const findUncollectedDirectories = (projectId: ProjectId, threadId: ThreadId) =>
    Effect.gen(function* () {
      const { workspaceRoot } = yield* dependencies.resolveWorkspace(threadId);
      const names = yield* Effect.tryPromise({
        try: () => fs.readdir(workspaceRoot),
        catch: wrap("Failed to look for worker files."),
      });
      return yield* Effect.filter(
        names.filter((name) => OUTPUT_DIRECTORY.test(name)),
        (name) =>
          dependencies
            .readReceipt(outputReceipt(threadId, name), projectId)
            .pipe(Effect.map((receipt) => receipt === null)),
      );
    });

  const findReadyDirectories = (
    projectId: ProjectId,
    threadId: ThreadId,
    unsettledTurnId: TurnId | null,
  ) =>
    Effect.gen(function* () {
      const uncollected = new Set(yield* findUncollectedDirectories(projectId, threadId));
      if (uncollected.size === 0) return [];
      const [turns, messages] = yield* Effect.all([
        projectionTurns.listByThreadId({ threadId }),
        projectionMessages.listByThreadId({ threadId }),
      ]).pipe(Effect.mapError(wrap("Failed to load completed worker turns.")));
      return completedTurnMessageIds(turns, messages, unsettledTurnId)
        .map((messageId) => workerOutputDirectory(threadId, messageId))
        .filter((directory) => uncollected.has(directory));
    });

  const collectDirectory = (
    projectId: ProjectId,
    principal: ProjectAgentPrincipal & { readonly kind: "worker" },
    directory: string,
  ) =>
    Effect.gen(function* () {
      const caller = yield* dependencies.resolveSource(principal, directory);
      if (caller.relative !== directory)
        return yield* fail("Cannot collect linked output.", "forbidden");
      const names = yield* Effect.tryPromise({
        try: () => listOutputNames(caller.source),
        catch: wrap("Invalid worker output directory."),
      });
      for (const name of names) {
        const sourcePath = `${directory}/${name}`;
        yield* deliver(
          { projectId, requestId: outputReceipt(principal.threadId, sourcePath), sourcePath },
          principal,
          true,
        );
      }
      yield* dependencies.storeReceipt(
        outputReceipt(principal.threadId, directory),
        projectId,
        "outputsCollected",
        { directory },
      );
    });

  const reportFailure = (
    projectId: ProjectId,
    threadId: ThreadId,
    error: ProjectAgentServiceError,
  ) =>
    dependencies
      .appendActivity({
        projectId,
        kind: "error",
        actorKind: "system",
        actorThreadId: threadId,
        goalId: null,
        taskId: null,
        source: null,
        summary: `Could not collect all worker files. ${error.message} Check the output folder and retry Library delivery.`,
        createdAt: new Date().toISOString(),
      })
      .pipe(Effect.catch(() => Effect.void));

  const collect = (projectId: ProjectId, threadId: ThreadId, unsettledTurnId: TurnId | null) =>
    Effect.gen(function* () {
      const principal = yield* dependencies.resolvePrincipal(threadId);
      if (principal.kind !== "worker" || principal.projectId !== projectId) return;
      const directories = yield* findReadyDirectories(projectId, threadId, unsettledTurnId);
      for (const directory of directories) {
        const mayRetry = directory === directories.at(-1);
        yield* collectDirectory(projectId, principal, directory).pipe(
          Effect.catch((error) =>
            reportFailure(projectId, threadId, error).pipe(
              Effect.andThen(
                mayRetry
                  ? Effect.void
                  : dependencies.storeReceipt(
                      outputReceipt(threadId, directory),
                      projectId,
                      "outputsRefused",
                      { directory },
                    ),
              ),
            ),
          ),
        );
      }
    });

  return {
    deliver: (input: DeliveryInput, principal: ProjectAgentPrincipal) =>
      deliver(input, principal, false),
    collect: (projectId: ProjectId, threadId: ThreadId, unsettledTurnId: TurnId | null) =>
      collect(projectId, threadId, unsettledTurnId).pipe(
        Effect.catch((error) => reportFailure(projectId, threadId, error)),
        Effect.asVoid,
      ),
  };
}
