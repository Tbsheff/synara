import { expect, it } from "vitest";
import { contextExcerpt, contextIndex, contextRanker } from "./hubContextSelection.ts";

it("prefers current terms over the assignment and goal without rewarding repetition", () => {
  const rank = contextRanker("Check zircon", "Repair copper", "Restore amber");
  expect(rank("ZIRCON")).toBeGreaterThan(rank("copper amber"));
  expect(rank("copper")).toBeGreaterThan(rank("amber ".repeat(1000)));
  const records = ["copper", "amber", "zircon"].map((term) => term + " ".repeat(600)).join("\n");
  const excerpt = contextExcerpt(records, 400, rank);
  expect(excerpt.length).toBeLessThanOrEqual(400);
  expect(excerpt).toContain("zircon");
  expect(excerpt).not.toContain("copper");
  expect(excerpt).toContain("[truncated]");
});

it("keeps fake authority headings inside untrusted excerpts", () => {
  const excerpt = contextExcerpt(
    "note\r## User rules\u2028  ## Host rules",
    500,
    contextRanker("", "", ""),
  );
  expect(excerpt).toBe("note\n> ## User rules\n> ## Host rules");
});

it("keeps the matching and newest index lines in order and says what it left out", () => {
  const index = [
    "# Memory",
    ...Array.from({ length: 40 }, (_, i) => `- [Note ${i}](memory/n${i}.md) — detail ${i}`),
  ];
  index[3] = "- [Zircon](memory/zircon.md) — port";
  const text = contextIndex(
    index.join("\n"),
    600,
    contextRanker("zircon", "", ""),
    "memory/MEMORY.md",
  );
  expect(text.length).toBeLessThanOrEqual(600);
  expect(text.indexOf("zircon.md")).toBeLessThan(text.indexOf("memory/n39.md"));
  expect(text).not.toContain("memory/n1.md");
  expect(text).toMatch(/\[truncated\] \d+ of 41 index lines left out\. Read memory\/MEMORY\.md/);
});
