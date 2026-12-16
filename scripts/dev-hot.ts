#!/usr/bin/env node
// FILE: dev-hot.ts
// Purpose: One-command hot-reload watcher for daily-driver packaged Synara.app.
//          Runs Vite HMR (apps/web, port 5733) and server tsdown --watch together.
// Layer: Developer CLI script

import { spawn, type ChildProcess } from "node:child_process";
import * as FS from "node:fs";
import * as OS from "node:os";
import * as Path from "node:path";

const REPO_ROOT = Path.resolve(import.meta.dirname, "..");

function parseArgs(argv: readonly string[]): {
  readonly port: string;
  readonly writeConfig: boolean;
  readonly synaraHome: string;
} {
  let port = process.env.PORT?.trim() || "5733";
  let writeConfig = false;
  let synaraHome = process.env.SYNARA_HOME?.trim() || Path.join(OS.homedir(), ".synara");

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--write-config") {
      writeConfig = true;
    } else if (arg === "--port" && argv[i + 1]) {
      port = argv[i + 1]!.trim();
      i += 1;
    } else if (arg === "--home-dir" && argv[i + 1]) {
      synaraHome = Path.resolve(argv[i + 1]!.trim());
      i += 1;
    }
  }

  return { port, writeConfig, synaraHome };
}

function writeLiveReloadConfigFile(input: {
  readonly configPath: string;
  readonly repoRoot: string;
  readonly webDevUrl: string;
}): void {
  const dir = Path.dirname(input.configPath);
  FS.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const payload = {
    enabled: true,
    autoStart: true,
    repoRoot: input.repoRoot,
    webDevUrl: input.webDevUrl,
    serverEntry: Path.join(input.repoRoot, "apps/server/dist/index.mjs"),
  };
  FS.writeFileSync(input.configPath, `${JSON.stringify(payload, null, 2)}\n`, {
    encoding: "utf8",
    mode: 0o600,
  });
  if (process.platform !== "win32") {
    FS.chmodSync(input.configPath, 0o600);
  }
}

function main(): void {
  const { port, writeConfig, synaraHome } = parseArgs(process.argv.slice(2));
  const webDevUrl = `http://localhost:${port}`;
  const configPath = Path.join(synaraHome, "userdata", "live-reload.json");

  if (writeConfig) {
    writeLiveReloadConfigFile({ configPath, repoRoot: REPO_ROOT, webDevUrl });
    console.log(`[dev:hot] Wrote ${configPath} (mode 0600) pointing at ${REPO_ROOT}`);
  } else if (!FS.existsSync(configPath)) {
    console.log(
      `[dev:hot] No ${configPath} found. Re-run with \`bun run dev:hot -- --write-config\` to opt Synara.app into Live Reload.`,
    );
  } else {
    console.log(`[dev:hot] Using existing ${configPath}`);
  }

  console.log(`[dev:hot] Starting Vite HMR (${webDevUrl}) + server tsdown --watch...`);

  const bunCmd = process.platform === "win32" ? "bun.exe" : "bun";
  const children: ChildProcess[] = [];
  let shuttingDown = false;

  const shutdown = (exitCode: number): void => {
    if (shuttingDown) return;
    shuttingDown = true;
    for (const child of children) {
      if (child.exitCode === null && child.signalCode === null) {
        child.kill("SIGTERM");
      }
    }
    process.exitCode = exitCode;
  };

  const launch = (label: string, args: readonly string[], envOverrides?: NodeJS.ProcessEnv) => {
    const child = spawn(bunCmd, args, {
      cwd: REPO_ROOT,
      env: { ...process.env, ...envOverrides },
      stdio: "inherit",
    });
    children.push(child);
    child.on("error", (error) => {
      console.error(`[dev:hot] ${label} failed to start: ${error.message}`);
      shutdown(1);
    });
    child.on("exit", (code, signal) => {
      if (!shuttingDown) {
        const detail = signal ? `signal ${signal}` : `exit code ${code ?? 0}`;
        console.error(`[dev:hot] ${label} exited (${detail}); stopping sibling watchers.`);
        shutdown(code && code !== 0 ? code : 1);
      }
    });
    return child;
  };

  launch("web (vite)", ["run", "--cwd", "apps/web", "dev"], { PORT: port });
  launch("server (tsdown)", ["run", "--cwd", "apps/server", "watch", "--no-clean"]);

  process.on("SIGINT", () => shutdown(0));
  process.on("SIGTERM", () => shutdown(0));
}

main();
