import * as FS from "node:fs";
import * as OS from "node:os";
import * as Path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import {
  computeMigrationRuntimeSourceDigest,
  createDynamicMigrationDigestPlugin,
  MIGRATION_DIGEST_PLACEHOLDER,
  MIGRATIONS_SOURCE_RELATIVE_PATH,
  resolveServerTsdownEntries,
  resolveServerTsdownWatchPaths,
} from "./tsdownWatchHelpers.ts";

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = FS.mkdtempSync(Path.join(OS.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      FS.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("tsdownWatchHelpers", () => {
  it("slims watch entries to live server runtime targets while keeping all 6 entries for production builds", () => {
    const watchEntries = resolveServerTsdownEntries(true);
    expect(Object.keys(watchEntries).sort()).toEqual([
      "editorDiscoveryWorker",
      "index",
      "languageWorker",
    ]);

    const fullEntries = resolveServerTsdownEntries(false);
    expect(Object.keys(fullEntries).sort()).toEqual([
      "compactDatabase",
      "editorDiscoveryWorker",
      "index",
      "languageWorker",
      "restoreMigrationBackup",
      "runtimeDependencySmoke",
    ]);
  });

  it("watches server src plus packages/shared/src and packages/contracts/src in watch mode", () => {
    expect(resolveServerTsdownWatchPaths(true)).toEqual([
      "src",
      "../../packages/shared/src",
      "../../packages/contracts/src",
    ]);
    expect(resolveServerTsdownWatchPaths(false)).toBe(false);
  });

  it("recomputes the migration digest dynamically on each buildStart when Migrations.ts changes", () => {
    const repoRoot = makeTempDir("synara-tsdown-digest-");
    const migrationsPath = Path.join(repoRoot, MIGRATIONS_SOURCE_RELATIVE_PATH);
    FS.mkdirSync(Path.dirname(migrationsPath), { recursive: true });
    FS.writeFileSync(migrationsPath, "export const MIGRATIONS = [1, 2];\n", "utf8");

    const plugin = createDynamicMigrationDigestPlugin(repoRoot);
    const digestV1 = computeMigrationRuntimeSourceDigest(repoRoot);
    expect(plugin.getCurrentDigest()).toBe(digestV1);

    const sampleCode = [
      `declare const ${MIGRATION_DIGEST_PLACEHOLDER}: string;`,
      `export const digest = typeof ${MIGRATION_DIGEST_PLACEHOLDER} === "string" ? ${MIGRATION_DIGEST_PLACEHOLDER} : null;`,
    ].join("\n");
    expect(plugin.transform(sampleCode)?.code).toBe(
      [
        `declare const ${MIGRATION_DIGEST_PLACEHOLDER}: string;`,
        `export const digest = typeof ${JSON.stringify(digestV1)} === "string" ? ${JSON.stringify(digestV1)} : null;`,
      ].join("\n"),
    );
    expect(plugin.transform(`declare const ${MIGRATION_DIGEST_PLACEHOLDER}: string;`)).toBeNull();
    expect(plugin.transform("export const unrelated = 1;")).toBeNull();

    // Simulate switching branches where Migrations.ts changes on disk.
    FS.writeFileSync(migrationsPath, "export const MIGRATIONS = [1, 2, 3];\n", "utf8");
    plugin.buildStart();
    const digestV2 = computeMigrationRuntimeSourceDigest(repoRoot);
    expect(digestV2).not.toBe(digestV1);
    expect(plugin.getCurrentDigest()).toBe(digestV2);
    expect(plugin.transform(sampleCode)?.code).toBe(
      [
        `declare const ${MIGRATION_DIGEST_PLACEHOLDER}: string;`,
        `export const digest = typeof ${JSON.stringify(digestV2)} === "string" ? ${JSON.stringify(digestV2)} : null;`,
      ].join("\n"),
    );
  });

  it("does not duplicate --no-clean in apps/server/package.json or scripts/dev-hot.ts", () => {
    const repoRoot = Path.resolve(import.meta.dirname, "../../..");
    const serverPkg = JSON.parse(
      FS.readFileSync(Path.join(repoRoot, "apps/server/package.json"), "utf8"),
    ) as { scripts: Record<string, string> };
    expect(serverPkg.scripts.watch).toBe("tsdown --watch");

    const devHotSource = FS.readFileSync(Path.join(repoRoot, "scripts/dev-hot.ts"), "utf8");
    expect(devHotSource).not.toContain('"--no-clean"');
  });
});
