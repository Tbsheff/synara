import { describe, expect, it } from "vitest";
import {
  autoClosePartialJson,
  buildStreamingInlineVisualKey,
  parseStreamingInlineVisual,
} from "./streamingInlineVisual.logic";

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

  it("extracts completed blocks and streams the incomplete tail block progressively", () => {
    const partial = `{
      "title": "Build Timings",
      "blocks": [
        { "type": "stats", "items": [{ "title": "Total", "value": "109s", "tone": "success" }] },
        { "type": "callout", "tone": "info", "text": "Still strea`;
    const parsed = parseStreamingInlineVisual(partial, true);
    expect(parsed).not.toBeNull();
    expect(parsed?.partial).toBe(true);
    expect(parsed?.title).toBe("Build Timings");
    expect(parsed?.spec.blocks).toHaveLength(2);
    expect(parsed?.spec.blocks[0]?.type).toBe("stats");
    expect(parsed?.spec.blocks[1]).toEqual({
      type: "callout",
      tone: "info",
      text: "Still strea",
    });

    const nextChunk = `${partial}ming more tokens inside block two`;
    const parsedNext = parseStreamingInlineVisual(nextChunk, true);
    expect(parsedNext?.spec.blocks[1]).toEqual({
      type: "callout",
      tone: "info",
      text: "Still streaming more tokens inside block two",
    });

    const partialKeyA = `{
      "title": "Build Timings",
      "blocks": [
        { "type": "stats", "items": [{ "title": "Total", "value": "109s", "tone": "success" }] },
        { "type": "callout", "to`;
    const partialKeyB = `${partialKeyA}ne`;
    const cachedA = parseStreamingInlineVisual(partialKeyA, true);
    const cachedB = parseStreamingInlineVisual(partialKeyB, true);
    expect(cachedA?.spec.blocks).toHaveLength(1);
    expect(cachedB).toBe(cachedA);
  });

  it("renders partial table rows, diagram nodes, list items, bar-chart items, and calculator inputs before closing", () => {
    const partialTable = `{"title":"Checks","blocks":[{"type":"table","columns":["Suite","Status"],"rows":[["web","Passed"],["server","Runn`;
    const tableParsed = parseStreamingInlineVisual(partialTable, true);
    expect(tableParsed?.partial).toBe(true);
    expect(tableParsed?.spec.blocks[0]).toEqual({
      type: "table",
      columns: [{ label: "Suite" }, { label: "Status" }],
      rows: [
        ["web", "Passed"],
        ["server", "Runn"],
      ],
    });

    const partialTableEmptyNextRow = `{"title":"Checks","blocks":[{"type":"table","columns":["Suite","Status"],"rows":[["web","Passed"],[`;
    const tableEmptyNextParsed = parseStreamingInlineVisual(partialTableEmptyNextRow, true);
    expect(tableEmptyNextParsed?.spec.blocks[0]).toEqual({
      type: "table",
      columns: [{ label: "Suite" }, { label: "Status" }],
      rows: [["web", "Passed"]],
    });

    const partialDiagram = `{"title":"Pipeline","blocks":[{"type":"diagram","direction":"LR","nodes":[{"id":"a","label":"Client"},{"id":"b","label":"API"`;
    const diagramParsed = parseStreamingInlineVisual(partialDiagram, true);
    expect(diagramParsed?.spec.blocks[0]).toEqual({
      type: "diagram",
      direction: "LR",
      nodes: [
        { id: "a", label: "Client" },
        { id: "b", label: "API" },
      ],
      edges: [],
    });

    const partialList = `{"title":"Checklist","blocks":[{"type":"list","style":"checklist","items":[{"title":"Typecheck","status":"done"},{"title":"Lint","detail":"oxlint`;
    const listParsed = parseStreamingInlineVisual(partialList, true);
    expect(listParsed?.spec.blocks[0]).toEqual({
      type: "list",
      title: undefined,
      style: "checklist",
      items: [
        { title: "Typecheck", status: "done" },
        { title: "Lint", detail: "oxlint" },
      ],
    });

    const partialBarChart = `{"title":"Latency","blocks":[{"type":"bar-chart","unit":"ms","items":[{"label":"Cold","value":120},{"label":"Warm","val`;
    const barParsed = parseStreamingInlineVisual(partialBarChart, true);
    expect(barParsed?.spec.blocks[0]).toEqual({
      type: "bar-chart",
      unit: "ms",
      items: [{ label: "Cold", value: 120 }],
    });

    const partialCalculator = `{"title":"Sizing","blocks":[{"type":"calculator","inputs":[{"id":"workers","label":"Workers","value":4},{"id":"rate","label":"Rate","value":12`;
    const calcParsed = parseStreamingInlineVisual(partialCalculator, true);
    expect(calcParsed?.partial).toBe(true);
    expect(calcParsed?.spec.blocks[0]).toEqual({
      type: "calculator",
      inputs: [
        { id: "workers", label: "Workers", value: 4 },
        { id: "rate", label: "Rate", value: 12 },
      ],
      outputs: [],
    });
    expect(
      parseStreamingInlineVisual(
        JSON.stringify({
          title: "Sizing",
          blocks: [
            { type: "calculator", inputs: [{ id: "w", label: "W", value: 1 }], outputs: [] },
          ],
        }),
        false,
      ),
    ).toBeNull();
  });

  it("auto-closes partial JSON fragments safely across escape sequences, partial literals, and trailing tokens", () => {
    expect(JSON.parse(autoClosePartialJson('{"type":"callout","text":"hello\\')!)).toEqual({
      type: "callout",
      text: "hello",
    });
    expect(JSON.parse(autoClosePartialJson('{"type":"callout","text":"hi\\u00')!)).toEqual({
      type: "callout",
      text: "hi",
    });
    expect(JSON.parse(autoClosePartialJson('{"type":"table","rows":[["a",tr')!)).toEqual({
      type: "table",
      rows: [["a"]],
    });
    expect(
      JSON.parse(autoClosePartialJson('{"type":"bar-chart","items":[{"label":"A","value":12.')!),
    ).toEqual({
      type: "bar-chart",
      items: [{ label: "A" }],
    });
    expect(JSON.parse(autoClosePartialJson('{"type":"list","items":[{"title":"A"},')!)).toEqual({
      type: "list",
      items: [{ title: "A" }],
    });
    expect(autoClosePartialJson("not-an-object")).toBeNull();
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

  it("normalizes keyed table columns and object rows from real LLM output", () => {
    const json = JSON.stringify({
      title: "QA Reviews Refactor Stack – Live Status",
      blocks: [
        {
          type: "table",
          columns: [
            { key: "pr", label: "Slice" },
            { key: "target", label: "GitHub / Local" },
            { key: "status", label: "Status" },
            { key: "notes", label: "Details" },
          ],
          rows: [
            {
              pr: "[1/10] Context moves & CI",
              target: "PR #19005",
              status: "Merged",
              notes: "Landed on main (f7760484b7...)",
            },
          ],
        },
      ],
    });
    const parsed = parseStreamingInlineVisual(json, false);
    expect(parsed).not.toBeNull();
    expect(parsed?.title).toBe("QA Reviews Refactor Stack – Live Status");
    const block = parsed?.spec.blocks[0];
    expect(block?.type).toBe("table");
    if (block?.type === "table") {
      expect(block.columns).toEqual([
        { label: "Slice" },
        { label: "GitHub / Local" },
        { label: "Status" },
        { label: "Details" },
      ]);
      expect(block.rows).toEqual([
        ["[1/10] Context moves & CI", "PR #19005", "Merged", "Landed on main (f7760484b7...)"],
      ]);
    }
  });

  it("supports field/accessor/name column keys, plain-string positional fallback, inferred columns, and non-primitive cells", () => {
    const aliasedKeys = parseStreamingInlineVisual(
      JSON.stringify({
        type: "table",
        columns: [
          { field: "slice", label: "Slice" },
          { accessor: "passed", label: "Passed" },
          { name: "tags", label: "Tags" },
          { id: "badge", label: "Badge" },
        ],
        rows: [
          {
            SLICE: { text: "Core" },
            passed: true,
            tags: ["web", "server"],
            badge: { label: "Ready" },
          },
          {
            slice: { value: 2 },
            passed: false,
            tags: [],
          },
        ],
      }),
      false,
    );
    expect(aliasedKeys?.spec.blocks[0]).toEqual({
      type: "table",
      columns: [{ label: "Slice" }, { label: "Passed" }, { label: "Tags" }, { label: "Badge" }],
      rows: [
        ["Core", "true", "web, server", "Ready"],
        [2, "false", null, null],
      ],
    });

    const plainStringCols = parseStreamingInlineVisual(
      JSON.stringify({
        type: "table",
        columns: ["Slice", "GitHub / Local", "Details"],
        rows: [{ pr: "#1", target: "PR #19005", notes: "Merged" }],
      }),
      false,
    );
    expect(plainStringCols?.spec.blocks[0]).toEqual({
      type: "table",
      columns: [{ label: "Slice" }, { label: "GitHub / Local" }, { label: "Details" }],
      rows: [["#1", "PR #19005", "Merged"]],
    });

    const inferredUnionCols = parseStreamingInlineVisual(
      JSON.stringify({
        type: "table",
        columns: [],
        rows: [
          { pr: "#1", status: "Merged" },
          { pr: "#2", status: "Open", owner: "Tyler" },
        ],
      }),
      false,
    );
    expect(inferredUnionCols?.spec.blocks[0]).toEqual({
      type: "table",
      columns: [{ label: "pr" }, { label: "status" }, { label: "owner" }],
      rows: [
        ["#1", "Merged", null],
        ["#2", "Open", "Tyler"],
      ],
    });
  });

  it("normalizes bar-chart, line-chart, choices, callout, and markdown aliases", () => {
    const json = JSON.stringify({
      title: "Alias Sweep",
      blocks: [
        {
          type: "bar-chart",
          title: "Builds",
          data: [
            { name: "Web", value: 12 },
            { title: "Server", value: 18 },
          ],
        },
        {
          type: "line-chart",
          title: "Trend",
          labels: ["Mon", "Tue"],
          data: [{ title: "Errors", data: [5, 2] }],
        },
        {
          type: "line-chart",
          title: "Points",
          data: [
            { name: "v1", value: 10 },
            { title: "v2", value: 20 },
          ],
        },
        {
          type: "choices",
          title: "Next step?",
          options: [{ title: "Merge PR" }, { text: "Re-run CI", detail: "Checks only" }],
        },
        {
          type: "callout",
          tone: "warning",
          body: "Watch rate limits",
        },
        {
          type: "callout",
          message: "All green",
        },
        {
          type: "markdown",
          content: "Summary **done**",
        },
        {
          type: "markdown",
          body: "Follow-up notes",
        },
      ],
    });
    const parsed = parseStreamingInlineVisual(json, false);
    expect(parsed).not.toBeNull();
    expect(parsed?.spec.blocks).toEqual([
      {
        type: "bar-chart",
        title: "Builds",
        items: [
          { label: "Web", value: 12 },
          { label: "Server", value: 18 },
        ],
      },
      {
        type: "line-chart",
        title: "Trend",
        labels: ["Mon", "Tue"],
        series: [{ name: "Errors", values: [5, 2] }],
      },
      {
        type: "line-chart",
        title: "Points",
        labels: ["v1", "v2"],
        series: [{ name: "Points", values: [10, 20] }],
      },
      {
        type: "choices",
        prompt: "Next step?",
        options: [{ label: "Merge PR" }, { label: "Re-run CI", description: "Checks only" }],
      },
      {
        type: "callout",
        tone: "warning",
        text: "Watch rate limits",
      },
      {
        type: "callout",
        text: "All green",
      },
      {
        type: "markdown",
        text: "Summary **done**",
      },
      {
        type: "markdown",
        text: "Follow-up notes",
      },
    ]);
  });

  it("normalizes reactive state, controls, grid, when, and expression bindings during streaming and settle", () => {
    const payload = {
      title: "Rollout Explorer",
      state: { workers: 4, tier: "all", verbose: true },
      blocks: [
        {
          type: "controls",
          items: [
            { kind: "slider", bind: "workers", label: "Workers", min: 1, max: 16, step: 1 },
            {
              kind: "segmented",
              bind: "tier",
              label: "Tier",
              options: ["all", { label: "Core", value: "core" }],
            },
            { kind: "toggle", bind: "verbose", label: "Verbose" },
          ],
        },
        {
          type: "grid",
          columns: 2,
          blocks: [
            {
              type: "stats",
              items: [{ label: "Capacity", valueExpr: "workers * 25", unit: "req/s" }],
            },
            {
              type: "diagram",
              nodes: [
                { id: "ingress", label: "Ingress" },
                { id: "core", label: "Core" },
              ],
              edges: [{ from: "ingress", to: "core" }],
              activeNodeExpr: "tier == 'core' ? 'core' : 'ingress'",
            },
          ],
        },
        {
          type: "table",
          columns: ["Service", "Tier"],
          rows: [
            ["gateway", "edge"],
            ["engine", "core"],
          ],
          filterExpr: "tier == 'all' || c1 == tier",
          when: "verbose",
        },
      ],
    };

    const settled = parseStreamingInlineVisual(JSON.stringify(payload), false);
    expect(settled?.spec.state).toEqual({ workers: 4, tier: "all", verbose: true });
    expect(settled?.spec.blocks).toHaveLength(3);
    expect(settled?.spec.blocks[0]?.type).toBe("controls");
    expect(settled?.spec.blocks[1]?.type).toBe("grid");
    expect(settled?.spec.blocks[2]).toMatchObject({
      type: "table",
      filterExpr: "tier == 'all' || c1 == tier",
      when: "verbose",
    });

    const partial = JSON.stringify(payload).slice(0, 260);
    const partialParsed = parseStreamingInlineVisual(partial, true);
    expect(partialParsed?.partial).toBe(true);
    expect(partialParsed?.spec.state).toEqual({ workers: 4, tier: "all", verbose: true });
    expect(partialParsed?.spec.blocks[0]?.type).toBe("controls");
  });

  it("normalizes diff blocks and synchronized stepBind/nodeId fields", () => {
    const parsed = parseStreamingInlineVisual(
      JSON.stringify({
        title: "Refactor walkthrough",
        state: { step: 0 },
        blocks: [
          {
            type: "diff",
            title: "Cache key",
            file: "cache.ts",
            before: "const key = id;",
            after: "const key = `${ns}:${id}`;",
          },
          {
            type: "list",
            style: "steps",
            stepBind: "step",
            items: [
              { title: "Read", nodeId: "read" },
              { title: "Write", nodeId: "write" },
            ],
          },
          {
            type: "diagram",
            stepBind: "step",
            nodes: [
              { id: "read", label: "Read" },
              { id: "write", label: "Write" },
            ],
            edges: [{ from: "read", to: "write" }],
          },
        ],
      }),
      false,
    );
    expect(parsed?.spec.blocks[0]).toEqual({
      type: "diff",
      title: "Cache key",
      filename: "cache.ts",
      original: "const key = id;",
      revised: "const key = `${ns}:${id}`;",
    });
    expect(parsed?.spec.blocks[1]).toMatchObject({
      type: "list",
      style: "steps",
      stepBind: "step",
      items: [
        { title: "Read", nodeId: "read" },
        { title: "Write", nodeId: "write" },
      ],
    });
    expect(parsed?.spec.blocks[2]).toMatchObject({
      type: "diagram",
      stepBind: "step",
    });
  });
});

describe("buildStreamingInlineVisualKey", () => {
  it("builds a deterministic key from threadId, messageId, and fence offset (including 0)", () => {
    expect(
      buildStreamingInlineVisualKey({
        threadId: "thread-1",
        messageId: "msg-1",
        fenceOffset: 0,
      }),
    ).toBe("thread-1:msg-1:0");
    expect(
      buildStreamingInlineVisualKey({
        threadId: "thread-1",
        messageId: "msg-1",
        fenceOffset: 128,
      }),
    ).toBe("thread-1:msg-1:128");
  });

  it("omits threadId cleanly when absent and returns undefined without messageId or fenceOffset", () => {
    expect(buildStreamingInlineVisualKey({ messageId: "msg-2", fenceOffset: 42 })).toBe("msg-2:42");
    expect(
      buildStreamingInlineVisualKey({ threadId: "thread-1", fenceOffset: 10 }),
    ).toBeUndefined();
    expect(
      buildStreamingInlineVisualKey({ threadId: "thread-1", messageId: "msg-1" }),
    ).toBeUndefined();
  });
});

describe("inline answer markup", () => {
  const input = '<Number bind="n" label="Workers" value={4} min={1} />';
  it("compiles complete controls before a row finishes", () => {
    const prefix = input + '\n<Row label="Slots">';
    const partial = parseStreamingInlineVisual(prefix, true);
    expect(partial?.spec.state).toEqual({ n: 4 });
    expect(partial?.spec.blocks).toHaveLength(1);
    expect(parseStreamingInlineVisual(prefix, false)).toBeNull();
    const full = parseStreamingInlineVisual(prefix + "{n*2}</Row>\n**Free** {n*2-1}", false);
    expect(full?.spec.blocks.slice(1)).toEqual([
      { type: "markdown", rowLabel: "Slots", text: "{{n*2}}" },
      { type: "markdown", text: "**Free** {{n*2-1}}" },
    ]);
  });
  it.each([
    input,
    '<Toggle bind="constructor" label="Bad" value={false} />',
    '<Number bind="x" label="X" value={2} onClick="run" />',
    "<script>alert(1)</script>",
    "{fetch(n)}",
    "{unknown+1}",
    "{n.constructor}",
    "![x](https://example.org)",
    "{" + "-".repeat(400) + "n}",
  ])("rejects unsupported input %s", (line) => {
    expect(parseStreamingInlineVisual(input + "\n" + line, false)).toBeNull();
  });
});
