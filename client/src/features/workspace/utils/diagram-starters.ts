import type { Edge, Node } from "@xyflow/react";
import {
  getNodeSize,
  NODE_DEFINITIONS,
} from "@/features/canvas/nodes/node-registry";
import { createConnections } from "./connection-styles";

export type DiagramContext = "all" | "architecture" | "workflow" | "data";
export type DiagramStarter = Exclude<DiagramContext, "all"> | "orders";

export const DIAGRAM_CONTEXTS: { id: DiagramContext; label: string }[] = [
  { id: "all", label: "All nodes" },
  { id: "architecture", label: "Architecture" },
  { id: "workflow", label: "Workflow" },
  { id: "data", label: "Data pipeline" },
];

export const STARTER_RECOMMENDATIONS: Record<
  DiagramContext,
  readonly string[]
> = {
  all: [
    "server",
    "database",
    "gateway",
    "microservice",
    "cache",
    "loadBalancer",
  ],
  architecture: [
    "user",
    "gateway",
    "microservice",
    "database",
    "cache",
    "queue",
  ],
  workflow: [
    "user",
    "workflow-task",
    "workflow-decision",
    "workflow-event",
    "workflow-input",
    "workflow-output",
    "workflow-lane",
  ],
  data: [
    "data-source",
    "data-transform",
    "data-dataset",
    "data-model",
    "data-destination",
    "data-schedule",
  ],
};

export function canApplyDiagramStarter(
  graph: { nodes: readonly Node[]; edges: readonly Edge[] },
  state: {
    canEdit: boolean;
    conflict: boolean;
    ready: boolean;
    root: boolean;
    idle: boolean;
  },
): boolean {
  return (
    state.canEdit &&
    !state.conflict &&
    state.ready &&
    state.root &&
    state.idle &&
    graph.nodes.length === 0 &&
    graph.edges.length === 0
  );
}

const starterNodes: Record<
  DiagramStarter,
  readonly { type: string; label: string; description?: string }[]
> = {
  orders: [
    {
      type: "app",
      label: "Storefront",
      description:
        "The shopper submits a cart and delivery address at checkout.",
    },
    {
      type: "gateway",
      label: "Gateway",
      description:
        "The gateway forwards the checkout request to the Orders API.",
    },
    {
      type: "microservice",
      label: "Orders API",
      description:
        "The API saves the order in Postgres and publishes an event so fulfillment can run separately.",
    },
    {
      type: "database",
      label: "Postgres",
      description:
        "The order record gives the shopper and the fulfillment team a shared order ID.",
    },
    {
      type: "queue",
      label: "Order events",
      description:
        "The queue holds OrderPlaced events until a worker is ready to process them.",
    },
    {
      type: "worker",
      label: "Fulfillment",
      description:
        "A worker reads the order ID from the event and starts preparing the shipment.",
    },
  ],
  architecture: [
    { type: "user", label: "User" },
    { type: "microservice", label: "Service" },
    { type: "database", label: "Database" },
  ],
  workflow: [
    { type: "workflow-input", label: "Request" },
    { type: "workflow-task", label: "Review" },
    { type: "workflow-decision", label: "Decision" },
    { type: "workflow-output", label: "Outcome" },
    { type: "workflow-output", label: "Alternative outcome" },
  ],
  data: [
    { type: "data-source", label: "Data source" },
    { type: "data-transform", label: "Transform" },
    { type: "data-dataset", label: "Dataset" },
    { type: "data-destination", label: "Destination" },
  ],
};

/** Build an editable graph; callers must check that the target canvas is empty. */
export function createDiagramStarter(
  kind: DiagramStarter,
  origin: { x: number; y: number },
  nextId: () => string,
  dark: boolean,
): { nodes: Node[]; edges: Edge[] } {
  const source =
    kind === "workflow"
      ? starterNodes.workflow.slice(0, 4)
      : starterNodes[kind];
  const nodes = source.map((item, index): Node => {
    const size = getNodeSize(item.type);
    const definition = NODE_DEFINITIONS.find((entry) => entry.id === item.type);
    if (!definition) throw new Error(`Unknown starter node type: ${item.type}`);
    const centerY =
      kind === "orders"
        ? [0, 0, 0, -114, 114, 114][index]
        : kind === "workflow" && index === 3
          ? -90
          : 0;
    return {
      id: nextId(),
      type: item.type,
      position: {
        x:
          origin.x +
          (kind === "orders"
            ? [0, 320, 640, 960, 960, 1280][index]
            : index * 280),
        y: origin.y + 48 + centerY - size.h / 2,
      },
      width: Math.max(size.w, 96 + item.label.length * 9),
      height: size.h,
      data: {
        label: item.label,
        category: definition.palette?.category ?? "Core",
        description: item.description ?? definition.description ?? "",
        tags: [],
      },
    };
  });
  let edges: Edge[] = [];
  if (kind === "orders") {
    const links = [
      [0, 1, "HTTPS", "primary"],
      [1, 2, "POST /orders", "primary"],
      [2, 3, "INSERT", "sync"],
      [2, 4, "OrderPlaced", "async"],
      [4, 5, "Consume", "async"],
    ] as const;
    for (const [from, to, label, preset] of links) {
      const result = createConnections(
        edges,
        {
          source: nodes[from].id,
          target: nodes[to].id,
          sourceHandle: to === 3 ? "top" : to === 4 ? "bottom" : "right",
          targetHandle: "left-target",
        },
        preset,
        "smoothstep",
        preset === "async" ? "dashed" : "solid",
        true,
        dark,
        nodes,
        nextId,
      );
      const [edge] = result.added;
      edges.push({ ...edge, label, data: { ...edge.data, label } });
    }
    return { nodes, edges };
  }
  for (let index = 0; index < nodes.length - 1; index++) {
    const result = createConnections(
      edges,
      {
        source: nodes[index].id,
        target: nodes[index + 1].id,
        sourceHandle: "right",
        targetHandle: "left-target",
      },
      "sync",
      "step",
      "solid",
      true,
      dark,
      nodes,
      nextId,
    );
    if (result.added.length !== 1)
      throw new Error("Could not connect starter nodes.");
    edges = result.edges.map((edge) => {
      const data = { ...edge.data };
      delete data.connectionKind;
      return { ...edge, data };
    });
  }
  if (kind === "workflow") {
    const decision = nodes[2];
    const outcome = nodes[3];
    outcome.data.label = "Approved";
    const alternative: Node = {
      ...outcome,
      id: nextId(),
      position: { x: outcome.position.x, y: outcome.position.y + 180 },
      data: { ...outcome.data, label: "Revise" },
    };
    nodes.push(alternative);
    const previous = edges.pop();
    if (!previous) throw new Error("Could not build workflow starter.");
    const connect = (target: Node, label: string): Edge => ({
      ...previous,
      id: nextId(),
      source: decision.id,
      target: target.id,
      label,
      data: { ...previous.data, label },
    });
    edges.push(connect(outcome, "Yes"), connect(alternative, "No"));
  }
  return { nodes, edges };
}
