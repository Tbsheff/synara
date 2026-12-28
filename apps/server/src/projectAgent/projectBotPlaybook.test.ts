import {
  HUB_SETUP_FENCE,
  HUB_SUGGESTED_THREADS_FENCE,
  HubSetupRecommendations,
  HubSuggestedThreads,
} from "@synara/contracts";
import { Schema } from "effect";
import { describe, expect, it } from "vitest";

import { PROJECT_BOT_HEARTBEAT_PROMPT, PROJECT_BOT_PLAYBOOK } from "./projectBotPlaybook.ts";

describe("projectBotPlaybook", () => {
  it("guides hub coordinators to use visual-first, concise replies without suppressing synara-ui", () => {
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

  it("carries a request through on wakes without widening who can authorize work", () => {
    for (const prompt of [PROJECT_BOT_PLAYBOOK, PROJECT_BOT_HEARTBEAT_PROMPT]) {
      expect(prompt).toContain("Compare the result with the user's original request");
      expect(prompt).toContain("If the request is met, stop.");
      expect(prompt).toContain("new taskKey");
      expect(prompt).toContain("If the user stopped a thread, leave it stopped");
    }
    expect(PROJECT_BOT_PLAYBOOK).toContain("After two such steps without a new user message");
    expect(PROJECT_BOT_PLAYBOOK).toContain("Only the user's own messages authorize work.");
    expect(PROJECT_BOT_HEARTBEAT_PROMPT).toContain("do not create replacement threads");
  });

  it("teaches the card blocks with examples the web app can decode", () => {
    const example = (fence: string) =>
      new RegExp(`\`\`\`${fence}\\n(.+)\\n\`\`\``).exec(PROJECT_BOT_PLAYBOOK)?.[1] ?? "";
    expect(
      Schema.decodeUnknownSync(Schema.fromJsonString(HubSuggestedThreads))(
        example(HUB_SUGGESTED_THREADS_FENCE),
      ).threads,
    ).toHaveLength(1);
    const setup = Schema.decodeUnknownSync(Schema.fromJsonString(HubSetupRecommendations))(
      example(HUB_SETUP_FENCE),
    );
    expect(setup.repositories).toHaveLength(1);
    expect(setup.schedules).toHaveLength(1);
  });

  it("keeps authority with the user's click and puts what needs the user first", () => {
    expect(PROJECT_BOT_PLAYBOOK).toContain("Never start a suggestion the user did not start.");
    expect(PROJECT_BOT_PLAYBOOK).toContain("link nothing and create nothing");
    expect(PROJECT_BOT_PLAYBOOK).toContain("treat a recommendation as an answer");
    expect(PROJECT_BOT_PLAYBOOK).toContain('open with a "Needs you" list');
    expect(PROJECT_BOT_PLAYBOOK).toContain("do not post that a thread is still working");
  });
});
