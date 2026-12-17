import type { Node, Edge } from "@xyflow/react";
import { getAbsoluteNodePosition } from "@/features/canvas/nodes/containment";
import { getNodeDimensions } from "@/features/canvas/nodes/node-geometry";
import {
  getNodeSize,
  NODE_DEFINITIONS,
} from "@/features/canvas/nodes/node-registry";
import { createConnections, type ConnectionPreset } from "./connection-styles";
import type { EdgeType } from "./canvas-settings";

export interface Step {
  target: { id: string } | { type: string; name: string };
  preset: ConnectionPreset;
  label: string;
}

function frame(node: Node, nodes: Node[]) {
  const { width, height } = getNodeDimensions(node);
  const { x, y } = getAbsoluteNodePosition(node, nodes);
  return { x, y, width, height, cx: x + width / 2, cy: y + height / 2 };
}

// New peers live on the board, even when the source is inside a container.
function placePeer(source: Node, nodes: Node[], width: number, height: number) {
  const start = frame(source, nodes);
  const obstacles = nodes
    .filter((node) => !node.parentId)
    .map((node) => frame(node, nodes));
  const x = start.x + start.width + 144;
  let y = start.cy - height / 2;
  const column = obstacles.filter(
    (box) => box.x < x + width + 32 && box.x + box.width + 32 > x,
  );
  for (const box of column.sort((a, b) => a.y - b.y)) {
    if (y + height + 40 <= box.y) break;
    y = Math.max(y, box.y + box.height + 40);
  }
  return { x, y };
}

export function connectStep(
  graph: { nodes: Node[]; edges: Edge[] },
  sourceId: string,
  step: Step,
  edgeType: EdgeType,
  dark: boolean,
  nextId: () => string,
) {
  const source = graph.nodes.find((n) => n.id === sourceId);
  if (!source) return null;
  const { target } = step;
  let destination: Node | undefined;
  if ("id" in target) {
    destination = graph.nodes.find((n) => n.id === target.id);
  } else {
    const definition = NODE_DEFINITIONS.find((d) => d.id === target.type);
    if (!definition?.palette) return null;
    const { w, h } = getNodeSize(target.type);
    const label = target.name.trim() || definition.palette.label;
    const width = Math.max(w, Math.min(320, 96 + label.length * 9));
    destination = {
      id: nextId(),
      type: target.type,
      width,
      height: h,
      position: placePeer(source, graph.nodes, width, h),
      data: {
        label,
        description: definition.description ?? "",
        category: definition.palette.category,
        tags: [],
      },
    };
  }
  if (!destination || destination.id === source.id) return null;
  const nodes = "id" in target ? graph.nodes : [...graph.nodes, destination];
  const a = frame(source, nodes),
    b = frame(destination, nodes);
  const dx = b.cx - a.cx,
    dy = b.cy - a.cy;
  const [from, to] =
    Math.abs(dx) >= Math.abs(dy)
      ? dx >= 0
        ? ["right", "left"]
        : ["left", "right"]
      : dy >= 0
        ? ["bottom", "top"]
        : ["top", "bottom"];
  const result = createConnections(
    graph.edges,
    {
      source: source.id,
      target: destination.id,
      sourceHandle: source.type === "junction" ? null : from,
      targetHandle: destination.type === "junction" ? null : to + "-target",
    },
    step.preset,
    edgeType,
    step.preset === "async" ? "dashed" : "solid",
    true,
    dark,
    nodes,
    nextId,
  );
  if (!result.added.length) return null;
  const label = step.label.trim();
  const edges = result.edges.map((edge) => {
    if (edge.id === result.added[0].id && label)
      return { ...edge, label, data: { ...edge.data, label } };
    return edge.selected ? { ...edge, selected: false } : edge;
  });
  const targetId = destination.id;
  return {
    targetId,
    edges,
    nodes: nodes.map((n) =>
      n.selected || n.id === targetId
        ? { ...n, selected: n.id === targetId }
        : n,
    ),
  };
}
