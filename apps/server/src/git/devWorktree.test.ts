import * as NodeServices from "@effect/platform-node/NodeServices";
import { Effect, Layer } from "effect";
import { GitCoreLive } from "./Layers/GitCore.ts";
import { GitCore } from "./Services/GitCore.ts";
import { ServerConfig } from "../config.ts";
import type { ProjectionSnapshotQueryShape } from "../orchestration/Services/ProjectionSnapshotQuery.ts";
import {
  archivedWorktreeHasNoOtherOwners,
  pruneProjectedArchivedManagedWorktrees,
  type ManagedWorktreeThreadRef,
} from "../managedWorktrees.ts";
import * as fs from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runProcess } from "../processRunner.ts";
import { claimDevWorktree, isPoolTarget, releaseDevWorktree } from "./devWorktree.ts";
import {
  parseRecoverableCreationPlan,
  recordCreatedWorktreeInPlan,
} from "../agentGateway/operationPlan.ts";

let home: string, repo: string, dir: string, command: string, head: string;

describe.skipIf(!process.getuid)("dev-worktree worker leases", () => {
  beforeEach(async () => {
    home = await fs.realpath(await fs.mkdtemp(join(tmpdir(), "worker home-")));
    vi.stubEnv("HOME", home);
    vi.stubEnv("GIT_CONFIG_GLOBAL", "/dev/null");
    repo = join(home, "devroot/projects/synara");
    dir = join(home, ".synara/worktrees");
    command = join(home, "devroot/bin/dev-worktree");
    await fs.mkdir(repo, { recursive: true });
    await fs.mkdir(join(home, "devroot/bin"));
    await fs.mkdir(join(home, ".local/bin"), { recursive: true });
    await fs.symlink(command, join(home, ".local/bin/dev-worktree"));
    const git = (args: string[]) => runProcess("git", args, { cwd: repo });
    await git(["init", "-q"]);
    await git([
      "-c",
      "user.name=test",
      "-c",
      "user.email=test@example.org",
      "commit",
      "--allow-empty",
      "-qm",
      "test",
    ]);
    head = (await git(["rev-parse", "HEAD"])).stdout.trim();
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    await fs.rm(home, { recursive: true, force: true });
  });

  it("falls back before claim for missing tools, other roots, unsupported projects, capacity and other refs", async () => {
    const claim = () => claimDevWorktree(dir, repo, head);
    expect(await claim()).toBeNull();
    await fs.writeFile(
      command,
      '#!/bin/sh\necho "argument project: invalid choice:" >&2\nexit 2\n',
      { mode: 0o700 },
    );
    expect(await claim()).toBeNull();
    await fs.writeFile(
      command,
      `#!/bin/sh
[ "$1" = pool ] || exit 9
echo '{"slots":[{},{}],"limit":2}'`,
    );
    expect(await claim()).toBeNull();
    await fs.writeFile(
      command,
      `#!/bin/sh
[ "$1" = pool ] || exit 9
echo '{"slots":[],"limit":2}'`,
    );
    expect(await claimDevWorktree(dir, repo, "0".repeat(40))).toBeNull();
    expect(await claimDevWorktree(dir, home, head)).toBeNull();
    expect(await claimDevWorktree(dir, repo, head, "synara/12345678")).toBeNull();
    await expect(claim()).rejects.toThrow("unknown");
  });

  async function writeManager() {
    await fs.writeFile(
      command,
      `#!/bin/sh
set -eu
repo="$HOME/devroot/projects/$2"
pool="$HOME/devroot/scratch/dev-worktrees/$2"
case "$1" in
pool) echo '{"slots":[],"limit":2,"branchLeaseV1":true}' ;;
claim)
 id=$(printf '%024x' $$)
 slot="$pool/$id/$id"
 mkdir -p "$pool/$id"
 if [ "$#" = 6 ]; then
   [ "$3" = --branch ] && [ "$5" = --base ]
   git -C "$repo" worktree add -q -b "$4" "$slot" "$6"
   printf '{"id":"%s","path":"%s","base":"%s","branch":"%s","token":"%064x"}' "$id" "$slot" "$6" "$4" 7
   exit 0
 fi
 git -C "$repo" worktree add -q --detach "$slot" HEAD
 printf '{"id":"%s","path":"%s","base":"%s","token":"%064x"}' "$id" "$slot" "$(git -C "$repo" rev-parse HEAD)" 7 ;;
release)
 [ "$#" = 3 ]
 read -r token
 [ "$token" = "$(printf '%064x' 7)" ]
 slot="$pool/$3/$3"
 [ ! -e "$slot/active" ]
 git -C "$repo" worktree remove "$slot" ;;
esac`,
      { mode: 0o700 },
    );
  }

  it("attaches the worker branch, copies edits, and blocks direct removal and shared cleanup", async () => {
    await writeManager();
    await fs.writeFile(join(repo, "local.txt"), "edit");
    const layer = GitCoreLive.pipe(
      Layer.provide(ServerConfig.layerTest(repo, join(home, ".synara"))),
      Layer.provide(NodeServices.layer),
    );
    await Effect.runPromise(
      Effect.gen(function* () {
        const core = yield* GitCore;
        const { worktree } = yield* core.createDetachedWorktree(
          {
            cwd: repo,
            path: join(dir, "plan"),
            ref: "HEAD",
            newBranch: "synara/test",
            copyChangesFrom: repo,
          },
          { worker: true },
        );
        expect(worktree.path).toContain("dev-worktrees/synara/");
        expect(worktree.ref).toBe(head);
        expect(
          (yield* core.execute({
            operation: "test",
            cwd: worktree.path,
            args: ["branch", "--show-current"],
          })).stdout.trim(),
        ).toBe("synara/test");
        expect(
          yield* Effect.promise(() => fs.readFile(join(worktree.path, "local.txt"), "utf8")),
        ).toBe("edit");
        expect(
          yield* Effect.result(
            core.removeWorktree({ cwd: repo, path: worktree.path, force: true }),
          ),
        ).toMatchObject({ _tag: "Failure" });
        expect(
          yield* archivedWorktreeHasNoOtherOwners({
            worktreePath: worktree.path,
            threadId: "deleted",
            threads: [
              { id: "deleted", worktreePath: worktree.path, deletedAt: "now" },
              { id: "other", associatedWorktreePath: worktree.path },
            ],
          }),
        ).toBe(false);
      }).pipe(Effect.provide(layer)),
    );
  });

  it("recycles clean worker slots only for their sole deleted owner and preserves each branch", async () => {
    await writeManager();
    const layer = GitCoreLive.pipe(
      Layer.provide(ServerConfig.layerTest(repo, join(home, ".synara"))),
      Layer.provide(NodeServices.layer),
    );
    await Effect.runPromise(
      Effect.gen(function* () {
        const git = yield* GitCore;
        const prune = (threads: ManagedWorktreeThreadRef[]) =>
          pruneProjectedArchivedManagedWorktrees({
            git,
            homeDir: join(home, ".synara"),
            worktreesDir: dir,
            snapshotQuery: {
              listManagedWorktreeThreads: () => Effect.succeed(threads),
            } as unknown as ProjectionSnapshotQueryShape,
          });
        for (let i = 0; i < 3; i++) {
          const id = "worker-" + i;
          const branch = "synara/0000000" + i;
          const { worktree } = yield* git.createDetachedWorktree(
            { cwd: repo, path: null, ref: "HEAD", newBranch: branch },
            { worker: true, workerThreadId: id },
          );
          const slot = worktree.path;
          expect(slot).toContain("dev-worktrees/synara/");
          const owner = { id, worktreePath: slot, deletedAt: "now" };
          if (i === 0) {
            yield* prune([{ ...owner, id: "wrong" }]);
            yield* prune([{ ...owner, deletedAt: null }]);
            yield* prune([owner, { id: "shared", associatedWorktreePath: slot }]);
            yield* Effect.promise(() => fs.stat(slot));
          }
          yield* prune([owner]);
          yield* prune([owner]);
          yield* Effect.promise(async () => {
            await expect(fs.stat(slot)).rejects.toMatchObject({ code: "ENOENT" });
            expect(await fs.readdir(join(home, ".synara/dev-worktree-leases"))).toEqual([]);
            expect(
              (await runProcess("git", ["rev-parse", branch], { cwd: repo })).stdout.trim(),
            ).toBe(head);
          });
        }
      }).pipe(Effect.provide(layer)),
    );
  });

  it("keeps concurrent claims separate, binds recovery to the slot and respects release refusals", async () => {
    await writeManager();
    const [slot, other] = await Promise.all([
      claimDevWorktree(dir, repo, head),
      claimDevWorktree(dir, repo, head),
    ]);
    if (!slot || !other) throw Error("expected two leases");
    expect(other).not.toBe(slot);
    expect(await isPoolTarget(repo, slot)).toBe(true);
    const operationId = "op";
    const planJson = recordCreatedWorktreeInPlan({
      operationId,
      index: 0,
      workspaceRoot: repo,
      path: slot,
      branch: "synara/test",
      token: "proof",
      gitDir: join(repo, ".git/worktrees", basename(slot)),
      head,
      recordedAt: "now",
      planJson: JSON.stringify([
        {
          environment: "worktree",
          workspaceRoot: repo,
          plannedWorktreePath: join(dir, "planned"),
          newBranch: "synara/test",
          ownershipPreflightPassed: true,
          ids: { threadId: "worker", compensateCommandId: "undo" },
        },
      ]),
    });
    expect(parseRecoverableCreationPlan(planJson, operationId)[0]?.worktreeOwnership?.path).toBe(
      slot,
    );
    const release = () => releaseDevWorktree(dir, repo, slot);
    await expect(releaseDevWorktree(join(home, "other/worktrees"), repo, slot)).rejects.toThrow();
    await runProcess("git", ["worktree", "lock", slot], { cwd: repo });
    await expect(release()).rejects.toThrow("refused");
    await runProcess("git", ["worktree", "unlock", slot], { cwd: repo });
    for (const name of ["active", "dirty"]) {
      await fs.writeFile(join(slot, name), "keep");
      await expect(release()).rejects.toThrow("refused");
      await fs.unlink(join(slot, name));
    }
    await release();
    await expect(fs.stat(slot)).rejects.toMatchObject({ code: "ENOENT" });
    await releaseDevWorktree(dir, repo, other);
  });
});
