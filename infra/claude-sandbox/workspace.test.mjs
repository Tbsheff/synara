import { anthropicRequest } from "./anthropic.js";
import { symlink } from "node:fs/promises";
import { libraryFiles } from "./library.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, readdir, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createWorkspace } from "./workspace.mjs";

const spec = {
  repository: "org/example",
  commit: "1".repeat(40),
  branch: "synara/1234abcd",
  args: [],
};
test("clone, verify the revision, preserve edits on resume and reject a different base", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "workspace-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const calls = [];
  const open = createWorkspace(root, async (_, args) => {
    calls.push(args);
    return spec.commit;
  });
  const dir = await open(spec);
  await writeFile(join(dir, "changes"), "edit");
  const resume = { ...spec, args: ["--resume", "id"] };
  assert.equal(await open(resume), dir);
  assert.equal(await readFile(join(dir, "changes"), "utf8"), "edit");
  assert.deepEqual(calls, [
    ["clone", "--no-checkout", "--", "https://github.com/org/example.git", "."],
    ["checkout", "-b", spec.branch, spec.commit],
    ["rev-parse", "HEAD"],
  ]);
  await assert.rejects(open({ ...spec, commit: "2".repeat(40) }), /mismatch/);
  await assert.rejects(createWorkspace(root)(resume), /expired/);
});
test("remove failed clones and reject credential-bearing URLs", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "workspace-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const open = createWorkspace(root, async () => "wrong");
  await assert.rejects(open(spec), /revision/);
  await assert.rejects(
    open({ ...spec, repository: "https://token@github.com/org/example" }),
    /Invalid/,
  );
  assert.deepEqual(await readdir(root), []);
});

test("attach the provider key only to allowed HTTPS requests without following redirects", async (t) => {
  const env = { ANTHROPIC_API_KEY: "test-key" };
  const send = t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 200 }));
  for (const url of [
    "https://other.example/v1/messages",
    "http://api.anthropic.com/v1/messages",
    "https://api.anthropic.com/v1/files",
  ]) {
    assert.equal((await anthropicRequest(new Request(url, { method: "POST" }), env)).status, 403);
  }
  assert.equal(send.mock.callCount(), 0);
  const request = new Request("https://api.anthropic.com/v1/messages?beta=true", {
    method: "POST",
    headers: { "x-api-key": "placeholder" },
  });
  await anthropicRequest(request, env);
  assert.equal(request.headers.get("x-api-key"), "placeholder");
  const [, init] = send.mock.calls[0].arguments;
  assert.equal(init.headers.get("x-api-key"), "test-key");
  assert.equal(init.redirect, "manual");
});

const libraryRequest = (sourcePath) =>
  JSON.stringify({
    method: "tools/call",
    params: { name: "synara_project_library_add", arguments: { sourcePath } },
  });

test("export only requested Library files and reject symlinks or parent paths", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "workspace-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(join(root, "test.txt"), "proof");
  assert.deepEqual(await libraryFiles(root, libraryRequest("test.txt")), [
    { name: "test.txt", data: Buffer.from("proof").toString("base64") },
  ]);
  await symlink("test.txt", join(root, "link"));
  await assert.rejects(libraryFiles(root, libraryRequest("link")));
  await assert.rejects(libraryFiles(root, libraryRequest("../outside")));
});
