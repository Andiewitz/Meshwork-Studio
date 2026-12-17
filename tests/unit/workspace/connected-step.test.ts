import { describe, expect, it } from "vitest";
import type { Node, Edge } from "@xyflow/react";
import { canvasSnapshotSyncSchema } from "@shared/canvas";
import { createDiagramStarter } from "@/features/workspace/utils/diagram-starters";
import { connectStep } from "@/features/workspace/utils/connected-step";
import { arrangeSelection } from "@/features/canvas/editing/arrange-selection";
import {
  documentGraph,
  localizeChanges,
} from "@/features/canvas/editing/local-selection";
import { canvasChangeMessages } from "@/features/workspace/utils/canvas-change-messages";

function ids() {
  let index = 0;
  return () => "id-" + ++index;
}
function box(id: string, x: number, y: number, width = 120): Node {
  return { id, position: { x, y }, width, height: 80, data: { label: id } };
}
describe("connected steps", () => {
  it("creates a valid order flow with different request and event paths", () => {
    const graph = createDiagramStarter("orders", { x: 0, y: 0 }, ids(), true);
    expect(
      canvasSnapshotSyncSchema.safeParse({ ...graph, baseRevision: 0 }).success,
    ).toBe(true);
    expect(graph.edges.map((e) => e.data?.connectionKind)).toEqual([
      "primary",
      "primary",
      "sync",
      "async",
      "async",
    ]);
    expect(graph.edges[3].style?.strokeDasharray).toBeTruthy();
    expect(graph.edges[3].label).toBe("OrderPlaced");
    expect(graph.edges[3].source).toBe(graph.edges[2].source);
  });
  it("uses board coordinates and avoids an occupied destination", () => {
    const nodes = [
      box("parent", 300, 100, 200),
      { ...box("child", 30, 10), parentId: "parent", selected: true },
      box("peer", 600, 100, 200),
    ];
    const result = connectStep(
      { nodes, edges: [] },
      "child",
      {
        target: { type: "queue", name: "Jobs" },
        preset: "async",
        label: "Enqueue",
      },
      "step",
      false,
      ids(),
    )!;
    expect(result.nodes[3].position.x).toBeGreaterThan(500);
    expect(result.nodes[3].position.y).toBeGreaterThan(180);
    expect(result.nodes.filter((n) => n.selected).map((n) => n.id)).toEqual([
      result.targetId,
    ]);
    expect(result.edges[0]).toMatchObject({
      label: "Enqueue",
      data: { label: "Enqueue", connectionKind: "async" },
    });
    expect(nodes[1].selected).toBe(true);
    expect(nodes).toHaveLength(3);
  });
  it("connects to an existing node with two arrows or refuses the whole duplicate", () => {
    const graph = { nodes: [box("a", 0, 0), box("b", 300, 0)], edges: [] };
    const request = {
      target: { id: "b" },
      preset: "request-response",
      label: "GET /orders",
    } as const;
    const next = ids();
    const result = connectStep(graph, "a", request, "step", false, next)!;
    expect(result.nodes).toHaveLength(2);
    expect(result.edges.map((e) => [e.source, e.target, e.label])).toEqual([
      ["a", "b", "GET /orders"],
      ["b", "a", "response"],
    ]);
    expect(connectStep(result, "a", request, "step", false, next)).toBeNull();
    expect(
      connectStep(graph, "missing", request, "step", false, next),
    ).toBeNull();
  });
});
describe("selection", () => {
  it("keeps selection out of the saved graph and collaborative edits", () => {
    const node = { ...box("a", 0, 0), selected: true };
    const edges: Edge[] = [
      { id: "ab", source: "a", target: "b", selected: true },
    ];
    const graph = { nodes: [node, box("b", 200, 0)], edges };
    const clean = documentGraph(graph);
    expect(clean.nodes[0]).not.toHaveProperty("selected");
    expect(clean.edges[0]).not.toHaveProperty("selected");
    expect(canvasChangeMessages(clean, graph)).toEqual({
      nodes: [],
      edges: [],
      removedEdges: [],
    });
    expect(
      localizeChanges(
        [
          { type: "select", id: "b", selected: true },
          { type: "replace", id: "a", item: clean.nodes[0] },
        ],
        graph.nodes,
      ),
    ).toEqual([{ type: "replace", id: "a", item: node }]);
  });
  it("spaces mixed widths evenly and snaps positions without resizing", () => {
    const nodes = [box("a", 0, 0), box("b", 143, 85, 70), box("c", 400, 30)];
    expect(arrangeSelection(nodes, nodes, "horizontal", 20)[1].position.x).toBe(
      225,
    );
    expect(arrangeSelection(nodes, nodes, "snap", 20)[1]).toMatchObject({
      width: 70,
      position: { x: 140, y: 80 },
    });
    const mixed = [nodes[0], { ...nodes[1], parentId: "a" }];
    expect(arrangeSelection(mixed, mixed, "column", 20)).toBe(mixed);
  });
});
