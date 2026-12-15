import { describe, expect, it } from "vitest";
import type { Edge } from "@xyflow/react";
import {
  materializeRootCanvas,
  recoveryCanvasSnapshot,
  type NestedCanvasLevel,
} from "./nested-canvas";

const rootEdge: Edge = { id: "root-edge", source: "root", target: "other" };
const childEdge: Edge = { id: "child-edge", source: "in-a", target: "in-b" };

function node(id: string, extra: Record<string, unknown> = {}) {
  return { id, position: { x: 0, y: 0 }, data: { label: id }, ...extra };
}

describe("materializeRootCanvas", () => {
  it("returns the active canvas unchanged when no level is open", () => {
    const active = { nodes: [node("a")], edges: [] as Edge[] };
    expect(materializeRootCanvas([], active)).toBe(active);
  });

  it("writes the child canvas into the opened node only", () => {
    const level: NestedCanvasLevel = {
      nodeId: "container",
      nodes: [
        node("container", { data: { label: "Container" } }),
        node("peer"),
      ],
      edges: [rootEdge],
    };
    const active = { nodes: [node("inner")], edges: [childEdge] };

    const result = materializeRootCanvas([level], active);

    expect(result.nodes.map((n) => n.id)).toEqual(["container", "peer"]);
    expect(result.nodes[0].data.subCanvas).toEqual(active);
    expect(result.nodes[1].data.subCanvas).toBeUndefined();
    expect(result.edges).toBe(level.edges);
  });

  it("nests two open levels and keeps the outer canvas at the root", () => {
    const levels: NestedCanvasLevel[] = [
      {
        nodeId: "outer",
        nodes: [node("outer"), node("outer-peer")],
        edges: [{ id: "outer-edge", source: "outer", target: "outer-peer" }],
      },
      {
        nodeId: "middle",
        nodes: [node("middle")],
        edges: [{ id: "middle-edge", source: "middle", target: "middle" }],
      },
    ];
    const active = { nodes: [node("leaf")], edges: [] as Edge[] };

    const result = materializeRootCanvas(levels, active);

    interface Nested {
      nodes: { id: string; data: { subCanvas?: Nested } }[];
    }
    const outerData = result.nodes[0].data.subCanvas as Nested;
    const middleData = outerData.nodes[0].data.subCanvas!;

    expect(result.nodes.map((n) => n.id)).toEqual(["outer", "outer-peer"]);
    expect(outerData.nodes.map((n) => n.id)).toEqual(["middle"]);
    expect(middleData.nodes.map((n) => n.id)).toEqual(["leaf"]);
  });

  it("does not mutate the level nodes it copies", () => {
    const level: NestedCanvasLevel = {
      nodeId: "container",
      nodes: [node("container")],
      edges: [],
    };
    materializeRootCanvas([level], { nodes: [node("inner")], edges: [] });
    expect(level.nodes[0].data.subCanvas).toBeUndefined();
  });
});

describe("recoveryCanvasSnapshot", () => {
  const levels: NestedCanvasLevel[] = [
    { nodeId: "container", nodes: [node("container")], edges: [] },
  ];
  const active = { nodes: [node("inner")], edges: [] as Edge[] };
  const stable = { nodes: [node("last-stable")], edges: [] as Edge[] };

  it("materialises the root once the view is idle", () => {
    const result = recoveryCanvasSnapshot(levels, active, "idle", stable);
    expect(result?.nodes[0].data.subCanvas).toEqual(active);
  });

  it("keeps the last stable root while entering a level", () => {
    expect(recoveryCanvasSnapshot(levels, active, "entering", stable)).toBe(
      stable,
    );
  });

  it("keeps the last stable root while exiting a level", () => {
    expect(recoveryCanvasSnapshot(levels, active, "exiting", stable)).toBe(
      stable,
    );
  });

  it("returns null when a transition has no stable root yet", () => {
    expect(recoveryCanvasSnapshot(levels, active, "entering", null)).toBeNull();
  });
});
