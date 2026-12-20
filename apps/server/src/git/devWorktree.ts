import * as fs from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { runProcess } from "../processRunner.ts";

const slotId = /^[a-f0-9]{24}$/u;
const tokenPattern = /^[a-f0-9]{64}$/u;

function poolRoot() {
  return join(homedir(), "devroot/scratch/dev-worktrees");
}

export function isDevSlot(repo: string, path: string) {
  const id = basename(path);
  const project = basename(repo);
  return (
    slotId.test(id) &&
    repo === join(homedir(), "devroot/projects", project) &&
    path === join(poolRoot(), project, id, id)
  );
}

export function devSlotRepo(path: string) {
  const repo = join(homedir(), "devroot/projects", basename(dirname(dirname(path))));
  return isDevSlot(repo, path) ? repo : null;
}

export async function isPoolTarget(cwd: string, path: string) {
  const absolute = resolve(cwd, path);
  const canonical = await fs.realpath(absolute).catch(() => absolute);
  return (
    [absolute, canonical].some((p) =>
      [
        poolRoot(),
        "/Volumes/BonaparteCheckouts/pool",
        "/Volumes/DevProjects/code/bonaparte-wt/pool",
      ].some((root) => p.toLowerCase().startsWith(root.toLowerCase() + "/")),
    ) ||
    (slotId.test(basename(path)) && !path.startsWith("/"))
  );
}

async function executable() {
  if (!process.getuid) return null;
  const installed = join(homedir(), ".local/bin/dev-worktree");
  const target = join(homedir(), "devroot/bin/dev-worktree");
  if ((await fs.realpath(installed).catch(() => null)) !== target) return null;
  const stat = await fs.stat(target);
  return stat.isFile() && stat.uid === process.getuid?.() && (stat.mode & 0o122) === 0o100
    ? target
    : null;
}

async function invoke(command: string, args: string[], stdin?: string) {
  return runProcess(command, args, {
    cwd: homedir(),
    env: { HOME: homedir(), PATH: "/usr/bin:/bin:/usr/sbin:/sbin" },
    stdin,
    timeoutMs: 120_000,
    ownsProcessTree: true,
    allowNonZeroExit: true,
  });
}

function receipts(worktreesDir: string) {
  return join(dirname(worktreesDir), "dev-worktree-leases");
}

async function eligibleManager(repo: string, ref: string) {
  const project = basename(repo);
  if (
    repo !== join(homedir(), "devroot/projects", project) ||
    !/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/u.test(project)
  )
    return null;
  const command = await executable();
  if (!command) return null;
  const pool = await invoke(command, ["pool", project]);
  if (pool.code === 2 && pool.stderr.includes("argument project: invalid choice:")) return null;
  if (
    pool.code === 1 &&
    [
      "dev-worktree: unexpected project origin",
      "dev-worktree: expected a main project checkout",
    ].includes(pool.stderr.trim())
  )
    return null;
  if (pool.code !== 0 || pool.timedOut) throw new Error("Cannot inspect dev-worktree pool.");
  const status = JSON.parse(pool.stdout);
  if (!Array.isArray(status.slots) || !Number.isInteger(status.limit))
    throw new Error("Invalid pool status.");
  if (status.slots.length >= status.limit) return null;
  const head = await invoke("/usr/bin/git", ["-C", repo, "rev-parse", "--verify", "HEAD^{commit}"]);
  if (head.code !== 0 || head.stdout.trim() !== ref) return null;

  return { command, project };
}

async function readClaim(repo: string, stdout: string) {
  const { id, path, base, token } = JSON.parse(stdout);
  if (
    typeof path !== "string" ||
    !isDevSlot(repo, path) ||
    basename(path) !== id ||
    typeof token !== "string" ||
    !tokenPattern.test(token) ||
    (await fs.realpath(path)) !== path ||
    (await fs.readFile(join(path, ".git"), "utf8")).trim() !==
      "gitdir: " + join(repo, ".git/worktrees", id)
  ) {
    throw new Error("Invalid dev-worktree claim.");
  }
  return { id, path, base, token };
}

export async function claimDevWorktree(worktreesDir: string, repo: string, ref: string) {
  const manager = await eligibleManager(repo, ref);
  if (!manager) return null;
  const { command, project } = manager;
  const dir = receipts(worktreesDir);
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  const directory = await fs.lstat(dir);
  if (
    !directory.isDirectory() ||
    directory.uid !== process.getuid?.() ||
    (directory.mode & 0o077) !== 0
  )
    throw new Error("Unsafe lease directory.");
  const result = await invoke(command, ["claim", project]);
  if (
    result.code === 1 &&
    !result.timedOut &&
    !result.stdout &&
    result.stderr.trim() === "dev-worktree: slot limit reached"
  )
    return null;
  if (result.code !== 0 || result.timedOut) throw new Error("Claim outcome unknown.");
  const { id, path, base, token } = await readClaim(repo, result.stdout);
  await fs.writeFile(join(dir, id), JSON.stringify({ repo, path, token }), {
    flag: "wx",
    mode: 0o600,
  });
  if (base !== ref) {
    await releaseDevWorktree(worktreesDir, repo, path);
    throw new Error("Base changed during claim.");
  }
  return path;
}

export async function releaseDevWorktree(worktreesDir: string, repo: string, path: string) {
  const id = basename(path);
  const command = await executable();
  if (!command || !isDevSlot(repo, path) || (await fs.realpath(path)) !== path)
    throw new Error("Unsafe slot.");
  const file = join(receipts(worktreesDir), id);
  const stat = await fs.lstat(file);
  if (!stat.isFile() || stat.uid !== process.getuid?.() || (stat.mode & 0o077) !== 0)
    throw new Error("Unsafe lease file.");
  const receipt = JSON.parse(await fs.readFile(file, "utf8"));
  if (
    receipt.path !== path ||
    receipt.repo !== repo ||
    typeof receipt.token !== "string" ||
    !tokenPattern.test(receipt.token)
  )
    throw new Error("Missing lease.");
  const result = await invoke(command, ["release", basename(repo), id], receipt.token + "\n");
  if (result.code !== 0 || result.timedOut) throw new Error("Manager refused release.");
  await fs.unlink(file);
}
