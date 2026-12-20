import { libraryFiles } from "./library.mjs";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { WebSocketServer } from "ws";
import { createWorkspace } from "./workspace.mjs";

const checkout = createWorkspace("/tmp");
let active;
let nextId = 0;

createServer(async (request, response) => {
  const session = active;
  if (!session?.child || request.method !== "POST" || !/^\/\d+$/.test(request.url)) {
    response.writeHead(405).end();
    return;
  }
  try {
    let body = "";
    request.setEncoding("utf8");
    for await (const chunk of request) {
      body += chunk;
      if (body.length > 8 * 1024 * 1024) throw new Error("Request too large");
    }
    const files = await libraryFiles(session.cwd, body);
    if (active !== session) throw new Error("Session closed");
    const id = ++nextId;
    session.pending.set(id, response);
    response.on("close", () => session.pending.delete(id));
    session.socket.send(
      JSON.stringify({ type: "mcp", index: Number(request.url.slice(1)), id, body, files }),
    );
  } catch {
    response.writeHead(400).end();
  }
}).listen(8788, "127.0.0.1");

new WebSocketServer({ port: 8787 }).on("connection", (socket) => {
  if (active) return socket.close(1013);
  const session = { socket, pending: new Map() };
  active = session;
  const controller = new AbortController();
  let started = false;
  function stop() {
    controller.abort();
    if (session.child?.pid) {
      try {
        process.kill(-session.child.pid, "SIGKILL");
      } catch (error) {
        if (error.code !== "ESRCH") throw error;
      }
    }
  }
  function finish(code, reason) {
    if (active !== session) return;
    stop();
    for (const response of session.pending.values()) response.destroy();
    active = undefined;
    socket.send(JSON.stringify({ type: "exit", code: code ?? 1, reason }));
    socket.close();
  }
  socket.on("error", stop);
  socket.on("close", () => {
    if (active !== session) return;
    stop();
    if (!started) finish(1);
  });
  socket.on("message", async (data, binary) => {
    try {
      if (binary) return session.child.stdin.write(data);
      const message = JSON.parse(data.toString());
      if (message.type === "kill") return stop();
      if (message.type === "end") return session.child.stdin.end();
      if (message.type === "mcp") {
        const response = session.pending.get(message.id);
        if (response)
          response
            .writeHead(message.status, {
              "content-type": message.contentType ?? "application/json",
            })
            .end(message.body);
        return;
      }
      if (started) throw new Error("Already running");
      started = true;
      const cwd = await checkout(message, controller.signal);
      controller.signal.throwIfAborted();
      session.cwd = cwd;
      const child = (session.child = spawn("claude", message.args, {
        cwd,
        detached: true,
        stdio: ["pipe", "pipe", "ignore"],
        env: {
          PATH: process.env.PATH,
          HOME: process.env.HOME,
          ANTHROPIC_API_KEY: "sandbox-placeholder",
          NODE_EXTRA_CA_CERTS: "/etc/cloudflare/certs/cloudflare-containers-ca.crt",
          CLAUDE_CODE_ENTRYPOINT: "sdk-ts",
        },
      }));
      child.stdin.on("error", stop);
      child.once("error", () => {
        session.child = undefined;
        finish(1);
      });
      child.once("close", (code) => finish(code));
      child.stdout.on("data", (chunk) => socket.send(chunk));
      child.once("spawn", () => socket.send(JSON.stringify({ type: "ready" })));
    } catch (error) {
      if (session.child) stop();
      else finish(1, error.message === "Cloud session expired" ? "expired" : "checkout");
    }
  });
});
