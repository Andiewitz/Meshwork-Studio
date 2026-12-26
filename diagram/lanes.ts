import type { Edge, Node } from "@xyflow/react";
import { getNodeDimensions } from "./node-geometry";

/** Allocate separate ports for parallel messages without rerouting hand-drawn edges. */
export function routeMessages(
  nodes: Node[],
  edges: Edge[],
  added: Set<string>,
) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const lanes = new Map<string, Set<string>>();
  return edges.map((edge) => {
    const key = JSON.stringify([edge.source, edge.target].sort());
    const used = lanes.get(key) ?? new Set<string>();
    lanes.set(key, used);
    const source = byId.get(edge.source),
      target = byId.get(edge.target);
    if (
      !source ||
      !target ||
      source.type === "junction" ||
      target.type === "junction"
    )
      return edge;
    const a = getNodeDimensions(source),
      b = getNodeDimensions(target);
    const vertical =
      source.parentId === target.parentId &&
      Math.abs(
        source.position.y + a.height / 2 - target.position.y - b.height / 2,
      ) >
        Math.abs(
          source.position.x + a.width / 2 - target.position.x - b.width / 2,
        );
    const lane =
      edge.sourceHandle && edge.targetHandle === edge.sourceHandle + "-target"
        ? edge.sourceHandle
        : "direct";
    if (used.size && added.has(edge.id)) {
      const side = (vertical ? ["right", "left"] : ["bottom", "top"]).find(
        (x) => !used.has(x),
      );
      if (side) {
        used.add(side);
        return { ...edge, sourceHandle: side, targetHandle: side + "-target" };
      }
    }
    if (
      !used.size &&
      added.has(edge.id) &&
      vertical &&
      edge.sourceHandle === "right" &&
      edge.targetHandle === "left-target"
    ) {
      used.add("direct");
      return source.position.y < target.position.y
        ? { ...edge, sourceHandle: "bottom", targetHandle: "top-target" }
        : { ...edge, sourceHandle: "top", targetHandle: "bottom-target" };
    }
    used.add(lane);
    return edge;
  });
}
