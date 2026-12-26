import { describe, expect, it } from "vitest";
import {
  executeCanvasToolCalls,
  executeEditCanvas,
  type EditCanvasToolArgs,
} from "@/features/workspace/agent/tools/canvas-tool-executor";
import fixture from "./fixtures/save-flow.json";

const save = {
  action: "add",
  nodes: [
    { id: "browser", type: "app", label: "Studio editor" },
    { id: "canvas", type: "server", label: "Canvas handler in Node" },
    { id: "store", type: "database", label: "DynamoDB" },
  ],
  edges: [
    {
      id: "post",
      source: "browser",
      target: "canvas",
      label: "POST with baseRevision",
    },
    {
      id: "write",
      source: "canvas",
      target: "store",
      label: "Conditional write",
    },
    {
      id: "saved",
      source: "canvas",
      target: "browser",
      label: "200 saved revision",
    },
    {
      id: "stale",
      source: "canvas",
      target: "browser",
      label: "409 current revision",
    },
  ],
} satisfies EditCanvasToolArgs;

describe("Cleo save-flow baseline", () => {
  it("pins each expected connection to accessible evidence and keeps distractors separate", () => {
    const sources = new Map(
      fixture.sources.map((source) => [source.id, source]),
    );
    for (const edge of save.edges) {
      const ids =
        fixture.expectedEvidence[
          edge.id as keyof typeof fixture.expectedEvidence
        ];
      expect(ids.length).toBeGreaterThan(0);
      for (const id of ids) {
        const source = sources.get(id);
        expect(source?.workspaceId).toBe(fixture.allowedWorkspace);
        expect(source?.revision).toBe(
          "1014f80f9f29645192559411622796355578a936",
        );
        expect(source?.text.trim()).toBeTruthy();
        expect(fixture.partial.sources).not.toContain(id);
      }
    }
    for (const id of fixture.denied)
      expect(sources.get(id)?.workspaceId).not.toBe(fixture.allowedWorkspace);
    expect(fixture.conflicting.map((id) => sources.get(id)?.text)).toEqual([
      expect.stringContaining("PostgreSQL"),
      expect.stringContaining("DynamoDB"),
    ]);
  });

  it("preserves four outcomes during full generation", () => {
    const result = executeEditCanvas([], [], {
      ...save,
      action: "replace_all",
    });
    expect(result.edges).toMatchObject(save.edges);
    expect(
      new Set(
        result.edges
          .filter((e) => e.target === "browser")
          .map((e) => e.sourceHandle),
      ).size,
    ).toBe(2);
  });

  it("keeps both responses on incremental edits", () => {
    const result = executeEditCanvas([], [], save);
    expect(result.edges).toMatchObject(save.edges);
    expect(
      new Set(
        result.edges
          .filter((e) => e.target === "browser")
          .map((e) => e.sourceHandle),
      ).size,
    ).toBe(2);
  });

  it("rolls back a whole batch on an unknown endpoint", () => {
    const result = executeCanvasToolCalls(
      [],
      [],
      [
        save,
        {
          action: "add",
          edges: [{ source: "canvas", target: "missing" }],
        },
      ],
    );
    expect(result).toMatchObject({ applied: false, nodes: [], edges: [] });
  });

  it("does not create a missing update target", () => {
    const result = executeEditCanvas([], [], {
      action: "update",
      nodes: [{ id: "missing", type: "server" }],
    });
    expect(result).toMatchObject({ applied: false, nodes: [] });
  });

  it("replaying a stable-ID diagram is a no-op", () => {
    const first = executeEditCanvas([], [], save);
    const replay = executeEditCanvas(first.nodes, first.edges, save);
    expect(replay).toMatchObject({
      applied: false,
      nodes: first.nodes,
      edges: first.edges,
    });
  });

  it("distinguishes anonymous messages by meaning and ignores exact repeats", () => {
    const edge = { source: "canvas", target: "browser", label: "response" };
    const result = executeEditCanvas([], [], {
      ...save,
      edges: [
        { ...edge, dataExchanged: "saved" },
        { ...edge, dataExchanged: "conflict" },
        { ...edge, dataExchanged: "saved" },
      ],
    });
    expect(result.edges.map((e) => e.data?.dataExchanged)).toEqual([
      "saved",
      "conflict",
    ]);
    expect(result.counts).toMatchObject({ addedNodes: 3, addedEdges: 2 });
  });

  it("rejects conflicting connection IDs and invalid replacements without losing the original", () => {
    const first = executeEditCanvas([], [], save);
    for (const op of [
      { action: "add", edges: [{ ...save.edges[0], label: "different" }] },
      {
        action: "replace_all",
        nodes: save.nodes,
        edges: [{ source: "store", target: "missing" }],
      },
      {
        action: "update",
        nodes: [{ id: "canvas", type: "server", parentId: "missing" }],
      },
    ] satisfies EditCanvasToolArgs[]) {
      const result = executeEditCanvas(first.nodes, first.edges, op);
      expect(result.error).toBeTruthy();
      expect(result.nodes).toBe(first.nodes);
      expect(result.edges).toBe(first.edges);
      expect(Object.values(result.counts).every((n) => n === 0)).toBe(true);
    }
  });

  it("counts net changes across replays and cascading deletes", () => {
    const first = executeEditCanvas([], [], save);
    const result = executeCanvasToolCalls(first.nodes, first.edges, [
      save,
      { action: "delete", deleteNodeIds: ["canvas"] },
      { action: "update", nodes: [{ ...save.nodes[0], label: "Editor" }] },
    ]);
    expect(result.counts).toEqual({
      addedNodes: 0,
      changedNodes: 1,
      removedNodes: 1,
      addedEdges: 0,
      changedEdges: 0,
      removedEdges: 4,
    });
    expect(result.applied).toBe(true);
  });

  it("reuses a remapped ID without overwriting an unrelated local node", () => {
    const local = {
      id: "canvas",
      type: "note",
      data: { label: "Keep" },
      position: { x: 0, y: 0 },
    };
    const first = executeEditCanvas([local], [], save);
    expect(first.edges[0].target).toBe("canvas-ai-2");
    const replay = executeEditCanvas(first.nodes, first.edges, save);
    expect(replay.error).toBeUndefined();
    expect(replay.applied).toBe(false);
    expect(replay.nodes[0]).toBe(local);
  });
});
