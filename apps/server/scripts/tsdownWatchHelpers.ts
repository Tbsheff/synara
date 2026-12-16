// FILE: tsdownWatchHelpers.ts
// Purpose: Pure helpers for apps/server/tsdown.config.ts: slim watch entries,
//          monorepo watch paths, and per-rebuild dynamic migration digest injection.
// Layer: Server build config helper
// Exports: SERVER_FULL_ENTRIES, SERVER_WATCH_ENTRIES, SERVER_MONOREPO_WATCH_PATHS,
//          computeMigrationRuntimeSourceDigest, resolveServerTsdownEntries,
//          resolveServerTsdownWatchPaths, createDynamicMigrationDigestPlugin

import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";

export const MIGRATION_DIGEST_PLACEHOLDER = "__SYNARA_MIGRATION_RUNTIME_SOURCE_DIGEST__";
export const MIGRATIONS_SOURCE_RELATIVE_PATH = "apps/server/src/persistence/Migrations.ts";

const MIGRATION_DIGEST_REPLACE_PATTERN = new RegExp(
  `(declare\\s+(?:const|let|var)\\s+${MIGRATION_DIGEST_PLACEHOLDER}\\b)|\\b${MIGRATION_DIGEST_PLACEHOLDER}\\b`,
  "gu",
);

export const SERVER_FULL_ENTRIES = {
  index: "src/index.ts",
  restoreMigrationBackup: "src/restoreMigrationBackup.ts",
  compactDatabase: "src/compactDatabase.ts",
  runtimeDependencySmoke: "src/runtimeDependencySmoke.ts",
  editorDiscoveryWorker: "src/editorDiscoveryWorker.ts",
  languageWorker: "src/editor/languageWorker.ts",
} as const;

export const SERVER_WATCH_ENTRIES = {
  index: "src/index.ts",
  editorDiscoveryWorker: "src/editorDiscoveryWorker.ts",
  languageWorker: "src/editor/languageWorker.ts",
} as const;

export const SERVER_MONOREPO_WATCH_PATHS = [
  "src",
  "../../packages/shared/src",
  "../../packages/contracts/src",
] as const;

export function resolveServerTsdownEntries(isWatchMode: boolean): Record<string, string> {
  return isWatchMode ? { ...SERVER_WATCH_ENTRIES } : { ...SERVER_FULL_ENTRIES };
}

export function resolveServerTsdownWatchPaths(isWatchMode: boolean): string[] | false {
  return isWatchMode ? [...SERVER_MONOREPO_WATCH_PATHS] : false;
}

export function computeMigrationRuntimeSourceDigest(
  repoRoot: string,
  readFile: (filePath: string, encoding: BufferEncoding) => string = fs.readFileSync,
): string {
  const source = readFile(path.join(repoRoot, MIGRATIONS_SOURCE_RELATIVE_PATH), "utf8");
  return createHash("sha256").update(source, "utf8").digest("hex");
}

export interface DynamicMigrationDigestPlugin {
  readonly name: string;
  readonly buildStart: () => void;
  readonly transform: (code: string) => { readonly code: string; readonly map: null } | null;
  readonly getCurrentDigest: () => string;
}

/**
 * Re-reads `apps/server/src/persistence/Migrations.ts` on every buildStart so
 * long-lived `tsdown --watch` sessions pick up branch switches without baking a
 * stale migration digest from process startup.
 */
export function createDynamicMigrationDigestPlugin(
  repoRoot: string,
  readFile: (filePath: string, encoding: BufferEncoding) => string = fs.readFileSync,
): DynamicMigrationDigestPlugin {
  let currentDigest = computeMigrationRuntimeSourceDigest(repoRoot, readFile);
  return {
    name: "synara-dynamic-migration-digest",
    buildStart() {
      currentDigest = computeMigrationRuntimeSourceDigest(repoRoot, readFile);
    },
    transform(code: string) {
      if (!code.includes(MIGRATION_DIGEST_PLACEHOLDER)) {
        return null;
      }
      const nextCode = code.replace(
        MIGRATION_DIGEST_REPLACE_PATTERN,
        (match, ambientDeclaration: string | undefined) =>
          ambientDeclaration ? match : JSON.stringify(currentDigest),
      );
      if (nextCode === code) {
        return null;
      }
      return {
        code: nextCode,
        map: null,
      };
    },
    getCurrentDigest() {
      return currentDigest;
    },
  };
}
