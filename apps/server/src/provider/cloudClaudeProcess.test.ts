import { withCloudLibraryFiles } from "./cloudLibrary.ts";
import { once } from "node:events";
import { readdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { WebSocketServer, type WebSocket } from "ws";
import { bindCloudWorker, resolveCloudWorker, selectCloudRoute } from "./cloudWorkspace.ts";
import { CloudClaudeProcess, sandboxMcpServers } from "./cloudClaudeProcess.ts";

const id = "agent-cloud-" + "a".repeat(32);
const settings = {
  endpoint: "wss://cloud.example",
  repository: "owner/public",
  token: "s".repeat(32),
  hubId: "hub",
  projectId: "project",
  allowCloudPrompts: true,
};
const base = { commit: "b".repeat(40), branch: "synara/12345678" };
const input = {
  provider: "claudeAgent",
  hubId: "hub",
  projectId: "project",
  hasAttachments: false,
};

it("limits opt-in, pins the repository and refuses changed access on resume", async ({
  onTestFinished,
}) => {
  const dir = await mkdtemp(join(tmpdir(), "cloud-"));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "cloud-worker.json");
  expect(await selectCloudRoute(dir, input)).toBeUndefined();
  await writeFile(path, JSON.stringify(settings));
  for (const change of [
    { projectId: "other" },
    { hubId: "other" },
    { hasAttachments: true },
    { provider: "codex" },
    { instanceId: "other" },
    { environment: "local" },
    { environment: "worktree" },
  ]) {
    expect(await selectCloudRoute(dir, { ...input, ...change })).toBeUndefined();
  }
  const route = await selectCloudRoute(dir, input);
  expect(route).toBeTruthy();
  const binding = { ...base, route: route!, cwd: dir };
  await expect(
    bindCloudWorker(dir, id, binding, "https://secret@github.com/owner/public"),
  ).rejects.toThrow("approved");
  const origin = "https://github.com/owner/public.git";
  await bindCloudWorker(dir, id, binding, origin);
  await bindCloudWorker(dir, id, binding, origin);
  expect(await readFile(join(dir, id + ".json"), "utf8")).not.toContain(settings.token);
  expect(await resolveCloudWorker(dir, id, dir)).toEqual({
    ...base,
    repository: settings.repository,
    endpoint: settings.endpoint + "/" + id,
    token: settings.token,
  });
  await expect(resolveCloudWorker(dir, id, "other")).rejects.toThrow("checkout");
  await writeFile(path, JSON.stringify({ ...settings, endpoint: "wss://other.test" }));
  await expect(resolveCloudWorker(dir, id, dir)).rejects.toThrow("access changed");
  await rm(path);
  await expect(resolveCloudWorker(dir, id, dir)).rejects.toThrow("access changed");
});

const servers = {
  synara: {
    type: "http",
    url: "http://localhost/private",
    headers: { Authorization: "Bearer secret" },
  },
} as const;
const options = {
  args: ["--resume", "123", "--mcp-config", JSON.stringify(sandboxMcpServers(servers))],
  cwd: "/private/path",
  command: "/private/claude",
  env: { SECRET: "private" },
  signal: new AbortController().signal,
};

async function connect() {
  const server = new WebSocketServer({ host: "127.0.0.1", port: 0 });
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No port");
  const connected = once(server, "connection");
  const child = new CloudClaudeProcess(
    {
      ...base,
      repository: settings.repository,
      token: settings.token,
      endpoint: "ws://127.0.0.1:" + address.port,
    },
    options,
    servers,
  );
  const [socket, request] = (await connected) as [
    WebSocket,
    { headers: { authorization: string } },
  ];
  const [launch] = await once(socket, "message");
  return {
    child,
    socket,
    request,
    launch: JSON.parse(launch.toString()),
    close: () => {
      socket.terminate();
      server.close();
    },
  };
}
it("transports Claude stdio and requires a confirmed exit without forwarding host secrets", async ({
  onTestFinished,
}) => {
  const { socket, child, request, launch, close } = await connect();
  onTestFinished(close);
  expect(request.headers.authorization).toBe("Bearer " + settings.token);
  expect(launch).toEqual({ ...base, repository: settings.repository, args: options.args });
  expect(JSON.stringify(launch)).not.toMatch(/private|secret|ssssssss/);
  child.stdin.write("approval");
  const incoming = once(socket, "message");
  socket.send('{"type":"ready"}');
  expect((await incoming)[0].toString()).toBe("approval");
  const output = once(child.stdout, "data");
  socket.send(Buffer.from("result"));
  expect((await output)[0].toString()).toBe("result");
  const kill = once(socket, "message");
  const stopped = child.teardown();
  expect(JSON.parse((await kill)[0].toString())).toEqual({ type: "kill" });
  socket.send('{"type":"exit","code":137}');
  await stopped;
  expect(child.exitCode).toBe(137);
});
it("does not claim cleanup on transport loss", async ({ onTestFinished }) => {
  const { socket, child, close } = await connect();
  onTestFinished(close);
  const exit = new Promise((resolve) => child.once("exit", resolve));
  socket.terminate();
  await exit;
  await expect(child.teardown()).rejects.toThrow("did not confirm");
});

it("stages only the requested Library tree and removes it after a failed gateway call", async ({
  onTestFinished,
}) => {
  const dir = await mkdtemp(join(tmpdir(), "cloud-library-"));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  const body = JSON.stringify({
    method: "tools/call",
    params: { name: "synara_project_library_add", arguments: { sourcePath: "report" } },
  });
  const data = Buffer.from("evidence").toString("base64");
  for (const name of [
    "report/../../escape",
    "report/.git/config",
    "other/file",
    "report/..\\file",
  ]) {
    await expect(
      withCloudLibraryFiles(dir, body, [{ name, data }], async () => {}),
    ).rejects.toThrow("Invalid");
  }
  await expect(
    withCloudLibraryFiles(dir, body, [{ name: "report/test.txt", data }], async (payload) => {
      expect(
        await readFile(join(JSON.parse(payload).params.arguments.sourcePath, "test.txt"), "utf8"),
      ).toBe("evidence");
      throw new Error("Gateway rejected");
    }),
  ).rejects.toThrow("Gateway rejected");
  expect(await readdir(dir)).toEqual([]);
});
