import type { Node, XYPosition } from "@xyflow/react";
import { getNodeDimensions } from "./node-geometry";
import { CONTAINER_TYPES } from "./node-registry";

/** A right-click is an explicit location. Toolbar inserts start at the
 * canvas center and look for the closest clear row in that column. */
export function catalogPosition(
  point: XYPosition,
  size: { width: number; height: number },
  nodes: Node[],
  grid: number,
  center: boolean,
) {
  const snap = (value: number) => Math.round(value / grid) * grid;
  if (!center) return { x: snap(point.x), y: snap(point.y) };
  const x = snap(point.x - size.width / 2),
    y = snap(point.y - size.height / 2);
  const spans = nodes
    .filter(
      (n) => !n.hidden && !n.parentId && !CONTAINER_TYPES.has(n.type ?? ""),
    )
    .flatMap((n) => {
      const { width, height } = getNodeDimensions(n);
      if (n.position.x >= x + size.width + 16 || n.position.x + width + 16 <= x)
        return [];
      return [
        {
          start: n.position.y - 16 - size.height,
          end: n.position.y + height + 16,
        },
      ];
    })
    .sort((a, b) => a.start - b.start);
  let below = y,
    above = y;
  for (const span of spans)
    if (below > span.start && below < span.end)
      below = Math.ceil(span.end / grid) * grid;
  for (const span of spans.reverse())
    if (above > span.start && above < span.end)
      above = Math.floor(span.start / grid) * grid;
  return { x, y: below - y <= y - above ? below : above };
}
