import { describe, expect, it } from "vitest";
import { layoutInlineVisualDiagram } from "./inlineVisualDiagram.logic";

describe("layoutInlineVisualDiagram", () => {
  it("lays out a left-to-right DAG in topological layers", () => {
    const layout = layoutInlineVisualDiagram({
      type: "diagram",
      direction: "LR",
      nodes: [
        { id: "ui", label: "Electron UI", tone: "accent" },
        { id: "ipc", label: "IPC" },
        { id: "db", label: "SQLite", tone: "success" },
      ],
      edges: [
        { from: "ui", to: "ipc", label: "RPC" },
        { from: "ipc", to: "db" },
      ],
    });
    expect(layout.nodes).toHaveLength(3);
    expect(layout.edges).toHaveLength(2);
    const byId = new Map(layout.nodes.map((n) => [n.id, n]));
    expect(byId.get("ui")!.x).toBeLessThan(byId.get("ipc")!.x);
    expect(byId.get("ipc")!.x).toBeLessThan(byId.get("db")!.x);
  });

  it("handles cycles safely without hanging in top-down flowcharts", () => {
    const layout = layoutInlineVisualDiagram({
      type: "diagram",
      direction: "TD",
      nodes: [
        { id: "draft", label: "Draft", shape: "pill" },
        { id: "review", label: "Pass CI?", shape: "diamond" },
        { id: "merge", label: "Merged", tone: "success" },
      ],
      edges: [
        { from: "draft", to: "review" },
        { from: "review", to: "merge", label: "Yes" },
        { from: "review", to: "draft", label: "Retry", style: "dashed" },
      ],
    });
    expect(layout.nodes).toHaveLength(3);
    expect(layout.edges).toHaveLength(3);
    expect(layout.width).toBeGreaterThan(0);
    expect(layout.height).toBeGreaterThan(0);
  });

  it("reuses the cached layout for identical diagram block objects across remounts", () => {
    const block = {
      type: "diagram" as const,
      direction: "LR" as const,
      nodes: [
        { id: "a", label: "Start" },
        { id: "b", label: "End" },
      ],
      edges: [{ from: "a", to: "b" }],
    };
    const first = layoutInlineVisualDiagram(block);
    const second = layoutInlineVisualDiagram(block);
    expect(second).toBe(first);
  });
});
