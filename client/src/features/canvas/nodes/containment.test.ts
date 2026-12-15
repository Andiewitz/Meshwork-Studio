import { describe, expect, it } from "vitest";
import type { Node } from "@xyflow/react";
import { CONTAINER_TYPES } from "@/features/canvas/nodes/node-registry";
import {
  calculateContainment,
  calculateGlobalPosition,
  duplicateCanvasSubtrees,
  expandNodeSubtreeIds,
  getAbsoluteNodePosition,
  orderNodesByHierarchy,
} from "@/features/canvas/nodes/containment";

const containerType = [...CONTAINER_TYPES][0];

function node(
  id: string,
  x: number,
  y: number,
  extra: Partial<Node> = {},
): Node {
  return { id, position: { x, y }, data: {}, ...extra };
}

function container(
  id: string,
  x: number,
  y: number,
  width = 400,
  height = 300,
): Node {
  return {
    id,
    type: containerType,
    position: { x, y },
    data: { label: id },
    width,
    height,
  };
}

describe("CONTAINER_TYPES", () => {
  it("is not empty, so the containment tests below mean something", () => {
    expect(CONTAINER_TYPES.size).toBeGreaterThan(0);
    expect(containerType).toBeTypeOf("string");
  });
});

describe("getAbsoluteNodePosition", () => {
  it("returns the stored position for a top-level node", () => {
    expect(getAbsoluteNodePosition(node("a", 10, 20), [])).toEqual({
      x: 10,
      y: 20,
    });
  });

  it("adds every ancestor position", () => {
    const nodes = [
      node("root", 100, 50),
      node("mid", 30, 40, { parentId: "root" }),
      node("leaf", 5, 7, { parentId: "mid" }),
    ];
    expect(getAbsoluteNodePosition(nodes[2], nodes)).toEqual({
      x: 135,
      y: 97,
    });
  });

  it("stops instead of looping when the parent chain is a cycle", () => {
    const nodes = [
      node("a", 10, 10, { parentId: "b" }),
      node("b", 20, 20, { parentId: "a" }),
    ];
    // Corrupt data only: each node is visited once, then the guard ends the
    // walk, so the result is finite rather than a stack overflow.
    expect(getAbsoluteNodePosition(nodes[0], nodes)).toEqual({ x: 40, y: 40 });
  });
});

describe("calculateContainment", () => {
  it("attaches a node that fits inside the padded container", () => {
    const child = node("child", 100, 100, { width: 100, height: 100 });
    const result = calculateContainment(child, [container("box", 0, 0), child]);
    expect(result).toEqual({
      parentId: "box",
      localPosition: { x: 100, y: 100 },
    });
  });

  it("rejects a node that crosses the padded edge", () => {
    const child = node("child", 10, 10, { width: 100, height: 100 });
    expect(
      calculateContainment(child, [container("box", 0, 0), child]),
    ).toEqual({});
  });

  it("chooses the deepest container and returns a parent-local position", () => {
    const outer = container("outer", 0, 0, 600, 500);
    const inner = container("inner", 100, 100, 400, 300);
    // A nested container carries the parent link React Flow gives it.
    inner.parentId = "outer";
    const child = node("child", 50, 60, {
      parentId: "inner",
      width: 100,
      height: 100,
    });
    const result = calculateContainment(child, [outer, inner, child]);
    expect(result).toEqual({
      parentId: "inner",
      localPosition: { x: 50, y: 60 },
    });
  });

  it("never makes a container its own parent", () => {
    const box = container("box", 0, 0, 400, 300);
    expect(calculateContainment(box, [box])).toEqual({});
  });
});

describe("calculateGlobalPosition", () => {
  it("returns undefined for a top-level node", () => {
    expect(calculateGlobalPosition(node("a", 0, 0), [])).toBeUndefined();
  });

  it("returns the absolute position for a nested node", () => {
    const nodes = [
      node("root", 100, 50),
      node("leaf", 5, 7, { parentId: "root" }),
    ];
    expect(calculateGlobalPosition(nodes[1], nodes)).toEqual({ x: 105, y: 57 });
  });
});

describe("orderNodesByHierarchy", () => {
  it("places each parent before its children", () => {
    const nodes = [
      node("leaf", 0, 0, { parentId: "mid" }),
      node("mid", 0, 0, { parentId: "root" }),
      node("root", 0, 0),
    ];
    expect(orderNodesByHierarchy(nodes).map((n) => n.id)).toEqual([
      "root",
      "mid",
      "leaf",
    ]);
  });

  it("keeps nodes with a missing parent instead of dropping them", () => {
    const nodes = [node("orphan", 0, 0, { parentId: "gone" }), node("a", 0, 0)];
    const result = orderNodesByHierarchy(nodes);
    expect(result).toHaveLength(2);
    expect(result[0].id).toBe("a");
  });
});

describe("expandNodeSubtreeIds", () => {
  it("includes grandchildren of the selected roots", () => {
    const nodes = [
      node("root", 0, 0),
      node("child", 0, 0, { parentId: "root" }),
      node("grandchild", 0, 0, { parentId: "child" }),
      node("other", 0, 0),
    ];
    expect([...expandNodeSubtreeIds(nodes, ["root"])].sort()).toEqual([
      "child",
      "grandchild",
      "root",
    ]);
  });
});

describe("duplicateCanvasSubtrees", () => {
  it("copies descendants, remaps parents and keeps only internal edges", () => {
    const nodes = [
      node("root", 100, 100),
      node("child", 10, 10, { parentId: "root" }),
      node("outside", 500, 500),
    ];
    const edges = [
      { id: "e-in", source: "root", target: "child" },
      { id: "e-out", source: "child", target: "outside" },
    ];
    let counter = 0;
    const { nodes: copiedNodes, edges: copiedEdges } = duplicateCanvasSubtrees(
      nodes,
      edges,
      ["root"],
      () => `copy-${(counter += 1)}`,
      () => `copy-edge-${(counter += 1)}`,
    );

    expect(copiedNodes.map((n) => n.id)).toEqual(["copy-1", "copy-2"]);
    expect(copiedNodes[0].position).toEqual({ x: 120, y: 120 });
    expect(copiedNodes[1].position).toEqual({ x: 10, y: 10 });
    expect(copiedNodes[1].parentId).toBe("copy-1");
    expect(copiedNodes[1].extent).toBe("parent");
    expect(copiedEdges).toHaveLength(1);
    expect(copiedEdges[0]).toMatchObject({
      source: "copy-1",
      target: "copy-2",
    });
  });
});
