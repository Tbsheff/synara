import { describe, expect, it } from "vitest";
import { parseStreamingInlineVisual } from "./streamingInlineVisual.logic";

describe("parseStreamingInlineVisual", () => {
  it("decodes a complete synara-ui JSON payload and normalizes string table columns + numeric stats", () => {
    const json = JSON.stringify({
      title: "PR #29 Summary",
      subtitle: "4 files changed",
      blocks: [
        {
          type: "stats",
          items: [{ label: "Files", value: 4, tone: "accent" }],
        },
        {
          type: "table",
          columns: ["Check", { label: "Status", tones: { Passed: "success" } }],
          rows: [["typecheck", "Passed"]],
        },
      ],
    });
    const parsed = parseStreamingInlineVisual(json, false);
    expect(parsed).not.toBeNull();
    expect(parsed?.title).toBe("PR #29 Summary");
    expect(parsed?.partial).toBe(false);
    expect(parsed?.spec.blocks).toHaveLength(2);
  });

  it("extracts completed blocks progressively while streaming incomplete JSON", () => {
    const partial = `{
      "title": "Build Timings",
      "blocks": [
        { "type": "stats", "items": [{ "label": "Total", "value": "109s", "tone": "success" }] },
        { "type": "callout", "tone": "info", "text": "Still strea`;
    const parsed = parseStreamingInlineVisual(partial, true);
    expect(parsed).not.toBeNull();
    expect(parsed?.partial).toBe(true);
    expect(parsed?.title).toBe("Build Timings");
    expect(parsed?.spec.blocks).toHaveLength(1);
    expect(parsed?.spec.blocks[0]?.type).toBe("stats");
  });

  it("returns null for invalid JSON once streaming has finished", () => {
    expect(parseStreamingInlineVisual('{ "title": "Broken", "blocks": [', false)).toBeNull();
  });
});
