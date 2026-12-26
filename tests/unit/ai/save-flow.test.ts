import { describe, expect, it } from "vitest";
import {
  executeCanvasToolCalls,
  executeEditCanvas,
  type EditCanvasToolArgs,
} from "@/features/workspace/agent/tools/canvas-tool-executor";
import fixture from "./fixtures/save-flow.json";

const save: EditCanvasToolArgs = {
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
};

describe("Cleo save-flow baseline", () => {
  it("pins each expected connection to accessible evidence and keeps distractors separate", () => {
    const sources = new Map(
      fixture.sources.map((source) => [source.id, source]),
    );
    for (const edge of save.edges!) {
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
    expect(result.edges).toMatchObject(save.edges!);
  });

  it.fails("keeps both responses on incremental edits", () => {
    const result = executeEditCanvas([], [], save);
    expect(result.edges).toMatchObject(save.edges!);
  });

  it.fails("rolls back a whole batch on an unknown endpoint", () => {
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

  it.fails("does not create a missing update target", () => {
    const result = executeEditCanvas([], [], {
      action: "update",
      nodes: [{ id: "missing", type: "server" }],
    });
    expect(result).toMatchObject({ applied: false, nodes: [] });
  });

  it.fails("replaying a stable-ID diagram is a no-op", () => {
    const first = executeEditCanvas([], [], save);
    const replay = executeEditCanvas(first.nodes, first.edges, save);
    expect(replay).toMatchObject({
      applied: false,
      nodes: first.nodes,
      edges: first.edges,
    });
  });
});
