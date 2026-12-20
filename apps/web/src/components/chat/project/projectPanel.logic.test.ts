import { describe, expect, it } from "vitest";

import { INITIAL_PROJECT_DIGEST_SUMMARY } from "@synara/shared/projectAgent";

import {
  rewriteThreadIdsAsMarkdownLinks,
  sanitizeProjectDigestSummary,
} from "./projectPanel.logic";

describe("sanitizeProjectDigestSummary", () => {
  it("hides leftover start-a-goal copy in Focus", () => {
    expect(
      sanitizeProjectDigestSummary(
        "Coordinator is configured. Start a goal to begin bounded coordination.",
      ),
    ).toBe(INITIAL_PROJECT_DIGEST_SUMMARY);
  });
});

describe("rewriteThreadIdsAsMarkdownLinks", () => {
  it("turns known thread ids into markdown links", () => {
    const threadId = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
    expect(
      rewriteThreadIdsAsMarkdownLinks(`Started ${threadId} for the skill.`, [
        { id: threadId, title: "Write auth skill" },
      ]),
    ).toBe(
      "Started [Write auth skill](thread://aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee) for the skill.",
    );
  });

  it("resolves synara://thread links whose target is a known title with spaces", () => {
    const threadId = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
    const threads = [{ id: threadId, title: "Mars public opinion research" }];
    expect(
      rewriteThreadIdsAsMarkdownLinks(
        "Done: [Mars public opinion research](synara://thread/Mars public opinion research).",
        threads,
      ),
    ).toBe(`Done: [Mars public opinion research](thread://${threadId}).`);
    expect(
      rewriteThreadIdsAsMarkdownLinks(
        "Done: [Mars public opinion research](synara://thread/Mars%20public%20opinion%20research).",
        threads,
      ),
    ).toBe(`Done: [Mars public opinion research](thread://${threadId}).`);
  });

  it("resolves synara://thread links whose target is a known thread id", () => {
    const threadId = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
    expect(
      rewriteThreadIdsAsMarkdownLinks(`Done: [report](synara://thread/${threadId}).`, [
        { id: threadId, title: "Mars public opinion research" },
      ]),
    ).toBe(`Done: [Mars public opinion research](thread://${threadId}).`);
  });

  it("keeps unknown synara://thread targets parseable by encoding the spaces", () => {
    expect(
      rewriteThreadIdsAsMarkdownLinks(
        "Done: [Mars public opinion research](synara://thread/Mars public opinion research).",
        [],
      ),
    ).toBe(
      "Done: [Mars public opinion research](synara://thread/Mars%20public%20opinion%20research).",
    );
  });

  it("leaves thread ids inside fenced code blocks and inline code untouched", () => {
    const threadId = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
    const threads = [{ id: threadId, title: "Review" }];
    expect(rewriteThreadIdsAsMarkdownLinks(`~~~\n${threadId}\n~~~`, threads)).toBe(
      `~~~\n${threadId}\n~~~`,
    );
    expect(rewriteThreadIdsAsMarkdownLinks(`\`\`\`ts\n${threadId}\n\`\`\``, threads)).toBe(
      `\`\`\`ts\n${threadId}\n\`\`\``,
    );
    expect(
      rewriteThreadIdsAsMarkdownLinks(`Inspect \`${threadId}\` then ${threadId}`, threads),
    ).toBe(`Inspect \`${threadId}\` then [Review](thread://${threadId})`);
  });

  it("escapes brackets and preserves dollar tokens in thread link labels", () => {
    const idA = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
    const idB = "bbbbbbbb-bbbb-4ccc-8ddd-eeeeeeeeeeee";
    expect(rewriteThreadIdsAsMarkdownLinks(idA, [{ id: idA, title: "Fix ] in parser" }])).toBe(
      `[Fix \\] in parser](thread://${idA})`,
    );
    expect(rewriteThreadIdsAsMarkdownLinks(idB, [{ id: idB, title: "Match $$" }])).toBe(
      `[Match $$](thread://${idB})`,
    );
  });

  it("prefers exact thread ids over colliding titles when resolving synara://thread links", () => {
    const first = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
    const second = "bbbbbbbb-bbbb-4ccc-8ddd-eeeeeeeeeeee";
    expect(
      rewriteThreadIdsAsMarkdownLinks(`[report](synara://thread/${first})`, [
        { id: first, title: "Review" },
        { id: second, title: first },
      ]),
    ).toBe(`[Review](thread://${first})`);
  });
});
