import { describe, expect, it } from "vitest";
import {
  layoutInlineVisualDiagram,
  shouldStackDiagramVertically,
} from "./inlineVisualDiagram.logic";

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
    const byId = new Map(layout.nodes.map((n) => [n.id, n]));
    expect(byId.get("draft")!.layer).toBe(0);
    expect(byId.get("review")!.layer).toBe(1);
    expect(byId.get("merge")!.layer).toBe(2);
    expect(layout.width).toBeGreaterThan(0);
    expect(layout.height).toBeGreaterThan(0);
  });

  it("reuses the cached layout for identical diagram block objects and cloned remounts", () => {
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
    const cloned = layoutInlineVisualDiagram({
      ...block,
      nodes: block.nodes.map((node) => ({ ...node })),
      edges: block.edges.map((edge) => ({ ...edge })),
    });
    expect(second).toBe(first);
    expect(cloned).toBe(first);
  });

  it("precomputes neighbor and connected-edge adjacency sets for O(1) hover lookup", () => {
    const layout = layoutInlineVisualDiagram({
      type: "diagram",
      direction: "LR",
      nodes: [
        { id: "a", label: "Input" },
        { id: "b", label: "Router", shape: "diamond" },
        { id: "c", label: "Worker" },
      ],
      edges: [
        { from: "a", to: "b", label: "req" },
        { from: "b", to: "c", label: "ok" },
      ],
    });
    expect([...(layout.neighborIdsByNode.get("b") ?? [])]).toEqual(["a", "c"]);
    expect([...(layout.neighborIdsByNode.get("a") ?? [])]).toEqual(["b"]);
    expect(layout.connectedEdgeKeysByNode.get("b")?.size).toBe(2);
    expect(layout.connectedEdgeKeysByNode.get("c")?.size).toBe(1);
  });

  it("stacks short LR diagrams vertically when a narrow container would clip them", () => {
    const shortLr = {
      type: "diagram" as const,
      direction: "LR" as const,
      nodes: [
        { id: "a", label: "Parse Stream" },
        { id: "b", label: "Normalize Spec" },
        { id: "c", label: "Render Surface" },
      ],
      edges: [
        { from: "a", to: "b" },
        { from: "b", to: "c" },
      ],
    };
    const layout = layoutInlineVisualDiagram(shortLr);
    expect(shouldStackDiagramVertically(shortLr, layout.width, 380)).toBe(true);
    expect(shouldStackDiagramVertically(shortLr, layout.width, 320)).toBe(true);
    expect(shouldStackDiagramVertically(shortLr, layout.width, 720)).toBe(false);
    expect(shouldStackDiagramVertically({ ...shortLr, direction: "TD" }, layout.width, 320)).toBe(
      false,
    );
  });
});
