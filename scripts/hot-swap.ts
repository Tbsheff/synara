#!/usr/bin/env bun

import { spawn, spawnSync } from "node:child_process";
import * as fs from "node:fs/promises";
import * as path from "node:path";

import {
  commitLiveServerBuild,
  commitLiveWebBuild,
  DEFAULT_LIVE_WEB_KEEP_BUILDS,
  generateLiveBuildId,
  LIVE_STAGE_PREFIX,
  resolveLiveServerRoot,
  resolveLiveWebRoot,
} from "@synara/shared/liveHotSwap";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");

type HotSwapTarget = "web" | "server" | "all";

function parseTarget(argv: readonly string[]): HotSwapTarget {
  const first = argv[0]?.trim().toLowerCase();
  if (!first || first === "all") return "all";
  if (first === "web" || first === "server") return first;
  throw new Error(`Unknown hot-swap target "${first}". Expected "web", "server", or "all".`);
}

function readGitSha(repoRoot: string): string | null {
  const result = spawnSync("git", ["rev-parse", "--short=12", "HEAD"], {
    cwd: repoRoot,
    encoding: "utf8",
  });
  if (result.error || result.status !== 0) {
    return null;
  }
  const sha = result.stdout.trim();
  return sha.length > 0 ? sha : null;
}

function runSubprocess(input: {
  readonly command: string;
  readonly args: readonly string[];
  readonly cwd: string;
  readonly env?: NodeJS.ProcessEnv;
}): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const child = spawn(input.command, [...input.args], {
      cwd: input.cwd,
      env: { ...process.env, ...input.env },
      stdio: "inherit",
    });
    child.on("error", reject);
    child.on("exit", (code, signal) => {
      if (code === 0) {
        resolve();
        return;
      }
      reject(
        new Error(
          `${input.command} ${input.args.join(" ")} failed (${signal ? `signal ${signal}` : `exit code ${code ?? 1}`})`,
        ),
      );
    });
  });
}

function bunExecutable(): string {
  return process.platform === "win32" ? "bun.exe" : "bun";
}

async function copyDirectoryRecursive(sourceDir: string, targetDir: string): Promise<void> {
  await fs.mkdir(targetDir, { recursive: true });
  const entries = await fs.readdir(sourceDir, { withFileTypes: true });
  for (const entry of entries) {
    const src = path.join(sourceDir, entry.name);
    const dest = path.join(targetDir, entry.name);
    if (entry.isDirectory()) {
      await copyDirectoryRecursive(src, dest);
      continue;
    }
    if (entry.isFile()) {
      const stat = await fs.stat(src);
      await fs.copyFile(src, dest);
      if (process.platform !== "win32") {
        await fs.chmod(dest, stat.mode & 0o777);
      }
    }
  }
}

async function buildWebHotSwap(repoRoot: string): Promise<void> {
  const startedAt = Date.now();
  const gitSha = readGitSha(repoRoot);
  const buildId = generateLiveBuildId(gitSha);
  const webRoot = resolveLiveWebRoot(repoRoot);
  const stagedDir = path.join(webRoot, `${LIVE_STAGE_PREFIX}${buildId}-${process.pid}`);

  await fs.mkdir(webRoot, { recursive: true });
  await fs.rm(stagedDir, { recursive: true, force: true });
  try {
    console.log(`[hot-swap:web] Building apps/web (${buildId})...`);
    await runSubprocess({
      command: bunExecutable(),
      args: ["run", "--cwd", "apps/web", "build", "--", "--outDir", stagedDir, "--emptyOutDir"],
      cwd: repoRoot,
    });
    const committed = await commitLiveWebBuild({
      repoRoot,
      stagedDir,
      buildId,
      gitSha,
      keepBuilds: DEFAULT_LIVE_WEB_KEEP_BUILDS,
    });
    const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(2);
    console.log(
      `[hot-swap:web] Ready in ${elapsedSec}s -> ${committed.currentLink} (buildId=${committed.manifest.buildId}, pruned=${committed.pruned.length})`,
    );
  } catch (error) {
    await fs.rm(stagedDir, { recursive: true, force: true }).catch(() => undefined);
    throw error;
  }
}

async function buildServerHotSwap(repoRoot: string): Promise<void> {
  const startedAt = Date.now();
  const gitSha = readGitSha(repoRoot);
  const buildId = generateLiveBuildId(gitSha);
  const serverDir = path.join(repoRoot, "apps/server");
  const serverLiveRoot = resolveLiveServerRoot(repoRoot);
  const stagedDir = path.join(serverLiveRoot, `${LIVE_STAGE_PREFIX}${buildId}-${process.pid}`);

  await fs.mkdir(serverLiveRoot, { recursive: true });
  await fs.rm(stagedDir, { recursive: true, force: true });
  try {
    console.log(`[hot-swap:server] Building apps/server (${buildId})...`);
    await runSubprocess({
      command: bunExecutable(),
      args: ["tsdown", "--out-dir", stagedDir, "--no-clean"],
      cwd: serverDir,
    });
    const deviceHelperSource = path.join(serverDir, "native/device-helper");
    const deviceHelperTarget = path.join(stagedDir, "device-helper");
    const helperExists = await fs
      .stat(deviceHelperSource)
      .then((stat) => stat.isDirectory())
      .catch(() => false);
    if (helperExists) {
      await copyDirectoryRecursive(deviceHelperSource, deviceHelperTarget);
      if (process.platform !== "win32") {
        await fs.chmod(path.join(deviceHelperTarget, "build.sh"), 0o755).catch(() => undefined);
      }
    }
    const committed = await commitLiveServerBuild({
      repoRoot,
      stagedDir,
      buildId,
      gitSha,
      keepBuilds: DEFAULT_LIVE_WEB_KEEP_BUILDS,
      syncToServerDist: true,
    });
    const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(2);
    console.log(
      `[hot-swap:server] Ready in ${elapsedSec}s -> ${committed.manifest.entry} (buildId=${committed.manifest.buildId}, pruned=${committed.pruned.length})`,
    );
  } catch (error) {
    await fs.rm(stagedDir, { recursive: true, force: true }).catch(() => undefined);
    throw error;
  }
}

async function main(): Promise<void> {
  const target = parseTarget(process.argv.slice(2));
  if (target === "web") {
    await buildWebHotSwap(REPO_ROOT);
    return;
  }
  if (target === "server") {
    await buildServerHotSwap(REPO_ROOT);
    return;
  }
  await Promise.all([buildWebHotSwap(REPO_ROOT), buildServerHotSwap(REPO_ROOT)]);
}

main().catch((error) => {
  console.error(`[hot-swap] ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
