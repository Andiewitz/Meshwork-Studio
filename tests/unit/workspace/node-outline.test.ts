import { it, expect } from "vitest";
import { NODE_DEFINITIONS } from "@/features/canvas/nodes/node-registry";
import { nodeOutline } from "@/features/canvas/nodes/node-outline";
import { nodePresentation } from "@/features/canvas/nodes/node-presentation";

it("keeps the catalog's pencil outlines stable at default and minimum sizes", () => {
  const shapes = new Set();
  for (const { id, size, palette } of NODE_DEFINITIONS) {
    if (!palette) continue;
    const { shape } = nodePresentation(id);
    shapes.add(shape);
    for (const { w, h } of [size, { w: 96, h: 48 }]) {
      const draw = () => nodeOutline(shape, w, h, id, 12, 1);
      const outline = draw();
      expect(outline).toEqual(draw());
      expect(outline.fill).toMatch(/^M/);
      expect(Object.values(outline).join(" ")).not.toMatch(
        /NaN|Infinity|undefined/,
      );
    }
  }
  expect(shapes.size).toBeGreaterThanOrEqual(13);
});
