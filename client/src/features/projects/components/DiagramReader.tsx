import {
  ReactFlow,
  Background,
  Controls,
  Position,
  MarkerType,
  Handle,
  type NodeProps,
  type Node,
  type Edge,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  Boxes,
  Database,
  Monitor,
  Waypoints,
  Cloud,
  Layers,
} from "lucide-react";
import { nodePresentation } from "@/features/canvas/nodes/node-presentation";
import { CONTAINER_TYPES } from "@/features/canvas/nodes/node-registry";

function Card({ data }: NodeProps) {
  const type = String(data.kind);
  const group = CONTAINER_TYPES.has(type);
  const { layer } = nodePresentation(type);
  const Icon = {
    client: Monitor,
    data: Database,
    async: Layers,
    compute: Boxes,
    edge: Waypoints,
    external: Cloud,
    other: Boxes,
  }[layer];
  return (
    <div
      className={
        "flex h-full w-full gap-2 rounded-2xl border-2 p-2 text-[var(--ink)] " +
        (group
          ? "items-start bg-[var(--well)]/20"
          : "items-center bg-[var(--paper-top)] shadow-sm")
      }
      style={{ borderColor: "var(--paper-line)" }}
    >
      <Icon
        className="shrink-0"
        size={21}
        color={
          layer === "data"
            ? "#0d9488"
            : layer === "async"
              ? "#d97706"
              : "#5085e1"
        }
      />
      <div className="min-w-0 leading-tight">
        <div
          className="line-clamp-2 break-words text-sm font-semibold"
          title={String(data.label)}
        >
          {String(data.label)}
        </div>
        <div className="truncate text-xs opacity-70">{type}</div>
      </div>
      {Object.values(Position).map((side) => (
        <span key={side}>
          <Handle
            type="source"
            position={side}
            id={side}
            className="opacity-0"
          />
          <Handle
            type="target"
            position={side}
            id={side + "-target"}
            className="opacity-0"
          />
        </span>
      ))}
    </div>
  );
}
const nodeTypes = { card: Card };

export function DiagramReader({
  nodes,
  edges,
}: {
  nodes: Node[];
  edges: Edge[];
}) {
  const viewNodes = nodes.map((n) => ({
    ...n,
    type: "card",
    width: n.width ?? 180,
    height: n.height ?? 78,
    data: { label: n.data.label ?? n.type, kind: n.type ?? "component" },
  }));
  const viewEdges = edges.map((e) => {
    const stroke = e.data?.connectionKind === "primary" ? "#3b82f6" : "#8496ad";
    return {
      ...e,
      type: "default",
      sourceHandle: e.sourceHandle ?? "right",
      targetHandle: e.targetHandle ?? "left-target",
      label: e.label ?? (typeof e.data?.label === "string" ? e.data.label : ""),
      labelStyle: { fill: "var(--ink)", fontSize: 13 },
      labelBgStyle: { fill: "var(--paper-top)" },
      style: {
        stroke,
        strokeWidth: 2,
        strokeDasharray: e.style?.strokeDasharray,
      },
      markerEnd: e.markerEnd
        ? { type: MarkerType.ArrowClosed, color: stroke }
        : undefined,
    };
  });
  return (
    <ReactFlow
      nodes={viewNodes}
      edges={viewEdges}
      nodeTypes={nodeTypes}
      minZoom={0.03}
      fitView
      fitViewOptions={{ padding: 0.14, maxZoom: 1.1 }}
      nodesDraggable={false}
      nodesConnectable={false}
      elementsSelectable={false}
      deleteKeyCode={null}
      zoomOnScroll={false}
      preventScrolling={false}
    >
      <Background color="var(--ink-off)" gap={24} size={0.65} />
      <Controls showInteractive={false} />
    </ReactFlow>
  );
}
