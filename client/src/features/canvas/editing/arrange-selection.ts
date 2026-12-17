import type { Node } from "@xyflow/react";
import { getNodeDimensions } from "../nodes/node-geometry";

export const selectionActions = {
  row: "Align centers in a row",
  column: "Align centers in a column",
  horizontal: "Space evenly across",
  vertical: "Space evenly down",
  snap: "Snap to grid",
};
export type SelectionAction = keyof typeof selectionActions;

/** Work in a single coordinate space. Never resize nodes to snap their origins. */
export function arrangeSelection(
  nodes: Node[],
  selection: Node[],
  action: SelectionAction,
  grid: number,
) {
  const first = selection.at(0);
  if (!first || selection.some((n) => n.parentId !== first.parentId))
    return nodes;
  const positions = new Map<string, Node["position"]>();
  const snap = (n: number) => Math.round(n / grid) * grid;
  if (action === "snap") {
    for (const n of selection)
      positions.set(n.id, { x: snap(n.position.x), y: snap(n.position.y) });
  } else {
    const axis = action === "column" || action === "horizontal" ? "x" : "y";
    const length = (n: Node) =>
      getNodeDimensions(n)[axis === "x" ? "width" : "height"];
    const set = (n: Node, value: number) =>
      positions.set(n.id, { ...n.position, [axis]: value });
    if (action === "row" || action === "column") {
      const center = first.position[axis] + length(first) / 2;
      for (const n of selection) set(n, center - length(n) / 2);
    } else {
      if (selection.length < 3) return nodes;
      const sorted = [...selection].sort(
        (a, b) => a.position[axis] - b.position[axis],
      );
      const last = sorted[sorted.length - 1];
      let cursor = sorted[0].position[axis];
      const free =
        last.position[axis] +
        length(last) -
        cursor -
        sorted.reduce((sum, n) => sum + length(n), 0);
      const gap = free >= 0 ? free / (sorted.length - 1) : grid;
      for (const n of sorted) {
        set(n, cursor);
        cursor += length(n) + gap;
      }
    }
  }
  const next = nodes.map((n) => {
    const position = positions.get(n.id);
    return position &&
      (position.x !== n.position.x || position.y !== n.position.y)
      ? { ...n, position }
      : n;
  });
  return next.some((n, i) => nodes[i] !== n) ? next : nodes;
}
