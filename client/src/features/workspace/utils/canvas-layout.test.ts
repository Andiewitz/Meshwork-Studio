import { describe, expect, it } from "vitest";
import type { Edge, Node } from "@xyflow/react";
import { arrangeCanvas } from "./canvas-layout";

function node(id: string, x: number, y: number, extra: Partial<Node> = {}) {
  return {
    id,
    position: { x, y },
    data: { label: id },
    width: 200,
    height: 100,
    ...extra,
  } as Node;
}

describe("arrangeCanvas input guards", () => {
  it("refuses a canvas with fewer than two top-level nodes", () => {
    const result = arrangeCanvas([node("a", 0, 0)], [], {
      strategy: "flow",
      scope: "canvas",
    });
    expect(result.error).toBe("At least two top-level nodes are needed.");
    expect(result.movedIds).toEqual([]);
  });

  it("refuses a selection that spans two containers", () => {
    const nodes = [
      node("a", 0, 0, { parentId: "box-1" }),
      node("b", 0, 0, { parentId: "box-2" }),
    ];
    const result = arrangeCanvas(nodes, [], {
      strategy: "grid",
      scope: "selection",
      selectedIds: ["a", "b"],
    });
    expect(result.error).toBe(
      "Select nodes from the same container; parents and their children must be arranged separately.",
    );
  });

  it("refuses swimlanes when the canvas has none", () => {
    const result = arrangeCanvas([node("a", 0, 0), node("b", 0, 0)], [], {
      strategy: "swimlanes",
      scope: "canvas",
    });
    expect(result.error).toBe("This canvas has no swimlanes.");
  });
});

describe("arrangeCanvas grid", () => {
  it("puts four equal nodes on a two-column grid from the top-left origin", () => {
    const nodes = [
      node("a", 5, 7),
      node("b", 60, 7),
      node("c", 5, 90),
      node("d", 60, 90),
    ];
    const result = arrangeCanvas(nodes, [], {
      strategy: "grid",
      scope: "canvas",
    });
    expect(result.error).toBeUndefined();
    expect(result.nodes.map((n) => [n.id, n.position])).toEqual([
      ["a", { x: 5, y: 7 }],
      ["b", { x: 237, y: 7 }],
      ["c", { x: 5, y: 139 }],
      ["d", { x: 237, y: 139 }],
    ]);
    expect(result.movedIds.sort()).toEqual(["b", "c", "d"]);
  });
});

describe("arrangeCanvas flow", () => {
  it("places a source before its target, one width and a gap apart", () => {
    const nodes = [node("a", 50, 50), node("b", 60, 60)];
    const edges: Edge[] = [{ id: "e", source: "a", target: "b" }];
    const result = arrangeCanvas(nodes, edges, {
      strategy: "flow",
      scope: "canvas",
    });
    expect(result.nodes.map((n) => [n.id, n.position])).toEqual([
      ["a", { x: 50, y: 50 }],
      ["b", { x: 346, y: 50 }],
    ]);
    expect(result.movedIds).toEqual(["b"]);
    expect(result.warnings).toEqual([]);
  });

  it("groups a cycle instead of failing, and says so", () => {
    const nodes = [node("a", 0, 0), node("b", 0, 0)];
    const edges: Edge[] = [
      { id: "e1", source: "a", target: "b" },
      { id: "e2", source: "b", target: "a" },
    ];
    const result = arrangeCanvas(nodes, edges, {
      strategy: "flow",
      scope: "canvas",
    });
    expect(result.error).toBeUndefined();
    expect(result.warnings).toEqual([
      "Some connections form a cycle; those nodes and their downstream nodes are grouped rather than ordered.",
    ]);
  });

  it("leaves a pinned node where it is", () => {
    const pinned = node("pinned", 400, 400, {
      data: { label: "pinned", layoutPinned: true },
    });
    const result = arrangeCanvas([node("a", 0, 0), pinned], [], {
      strategy: "grid",
      scope: "canvas",
    });
    expect(result.fixedIds).toEqual(["pinned"]);
    expect(result.movedIds).not.toContain("pinned");
    expect(result.nodes[1].position).toEqual({ x: 400, y: 400 });
  });

  it("keeps untouched nodes by identity", () => {
    // Two nodes of 200x100 on a two-column grid: (5,5) and (237,5).
    const first = node("a", 5, 5);
    const second = node("b", 237, 5);
    const result = arrangeCanvas([first, second], [], {
      strategy: "grid",
      scope: "canvas",
    });
    // Both already sit on the grid, so nothing is replaced.
    expect(result.nodes[0]).toBe(first);
    expect(result.nodes[1]).toBe(second);
    expect(result.movedIds).toEqual([]);
  });
});
