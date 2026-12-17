import { describe, expect, it } from "vitest";
import { applyNodeChanges, type Edge, type Node } from "@xyflow/react";
import { canvasSnapshotSyncSchema } from "@shared/canvas";
import {
  foldScene,
  canFold,
  memberChanges,
  withFold,
  readFold,
  overlaps,
  copyFoldIds,
} from "@/features/canvas/folds/folds";
import { duplicateCanvasSubtrees } from "@/features/canvas/nodes/containment";
const make = (id: string, x: number, y = 10): Node => ({
  id,
  type: "server",
  position: { x, y },
  width: 152,
  height: 76,
  data: { label: id },
});
const fold = { id: "checkout", label: "Checkout", closed: true };
const nodes = [
  make("app", 0),
  withFold(make("api", 320), fold),
  withFold(make("db", 600, -80), fold),
  make("queue", 930),
];
const edge = (id: string, source: string, target: string): Edge => ({
  id,
  source,
  target,
  sourceHandle: "right",
  targetHandle: "left-target",
  data: { label: id },
});
const edges = [
  edge("post", "app", "api"),
  edge("save", "api", "db"),
  edge("publish", "api", "queue"),
  edge("retry", "api", "queue"),
];
describe("folded drawing", () => {
  it("projects boundary arrows with distinct ports and restores originals in a local view", () => {
    const scene = foldScene(nodes, edges);
    expect(scene.nodes.map((n) => n.id)).toEqual([
      "app",
      "queue",
      "fold-checkout",
    ]);
    expect(scene.edges.map((e) => e.id)).toEqual(["post", "publish", "retry"]);
    expect(scene.edges[0]).toMatchObject({
      target: "fold-checkout",
      sourceHandle: "right",
    });
    expect(scene.edges[1].sourceHandle).not.toBe(scene.edges[2].sourceHandle);
    const open = foldScene(nodes, edges, new Map([["checkout", false]]));
    expect(open.edges).toBe(edges);
    expect(open.nodes).toBe(nodes);
    expect(open.edges[2]).toMatchObject({
      source: "api",
      target: "queue",
      sourceHandle: "right",
    });
    expect(readFold(nodes[1])).toEqual(fold);
  });
  it("moves every member by the same offset and round trips the real graph only", () => {
    const scene = foldScene(nodes, edges),
      card = scene.nodes[2];
    const changes = memberChanges(
      [
        {
          type: "dimensions",
          id: card.id,
          dimensions: { width: 220, height: 90 },
        },
        {
          type: "position",
          id: card.id,
          position: { x: card.position.x + 50, y: card.position.y - 35 },
        },
      ],
      scene,
    );
    expect(changes.map((c) => "id" in c && c.id)).toEqual(["api", "db"]);
    const moved = applyNodeChanges(changes, nodes);
    expect(moved.map((n) => n.position)).toEqual([
      { x: 0, y: 10 },
      { x: 370, y: -25 },
      { x: 650, y: -115 },
      { x: 930, y: 10 },
    ]);
    const saved = canvasSnapshotSyncSchema.parse({
      nodes: moved,
      edges,
      baseRevision: 1,
    });
    expect(saved.nodes[1].data.fold).toEqual(fold);
    expect(saved.edges).toEqual(edges);
    expect(foldScene(moved, edges).nodes[2].position).toEqual({
      x: card.position.x + 50,
      y: card.position.y - 35,
    });
  });
  it("leaves orphaned and malformed groups visible and excludes nested components", () => {
    const child = { ...nodes[1], parentId: "app" };
    for (const bad of [
      child,
      withFold(nodes[1]),
      withFold(nodes[1], { ...fold, closed: false }),
      withFold(nodes[1], { ...fold, label: "another stack" }),
      { ...nodes[1], data: { fold: { id: {} } } },
    ]) {
      expect(foldScene([nodes[0], bad, nodes[2]], []).stacks.size).toBe(0);
    }
    expect(canFold([child, nodes[0]], [child, nodes[0]])).toBe(false);
    expect(canFold(nodes, [nodes[0]])).toBe(false);
  });
  it("keeps copies independent and detects clashes only where members will land", () => {
    const copy = copyFoldIds(nodes, () => "second");
    expect(readFold(copy[1])?.id).toBe("second");
    expect(readFold(copy[2])?.id).toBe("second");
    expect(
      readFold(
        duplicateCanvasSubtrees(
          nodes,
          edges,
          ["api"],
          () => "clone",
          () => "new",
        ).nodes[0],
      ),
    ).toBeUndefined();
    const scene = foldScene(nodes, edges);
    const stack = scene.stacks.get("fold-checkout");
    if (!stack) throw Error("Missing stack");
    expect(overlaps(stack, scene.nodes)).toHaveLength(0);
    expect(overlaps(stack, [make("obstacle", 320)])).toHaveLength(1);
  });
  it("joins two stacks without creating a permanent edge between them", () => {
    const two = nodes.map((n) =>
      readFold(n) ? n : withFold(n, { ...fold, id: "other" }),
    );
    const scene = foldScene(two, edges);
    expect(scene.nodes).toHaveLength(2);
    expect(scene.edges[0]).toMatchObject({
      source: "fold-other",
      target: "fold-checkout",
    });
    expect(edges[0]).toMatchObject({ source: "app", target: "api" });
  });
});
