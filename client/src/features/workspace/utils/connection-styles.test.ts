import { describe, expect, it } from "vitest";
import { MarkerType, type Edge } from "@xyflow/react";
import {
  applyConnectionPreset,
  createConnections,
  dashForStyle,
  presetAppearance,
} from "./connection-styles";

const connection = {
  source: "a",
  target: "b",
  sourceHandle: "bottom-source",
  targetHandle: "top-target",
};

function makeId() {
  let next = 0;
  return () => `edge-${(next += 1)}`;
}

function connectingNodes() {
  return [
    { id: "a", position: { x: 0, y: 0 }, data: {} },
    { id: "b", position: { x: 0, y: 200 }, data: {} },
  ];
}

describe("dashForStyle", () => {
  it("returns no dash for a solid edge", () => {
    expect(dashForStyle("solid")).toBeUndefined();
  });

  it("returns the fixed dash patterns for dashed and dotted", () => {
    expect(dashForStyle("dashed")).toBe("8 6");
    expect(dashForStyle("dotted")).toBe("2 5");
  });
});

describe("presetAppearance", () => {
  it("uses the muted light colour and width 2 for a sync call", () => {
    expect(presetAppearance("sync", false)).toEqual({
      color: "#46566a",
      dash: undefined,
      width: 2,
    });
  });

  it("uses the bright colour and width 3 for the primary path in dark mode", () => {
    expect(presetAppearance("primary", true)).toEqual({
      color: "#75b2ff",
      dash: undefined,
      width: 3,
    });
  });

  it("adds the async dash on top of the dark muted colour", () => {
    expect(presetAppearance("async", true)).toEqual({
      color: "#a8b6c8",
      dash: "8 6",
      width: 2,
    });
  });
});

describe("applyConnectionPreset", () => {
  const edge: Edge = {
    id: "e1",
    source: "a",
    target: "b",
    style: { strokeWidth: 9, opacity: 0.5 },
    data: { label: "call", custom: true },
  };

  it("rewrites the visual style and keeps unrelated style and data fields", () => {
    const result = applyConnectionPreset(edge, "primary", false);
    expect(result.style).toEqual({
      strokeWidth: 3,
      stroke: "#1455b8",
      strokeDasharray: undefined,
      opacity: 0.5,
    });
    expect(result.markerEnd).toEqual({
      type: MarkerType.ArrowClosed,
      color: "#1455b8",
    });
    expect(result.data).toEqual({
      label: "call",
      custom: true,
      connectionKind: "primary",
    });
  });

  it("does not mutate the edge it is given", () => {
    applyConnectionPreset(edge, "async", true);
    expect(edge.data).toEqual({ label: "call", custom: true });
    expect(edge.style).toEqual({ strokeWidth: 9, opacity: 0.5 });
  });
});

describe("createConnections", () => {
  it("adds exactly one edge for a sync call", () => {
    const existing: Edge[] = [];
    const { edges, added } = createConnections(
      existing,
      connection,
      "sync",
      "step",
      "solid",
      true,
      false,
      connectingNodes(),
      makeId(),
    );
    expect(added).toHaveLength(1);
    expect(edges).toHaveLength(1);
    expect(edges[0]).toMatchObject({
      id: "edge-1",
      source: "a",
      target: "b",
      type: "step",
      style: { stroke: "#46566a", strokeWidth: 2, strokeDasharray: undefined },
      markerEnd: { type: MarkerType.ArrowClosed, color: "#46566a" },
      data: { label: "", description: "", connectionKind: "sync" },
    });
  });

  it("uses the edge style dash instead of the preset dash", () => {
    const { edges } = createConnections(
      [],
      connection,
      "async",
      "default",
      "dotted",
      false,
      true,
      connectingNodes(),
      makeId(),
    );
    expect(edges[0].style?.strokeDasharray).toBe("2 5");
    expect(edges[0].markerEnd).toBeUndefined();
  });

  it("adds two labelled edges in opposite directions for request-response", () => {
    const { edges, added } = createConnections(
      [],
      connection,
      "request-response",
      "step",
      "solid",
      true,
      false,
      connectingNodes(),
      makeId(),
    );
    expect(added.map((edge) => edge.label)).toEqual(["request", "response"]);
    expect(edges.map((edge) => [edge.source, edge.target])).toEqual([
      ["a", "b"],
      ["b", "a"],
    ]);
    // The return path uses the opposite vertical side of each node, so the
    // two arrows do not overlap: b leaves at the bottom, a is entered at the top.
    expect(edges[1].sourceHandle).toBe("bottom");
    expect(edges[1].targetHandle).toBe("top-target");
    expect(edges.map((edge) => edge.data?.connectionKind)).toEqual([
      "request",
      "response",
    ]);
  });

  it("drops the request when React Flow refuses the connection", () => {
    const existing: Edge[] = [];
    const { edges, added } = createConnections(
      existing,
      { source: "", target: "", sourceHandle: null, targetHandle: null },
      "sync",
      "step",
      "solid",
      true,
      false,
      connectingNodes(),
      makeId(),
    );
    expect(added).toEqual([]);
    expect(edges).toBe(existing);
  });
});
