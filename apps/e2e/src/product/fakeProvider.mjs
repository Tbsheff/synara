#!/usr/bin/env node
import fs from "node:fs";
import readline from "node:readline";
import path from "node:path";

if (process.argv.includes("--version")) {
  console.log("codex-cli 0.134.0");
  process.exit(0);
}

const controlRoot = process.env.SYNARA_E2E_PROVIDER_ROOT ?? process.env.HOME ?? process.cwd();
const logPath = process.env.SYNARA_E2E_PROVIDER_LOG ?? path.join(controlRoot, "provider.jsonl");
const finishFile = process.env.SYNARA_E2E_FINISH_FILE ?? path.join(controlRoot, "finish-turn");

const send = (frame) => process.stdout.write(`${JSON.stringify(frame)}\n`);
const record = (value) => fs.appendFileSync(logPath, `${JSON.stringify(value)}\n`);

const MODELS = [
  {
    id: "gpt-6-astra",
    model: "gpt-6-astra",
    displayName: "GPT-6 Astra",
    isDefault: true,
    supportedReasoningEfforts: [],
  },
  {
    id: "gpt-6-nova",
    model: "gpt-6-nova",
    displayName: "GPT-6 Nova",
    isDefault: false,
    supportedReasoningEfforts: [],
  },
];

async function delegate() {
  if (!gateway || new URL(gateway.url).hostname !== "127.0.0.1")
    throw new Error("Missing loopback gateway");
  const args = {
    requestId: "fixture-request",
    taskKey: "fixture-report",
    environment: "local",
    projectId: fs.readFileSync(path.join(controlRoot, "linked-project"), "utf8"),
    title: "Review evidence",
    prompt: "Write the fixture report.",
    resumeCreatorOnComplete: false,
    target: { provider: "codex", model: "gpt-6-astra" },
  };
  for (const id of [1, 2]) {
    const response = await fetch(gateway.url, {
      method: "POST",
      redirect: "error",
      headers: {
        ...gateway.http_headers,
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id,
        method: "tools/call",
        params: { name: "synara_create_thread", arguments: args },
      }),
    });
    const result = await response.json();
    if (!response.ok || result.error || result.result?.isError)
      throw new Error("Hub refused delegation");
    record({ kind: "delegation", id });
  }
}
let gateway;
let threadId = "fixture-thread";
let currentTurnId;
let ticker;

const notify = (method, params) =>
  send({ method, params: { threadId, turnId: currentTurnId, ...params } });

function inputText(request) {
  return (request.params?.input ?? [])
    .map((item) => (typeof item.text === "string" ? item.text : ""))
    .join("\n");
}

function finishTurn(text) {
  if (ticker) clearInterval(ticker);
  ticker = undefined;
  notify("item/completed", {
    item: { type: "agentMessage", id: `${currentTurnId}-message`, text },
  });
  notify("turn/completed", {
    turn: { id: currentTurnId, status: "completed", items: [], error: null },
  });
  record({ kind: "turn-completed", turnId: currentTurnId, text });
}

readline.createInterface({ input: process.stdin }).on("line", (line) => {
  const request = JSON.parse(line);
  if (!request.method || request.id === undefined) return;
  const reply = (result) => send({ id: request.id, result });

  if (request.method === "initialize")
    return reply({
      userAgent: "synara-fixture/1.0.0",
      codexHome: path.join(controlRoot, "codex-home"),
      platformFamily: "unix",
      platformOs: "linux",
    });
  if (request.method === "account/read") return reply({ account: { type: "apiKey" } });
  if (request.method === "model/list") return reply({ data: MODELS, nextCursor: null });

  if (request.method === "thread/start" || request.method === "thread/resume") {
    gateway = request.params?.config?.mcp_servers?.synara;
    threadId = request.params?.threadId ?? threadId;
    return reply({ thread: { id: threadId, cwd: request.params?.cwd, turns: [] } });
  }

  if (request.method === "turn/start") {
    const text = inputText(request);
    currentTurnId = `turn-${Date.now()}-${process.pid}`;
    record({
      kind: "turn-start",
      turnId: currentTurnId,
      pid: process.pid,
      model: request.params?.model ?? null,
      text,
    });
    reply({ turn: { id: currentTurnId } });
    notify("turn/started", { turn: { id: currentTurnId, status: "inProgress", items: [] } });
    const itemId = `${currentTurnId}-message`;
    notify("item/started", { item: { type: "agentMessage", id: itemId, text: "" } });
    if (/FAIL_FIXTURE/.test(text)) {
      const message = "fixture provider failure: FAIL_FIXTURE";
      record({ kind: "provider-failure", turnId: currentTurnId, text });
      notify("error", { error: { message } });
      notify("turn/completed", {
        turn: { id: currentTurnId, status: "failed", items: [], error: { message } },
      });
      return;
    }
    if (text.includes("Coordinator brief:") && text.includes("Write the fixture report.")) {
      const folder = text.match(/\.synara-output-[a-f0-9]{64}/)?.[0];
      if (folder && fs.existsSync(path.join(controlRoot, "linked-project"))) {
        const directory = path.join(controlRoot, "project", folder);
        fs.mkdirSync(directory, { recursive: true });
        fs.writeFileSync(
          path.join(directory, "report.md"),
          "# Fixture findings\n\nCollected by Synara.",
        );
      }
      return finishTurn("Reviewed evidence successfully");
    }
    if (text.endsWith("HOLD integration probe")) {
      let dispatched = false;
      const first = "Hub stream started";
      notify("item/agentMessage/delta", { itemId, delta: first });
      ticker = setInterval(() => {
        if (!dispatched && fs.existsSync(path.join(controlRoot, "linked-project"))) {
          dispatched = true;
          delegate().catch((error) => record({ kind: "delegation-error", message: error.message }));
        }
        if (!fs.existsSync(finishFile)) return;
        fs.rmSync(finishFile, { force: true });
        const rest = Array.from({ length: 80 }, (_, i) => "\n\nObservation " + (i + 1)).join("");
        notify("item/agentMessage/delta", { itemId, delta: rest });
        finishTurn(first + rest);
      }, 50);
      return;
    }
    const base = `Fixture reply to: ${text}`;
    notify("item/agentMessage/delta", { itemId, delta: base });
    if (/\bHOLD\b/.test(text)) {
      ticker = setInterval(() => {
        if (!fs.existsSync(finishFile)) return;
        fs.rmSync(finishFile, { force: true });
        finishTurn(`${base} — held turn finished`);
      }, 50);
      return;
    }
    return finishTurn(base);
  }

  if (request.method === "turn/steer") {
    const text = inputText(request);
    record({ kind: "turn-steer", turnId: currentTurnId, text });
    reply({ turnId: currentTurnId });
    notify("item/agentMessage/delta", {
      itemId: `${currentTurnId}-message`,
      delta: ` — steered: ${text}`,
    });
    return;
  }

  if (request.method === "turn/interrupt") {
    if (ticker) clearInterval(ticker);
    ticker = undefined;
    record({ kind: "turn-interrupted", turnId: currentTurnId });
    reply({});
    notify("turn/completed", {
      turn: { id: currentTurnId, status: "interrupted", items: [], error: null },
    });
    return;
  }

  send({
    id: request.id,
    error: { code: -32601, message: `Method not found: ${request.method}` },
  });
});
