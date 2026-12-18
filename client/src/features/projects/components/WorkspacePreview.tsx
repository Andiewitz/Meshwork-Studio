import type { Node, Edge } from "@xyflow/react";
import React, { useEffect, useRef, useState } from "react";
import { useCanvas } from "@/features/canvas/persistence/use-canvas";
import { getAbsoluteNodePosition } from "@/features/canvas/nodes/containment";
import { getNodeDimensions } from "@/features/canvas/nodes/node-geometry";
import { nodePresentation } from "@/features/canvas/nodes/node-presentation";
import { CONTAINER_TYPES } from "@/features/canvas/nodes/node-registry";

function Diagram({ workspaceId }: { workspaceId: string }) {
  const { data, isError } = useCanvas(workspaceId);
  if (isError)
    return <span className="dash-empty-label">Preview unavailable</span>;
  if (!data)
    return (
      <div
        role="status"
        aria-label="Loading project preview"
        className="dash-skel h-1/2 w-2/3 motion-safe:animate-pulse"
      />
    );
  return <DiagramPreview data={data} />;
}

export function DiagramPreview({
  data,
  compact = false,
}: {
  data: { nodes: Node[]; edges: Edge[] };
  compact?: boolean;
}) {
  const nodes = data.nodes
    .filter(
      (node) =>
        Number.isFinite(node.position?.x) && Number.isFinite(node.position?.y),
    )
    .slice(0, 200);
  if (!nodes.length)
    return <span className="dash-empty-label">Empty canvas</span>;
  const frames = nodes.map((node) => ({
    node,
    ...getAbsoluteNodePosition(node, nodes),
    ...getNodeDimensions(node),
  }));
  const left = Math.min(...frames.map((f) => f.x));
  const top = Math.min(...frames.map((f) => f.y));
  const right = Math.max(...frames.map((f) => f.x + f.width));
  const bottom = Math.max(...frames.map((f) => f.y + f.height));
  const padding = compact
    ? 16
    : Math.max(right - left, bottom - top) * 0.12 + 24;
  const lineWidth = compact ? 6 : Math.max(2, padding / 20);
  const byId = new Map(frames.map((f) => [f.node.id, f]));
  return (
    <svg
      aria-hidden="true"
      className={compact ? "h-full w-full" : "dash-diagram h-full w-full p-4"}
      viewBox={`${left - padding} ${top - padding} ${right - left + padding * 2} ${bottom - top + padding * 2}`}
      preserveAspectRatio="xMidYMid meet"
    >
      {frames
        .filter(({ node }) => CONTAINER_TYPES.has(node.type || ""))
        .map(({ node, x, y, width, height }) => (
          <rect
            key={node.id}
            x={x}
            y={y}
            width={width}
            height={height}
            rx={Math.min(width, height) * 0.08}
            className="dashboard-preview-group"
            strokeWidth={lineWidth}
          />
        ))}
      {data.edges.slice(0, 400).map((edge) => {
        const source = byId.get(edge.source);
        const target = byId.get(edge.target);
        if (!source || !target) return null;
        return (
          <line
            key={edge.id}
            x1={source.x + source.width / 2}
            y1={source.y + source.height / 2}
            x2={target.x + target.width / 2}
            y2={target.y + target.height / 2}
            className="dashboard-preview-link"
            strokeWidth={lineWidth}
            strokeDasharray={edge.style?.strokeDasharray}
          />
        );
      })}
      {frames
        .filter(({ node }) => !CONTAINER_TYPES.has(node.type || ""))
        .map(({ node, x, y, width, height }) => {
          const { shape, layer } = nodePresentation(node.type || "");
          const strokeWidth = lineWidth;
          return (
            <g key={node.id}>
              <rect
                x={x}
                y={y}
                width={width}
                height={height}
                rx={
                  Math.min(width, height) *
                  (shape === "pill" ? 0.5 : shape === "database" ? 0.08 : 0.15)
                }
                className={`dashboard-preview-node dashboard-preview-${layer}`}
                strokeWidth={strokeWidth}
              />
              {shape === "database" && (
                <path
                  d={`M ${x} ${y + height * 0.17} Q ${x + width / 2} ${y + height * 0.32} ${x + width} ${y + height * 0.17}`}
                  className={`dashboard-preview-detail dashboard-preview-detail-${layer}`}
                  strokeWidth={strokeWidth}
                />
              )}
              {shape === "queue" && (
                <path
                  d={`M ${x + width * 0.08} ${y + height * 0.08} V ${y + height * 0.92} M ${x + width * 0.92} ${y + height * 0.08} V ${y + height * 0.92}`}
                  className={`dashboard-preview-detail dashboard-preview-detail-${layer}`}
                  strokeWidth={strokeWidth}
                />
              )}
            </g>
          );
        })}
    </svg>
  );
}

export function WorkspacePreview({ workspaceId }: { workspaceId: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!ref.current) return;
    if (typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: "150px" },
    );
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return (
    <div
      ref={ref}
      className="absolute inset-0 flex items-center justify-center"
    >
      {visible && <Diagram workspaceId={workspaceId} />}
    </div>
  );
}
