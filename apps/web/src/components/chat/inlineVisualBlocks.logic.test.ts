import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmTableFromMarkdown } from "mdast-util-gfm-table";
import { gfmTable } from "micromark-extension-gfm-table";
import { describe, expect, it } from "vitest";

import {
  axisLabelIndexes,
  barDomains,
  decodeInlineVisualSpec,
  formatVisualNumber,
  inlineVisualToMarkdown,
  niceAxisTicks,
  sortTableRows,
} from "./inlineVisualBlocks.logic";
import {
  collectStepNodeIdsByBind,
  evaluateActiveDiagramNode,
  evaluateInlineVisualWhen,
  interpolateReactiveText,
  mergeInlineVisualReactiveState,
  resolveDiagramActiveNodeId,
  resolveReactiveDiagramBlock,
  resolveReactiveStatItems,
  resolveReactiveTableRows,
  resolveSynchronizedStepIndex,
  resolveSynchronizedStepStatus,
} from "./inlineVisualReactive.logic";

describe("decodeInlineVisualSpec", () => {
  it("reads a stored spec, caches identical payloads, and rejects one this client cannot draw", () => {
    const raw = JSON.stringify({ blocks: [{ type: "markdown", text: "Hi" }] });
    const first = decodeInlineVisualSpec(raw);
    expect(first).toEqual({ blocks: [{ type: "markdown", text: "Hi" }] });
    expect(decodeInlineVisualSpec(raw)).toBe(first);
    expect(decodeInlineVisualSpec(JSON.stringify({ blocks: [{ type: "map" }] }))).toBeNull();
    expect(decodeInlineVisualSpec("<html>")).toBeNull();
  });
});

describe("formatVisualNumber", () => {
  it("preserves custom prefixes and units and accepts an explicit locale", () => {
    const amount = new Intl.NumberFormat("en", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(12345.67);
    expect(formatVisualNumber(-12345.67, { prefix: "$", decimals: 2, unit: "KB" })).toBe(
      `-$${amount} KB`,
    );
    expect(formatVisualNumber(1234567, {}, "en-IN")).toBe("12,34,567");
  });

  it("groups digits, keeps whole numbers whole, and places units", () => {
    expect(formatVisualNumber(1840, { unit: "KB" })).toBe("1,840 KB");
    expect(formatVisualNumber(14.567, { unit: "%" })).toBe("14.57%");
    expect(formatVisualNumber(-3.5, { prefix: "$", decimals: 2 })).toBe("-$3.50");
    expect(formatVisualNumber(0.01234)).toBe("0.0123");
    expect(formatVisualNumber(Number.NaN)).toBe("—");
  });
});

describe("niceAxisTicks", () => {
  it("covers the range with round steps", () => {
    expect(niceAxisTicks(1.4, 4.8)).toEqual([1, 2, 3, 4, 5]);
    expect(niceAxisTicks(0, 1840)).toEqual([0, 500, 1000, 1500, 2000]);
    expect(niceAxisTicks(5, 5)).toEqual([4.5, 4.75, 5, 5.25, 5.5]);
  });

  it("preserves small spans on large epoch-scale values", () => {
    const ticks = niceAxisTicks(1700000000000, 1700000000001);
    expect(ticks[0]).toBeLessThanOrEqual(1700000000000);
    expect(ticks.at(-1)).toBeGreaterThanOrEqual(1700000000001);
    expect(ticks.at(-1)!).toBeGreaterThan(ticks[0]!);
    for (let index = 1; index < ticks.length; index += 1) {
      expect(ticks[index]!).toBeGreaterThan(ticks[index - 1]!);
    }
  });
});

describe("barDomains", () => {
  it("shares one scale unless before/after rows differ by an order of magnitude", () => {
    const shared = barDomains([
      { value: 279, baseline: 329 },
      { value: 674, baseline: 459 },
    ]);
    expect(shared[0]).toEqual({ min: 0, max: 674 });
    expect(shared[1]).toEqual({ min: 0, max: 674 });

    const perRow = barDomains([
      { value: 0.04, baseline: 21.68 },
      { value: 0, baseline: 270 },
    ]);
    expect(perRow).toEqual([
      { min: 0, max: 21.68 },
      { min: 0, max: 270 },
    ]);

    const plain = barDomains([{ value: 1 }, { value: 1000 }]);
    expect(plain[0]).toEqual({ min: 0, max: 1000 });
  });
});

describe("inlineVisualToMarkdown", () => {
  it("includes the unit in the series header when a line chart has no title", () => {
    const markdown = inlineVisualToMarkdown(
      {
        blocks: [
          {
            type: "line-chart",
            unit: "ms",
            labels: ["Before", "After"],
            series: [{ name: "Latency", values: [120, 80] }],
          },
        ],
      },
      "Latency comparison",
      { before: "Before", after: "After", value: "Value", change: "Change" },
    );
    expect(markdown).toContain("|  | Latency (ms) |");
    expect(markdown).toContain("| Before | 120 |");
  });

  it("exports the visual's data as Markdown tables and lists, without follow-up choices", () => {
    const labels = { before: "Before", after: "After", value: "Value", change: "Change" };
    const markdown = inlineVisualToMarkdown(
      {
        subtitle: "main vs this branch",
        footnote: "M4 Max, median of 5 runs",
        blocks: [
          {
            type: "stats",
            items: [{ label: "Cold start", value: "-63%", detail: "1.2 s → 0.4 s" }],
          },
          {
            type: "bar-chart",
            unit: "ms",
            items: [{ label: "Open", value: 279, baseline: 329 }],
          },
          {
            type: "table",
            columns: [{ label: "PR" }, { label: "Share", format: "percent" }],
            rows: [["a | b", 12]],
          },
          { type: "choices", options: [{ label: "Ship it" }] },
        ],
      },
      "Startup",
      labels,
    );
    expect(markdown).toBe(
      [
        "### Startup",
        "main vs this branch",
        "- **Cold start:** -63% (1.2 s → 0.4 s)",
        "|  | Before (ms) | After (ms) | Change |\n| --- | ---: | ---: | ---: |\n| Open | 329 | 279 | -15.2% |",
        "| PR | Share |\n| --- | ---: |\n| a \\| b | 12% |",
        "_M4 Max, median of 5 runs_",
      ].join("\n\n"),
    );
  });

  it("formats percent columns in tree-table markdown exports", () => {
    const labels = { before: "Before", after: "After", value: "Value", change: "Change" };
    const markdown = inlineVisualToMarkdown(
      {
        blocks: [
          {
            type: "tree-table",
            columns: [{ label: "Name" }, { label: "Rate", format: "percent" }],
            rows: [
              {
                id: "parent",
                cells: ["root", 15],
                children: [{ id: "child", cells: ["leaf", 25] }],
              },
            ],
          },
        ],
      },
      "Data",
      labels,
    );
    expect(markdown).toContain("| root | 15% |");
    expect(markdown).toContain("|   ↳ leaf | 25% |");
  });

  it("escapes backslashes preceding pipes so GFM preserves table cells", () => {
    const labels = { before: "Before", after: "After", value: "Value", change: "Change" };
    const markdown = inlineVisualToMarkdown(
      {
        blocks: [
          {
            type: "table",
            columns: [{ label: "Name" }, { label: "Rate", format: "percent" }],
            rows: [["a\\|b", 15]],
          },
        ],
      },
      "Data",
      labels,
    );
    expect(markdown).toContain("| a\\\\\\|b | 15% |");
    const parsed = fromMarkdown(markdown, {
      extensions: [gfmTable()],
      mdastExtensions: [gfmTableFromMarkdown()],
    });
    const table = parsed.children.at(-1);
    expect(table?.type).toBe("table");
    if (table?.type === "table") {
      const dataRow = table.children[1];
      const cellValues = dataRow?.children.map((cell) =>
        cell.children.map((child) => ("value" in child ? child.value : "")).join(""),
      );
      expect(cellValues).toEqual(["a\\|b", "15%"]);
    }
  });
});

describe("axisLabelIndexes", () => {
  it("keeps the first and last labels and never places two closer than the gap", () => {
    for (const [count, width, gap] of [
      [10, 600, 80],
      [200, 320, 60],
      [7, 900, 40],
      [3, 100, 90],
    ] as const) {
      const indexes = [...axisLabelIndexes(count, width, gap)];
      expect(indexes[0]).toBe(0);
      expect(indexes.at(-1)).toBe(count - 1);
      const perIndex = width / (count - 1);
      for (let at = 1; at < indexes.length; at += 1) {
        expect((indexes[at]! - indexes[at - 1]!) * perIndex).toBeGreaterThanOrEqual(gap);
      }
    }
  });
});

describe("sortTableRows", () => {
  const rows = [
    ["b", 2],
    ["a", null],
    ["c", 10],
  ] as const;

  it("sorts numbers numerically and keeps empty cells last in both directions", () => {
    const order = (column: number, direction: "asc" | "desc") =>
      sortTableRows(rows, { column, direction }).map((row) => row.index);
    expect(order(1, "asc")).toEqual([0, 2, 1]);
    expect(order(1, "desc")).toEqual([2, 0, 1]);
    expect(order(0, "desc")).toEqual([2, 0, 1]);
    expect(sortTableRows(rows, null).map((row) => row.index)).toEqual([0, 1, 2]);
  });

  it("uses a transitive total order for mixed numeric and string cells", () => {
    const mixed: ReadonlyArray<ReadonlyArray<string | number | null>> = [[-10], [-2], ["-3"]];
    const asc = (input: ReadonlyArray<ReadonlyArray<string | number | null>>) =>
      sortTableRows(input, { column: 0, direction: "asc" }, "en-US").map((row) => row.cells[0]);
    const desc = (input: ReadonlyArray<ReadonlyArray<string | number | null>>) =>
      sortTableRows(input, { column: 0, direction: "desc" }, "en-US").map((row) => row.cells[0]);

    const expectedAsc = asc(mixed);
    const expectedDesc = desc(mixed);
    expect(expectedAsc).toEqual([-10, -2, "-3"]);
    expect(expectedDesc).toEqual(["-3", -2, -10]);
    expect(asc([mixed[1]!, mixed[2]!, mixed[0]!])).toEqual(expectedAsc);
    expect(asc([mixed[2]!, mixed[0]!, mixed[1]!])).toEqual(expectedAsc);
    expect(desc([mixed[1]!, mixed[2]!, mixed[0]!])).toEqual(expectedDesc);
    expect(desc([mixed[2]!, mixed[0]!, mixed[1]!])).toEqual(expectedDesc);
  });
});

describe("inlineVisualReactive.logic", () => {
  it("merges defaults with overrides, evaluates when, stats valueExpr, activeNodeExpr, table filter/highlight, and interpolation", () => {
    const state = mergeInlineVisualReactiveState(
      { workers: 2, env: "staging", showAlert: false },
      { workers: 5, showAlert: true },
    );
    expect(state).toEqual({ workers: 5, env: "staging", showAlert: true });
    expect(evaluateInlineVisualWhen("workers >= 4 && showAlert", state)).toBe(true);
    expect(evaluateInlineVisualWhen("env == 'prod'", state)).toBe(false);

    const stats = resolveReactiveStatItems(
      [
        {
          label: "Throughput ({{env}})",
          valueExpr: "workers * 20",
          unit: "req/s",
          detail: "{{workers}} active",
        },
      ],
      state,
      "en-US",
    );
    expect(stats[0]).toMatchObject({
      label: "Throughput (staging)",
      value: "100 req/s",
      detail: "5 active",
    });

    expect(evaluateActiveDiagramNode("env == 'staging' ? 'stage' : 'prod'", state)).toBe("stage");
    expect(interpolateReactiveText("Using **{{workers}}** workers", state, "en-US")).toBe(
      "Using **5** workers",
    );

    const filtered = resolveReactiveTableRows(
      {
        type: "table",
        columns: [{ label: "Service" }, { label: "Env" }, { label: "RPS", format: "number" }],
        rows: [
          ["api", "staging", 120],
          ["web", "prod", 240],
          ["worker", "staging", 40],
        ],
        filterExpr: "env == c1",
        highlightRowExpr: "rps >= 100",
      },
      state,
    );
    expect(filtered.rows.map((entry) => entry.index)).toEqual([0, 2]);
    expect([...filtered.highlightedIndexes]).toEqual([0]);
  });

  it("synchronizes stepBind across steps/timeline and diagram nodes and exports diff blocks to markdown", () => {
    const blocks = [
      {
        type: "list" as const,
        style: "steps" as const,
        stepBind: "phase",
        items: [
          { title: "Ingest", nodeId: "n-in" },
          { title: "Transform", nodeId: "n-tx" },
          { title: "Emit", nodeId: "n-out" },
        ],
      },
      {
        type: "diagram" as const,
        stepBind: "phase",
        nodes: [
          { id: "n-in", label: "Ingest" },
          { id: "n-tx", label: "Transform" },
          { id: "n-out", label: "Emit" },
        ],
        edges: [
          { from: "n-in", to: "n-tx" },
          { from: "n-tx", to: "n-out" },
        ],
      },
    ];
    const diagramBlock = blocks[1];
    expect(diagramBlock?.type).toBe("diagram");
    const stepMap = collectStepNodeIdsByBind(blocks);
    expect(resolveSynchronizedStepIndex("phase", 3, { phase: 1 })).toBe(1);
    expect(resolveSynchronizedStepIndex("phase", 3, { phase: 99 })).toBe(2);
    expect(resolveSynchronizedStepStatus(0, 1, undefined)).toBe("done");
    expect(resolveSynchronizedStepStatus(1, 1, undefined)).toBe("current");
    expect(resolveSynchronizedStepStatus(2, 1, undefined)).toBe("pending");
    if (diagramBlock?.type === "diagram") {
      expect(resolveDiagramActiveNodeId(diagramBlock, { phase: 1 }, stepMap)).toBe("n-tx");
      const interpolated = resolveReactiveDiagramBlock(
        {
          ...diagramBlock,
          nodes: [{ id: "n-in", label: "Ingest", detail: "{{rps}} req/s" }],
        },
        { rps: 150 },
      );
      expect(interpolated.nodes[0]?.detail).toBe("150 req/s");
    }

    const md = inlineVisualToMarkdown(
      {
        blocks: [
          {
            type: "diff",
            title: "Retry guard",
            language: "ts",
            original: "return fetch(url);",
            revised: "return fetchWithRetry(url, 3);",
          },
        ],
      },
      "Patch",
      { before: "Before", after: "After", value: "Value", change: "Change" },
    );
    expect(md).toContain("**Retry guard**");
    expect(md).toContain("```ts\nreturn fetchWithRetry(url, 3);\n```");
  });
});
