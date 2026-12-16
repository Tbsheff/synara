import { describe, expect, it } from "vitest";
import { parseStreamingInlineVisual } from "./streamingInlineVisual.logic";

describe("parseStreamingInlineVisual", () => {
  it("decodes a complete canonical synara-ui JSON payload and normalizes string table columns + numeric stats", () => {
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

  it("auto-wraps bare single-block payloads and normalizes left/right compare with badge and string items", () => {
    const json = JSON.stringify({
      type: "compare",
      title: "Why It’s Gated (Same Daily-Driver App)",
      left: {
        title: "Default Packaged App",
        badge: "Locked",
        items: [
          "Loads only signed app.asar",
          "Blocks external URLs & server scripts",
          "Safe for normal production installs",
          "Automatic fallback when watcher is off",
        ],
      },
      right: {
        title: "With Local Opt-In File",
        badge: "Live",
        items: [
          "Runs inside normal /Applications/Synara.app",
          "Keeps your Dock icon, TCC grants & userdata",
          "Owner-only file (0600) + localhost:5733 only",
          "Hot-reloads UI, prompts & server in place",
        ],
      },
    });
    const parsed = parseStreamingInlineVisual(json, false);
    expect(parsed).not.toBeNull();
    expect(parsed?.partial).toBe(false);
    expect(parsed?.title).toBe("Why It’s Gated (Same Daily-Driver App)");
    expect(parsed?.spec.blocks).toHaveLength(1);
    const compare = parsed?.spec.blocks[0];
    expect(compare?.type).toBe("compare");
    if (compare?.type === "compare") {
      expect(compare.options).toHaveLength(2);
      expect(compare.options[0]?.title).toBe("Default Packaged App");
      expect(compare.options[0]?.subtitle).toBe("Locked");
      expect(compare.options[0]?.points).toHaveLength(4);
      expect(compare.options[0]?.points[0]).toEqual({
        label: "#1",
        value: "Loads only signed app.asar",
      });
      expect(compare.options[1]?.title).toBe("With Local Opt-In File");
      expect(compare.options[1]?.subtitle).toBe("Live");
      expect(compare.options[1]?.points[2]).toEqual({
        label: "#3",
        value: "Owner-only file (0600) + localhost:5733 only",
      });
    }
  });

  it("normalizes compare options[].items, options[].badge, and Key: Value string items", () => {
    const json = JSON.stringify({
      title: "Storage options",
      blocks: [
        {
          type: "compare",
          options: [
            {
              title: "SQLite",
              badge: "Default",
              highlight: true,
              items: ["Latency: <1ms", "Setup: Zero config"],
            },
            {
              title: "Postgres",
              badge: "Scale",
              subtitle: "External DB",
              items: ["Latency: ~5ms", "Setup: Managed instance"],
            },
          ],
        },
      ],
    });
    const parsed = parseStreamingInlineVisual(json, false);
    expect(parsed).not.toBeNull();
    const compare = parsed?.spec.blocks[0];
    expect(compare?.type).toBe("compare");
    if (compare?.type === "compare") {
      expect(compare.options[0]?.subtitle).toBe("Default");
      expect(compare.options[0]?.highlight).toBe(true);
      expect(compare.options[0]?.points).toEqual([
        { label: "Latency", value: "<1ms" },
        { label: "Setup", value: "Zero config" },
      ]);
      expect(compare.options[1]?.subtitle).toBe("Scale · External DB");
    }
  });

  it("normalizes string-item lists and label/text/description/status aliases", () => {
    const bareList = JSON.stringify({
      type: "list",
      title: "Release Checklist",
      style: "checklist",
      items: [
        "Run typecheck",
        { label: "Run lint", description: "oxlint --type-aware", checked: true },
        { text: "Verify desktop build", status: "in_progress", extraIgnored: 123 },
      ],
    });
    const parsed = parseStreamingInlineVisual(bareList, false);
    expect(parsed).not.toBeNull();
    expect(parsed?.title).toBe("Release Checklist");
    const block = parsed?.spec.blocks[0];
    expect(block?.type).toBe("list");
    if (block?.type === "list") {
      expect(block.style).toBe("checklist");
      expect(block.items).toEqual([
        { title: "Run typecheck" },
        { title: "Run lint", detail: "oxlint --type-aware", status: "done" },
        { title: "Verify desktop build", status: "current" },
      ]);
    }
  });

  it("normalizes table headers alias and pads/clamps ragged rows safely", () => {
    const json = JSON.stringify({
      type: "table",
      title: "Checks",
      headers: ["Suite", "Status", "Duration"],
      rows: [
        ["web", "pass"],
        ["server", "pass", 120, "extra-cell-ignored"],
      ],
    });
    const parsed = parseStreamingInlineVisual(json, false);
    expect(parsed).not.toBeNull();
    const block = parsed?.spec.blocks[0];
    expect(block?.type).toBe("table");
    if (block?.type === "table") {
      expect(block.columns).toEqual([
        { label: "Suite" },
        { label: "Status" },
        { label: "Duration" },
      ]);
      expect(block.rows).toEqual([
        ["web", "pass", null],
        ["server", "pass", 120],
      ]);
    }
  });

  it("normalizes stats title/description/sublabel aliases and ignores harmless extra fields", () => {
    const json = JSON.stringify({
      type: "stats",
      extraOuterField: "ignored",
      items: [
        {
          title: "Pass rate",
          value: "99.4%",
          description: "+1.2% this week",
          tone: "info",
          icon: "check",
        },
        { label: "Latency", value: 42, sublabel: "p95 ms", trend: "down", detail: "" },
      ],
    });
    const parsed = parseStreamingInlineVisual(json, false);
    expect(parsed).not.toBeNull();
    const block = parsed?.spec.blocks[0];
    expect(block?.type).toBe("stats");
    if (block?.type === "stats") {
      expect(block.items).toEqual([
        { label: "Pass rate", value: "99.4%", detail: "+1.2% this week", tone: "accent" },
        { label: "Latency", value: "42", detail: "p95 ms", trend: "down" },
      ]);
    }
  });

  it("normalizes diagram source/target edges, title nodes, and missing edges", () => {
    const json = JSON.stringify({
      type: "diagram",
      title: "Request flow",
      direction: "TB",
      nodes: [
        { id: "a", title: "Client", description: "Web UI", shape: "rounded" },
        { id: "b", title: "Server", extra: true },
      ],
      edges: [{ source: "a", target: "b", label: "RPC", style: "dotted" }],
    });
    const parsed = parseStreamingInlineVisual(json, false);
    expect(parsed).not.toBeNull();
    const block = parsed?.spec.blocks[0];
    expect(block?.type).toBe("diagram");
    if (block?.type === "diagram") {
      expect(block.direction).toBe("TD");
      expect(block.nodes).toEqual([
        { id: "a", label: "Client", detail: "Web UI", shape: "pill" },
        { id: "b", label: "Server" },
      ]);
      expect(block.edges).toEqual([{ from: "a", to: "b", label: "RPC", style: "dashed" }]);
    }

    const noEdges = parseStreamingInlineVisual(
      JSON.stringify({ type: "diagram", nodes: [{ id: "only", title: "Solo" }] }),
      false,
    );
    expect(noEdges?.spec.blocks[0]).toEqual({
      type: "diagram",
      nodes: [{ id: "only", label: "Solo" }],
      edges: [],
    });
  });

  it("tolerates trailing commas and // line comments while preserving URLs inside strings", () => {
    const jsonWithQuirks = `{
      // Top-level summary visual
      "title": "Docs & Links",
      "blocks": [
        {
          "type": "list",
          "items": [
            { "title": "API docs", "detail": "https://example.com/docs", }, // trailing comma
          ],
        },
      ],
    }`;
    const parsed = parseStreamingInlineVisual(jsonWithQuirks, false);
    expect(parsed).not.toBeNull();
    expect(parsed?.title).toBe("Docs & Links");
    const block = parsed?.spec.blocks[0];
    expect(block?.type).toBe("list");
    if (block?.type === "list") {
      expect(block.items[0]).toEqual({
        title: "API docs",
        detail: "https://example.com/docs",
      });
    }
  });

  it("extracts completed blocks progressively while streaming incomplete JSON", () => {
    const partial = `{
      "title": "Build Timings",
      "blocks": [
        { "type": "stats", "items": [{ "title": "Total", "value": "109s", "tone": "success" }] },
        { "type": "callout", "tone": "info", "text": "Still strea`;
    const parsed = parseStreamingInlineVisual(partial, true);
    expect(parsed).not.toBeNull();
    expect(parsed?.partial).toBe(true);
    expect(parsed?.title).toBe("Build Timings");
    expect(parsed?.spec.blocks).toHaveLength(1);
    expect(parsed?.spec.blocks[0]?.type).toBe("stats");
  });

  it("returns null while an incomplete bare single-block payload is still streaming", () => {
    const partialBare = `{
      "type": "compare",
      "title": "Partial Compare",
      "left": { "title": "A", "items": ["One`;
    expect(parseStreamingInlineVisual(partialBare, true)).toBeNull();
  });

  it("returns null for invalid JSON once streaming has finished", () => {
    expect(parseStreamingInlineVisual('{ "title": "Broken", "blocks": [', false)).toBeNull();
    expect(parseStreamingInlineVisual("not json at all", false)).toBeNull();
    expect(parseStreamingInlineVisual('{ "foo": "bar" }', false)).toBeNull();
  });

  it("salvages valid blocks when a multi-block payload contains an unknown block type", () => {
    const json = JSON.stringify({
      title: "Mixed",
      blocks: [
        { type: "unknown-widget", foo: "bar" },
        { type: "callout", tone: "info", text: "Kept" },
      ],
    });
    const parsed = parseStreamingInlineVisual(json, false);
    expect(parsed).not.toBeNull();
    expect(parsed?.spec.blocks).toEqual([{ type: "callout", tone: "info", text: "Kept" }]);
  });
});
