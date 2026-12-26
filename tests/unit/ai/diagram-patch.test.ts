import { describe, expect, it } from "vitest";
import {
  compilePatch,
  DiagramError,
  type Graph,
  type DiagramOperation,
} from "../../../diagram/patch";
import { draw } from "../../../diagram/operations";
import { executeEditCanvas } from "@/features/workspace/agent/tools/canvas-tool-executor";
import {
  compileArchitecturePlan,
  canvasFingerprint,
} from "@/features/workspace/agent/architecture-planner";

const base: Graph = {
  revision: 7,
  nodes: [
    {
      id: "local",
      type: "note",
      position: { x: -123, y: 4 },
      data: { label: "Keep", subCanvas: { nodes: [], edges: [] } },
    },
  ],
  edges: [],
};
const components = [
  { id: "api", type: "server", label: "Service" },
  { id: "store", type: "postgres", label: "Store" },
];
const connections = [
  {
    id: "write",
    source: "api",
    target: "store",
    kind: "primary" as const,
    label: "Save",
  },
  {
    id: "ok",
    source: "store",
    target: "api",
    kind: "sync" as const,
    label: "Success",
  },
  {
    id: "conflict",
    source: "store",
    target: "api",
    kind: "sync" as const,
    label: "Conflict",
  },
];
const artifact = {
  baseRevision: 7,
  baseSnapshot: canvasFingerprint(base.nodes, base.edges),
  prompt: "Save",
  plan: {
    title: "Save",
    summary: "Save",
    components,
    connections,
    assumptions: [],
    risks: [],
  },
};
const mcp = {
  projectId: "fb04638c-77c7-4d3e-b7ac-32d4c5e22e67",
  requestKey: "test-patch",
  baseRevision: 7,
  components,
  connections,
};
const chat = { action: "add" as const, nodes: components, edges: connections };
const semantics = (drawing: Pick<Graph, "nodes" | "edges">) => ({
  nodes: drawing.nodes.map((n) => [n.id, n.type, n.parentId, n.data.label]),
  edges: drawing.edges.map((e) => [
    e.id,
    e.source,
    e.target,
    e.label,
    e.data?.connectionKind,
  ]),
});

describe("versioned diagram patches", () => {
  it("matches chat, stored plan and MCP additions without disturbing native metadata", () => {
    const one = executeEditCanvas(base.nodes, base.edges, chat, undefined, {
      revision: 7,
      baseRevision: 7,
    });
    const two = compileArchitecturePlan(artifact, base.nodes, base.edges, 7);
    const three = draw(base, "update_diagram", mcp);
    expect(one.edges).toHaveLength(3);
    for (const graph of [one, two, three]) {
      expect(semantics(graph)).toEqual(semantics(one));
      expect(graph.nodes[0]).toBe(base.nodes[0]);
    }
    expect(
      compileArchitecturePlan(
        { ...artifact, baseRevision: undefined },
        base.nodes,
        base.edges,
        7,
      ).applied,
    ).toBe(true);
  });
  it("rejects the same stale revision even when the drawing is identical", () => {
    const chatResult = executeEditCanvas(
      base.nodes,
      base.edges,
      chat,
      undefined,
      { revision: 8, baseRevision: 7 },
    );
    const planResult = compileArchitecturePlan(
      artifact,
      base.nodes,
      base.edges,
      8,
    );
    for (const result of [chatResult, planResult]) {
      expect(result.error).toMatch(/changed/);
      expect(result.nodes).toBe(base.nodes);
    }
    expect(() => draw({ ...base, revision: 8 }, "update_diagram", mcp)).toThrow(
      /changed/,
    );
  });
  it("keeps unsupported actions and connection kinds out of adapter fallbacks", () => {
    expect(() => draw(base, "inspect_diagram", mcp)).toThrow(/Unsupported/);
    const invalid = JSON.parse(
      JSON.stringify({
        ...chat,
        edges: [{ ...connections[0], kind: "stream" }],
      }),
    );
    expect(executeEditCanvas(base.nodes, base.edges, invalid).applied).toBe(
      false,
    );
  });
  it("rejects selection escapes, illegal parents and dangling edges atomically", () => {
    const run = (operations: DiagramOperation[]) =>
      compilePatch(base, { version: 1, baseRevision: 7, operations });
    const node = {
      id: "child",
      type: "server",
      position: { x: 0, y: 0 },
      data: { label: "Child" },
    };
    expect(() =>
      run([{ op: "add", node: { ...node, parentId: "local" } }]),
    ).toThrow(/container/);
    expect(() =>
      run([
        { op: "add", node },
        {
          op: "connect",
          edge: { id: "bad", source: "child", target: "missing" },
        },
      ]),
    ).toThrow(/target/);
    expect(() =>
      run([{ op: "add", node: { ...node, type: "vpc", parentId: "child" } }]),
    ).toThrow(/cycle/);
    expect(() => run([{ op: "remove", id: "missing" }])).toThrow(/existing/);
    expect(base.nodes).toHaveLength(1);
    try {
      compilePatch(
        base,
        {
          version: 1,
          baseRevision: 7,
          operations: [{ op: "remove", id: "local" }],
        },
        { nodeIds: [], edgeIds: [] },
      );
      expect.fail("Selection guard was skipped");
    } catch (error) {
      expect(error).toBeInstanceOf(DiagramError);
      expect((error as DiagramError).diagnostic).toMatchObject({
        rule: "selection",
        severity: "error",
        ids: ["local"],
      });
    }
  });
  it("preserves metadata on updates and tolerates an untouched legacy issue", () => {
    const old = {
      ...base,
      edges: [{ id: "legacy", source: "local", target: "gone" }],
    };
    const result = compilePatch(old, {
      version: 1,
      baseRevision: 7,
      operations: [
        { op: "update", node: { ...base.nodes[0], data: { label: "New" } } },
      ],
    });
    expect(result.graph.nodes[0].data).toEqual({
      ...base.nodes[0].data,
      label: "New",
    });
    expect(result.changes.nodes.changed).toHaveLength(1);
    expect(result.graph.edges[0]).toBe(old.edges[0]);
  });
});

import { compileArtifact } from "../../../diagram/artifact";
import { canvasSnapshotSyncSchema } from "@shared/canvas";
it("previews an artifact without mutation and preserves parallel outcomes in native JSON", () => {
  const source = JSON.stringify({ components, connections });
  const original = JSON.stringify(base);
  expect(() => compileArtifact(base, source, 6)).toThrow(DiagramError);
  const { next } = compileArtifact(base, source, 7);
  expect(JSON.stringify(base)).toBe(original);
  const saved = canvasSnapshotSyncSchema.parse(
    JSON.parse(
      JSON.stringify({ nodes: next.nodes, edges: next.edges, baseRevision: 7 }),
    ),
  );
  expect(saved.edges.map((e) => e.id)).toEqual(["write", "ok", "conflict"]);
  expect(saved.nodes[0].position).toEqual(base.nodes[0].position);
  expect(() => compileArtifact(next, source, 7)).toThrow(DiagramError);
});
