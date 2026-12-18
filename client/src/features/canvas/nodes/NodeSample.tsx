import { memo } from "react";
import { nodePresentation, sketchCategory } from "./node-presentation";
import { nodeGlyph } from "./node-glyph";
import { nodeOutline } from "./node-outline";
import { CONTAINER_TYPES } from "./node-registry";
import { useSketchiness, getSketchiness } from "@/lib/sketch/sketch-settings";
import "./node-sample.css";

/** Same pencil geometry as the canvas, drawn at a fixed scale for the library. */
export const NodeSample = memo(function NodeSample({ type }: { type: string }) {
  useSketchiness();
  const { shape } = nodePresentation(type);
  const Icon = nodeGlyph(type);
  const dashed = shape === "external" || CONTAINER_TYPES.has(type);
  const outline = nodeOutline(
    shape,
    112,
    72,
    type,
    shape === "pill" ? 36 : 13,
    getSketchiness(),
    dashed,
  );
  return (
    <span className="mw-node-sample" aria-hidden="true" data-shape={shape}>
      <svg className="mw-sample-paper" viewBox="-3 -3 118 78">
        <path
          d={outline.fill}
          stroke="none"
          fill={`var(--wash-${sketchCategory(type)})`}
        />
        <g strokeDasharray={dashed ? "9 7" : undefined}>
          <path d={outline.a} strokeWidth="2.6" />
          <path d={outline.b} strokeWidth="1.6" opacity=".5" />
        </g>
        {outline.detail && <path d={outline.detail} strokeWidth="2.4" />}
      </svg>
      <Icon className="mw-sample-glyph" />
    </span>
  );
});
