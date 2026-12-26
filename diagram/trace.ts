import { z } from "zod";
import type { Graph } from "./patch";
import { DiagramError } from "./patch";

export const traversal = z.strictObject({
  ids: z.array(z.string().min(1).max(200)).min(1).max(20),
  direction: z.enum(["in", "out", "both"]).default("out"),
  depth: z.number().int().min(0).max(8).default(3),
  limit: z.number().int().min(1).max(100).default(40),
});

/** Breadth first traversal. Paths contain edge IDs so parallel messages survive. */
export function traceFlow(graph: Graph, raw: z.input<typeof traversal>) {
  const { ids, direction, depth, limit } = traversal.parse(raw);
  const all = new Map(graph.nodes.map((n) => [n.id, n]));
  const adjacency = new Map<string, Graph["edges"]>();
  for (const edge of graph.edges) {
    for (const id of new Set([edge.source, edge.target])) {
      const list = adjacency.get(id) ?? [];
      list.push(edge);
      adjacency.set(id, list);
    }
  }
  const seen = new Set<string>(),
    boundary = new Set<string>();
  const queue: { id: string; path: string[]; ancestors: string[] }[] = [];
  const paths: { id: string; edges: string[]; cycle: boolean }[] = [];
  const edges = new Map<string, Graph["edges"][number]>();
  let truncated = false;
  for (const id of new Set(ids)) {
    if (!all.has(id))
      throw new DiagramError("Select an existing node.", "unknown_target", [
        id,
      ]);
    if (seen.size >= limit) {
      truncated = true;
      break;
    }
    seen.add(id);
    queue.push({ id, path: [], ancestors: [id] });
  }
  for (const { id, path, ancestors } of queue) {
    for (const e of adjacency.get(id) ?? []) {
      const forward = e.source === id;
      if (
        (forward && direction === "in") ||
        (!forward && direction === "out") ||
        edges.has(e.id)
      )
        continue;
      const next = forward ? e.target : e.source;
      if (
        path.length >= depth ||
        edges.size >= limit * 2 ||
        (!seen.has(next) && seen.size >= limit) ||
        !all.has(next)
      ) {
        boundary.add(id);
        truncated = true;
        break;
      }
      edges.set(e.id, e);
      const step = [...path, e.id];
      paths.push({ id: next, edges: step, cycle: ancestors.includes(next) });
      if (!seen.has(next)) {
        seen.add(next);
        queue.push({ id: next, path: step, ancestors: [...ancestors, next] });
      }
    }
  }
  const nodes = Array.from(seen, (id) => {
    const n = all.get(id)!;
    return {
      id,
      type: n.type,
      label: String(n.data.label ?? id).slice(0, 200),
      parentId: n.parentId,
    };
  });
  return {
    basis: "canvas" as const,
    revision: graph.revision,
    direction,
    nodes,
    edges: Array.from(edges.values(), (e) => ({
      id: e.id,
      source: e.source,
      target: e.target,
      label: String(e.label ?? e.data?.label ?? "").slice(0, 200),
      kind: e.data?.connectionKind,
      protocol: e.data?.protocol,
    })),
    paths,
    boundary: [...boundary],
    truncated,
  };
}
