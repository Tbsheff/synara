import * as path from "node:path";
import { fileURLToPath } from "node:url";

import { asciiChunks } from "../../scripts/lib/ascii-chunks.ts";
import { buildArtifactReact } from "./scripts/buildArtifactReact.ts";
import {
  createDynamicMigrationDigestPlugin,
  resolveServerTsdownEntries,
  resolveServerTsdownWatchPaths,
} from "./scripts/tsdownWatchHelpers.ts";
import { defineConfig } from "tsdown";

const sourcemapEnv = process.env.SYNARA_SERVER_SOURCEMAP?.trim().toLowerCase();
const buildSourcemap = sourcemapEnv === "1" || sourcemapEnv === "true";
const isWatchMode = process.argv.includes("--watch") || process.argv.includes("-w");
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const watchPaths = resolveServerTsdownWatchPaths(isWatchMode);

// Only `dependencies` ship unbundled; keep one only if it must be a real file and does not import Effect.

export default defineConfig({
  entry: resolveServerTsdownEntries(isWatchMode),
  format: ["esm"],
  outDir: "dist",
  // Bun builtins resolve only under Bun (MigrationBackup.ts guards them); the Pi SDK is resolved at runtime from the user's pi CLI install.
  external: [/^bun:/u, /^@earendil-works\//u],
  minify: !isWatchMode,
  sourcemap: buildSourcemap,
  // Escaping shifts columns, so a build with source maps keeps its characters.
  plugins: [
    ...(buildSourcemap ? [] : [asciiChunks()]),
    createDynamicMigrationDigestPlugin(repoRoot),
  ],
  // `effect` imports `yaml`; because yaml stays external, Rolldown would keep a dead import on the cold boot path (~13ms). yaml is pure.
  treeshake: {
    moduleSideEffects: [{ test: /^yaml$/u, external: true, sideEffects: false }],
  },
  define: {
    __SYNARA_ARTIFACT_REACT__: JSON.stringify(buildArtifactReact()),
  },
  ...(watchPaths ? { watch: watchPaths } : {}),
  clean: !isWatchMode,
  noExternal: (id) => id.startsWith("@synara/"),
  inlineOnly: false,
  banner: {
    js: "#!/usr/bin/env node\n",
  },
});
