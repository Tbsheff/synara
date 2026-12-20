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

  it("emits self-loop edges inside the diagram bounds for both LR and TD directions", () => {
    for (const direction of ["LR", "TD"] as const) {
      const layout = layoutInlineVisualDiagram({
        type: "diagram",
        direction,
        nodes: [{ id: "n0", label: "State 0" }],
        edges: [{ from: "n0", to: "n0", label: "Retry" }],
      });
      expect(layout.edges).toHaveLength(1);
      const [edge] = layout.edges;
      expect(edge!.from).toBe("n0");
      expect(edge!.to).toBe("n0");
      expect(edge!.label).toBe("Retry");
      expect(edge!.labelX - edge!.labelWidth / 2).toBeGreaterThanOrEqual(0);
      expect(edge!.labelX + edge!.labelWidth / 2).toBeLessThanOrEqual(layout.width);
      expect(edge!.labelY - 10).toBeGreaterThanOrEqual(0);
      expect(edge!.labelY + 10).toBeLessThanOrEqual(layout.height);
      expect(layout.connectedEdgeKeysByNode.get("n0")?.has(edge!.key)).toBe(true);
    }
  });

  it("routes parallel edges between the same two nodes on distinct paths and labels", () => {
    for (const direction of ["LR", "TD"] as const) {
      const layout = layoutInlineVisualDiagram({
        type: "diagram",
        direction,
        nodes: [
          { id: "n0", label: "State 0" },
          { id: "n1", label: "State 1" },
        ],
        edges: [
          { from: "n0", to: "n1", label: "Accept" },
          { from: "n0", to: "n1", label: "Reject" },
        ],
      });
      expect(layout.edges).toHaveLength(2);
      const uniqueGeometries = new Set(
        layout.edges.map((edge) => `${edge.path}|${edge.labelX}|${edge.labelY}`),
      );
      expect(uniqueGeometries.size).toBe(2);
      const [first, second] = layout.edges;
      if (direction === "LR") {
        expect(Math.abs(first!.labelY - second!.labelY)).toBeGreaterThanOrEqual(24);
      } else {
        expect(Math.abs(first!.labelX - second!.labelX)).toBeGreaterThanOrEqual(
          (first!.labelWidth + second!.labelWidth) / 2,
        );
      }
    }
  });

  it("grows the diagram bounds for more than four skip-edge lanes without clipping labels", () => {
    for (const direction of ["LR", "TD"] as const) {
      const count = 7;
      const layout = layoutInlineVisualDiagram({
        type: "diagram",
        direction,
        nodes: Array.from({ length: count + 2 }, (_, index) => ({
          id: `n${index}`,
          label: `State ${index}`,
        })),
        edges: [
          ...Array.from({ length: count + 1 }, (_, index) => ({
            from: `n${index}`,
            to: `n${index + 1}`,
          })),
          ...Array.from({ length: count }, (_, index) => ({
            from: "n0",
            to: `n${index + 2}`,
            label: "skip",
          })),
        ],
      });
      expect(layout.edges).toHaveLength(count * 2 + 1);
      for (const edge of layout.edges) {
        expect(edge.labelX + edge.labelWidth / 2).toBeLessThanOrEqual(layout.width);
        expect(edge.labelY + 10).toBeLessThanOrEqual(layout.height);
      }
    }
  });
});
