// FILE: NodePTY.ts
// Purpose: Provides the Node.js-backed PTY adapter used by terminal sessions.
// Layer: Terminal infrastructure
// Depends on: node-pty native bindings, Effect layers, PTY service contract

import { createRequire } from "node:module";
import * as NodePath from "node:path";

import { Effect, FileSystem, Layer, Path } from "effect";
import {
  PtyAdapter,
  PtyAdapterShape,
  PtyExitEvent,
  PtyProcess,
  PtySpawnInput,
  PtySpawnError,
} from "../Services/PTY";

export const SYNARA_PACKAGED_NODE_MODULES_DIR_ENV = "SYNARA_PACKAGED_NODE_MODULES_DIR";

type NodePtyModule = typeof import("node-pty");
type NodePtyLoader = () => Promise<NodePtyModule>;

let didEnsureSpawnHelperExecutable = false;

export function resolvePackagedNodePtyPackageDir(
  env: NodeJS.ProcessEnv = process.env,
): string | null {
  const packagedNodeModules = env[SYNARA_PACKAGED_NODE_MODULES_DIR_ENV]?.trim();
  if (!packagedNodeModules) {
    return null;
  }
  return NodePath.join(packagedNodeModules, "node-pty");
}

export async function loadNodePtyModuleWithElectronFallback(options?: {
  readonly env?: NodeJS.ProcessEnv;
  readonly importDefault?: () => Promise<NodePtyModule>;
  readonly requireFromDir?: (packageDir: string) => NodePtyModule;
}): Promise<NodePtyModule> {
  const env = options?.env ?? process.env;
  const importDefault = options?.importDefault ?? (() => import("node-pty"));
  const requireFromDir =
    options?.requireFromDir ??
    ((packageDir: string) => {
      const packagedRequire = createRequire(NodePath.join(packageDir, "package.json"));
      return packagedRequire(packageDir) as NodePtyModule;
    });

  const packagedDir = resolvePackagedNodePtyPackageDir(env);
  const preferPackagedForElectronAbi = env.ELECTRON_RUN_AS_NODE === "1" && packagedDir !== null;

  if (preferPackagedForElectronAbi && packagedDir) {
    try {
      return requireFromDir(packagedDir);
    } catch {
      // Fall back to default resolution if packaged node-pty is unavailable.
    }
  }

  try {
    return await importDefault();
  } catch (error) {
    if (packagedDir && !preferPackagedForElectronAbi) {
      try {
        return requireFromDir(packagedDir);
      } catch {
        // Throw the original error below if fallback also fails.
      }
    }
    throw error;
  }
}

const resolveNodePtySpawnHelperPath = Effect.gen(function* () {
  const requireForNodePty = createRequire(import.meta.url);
  const path = yield* Path.Path;
  const fs = yield* FileSystem.FileSystem;

  const packageDirs: string[] = [];
  const packagedDir = resolvePackagedNodePtyPackageDir(process.env);
  if (packagedDir && process.env.ELECTRON_RUN_AS_NODE === "1") {
    packageDirs.push(packagedDir);
  }
  try {
    const packageJsonPath = requireForNodePty.resolve("node-pty/package.json");
    packageDirs.push(path.dirname(packageJsonPath));
  } catch {
    // Ignore when local node-pty is not resolvable from the staged snapshot.
  }
  if (packagedDir && !packageDirs.includes(packagedDir)) {
    packageDirs.push(packagedDir);
  }

  for (const packageDir of packageDirs) {
    const candidates = [
      path.join(packageDir, "build", "Release", "spawn-helper"),
      path.join(packageDir, "build", "Debug", "spawn-helper"),
      path.join(packageDir, "prebuilds", `${process.platform}-${process.arch}`, "spawn-helper"),
    ];
    for (const candidate of candidates) {
      if (yield* fs.exists(candidate)) {
        return candidate;
      }
    }
  }
  return null;
}).pipe(Effect.orElseSucceed(() => null));

export const ensureNodePtySpawnHelperExecutable = Effect.fn(function* (explicitPath?: string) {
  const fs = yield* FileSystem.FileSystem;
  if (process.platform === "win32") return;
  if (!explicitPath && didEnsureSpawnHelperExecutable) return;

  const helperPath = explicitPath ?? (yield* resolveNodePtySpawnHelperPath);
  if (!helperPath) return;
  if (!explicitPath) {
    didEnsureSpawnHelperExecutable = true;
  }

  if (!(yield* fs.exists(helperPath))) {
    return;
  }

  // Best-effort: avoid FileSystem.stat in packaged mode where some fs metadata can be missing.
  yield* fs.chmod(helperPath, 0o755).pipe(Effect.orElseSucceed(() => undefined));
});

class NodePtyProcess implements PtyProcess {
  constructor(private readonly process: import("node-pty").IPty) {}

  get pid(): number {
    return this.process.pid;
  }

  write(data: string): void {
    this.process.write(data);
  }

  resize(cols: number, rows: number): void {
    this.process.resize(cols, rows);
  }

  kill(signal?: string): void {
    this.process.kill(signal);
  }

  pause(): void {
    this.process.pause();
  }

  resume(): void {
    this.process.resume();
  }

  onData(callback: (data: string) => void): () => void {
    const disposable = this.process.onData(callback);
    return () => {
      disposable.dispose();
    };
  }

  onExit(callback: (event: PtyExitEvent) => void): () => void {
    const disposable = this.process.onExit((event) => {
      callback({
        exitCode: event.exitCode,
        signal: event.signal ?? null,
      });
    });
    return () => {
      disposable.dispose();
    };
  }
}

// Creates the adapter layer with an injectable loader so startup/lazy-load behavior is testable.
export const makeNodePtyLayer = (
  loadNodePtyModule: NodePtyLoader = () => loadNodePtyModuleWithElectronFallback(),
) =>
  Layer.effect(
    PtyAdapter,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;

      // Load node-pty lazily so a bad packaged native binding cannot crash server startup.
      const loadNodePty = yield* Effect.cached(
        Effect.tryPromise({
          try: loadNodePtyModule,
          catch: (cause) =>
            new PtySpawnError({
              adapter: "node-pty",
              message: "Failed to load node-pty native module",
              cause,
            }),
        }),
      );
      const ensureNodePtySpawnHelperExecutableCached = yield* Effect.cached(
        ensureNodePtySpawnHelperExecutable().pipe(
          Effect.provideService(FileSystem.FileSystem, fs),
          Effect.provideService(Path.Path, path),
          Effect.orElseSucceed(() => undefined),
        ),
      );

      return {
        spawn: Effect.fn(function* (input: PtySpawnInput) {
          const nodePty = yield* loadNodePty;
          yield* ensureNodePtySpawnHelperExecutableCached;
          const ptyProcess = yield* Effect.try({
            try: () =>
              nodePty.spawn(
                input.shell,
                input.windowsVerbatimArguments ? (input.args ?? []).join(" ") : (input.args ?? []),
                {
                  cwd: input.cwd,
                  cols: input.cols,
                  rows: input.rows,
                  env: input.env,
                  name: globalThis.process.platform === "win32" ? "xterm-color" : "xterm-256color",
                },
              ),
            catch: (cause) =>
              new PtySpawnError({
                adapter: "node-pty",
                message: "Failed to spawn PTY process",
                cause,
              }),
          });
          return new NodePtyProcess(ptyProcess);
        }),
      } satisfies PtyAdapterShape;
    }),
  );

export const layer = makeNodePtyLayer();
