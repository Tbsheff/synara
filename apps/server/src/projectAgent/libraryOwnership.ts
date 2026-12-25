import { Effect } from "effect";

import type { GitCommandError } from "../git/Errors.ts";
import type { GitCoreShape } from "../git/Services/GitCore.ts";
import { commitLibraryChange } from "./libraryGit.ts";

const LITERAL_PATHS = { GIT_LITERAL_PATHSPECS: "1" } satisfies NodeJS.ProcessEnv;

function deliveredBy(message: string, relativePath: string): string | null {
  const segments = relativePath.split("/");
  const coversPath = segments.some((_, index) =>
    message.startsWith(`Add ${segments.slice(0, index + 1).join("/")} from `),
  );
  return coversPath ? (/\[([^[\]]+)\]$/.exec(message.trim())?.[1] ?? null) : null;
}

export function libraryDeliveryOwner(
  git: GitCoreShape,
  root: string,
  relativePath: string,
): Effect.Effect<string | null, GitCommandError> {
  return git
    .execute({
      operation: "library.deliveryOwner",
      cwd: root,
      args: ["log", "--format=%B%x00", "--", relativePath],
      env: LITERAL_PATHS,
    })
    .pipe(
      Effect.map(({ stdout }) => {
        for (const message of stdout.split("\0")) {
          const owner = deliveredBy(message.trimStart(), relativePath);
          if (owner !== null) return owner;
        }
        return null;
      }),
    );
}

export function saveLibraryEdits(
  git: GitCoreShape,
  root: string,
  relativePath: string,
): Effect.Effect<void, GitCommandError> {
  return git
    .execute({
      operation: "library.pendingEdits",
      cwd: root,
      args: ["status", "--porcelain", "--", relativePath],
      env: LITERAL_PATHS,
    })
    .pipe(
      Effect.flatMap(({ stdout }) =>
        stdout.trim()
          ? commitLibraryChange(git, root, `Save ${relativePath} before a delivery`, relativePath)
          : Effect.void,
      ),
      Effect.asVoid,
    );
}
