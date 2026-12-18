/**
 * Sketch connector for React Flow (R-10, plan D3).
 *
 * Geometry comes from `Sketch.connector` (Appendix B, verbatim): a pencil line
 * tapering to zero wobble at both anchors, a second lighter pass, an open
 * asymmetric two-stroke arrowhead and a source dot. Anchors are the React Flow
 * handle positions (`sourceX/Y`, `targetX/Y`) plus the handle sides — never
 * recomputed from node positions, so nesting and junction nodes keep working.
 *
 * Preserve the saved routing and interaction path while using the same pencil
 * strokes, open heads and paper labels for every editor connector.
 */
import React, { useMemo } from "react";
import {
  BaseEdge,
  EdgeLabelRenderer,
  getSmoothStepPath,
  Position,
  useStore,
  type EdgeProps,
} from "@xyflow/react";
import { Sketch } from "@/lib/sketch/sketch";
import { getSketchiness, useSketchiness } from "@/lib/sketch/sketch-settings";

type ConnectorSide = "l" | "r" | "t" | "b";

const SIDES: Record<string, ConnectorSide> = {
  l: "l",
  left: "l",
  r: "r",
  right: "r",
  t: "t",
  top: "t",
  b: "b",
  bottom: "b",
};

/** Handle id → side. Ids look like `top`, `top-target`, `bottom-source`. */
export function sideFromHandle(
  handle: string | null | undefined,
): ConnectorSide | undefined {
  if (!handle) return undefined;
  const [first] = handle.split("-");
  return SIDES[first];
}

function positionSide(position: Position | undefined): ConnectorSide {
  switch (position) {
    case Position.Left:
      return "l";
    case Position.Right:
      return "r";
    case Position.Top:
      return "t";
    default:
      return "b";
  }
}

/**
 * Is this edge dashed in Sketch terms? Only where existing data already means
 * async/dashed (R-10): the `async` preset, a dashed/dotted style, or a
 * `stream` connection kind.
 */
export function sketchEdgeDashed(data: unknown, style: unknown): boolean {
  const d = (data ?? {}) as Record<string, unknown>;
  const s = (style ?? {}) as Record<string, unknown>;
  const kind = typeof d.connectionKind === "string" ? d.connectionKind : "";
  const dash = typeof s.strokeDasharray === "string" ? s.strokeDasharray : "";
  return (
    kind === "async" ||
    kind === "stream" ||
    dash === "8 6" ||
    dash === "2 5" ||
    dash === "11 9"
  );
}

export function SketchEdge({
  id,
  type,
  data,
  label,
  labelStyle,
  labelShowBg,
  labelBgStyle,
  labelBgPadding,
  labelBgBorderRadius,
  markerEnd,
  style,
  selected,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  sourceHandleId,
  targetHandleId,
  source,
  target,
}: EdgeProps) {
  // Recompute when K changes; seeds stay identical so shapes keep identity.
  useSketchiness();
  const k = getSketchiness();

  // Hot = the edge itself or either endpoint node is selected (R-10).
  const endpointSelected = useStore(
    (state) =>
      Boolean(state.nodeLookup.get(source)?.selected) ||
      Boolean(state.nodeLookup.get(target)?.selected),
  );
  const hot = (selected ?? false) || endpointSelected;
  const dashed = sketchEdgeDashed(data, style);
  const hasArrow = markerEnd != null && markerEnd !== "";

  const geom = useMemo(() => {
    const sa = sideFromHandle(sourceHandleId) ?? positionSide(sourcePosition);
    const sb = sideFromHandle(targetHandleId) ?? positionSide(targetPosition);
    const c = Sketch.connector(
      [sourceX, sourceY],
      sa,
      [targetX, targetY],
      sb,
      `edge:${id}`,
      { straight: type === "straight" ? 1 : 0 },
    );
    if (type === "step" || type === "smoothstep") {
      const [d, lx, ly] = getSmoothStepPath({
        sourceX,
        sourceY,
        sourcePosition,
        targetX,
        targetY,
        targetPosition,
        borderRadius: type === "step" ? 0 : 12,
      });
      return { c: { ...c, d }, lx, ly };
    }
    return { c, lx: c.middle[0], ly: c.middle[1] };
    // `k` is read via getSketchiness() inside Sketch.connector; listing it
    // forces a same-seed recompute at the new amplitude.
  }, [
    id,
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
    sourceHandleId,
    targetHandleId,
    type,
    k,
  ]);

  // Old saved presets contain fixed light/dark colors. Adapt those to the
  // current paper, while keeping strokes explicitly chosen by the author.
  const stroke = style?.stroke;
  const ink = hot
    ? undefined
    : stroke === "#1455b8" || stroke === "#75b2ff"
      ? "var(--connector-selection)"
      : stroke === "#46566a" || stroke === "#a8b6c8"
        ? undefined
        : stroke;
  const groupClass = `edge${dashed ? " is-dashed" : ""}${!hasArrow ? " no-arrow" : ""}${hot ? " is-hot" : ""}`;

  return (
    <>
      {/* Invisible interaction path (click/select/delete); the visible
          pencil strokes below carry pointerEvents:none. */}
      <BaseEdge id={id} path={geom.c.d} style={{ opacity: 0 }} />
      <g className={`${groupClass} pointer-events-none`} aria-hidden="true">
        <path
          d={geom.c.d}
          className="line2"
          style={{ stroke: ink, strokeDasharray: style?.strokeDasharray }}
        />
        <path
          d={geom.c.d}
          className="line"
          style={{
            stroke: ink,
            strokeDasharray: style?.strokeDasharray,
            strokeWidth: hot ? undefined : style?.strokeWidth,
          }}
        />
        {hasArrow && (
          <path
            d={geom.c.head}
            className="line head"
            style={{ stroke: ink, strokeDasharray: "none" }}
          />
        )}
        <circle
          cx={geom.c.start.x}
          cy={geom.c.start.y}
          r={3.2}
          className="dot-start"
          style={{ fill: ink }}
        />
      </g>
      {label ? (
        <EdgeLabelRenderer>
          <div
            className="nodrag nopan"
            style={{
              position: "absolute",
              transform: `translate(-50%, -50%) translate(${geom.lx}px,${geom.ly}px)`,
              pointerEvents: "none",
              background:
                labelShowBg === false ? undefined : "var(--paper-top)",
              padding: "2px 6px",
              borderRadius: 5,
              font: "600 12px/16px var(--font-hand)",
              color: "var(--ink)",
              whiteSpace: "nowrap",
              ...(labelShowBg && labelBgStyle
                ? {
                    background: labelBgStyle?.fill,
                    padding: labelBgPadding
                      ? `${labelBgPadding[1]}px ${labelBgPadding[0]}px`
                      : undefined,
                    borderRadius: labelBgBorderRadius,
                  }
                : {}),
              ...labelStyle,
            }}
          >
            {label}
          </div>
        </EdgeLabelRenderer>
      ) : null}
    </>
  );
}

export const edgeTypes = {
  sketch: SketchEdge,
  default: SketchEdge,
  straight: SketchEdge,
  step: SketchEdge,
  smoothstep: SketchEdge,
};
