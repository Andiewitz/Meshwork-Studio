import { routeMessages } from "./lanes";
import type { Edge, Node } from "@xyflow/react";
import { canvasSnapshotSyncSchema } from "../server/shared/canvas";
import { CONTAINER_TYPES, resolveNodeType } from "./node-registry";

export interface Graph {
  nodes: Node[];
  edges: Edge[];
  revision: number;
}

export type DiagramOperation =
  | { op: "add"; node: Node }
  | { op: "update"; node: Node }
  | { op: "layout"; id: string; position: Node["position"] }
  | { op: "remove"; id: string }
  | { op: "connect"; edge: Edge }
  | { op: "disconnect"; id: string };

export interface DiagramPatch {
  version: 1;
  baseRevision: number;
  operations: DiagramOperation[];
}

export interface PatchScope {
  nodeIds: string[];
  edgeIds: string[];
}

export class DiagramError extends Error {
  constructor(
    message: string,
    readonly rule = "invalid_input",
    readonly ids: string[] = [],
  ) {
    super(message);
  }
  get diagnostic() {
    return {
      rule: this.rule,
      severity: "error" as const,
      ids: this.ids,
      correction: this.message,
    };
  }
}

function diff<T extends { id: string }>(before: T[], after: T[]) {
  const old = new Map(before.map((item) => [item.id, item]));
  const next = new Set(after.map((item) => item.id));
  return {
    added: after.filter((item) => !old.has(item.id)),
    changed: after.filter((item) => {
      const original = old.get(item.id);
      return (
        original &&
        original !== item &&
        JSON.stringify(original) !== JSON.stringify(item)
      );
    }),
    removed: before.filter((item) => !next.has(item.id)),
  };
}

type Drawing = Pick<Graph, "nodes" | "edges">;
export function graphDiff(before: Drawing, after: Drawing) {
  return {
    nodes: diff(before.nodes, after.nodes),
    edges: diff(before.edges, after.edges),
  };
}

// Adapters supply native rendering and layout fields. Keep the patch independent
// of React, MCP, and the model's wire format. Replacements retain input order.
export function patchFromDrawing(
  before: Graph,
  after: Drawing,
  baseRevision: number,
  mode: "edit" | "replace" | "layout" = "edit",
): DiagramPatch {
  for (const items of [after.nodes, after.edges]) {
    const ids = new Set<string>();
    for (const { id } of items) {
      if (ids.has(id))
        throw new DiagramError("Use unique item IDs.", "duplicate_id", [id]);
      ids.add(id);
    }
  }
  const { nodes, edges } = graphDiff(before, after);
  const operations: DiagramOperation[] = [];
  const replace = mode === "replace";
  if (!replace && edges.changed.length)
    throw new DiagramError(
      "Disconnect a changed connection before reconnecting it.",
      "unsupported_edit",
      edges.changed.map((e) => e.id),
    );
  for (const edge of replace ? before.edges : edges.removed)
    operations.push({ op: "disconnect", id: edge.id });
  for (const node of replace ? before.nodes : nodes.removed)
    operations.push({ op: "remove", id: node.id });
  if (!replace)
    for (const node of nodes.changed) {
      operations.push(
        mode === "layout"
          ? { op: "layout", id: node.id, position: node.position }
          : { op: "update", node },
      );
    }
  for (const node of replace ? after.nodes : nodes.added)
    operations.push({ op: "add", node });
  for (const edge of replace ? after.edges : edges.added)
    operations.push({ op: "connect", edge });
  return { version: 1, baseRevision, operations };
}

function canonicalNode(node: Node): Node {
  const { type, originalType } = resolveNodeType(node.type);
  return type === node.type
    ? node
    : {
        ...node,
        type,
        data: { ...node.data, ...(originalType ? { originalType } : {}) },
      };
}

function canonicalEdge(edge: Edge): Edge {
  const kind = edge.data?.connectionKind ?? "sync";
  if (
    typeof kind !== "string" ||
    !["sync", "async", "primary", "stream"].includes(kind)
  )
    throw new DiagramError(
      "Choose a supported connection kind.",
      "connection_kind",
      [edge.id],
    );
  if (edge.source === edge.target)
    throw new DiagramError(
      "Use distinct endpoints for a connection.",
      "self_edge",
      [edge.id],
    );
  return { ...edge, data: { ...edge.data, connectionKind: kind } };
}

/** Compile against one saved revision. The caller still owns the conditional save. */
export function compilePatch(
  before: Graph,
  patch: DiagramPatch,
  scope?: PatchScope,
) {
  if (patch.version !== 1)
    throw new DiagramError("Use patch version 1.", "version");
  if (before.revision !== patch.baseRevision)
    throw new DiagramError(
      "Canvas changed. Read it again before editing.",
      "stale_revision",
    );
  const nodes = new Map(before.nodes.map((node) => [node.id, node]));
  const edges = new Map(before.edges.map((edge) => [edge.id, edge]));
  const nodeScope = new Set(scope?.nodeIds);
  const edgeScope = new Set(scope?.edgeIds);
  const removed = new Set<string>();
  const connected = new Set<string>();
  for (const change of patch.operations) {
    const id =
      "node" in change
        ? change.node.id
        : "edge" in change
          ? change.edge.id
          : change.id;
    const connection = change.op === "connect" || change.op === "disconnect";
    if (
      scope &&
      (change.op === "add" ||
        change.op === "connect" ||
        !(connection ? edgeScope : nodeScope).has(id))
    )
      throw new DiagramError(
        "Select all affected items before editing.",
        "selection",
        [id],
      );
    if (change.op === "add" || change.op === "connect") {
      if (nodes.has(id) || edges.has(id))
        throw new DiagramError("Use an unused ID.", "duplicate_id", [id]);
    } else if (!(connection ? edges : nodes).has(id)) {
      throw new DiagramError("Use an existing target.", "unknown_target", [id]);
    }
    switch (change.op) {
      case "add":
        nodes.set(id, canonicalNode(change.node));
        break;
      case "update": {
        const old = nodes.get(id)!;
        nodes.set(
          id,
          canonicalNode({
            ...old,
            ...change.node,
            data: { ...old.data, ...change.node.data },
          }),
        );
        break;
      }
      case "layout":
        nodes.set(id, { ...nodes.get(id)!, position: change.position });
        break;
      case "remove":
        nodes.delete(id);
        removed.add(id);
        break;
      case "connect":
        connected.add(id);
        edges.set(id, canonicalEdge(change.edge));
        break;
      case "disconnect":
        edges.delete(id);
        break;
      default:
        throw new DiagramError(
          "Choose a supported operation.",
          "unsupported_operation",
        );
    }
  }
  const graph = {
    nodes: [...nodes.values()],
    edges: [...edges.values()],
    revision: before.revision,
  };
  if (connected.size)
    graph.edges = routeMessages(graph.nodes, graph.edges, connected);
  const changes = graphDiff(before, graph);
  const touched = new Set(
    [...changes.nodes.added, ...changes.nodes.changed].map((n) => n.id),
  );
  for (const node of graph.nodes) {
    if (
      !node.parentId ||
      !(
        touched.has(node.id) ||
        touched.has(node.parentId) ||
        removed.has(node.parentId)
      )
    )
      continue;
    const parent = nodes.get(node.parentId);
    if (!parent || !CONTAINER_TYPES.has(resolveNodeType(parent.type).type))
      throw new DiagramError(
        "Choose an existing container as parent.",
        "invalid_parent",
        [node.id, node.parentId],
      );
  }
  const snapshot = {
    nodes: graph.nodes,
    edges: graph.edges,
    baseRevision: before.revision,
  };
  const validation = canvasSnapshotSyncSchema.safeParse(snapshot);
  if (!validation.success) {
    // An unchanged legacy issue may move to a different array index after an edit.
    const prior = canvasSnapshotSyncSchema.safeParse({
      nodes: before.nodes,
      edges: before.edges,
      baseRevision: before.revision,
    });
    const oldIssues = prior.error?.issues ?? [];
    for (const issue of validation.error.issues) {
      const [collection, index] = issue.path;
      const item =
        typeof index === "number" &&
        (collection === "nodes" || collection === "edges")
          ? graph[collection][index]
          : undefined;
      if (
        item &&
        oldIssues.some(
          (old) =>
            old.message === issue.message &&
            old.path[0] === collection &&
            (collection === "nodes" || collection === "edges") &&
            before[collection][Number(old.path[1])] === item,
        )
      )
        continue;
      throw new DiagramError(
        issue.message,
        "invalid_graph",
        item ? [item.id] : [],
      );
    }
  }
  return { graph, changes };
}
