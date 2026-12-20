import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
export function createWorkspace(
  root,
  git = async (cwd, args, signal) =>
    (
      await run("git", args, {
        cwd,
        signal,
        timeout: 60000,
        env: { PATH: process.env.PATH, GIT_TERMINAL_PROMPT: "0", GIT_CONFIG_NOSYSTEM: "1" },
      })
    ).stdout.trim(),
) {
  let warm;
  return async ({ repository, commit, branch, args }, signal) => {
    if (
      !/^[\w-]+\/[\w-][\w.-]*$/.test(repository) ||
      !/^[\da-f]{40}$/.test(commit) ||
      !/^synara\/[a-f0-9]{8}$/.test(branch) ||
      !Array.isArray(args) ||
      !args.every((arg) => typeof arg === "string")
    )
      throw new Error("Invalid workspace");
    const key = JSON.stringify([repository, commit, branch]);
    if (warm) {
      if (warm.key !== key) throw new Error("Workspace mismatch");
      return warm.path;
    }
    if (args.includes("--resume") || args.includes("-r")) throw new Error("Cloud session expired");
    const path = await mkdtemp(join(root, "synara-"));
    try {
      await git(
        path,
        ["clone", "--no-checkout", "--", "https://github.com/" + repository + ".git", "."],
        signal,
      );
      await git(path, ["checkout", "-b", branch, commit], signal);
      if ((await git(path, ["rev-parse", "HEAD"], signal)) !== commit)
        throw new Error("Wrong revision");
      warm = { key, path };
      return path;
    } catch (error) {
      await rm(path, { recursive: true, force: true });
      throw error;
    }
  };
}
