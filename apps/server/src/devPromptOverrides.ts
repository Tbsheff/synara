// FILE: devPromptOverrides.ts
// Purpose: Lightweight mtime-cached prompt override reader for Tier 2a dev hot-reload.
//          Completely inert (zero filesystem calls) unless SYNARA_DEV_REPO_ROOT is set.
// Layer: Server dev prompt override utility
// Exports: SYNARA_DEV_REPO_ROOT_ENV, DEV_PROMPTS_RELATIVE_DIR,
//          DevPromptOverrideKey, readDevPromptOverride, clearDevPromptOverrideCache

import { readFileSync, statSync } from "node:fs";
import path from "node:path";

export const SYNARA_DEV_REPO_ROOT_ENV = "SYNARA_DEV_REPO_ROOT";
export const DEV_PROMPTS_RELATIVE_DIR = ".synara-dev/prompts";

export type DevPromptOverrideKey =
  | "mate-chat-style"
  | "mate-hub-intro"
  | "mate-wake-prompt"
  | "streaming-synara-ui"
  | "project-bot-playbook"
  | "project-bot-heartbeat"
  | "project-bot-watch-rules";

const VALID_KEY_PATTERN = /^[a-z0-9-]+$/u;

interface CachedPromptOverride {
  readonly filePath: string;
  readonly mtimeMs: number | null;
  readonly size: number | null;
  readonly content: string | null;
}

const promptOverrideCache = new Map<string, CachedPromptOverride>();

export function clearDevPromptOverrideCache(): void {
  promptOverrideCache.clear();
}

export function resolveDevPromptOverridePath(
  repoRoot: string,
  key: DevPromptOverrideKey,
): string | null {
  const trimmedRoot = repoRoot.trim();
  if (!trimmedRoot || !VALID_KEY_PATTERN.test(key)) {
    return null;
  }
  return path.join(path.resolve(trimmedRoot), DEV_PROMPTS_RELATIVE_DIR, `${key}.md`);
}

/**
 * Reads `<repoRoot>/.synara-dev/prompts/<key>.md` when `SYNARA_DEV_REPO_ROOT`
 * is set, caching the contents by `(filePath, mtimeMs, size)`. Returns `null`
 * immediately with zero I/O when `SYNARA_DEV_REPO_ROOT` is unset, or when the
 * override file is absent, unreadable, or blank.
 */
export function readDevPromptOverride(
  key: DevPromptOverrideKey,
  options?: {
    readonly repoRoot?: string | undefined;
  },
): string | null {
  const repoRoot =
    options && "repoRoot" in options ? options.repoRoot : process.env[SYNARA_DEV_REPO_ROOT_ENV];
  if (!repoRoot?.trim()) {
    return null;
  }
  const filePath = resolveDevPromptOverridePath(repoRoot, key);
  if (!filePath) {
    return null;
  }

  let mtimeMs: number;
  let size: number;
  try {
    const stats = statSync(filePath);
    if (!stats.isFile()) {
      promptOverrideCache.set(key, { filePath, mtimeMs: null, size: null, content: null });
      return null;
    }
    mtimeMs = stats.mtimeMs;
    size = stats.size;
  } catch {
    promptOverrideCache.set(key, { filePath, mtimeMs: null, size: null, content: null });
    return null;
  }

  const cached = promptOverrideCache.get(key);
  if (
    cached &&
    cached.filePath === filePath &&
    cached.mtimeMs === mtimeMs &&
    cached.size === size
  ) {
    return cached.content;
  }

  try {
    const raw = readFileSync(filePath, "utf8").trim();
    const content = raw.length > 0 ? raw : null;
    promptOverrideCache.set(key, { filePath, mtimeMs, size, content });
    return content;
  } catch {
    promptOverrideCache.set(key, { filePath, mtimeMs: null, size: null, content: null });
    return null;
  }
}
