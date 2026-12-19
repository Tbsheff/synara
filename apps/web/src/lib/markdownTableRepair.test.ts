import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmTableFromMarkdown } from "mdast-util-gfm-table";
import { gfmTable } from "micromark-extension-gfm-table";
import { describe, expect, it } from "vitest";
import { repairMarkdownTableDelimiters } from "./markdownTableRepair";

const parseGfm = (markdown: string) =>
  fromMarkdown(markdown, {
    extensions: [gfmTable()],
    mdastExtensions: [gfmTableFromMarkdown()],
  });

describe("repairMarkdownTableDelimiters", () => {
  it("drops delimiter cells beyond the header cell count", () => {
    const source = ["| a | b |", "|:--|---|--:|", "| 1 | 2 |"].join("\n");

    expect(repairMarkdownTableDelimiters(source)).toBe(
      ["| a | b |", "| :-- | --- |", "| 1 | 2 |"].join("\n"),
    );
  });

  it("keeps the kept cells' alignment markers when padding", () => {
    const source = ["| a | b | c |", "|:--|--:|"].join("\n");

    expect(repairMarkdownTableDelimiters(source)).toBe(
      ["| a | b | c |", "| :-- | --: | --- |"].join("\n"),
    );
  });

  it("repairs a table that follows a closed fence", () => {
    const source = ["```ts", "const x = 1;", "```", "", "| a | b |", "|---|"].join("\n");

    expect(repairMarkdownTableDelimiters(source)).toBe(
      ["```ts", "const x = 1;", "```", "", "| a | b |", "| --- | --- |"].join("\n"),
    );
  });

  it("ignores indented code blocks", () => {
    const source = ["Example:", "", "    | a | b |", "    |---|"].join("\n");

    expect(repairMarkdownTableDelimiters(source)).toBe(source);
  });

  it("ignores blockquoted headers", () => {
    const source = ["> | a | b |", "|---|"].join("\n");

    expect(repairMarkdownTableDelimiters(source)).toBe(source);
  });

  it("does not treat a dashed body row of an ongoing table as a delimiter", () => {
    const source = ["| a | b |", "| --- | --- |", "| 1 | 2 |", "| --- |"].join("\n");

    expect(repairMarkdownTableDelimiters(source)).toBe(source);
  });

  it("does not pair two delimiter-shaped rows as header and delimiter", () => {
    const source = ["|---|---|", "|---|"].join("\n");

    expect(repairMarkdownTableDelimiters(source)).toBe(source);
  });

  it("does not count escaped pipes as cell boundaries", () => {
    const source = ["| a \\| b | c |", "|---|"].join("\n");

    expect(repairMarkdownTableDelimiters(source)).toBe(
      ["| a \\| b | c |", "| --- | --- |"].join("\n"),
    );
  });

  it("tracks backslash escape parity before interior pipes", () => {
    const twoSlashes = ["| a\\\\| b |", "|---|---|", "| 1 | 2 |"].join("\n");
    const repairedTwoSlashes = repairMarkdownTableDelimiters(twoSlashes);
    expect(repairedTwoSlashes).toBe(twoSlashes);
    expect(parseGfm(repairedTwoSlashes).children[0]?.type).toBe("table");

    const threeSlashes = ["| a\\\\\\| b | c |", "|---|"].join("\n");
    const repairedThreeSlashes = repairMarkdownTableDelimiters(threeSlashes);
    expect(repairedThreeSlashes).toBe(["| a\\\\\\| b | c |", "| --- | --- |"].join("\n"));
    expect(parseGfm(repairedThreeSlashes).children[0]?.type).toBe("table");

    const fourSlashes = ["| a\\\\\\\\| b |", "|---|---|", "| 1 | 2 |"].join("\n");
    expect(repairMarkdownTableDelimiters(fourSlashes)).toBe(fourSlashes);
  });

  it("ignores fenced code blocks opened inside list items and blockquotes", () => {
    const listTildeFence = ["- ~~~txt", "  a | b", "  |---|", "  ~~~"].join("\n");
    const repairedListFence = repairMarkdownTableDelimiters(listTildeFence);
    expect(repairedListFence).toBe(listTildeFence);
    const listItem = parseGfm(repairedListFence).children[0];
    expect(listItem?.type).toBe("list");
    if (listItem?.type === "list") {
      const code = listItem.children[0]?.children[0];
      expect(code?.type).toBe("code");
      if (code?.type === "code") {
        expect(code.value).toBe("a | b\n|---|");
      }
    }

    const orderedBacktickFence = ["1. ```txt", "   a | b", "   |---|", "   ```"].join("\n");
    expect(repairMarkdownTableDelimiters(orderedBacktickFence)).toBe(orderedBacktickFence);

    const blockquoteFence = ["> ~~~txt", "> a | b", "> |---|", "> ~~~"].join("\n");
    expect(repairMarkdownTableDelimiters(blockquoteFence)).toBe(blockquoteFence);

    const closedByContainerExit = ["- ~~~txt", "  a | b", "  |---|", "| x | y |", "|---|"].join(
      "\n",
    );
    expect(repairMarkdownTableDelimiters(closedByContainerExit)).toBe(
      ["- ~~~txt", "  a | b", "  |---|", "| x | y |", "| --- | --- |"].join("\n"),
    );
  });
});
