import * as FS from "node:fs";
import * as OS from "node:os";
import * as Path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  clearDevPromptOverrideCache,
  DEV_PROMPTS_RELATIVE_DIR,
  readDevPromptOverride,
  SYNARA_DEV_REPO_ROOT_ENV,
} from "./devPromptOverrides.ts";
import {
  getMateChatStyleLines,
  getMateWakePrompt,
  MATE_CHAT_STYLE_LINES,
  MATE_WAKE_PROMPT,
  renderMateHubIntro,
} from "./mates/matePrompts.ts";
import {
  getProjectBotHeartbeatPrompt,
  getProjectBotPlaybook,
  getProjectBotWatchRules,
  PROJECT_BOT_HEARTBEAT_PROMPT,
  PROJECT_BOT_PLAYBOOK,
  PROJECT_BOT_WATCH_RULES,
} from "./projectAgent/projectBotPlaybook.ts";
import {
  buildUserSystemPromptPrefix,
  STREAMING_SYNARA_UI_PROMPT,
} from "./provider/userSystemPrompt.ts";

const tempDirs: string[] = [];

function makeTempRepo(): string {
  const dir = FS.mkdtempSync(Path.join(OS.tmpdir(), "synara-dev-prompts-"));
  tempDirs.push(dir);
  FS.mkdirSync(Path.join(dir, DEV_PROMPTS_RELATIVE_DIR), { recursive: true });
  return dir;
}

beforeEach(() => {
  clearDevPromptOverrideCache();
  vi.unstubAllEnvs();
});

afterEach(() => {
  clearDevPromptOverrideCache();
  vi.unstubAllEnvs();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      FS.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("devPromptOverrides", () => {
  it("returns null and built-in defaults when SYNARA_DEV_REPO_ROOT is unset", () => {
    vi.stubEnv(SYNARA_DEV_REPO_ROOT_ENV, "");
    expect(readDevPromptOverride("mate-wake-prompt")).toBeNull();
    expect(getMateChatStyleLines()).toBe(MATE_CHAT_STYLE_LINES);
    expect(getMateWakePrompt()).toBe(MATE_WAKE_PROMPT);
    expect(getProjectBotPlaybook()).toBe(PROJECT_BOT_PLAYBOOK);
    expect(getProjectBotHeartbeatPrompt()).toBe(PROJECT_BOT_HEARTBEAT_PROMPT);
    expect(getProjectBotWatchRules()).toBe(PROJECT_BOT_WATCH_RULES);
    expect(buildUserSystemPromptPrefix({ generativeUiMode: "visual-first" })).toBe(
      `<synara_generative_ui>\n${STREAMING_SYNARA_UI_PROMPT}\n</synara_generative_ui>`,
    );
  });

  it("reloads overrides on mtime/size changes and falls back when removed or blank", () => {
    const repoRoot = makeTempRepo();
    vi.stubEnv(SYNARA_DEV_REPO_ROOT_ENV, repoRoot);

    const filePath = Path.join(repoRoot, DEV_PROMPTS_RELATIVE_DIR, "streaming-synara-ui.md");
    expect(readDevPromptOverride("streaming-synara-ui")).toBeNull();

    FS.writeFileSync(filePath, "Custom UI prompt v1\n", "utf8");
    expect(buildUserSystemPromptPrefix({ generativeUiMode: "visual-first" })).toBe(
      "<synara_generative_ui>\nCustom UI prompt v1\n</synara_generative_ui>",
    );

    // Same mtime and size hits cache.
    expect(readDevPromptOverride("streaming-synara-ui")).toBe("Custom UI prompt v1");

    // Bump mtime explicitly and update content to verify live reload without restart.
    FS.writeFileSync(filePath, "Custom UI prompt v2 with more detail\n", "utf8");
    const nextTime = new Date(Date.now() + 5_000);
    FS.utimesSync(filePath, nextTime, nextTime);
    expect(buildUserSystemPromptPrefix({ generativeUiMode: "visual-first" })).toBe(
      "<synara_generative_ui>\nCustom UI prompt v2 with more detail\n</synara_generative_ui>",
    );

    // Blank file falls back to built-in prompt.
    FS.writeFileSync(filePath, "   \n  ", "utf8");
    const blankTime = new Date(Date.now() + 10_000);
    FS.utimesSync(filePath, blankTime, blankTime);
    expect(buildUserSystemPromptPrefix({ generativeUiMode: "visual-first" })).toBe(
      `<synara_generative_ui>\n${STREAMING_SYNARA_UI_PROMPT}\n</synara_generative_ui>`,
    );

    // Deleting the file restores built-in prompt cleanly.
    FS.unlinkSync(filePath);
    expect(readDevPromptOverride("streaming-synara-ui")).toBeNull();
  });

  it("overrides matePrompts and projectBotPlaybook helpers per turn", () => {
    const repoRoot = makeTempRepo();
    vi.stubEnv(SYNARA_DEV_REPO_ROOT_ENV, repoRoot);

    const promptsDir = Path.join(repoRoot, DEV_PROMPTS_RELATIVE_DIR);
    FS.writeFileSync(Path.join(promptsDir, "mate-chat-style.md"), "- Line one\n\n- Line two\n");
    FS.writeFileSync(Path.join(promptsDir, "mate-hub-intro.md"), "Custom intro for {{hubId}}.");
    FS.writeFileSync(Path.join(promptsDir, "mate-wake-prompt.md"), "Custom wake prompt.");
    FS.writeFileSync(Path.join(promptsDir, "project-bot-playbook.md"), "# Custom Playbook");
    FS.writeFileSync(Path.join(promptsDir, "project-bot-heartbeat.md"), "Custom heartbeat.");
    FS.writeFileSync(Path.join(promptsDir, "project-bot-watch-rules.md"), "Custom watch rules.");

    expect(getMateChatStyleLines()).toEqual(["- Line one", "- Line two"]);
    expect(renderMateHubIntro("hub-42")).toBe("Custom intro for hub-42.");
    expect(getMateWakePrompt()).toBe("Custom wake prompt.");
    expect(getProjectBotPlaybook()).toBe("# Custom Playbook");
    expect(getProjectBotHeartbeatPrompt()).toBe("Custom heartbeat.");
    expect(getProjectBotWatchRules()).toBe("Custom watch rules.");
  });
});
