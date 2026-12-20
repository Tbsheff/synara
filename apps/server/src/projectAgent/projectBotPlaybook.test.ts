import { describe, expect, it } from "vitest";

import { PROJECT_BOT_HEARTBEAT_PROMPT, PROJECT_BOT_PLAYBOOK } from "./projectBotPlaybook.ts";

describe("projectBotPlaybook", () => {
  it("guides hub coordinators to use visual-first, concise replies without suppressing synara-ui", () => {
    expect(PROJECT_BOT_PLAYBOOK).toContain("## Reply style (visual-first, fewer words)");
    expect(PROJECT_BOT_PLAYBOOK).toContain("proactively emit ONE matching ```synara-ui visual");
    expect(PROJECT_BOT_PLAYBOOK).toContain("one crisp takeaway sentence (<= 20 words)");
    expect(PROJECT_BOT_PLAYBOOK).toContain("never repeat what the visual already shows in prose");
    expect(PROJECT_BOT_PLAYBOOK).toContain("Skip visuals only on trivial turns");
    expect(PROJECT_BOT_PLAYBOOK).toContain("raw JSON payloads (outside `synara-ui` blocks)");
  });

  it("preserves delegation, approval, safety, and memory rules in the playbook", () => {
    expect(PROJECT_BOT_PLAYBOOK).toContain(
      "only when the user explicitly asks you to record a decision",
    );
    expect(PROJECT_BOT_PLAYBOOK.match(/decisions\.md/g)).toHaveLength(1);
    expect(PROJECT_BOT_HEARTBEAT_PROMPT).toContain("Do not write decisions.md");
    expect(PROJECT_BOT_PLAYBOOK).toContain("synara_create_threads");
    expect(PROJECT_BOT_PLAYBOOK).toContain("contextMessageIds");
    expect(PROJECT_BOT_PLAYBOOK).toContain("synara_project_remember");
  });

  it("keeps hub heartbeat updates visual-first and brief while preserving SILENT and recovery rules", () => {
    expect(PROJECT_BOT_HEARTBEAT_PROMPT).toContain("one crisp takeaway sentence (<= 20 words)");
    expect(PROJECT_BOT_HEARTBEAT_PROMPT).toContain("synara-ui list or table");
    expect(PROJECT_BOT_HEARTBEAT_PROMPT).toContain("never repeat the visual in prose");
    expect(PROJECT_BOT_HEARTBEAT_PROMPT).toContain('reply with exactly "SILENT"');
    expect(PROJECT_BOT_HEARTBEAT_PROMPT).toContain("Do not expand scope.");
  });
});
