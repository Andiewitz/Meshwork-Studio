import type { Edge, Node, EdgeChange, NodeChange } from "@xyflow/react";

/** Selection is private editor state, never a change to the shared document. */
export function withoutSelection<T extends Node | Edge>(item: T): T {
  if (item.selected === undefined) return item;
  const copy = { ...item };
  delete copy.selected;
  return copy;
}

export function documentGraph(graph: { nodes: Node[]; edges: Edge[] }) {
  if (
    !graph.nodes.some((n) => n.selected !== undefined) &&
    !graph.edges.some((e) => e.selected !== undefined)
  )
    return graph;
  return {
    nodes: graph.nodes.map(withoutSelection),
    edges: graph.edges.map(withoutSelection),
  };
}

/** Older peers may still send selected items and explicit selection changes. */
export function localizeChanges<T extends NodeChange | EdgeChange>(
  changes: T[],
  current: (Node | Edge)[],
): T[] {
  const selected = new Set(
    current.filter((item) => item.selected).map((item) => item.id),
  );
  return changes
    .filter((change) => change.type !== "select")
    .map((change) => {
      if (change.type !== "replace" && change.type !== "add") return change;
      return {
        ...change,
        item: {
          ...change.item,
          selected: change.type === "replace" && selected.has(change.id),
        },
      };
    });
}
