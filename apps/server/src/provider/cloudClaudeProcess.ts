import { withCloudLibraryFiles } from "./cloudLibrary.ts";
import { EventEmitter, once } from "node:events";
import { PassThrough } from "node:stream";
import WebSocket from "ws";
import type { SpawnOptions } from "@anthropic-ai/claude-agent-sdk";
import type { ClaudeMcpHttpServerConfig } from "../agentGateway/mcpInjection.ts";
import type { ClaudeOwnedProcess } from "./claudeOwnedProcess.ts";
import type { CloudWorker } from "./cloudWorkspace.ts";

type Servers = Record<string, ClaudeMcpHttpServerConfig>;

export function sandboxMcpServers(servers: Servers) {
  return Object.fromEntries(
    Object.keys(servers).map((name, index) => [
      name,
      {
        type: "http" as const,
        url: "http://127.0.0.1:8788/" + index,
      },
    ]),
  );
}

export class CloudClaudeProcess extends EventEmitter implements ClaudeOwnedProcess {
  readonly stdin = new PassThrough();
  readonly stdout = new PassThrough();
  killed = false;
  exitCode: number | null = null;
  readonly signalCode = null;
  private readonly socket: WebSocket;
  private confirmed = false;
  private readonly stopped = new AbortController();

  constructor(worker: CloudWorker, options: SpawnOptions, servers: Servers) {
    super();
    options.signal?.throwIfAborted();
    const { endpoint, token, ...workspace } = worker;
    const socket = (this.socket = new WebSocket(endpoint, {
      headers: { Authorization: "Bearer " + token },
      handshakeTimeout: 60000,
      followRedirects: false,
    }));
    const abort = () => this.kill();
    options.signal?.addEventListener("abort", abort, { once: true });
    const fail = () => {
      if (this.exitCode !== null) return;
      this.exitCode = 1;
      socket.terminate();
      if (this.listenerCount("error"))
        this.emit(
          "error",
          new Error(
            "Cloud sandbox unavailable or disconnected. Check the worker settings and repository revision.",
          ),
        );
      this.emit("exit", 1, null);
    };
    const startup = setTimeout(fail, 120000);
    socket.on("error", fail);
    socket.on("close", fail);
    socket.once("open", () => socket.send(JSON.stringify({ ...workspace, args: options.args })));
    socket.on("message", (data, binary) => {
      if (binary) {
        if (!this.stdout.write(data)) {
          socket.pause();
          this.stdout.once("drain", () => socket.resume());
        }
        return;
      }
      try {
        const message = JSON.parse(data.toString());
        if (message.type === "ready") {
          clearTimeout(startup);
          this.stdin.on("data", (chunk) => socket.send(chunk));
          this.stdin.once("end", () => socket.send(JSON.stringify({ type: "end" })));
        } else if (message.type === "exit" && Number.isInteger(message.code)) {
          this.confirmed = true;
          if (message.reason && this.listenerCount("error"))
            this.emit(
              "error",
              new Error(
                message.reason === "expired"
                  ? "Cloud sandbox expired. Start a new task."
                  : "Cloud checkout failed. Check that the approved repository and commit are public.",
              ),
            );
          this.exitCode = message.code;
          socket.close();
          this.emit("exit", this.exitCode, null);
        } else if (message.type === "mcp") {
          const server = Object.values(servers)[message.index];
          if (!server || !Number.isSafeInteger(message.index)) return fail();
          void this.forward(server, message.id, message.body, options.cwd, message.files);
        } else fail();
      } catch {
        fail();
      }
    });
    this.once("exit", () => {
      clearTimeout(startup);
      options.signal?.removeEventListener("abort", abort);
      this.stopped.abort();
      this.stdout.end();
      this.stdin.destroy();
    });
  }

  private async forward(
    server: ClaudeMcpHttpServerConfig,
    id: number,
    body: string,
    cwd: string | undefined,
    files: unknown,
  ) {
    let result;
    try {
      const response = await withCloudLibraryFiles(cwd, body, files, (payload) =>
        fetch(server.url, {
          method: "POST",
          redirect: "error",
          signal: this.stopped.signal,
          headers: {
            ...server.headers,
            "Content-Type": "application/json",
            Accept: "application/json, text/event-stream",
          },
          body: payload,
        }),
      );
      result = {
        status: response.status,
        contentType: response.headers.get("content-type"),
        body: await response.text(),
      };
    } catch {
      result = { status: 502, body: "Gateway unavailable" };
    }
    if (this.socket.readyState === WebSocket.OPEN)
      this.socket.send(JSON.stringify({ type: "mcp", id, ...result }));
  }

  kill() {
    if (this.exitCode !== null || this.killed) return false;
    this.killed = true;
    if (this.socket.readyState === WebSocket.OPEN)
      this.socket.send(JSON.stringify({ type: "kill" }));
    else this.socket.terminate();
    return true;
  }

  async teardown() {
    if (this.exitCode === null) {
      const exit = once(this, "exit", { signal: AbortSignal.timeout(5000) });
      this.kill();
      try {
        await exit;
      } finally {
        this.socket.terminate();
      }
    }
    if (!this.confirmed) throw new Error("Cloud sandbox did not confirm Claude exit.");
  }
}
