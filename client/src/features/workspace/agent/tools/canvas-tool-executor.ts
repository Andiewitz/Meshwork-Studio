import type { Node, Edge } from "@xyflow/react";
import {
  compilePatch,
  patchFromDrawing,
  DiagramError,
  type PatchScope,
} from "../../../../../../diagram/patch";

export interface EditContext {
  baseRevision: number;
  revision: number;
  selection?: PatchScope;
}
import {
  canvasReceipt,
  rejectCanvasEdit,
  type CanvasExecutionResult,
} from "./canvas-receipt";
export type { CanvasExecutionResult } from "./canvas-receipt";
import {
  validateAndRepairCanvas,
  createGeneratedEdge,
  getSmartHandleIds,
  separateGeneratedReturn,
  TYPE_ALIASES,
} from "@/lib/ai-canvas-utils";
import {
  getNodeSize,
  resolveNodeType,
  CONTAINER_TYPES,
} from "@/features/canvas/nodes/node-registry";
import {
  getNodeDimensions,
  withNodeDimensions,
} from "@/features/canvas/nodes/node-geometry";
import { expandNodeSubtreeIds } from "@/features/canvas/nodes/containment";
import { getNodeIdentity } from "@/features/canvas/nodes/node-identity";

export interface EditCanvasNodeInput {
  id?: string;
  type: string;
  label?: string;
  description?: string;
  position?: { x: number; y: number };
  parentId?: string;
  width?: number;
  height?: number;
  accentColor?: string;
  tags?: string[];
  provider?: string;
  technology?: string;
  note?: string;
  /** Used only by the legacy React Flow JSON adapter. */
  data?: Record<string, unknown>;
  /** Used only by the legacy React Flow JSON adapter. */
  style?: Record<string, unknown>;
}

export interface EditCanvasEdgeInput {
  id?: string;
  source: string;
  target: string;
  label?: string;
  dashed?: boolean;
  animated?: boolean;
  color?: string;
  kind?: "sync" | "async" | "primary";
  relationshipType?: string;
  protocol?: string;
  dataExchanged?: string;
}

export interface EditCanvasToolArgs {
  action?: "add" | "update" | "delete" | "replace_all" | "reorganize";
  nodes?: EditCanvasNodeInput[];
  edges?: EditCanvasEdgeInput[];
  deleteNodeIds?: string[];
  deleteEdgeIds?: string[];
  explanation?: string;
}

// An explicit ID identifies a relationship. Without one, compare the
// directed message, including its meaning, rather than just its endpoints.
function messageKey(edge: Edge) {
  return JSON.stringify([
    edge.source,
    edge.target,
    edge.label ?? edge.data?.label ?? "",
    edge.data?.connectionKind ?? "sync",
    edge.data?.relationshipType,
    edge.data?.protocol,
    edge.data?.dataExchanged,
  ]);
}

function matchesAddition(node: Node, input: EditCanvasNodeInput) {
  const { type, originalType } = resolveNodeType(input.type);
  return (
    node.type === type &&
    node.data.originalType === originalType &&
    node.data.label === (input.label || type) &&
    node.parentId === input.parentId &&
    (!input.position ||
      (node.position.x === input.position.x &&
        node.position.y === input.position.y)) &&
    (
      [
        "description",
        "provider",
        "technology",
        "accentColor",
        "note",
        "tags",
      ] as const
    ).every(
      (key) =>
        input[key] === undefined ||
        JSON.stringify(input[key]) === JSON.stringify(node.data[key]),
    )
  );
}

function requestedDimension(value: unknown, minimum: number): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.min(100_000, Math.max(24, Math.round(value)))
    : minimum;
}

/**
 * AI positions are canvas-relative by default. Once a child is attached to a
 * container it must be parent-local; lay automatic children out vertically
 * below the container header and grow the container only when needed.
 */
function arrangeAutomaticChildren(
  nodes: Node[],
  automaticChildIds: Set<string>,
): Node[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const childrenByParent = new Map<string, Node[]>();

  for (const node of nodes) {
    if (!node.parentId || !automaticChildIds.has(node.id)) continue;
    const children = childrenByParent.get(node.parentId) ?? [];
    children.push(node);
    childrenByParent.set(node.parentId, children);
  }

  for (const [parentId, children] of childrenByParent) {
    const parent = byId.get(parentId);
    if (!parent || !CONTAINER_TYPES.has(parent.type ?? "")) continue;

    const existingChildren = nodes.filter(
      (node) => node.parentId === parentId && !automaticChildIds.has(node.id),
    );
    let nextY = 48;
    for (const child of existingChildren) {
      const { height } = getNodeDimensions(child);
      nextY = Math.max(nextY, child.position.y + height + 24);
    }

    let requiredWidth = 0;
    for (const child of children) {
      const { width, height } = getNodeDimensions(child);
      const positioned = {
        ...child,
        position: { x: 24, y: nextY },
        extent: "parent" as const,
      };
      byId.set(child.id, positioned);
      nextY += height + 24;
      requiredWidth = Math.max(requiredWidth, width + 48);
    }

    const parentSize = getNodeDimensions(parent);
    byId.set(
      parentId,
      withNodeDimensions(parent, {
        width: Math.max(parentSize.width, requiredWidth),
        height: Math.max(parentSize.height, nextY),
      }),
    );
  }

  return nodes.map((node) => byId.get(node.id) ?? node);
}

/**
 * Categorizes a node type into a horizontal pipeline tier (0: Entry -> 1: Routing -> 2: Compute -> 3: Data/Queues)
 */
function getNodeTier(type: string): number {
  const normalized = (TYPE_ALIASES[type.toLowerCase()] || type).toLowerCase();
  switch (normalized) {
    case "user":
    case "app":
    case "route53":
    case "cdn":
    case "waf":
      return 0; // Entry tier

    case "gateway":
    case "loadbalancer":
    case "ingress":
    case "k8s-ingress":
      return 1; // Gateway & Traffic tier

    case "microservice":
    case "server":
    case "worker":
    case "logic":
    case "k8s-pod":
    case "k8s-deployment":
    case "k8s-service":
    case "auth0":
    case "vault":
    case "stripe":
    case "twilio":
      return 2; // Compute & Application tier

    case "database":
    case "cache":
    case "storage":
    case "search":
    case "queue":
    case "bus":
    case "influxdb":
    case "snowflake":
    case "clickhouse":
    case "nats":
    case "socketio":
    case "prometheus":
    case "grafana":
    case "datadog":
      return 3; // Persistence & Async tier

    default:
      return 2;
  }
}

/**
 * Calculates tiered positions for a collection of nodes to eliminate overlapping boxes
 */
function computeTieredLayout(
  nodes: EditCanvasNodeInput[],
  origin: { x: number; y: number },
  minLeft?: number,
  messages: EditCanvasEdgeInput[] = [],
): Map<number, { x: number; y: number }> {
  const tierBuckets = new Map<number, number[]>([
    [0, []],
    [1, []],
    [2, []],
    [3, []],
  ]);

  nodes.forEach((n, idx) => {
    if (n.parentId) return;
    const tier = getNodeTier(n.type || "server");
    tierBuckets.get(tier)!.push(idx);
  });

  const positions = new Map<number, { x: number; y: number }>();
  const VERTICAL_GAP = 64;
  const HORIZONTAL_GAP = messages.reduce(
    (space, edge) =>
      Math.max(space, Math.min(360, (edge.label?.length ?? 0) * 7 + 36)),
    120,
  );
  const childrenByParent = new Map<string, number[]>();
  nodes.forEach((node, index) => {
    if (!node.parentId || node.position) return;
    const siblings = childrenByParent.get(node.parentId) ?? [];
    siblings.push(index);
    childrenByParent.set(node.parentId, siblings);
  });
  const estimated = new Map<number, { width: number; height: number }>();
  const estimateSize = (
    index: number,
    visited = new Set<number>(),
  ): { width: number; height: number } => {
    const node = nodes[index];
    const fallback = getNodeSize(resolveNodeType(node.type || "server").type);
    let width = requestedDimension(node.width, fallback.w);
    let height = requestedDimension(node.height, fallback.h);
    if (!node.id || visited.has(index) || visited.size >= 64)
      return { width, height };
    const cached = estimated.get(index);
    if (cached) return cached;
    const nextVisited = new Set(visited).add(index);
    const children = (childrenByParent.get(node.id) ?? []).map((childIndex) =>
      estimateSize(childIndex, nextVisited),
    );
    if (children.length) {
      width = Math.max(width, ...children.map((child) => child.width + 48));
      height = Math.max(
        height,
        48 + children.reduce((sum, child) => sum + child.height + 24, 0),
      );
    }
    const result = { width, height };
    estimated.set(index, result);
    return result;
  };
  const widths = [...tierBuckets.values()].map((indices) =>
    Math.max(0, ...indices.map((idx) => estimateSize(idx).width)),
  );
  const totalWidth =
    widths.reduce((sum, width) => sum + width, 0) +
    Math.max(0, widths.filter(Boolean).length - 1) * HORIZONTAL_GAP;
  let tierX = Math.max(origin.x - totalWidth / 2, minLeft ?? -Infinity);

  tierBuckets.forEach((nodeIndices, tier) => {
    if (nodeIndices.length === 0) return;

    // Calculate total height of this tier column
    const heights = nodeIndices.map((idx) => {
      return estimateSize(idx).height;
    });

    const totalColumnHeight =
      heights.reduce((sum, h) => sum + h, 0) +
      (nodeIndices.length - 1) * VERTICAL_GAP;

    let currentY = origin.y - totalColumnHeight / 2;

    nodeIndices.forEach((nodeIdx, i) => {
      positions.set(nodeIdx, {
        x: tierX,
        y: Math.round(currentY),
      });
      currentY += heights[i] + VERTICAL_GAP;
    });
    tierX += widths[tier] + HORIZONTAL_GAP;
  });

  // Keep model-specified positions intact, but do not place automatic nodes
  // on top of them (or on top of another automatic node shifted out of the way).
  const occupied = nodes.flatMap((node, index) =>
    !node.parentId &&
    node.position &&
    Number.isFinite(node.position.x) &&
    Number.isFinite(node.position.y)
      ? [{ ...node.position, ...estimateSize(index) }]
      : [],
  );
  for (const [index, position] of positions) {
    if (nodes[index].position) continue;
    const size = estimateSize(index);
    let conflict = occupied.find(
      (box) =>
        position.x < box.x + box.width + 32 &&
        position.x + size.width + 32 > box.x &&
        position.y < box.y + box.height + 32 &&
        position.y + size.height + 32 > box.y,
    );
    while (conflict) {
      position.y = conflict.y + conflict.height + 64;
      conflict = occupied.find(
        (box) =>
          position.x < box.x + box.width + 32 &&
          position.x + size.width + 32 > box.x &&
          position.y < box.y + box.height + 32 &&
          position.y + size.height + 32 > box.y,
      );
    }
    occupied.push({ ...position, ...size });
  }

  return positions;
}

/**
 * Executes the `edit_canvas` tool call on current ReactFlow canvas state
 */
export function executeEditCanvas(
  currentNodes: Node[],
  currentEdges: Edge[],
  args: EditCanvasToolArgs,
  viewportCenter: { x: number; y: number } = { x: 300, y: 200 },
  context: EditContext = { baseRevision: 0, revision: 0 },
): CanvasExecutionResult {
  const reject = (reason: string) =>
    rejectCanvasEdit(currentNodes, currentEdges, reason);
  const finish = (nodes: Node[], edges: Edge[]) => {
    const before = {
      nodes: currentNodes,
      edges: currentEdges,
      revision: context.revision,
    };
    try {
      const patch = patchFromDrawing(
        before,
        { nodes, edges },
        context.baseRevision,
        action === "replace_all" ? "replace" : "edit",
      );
      const { graph } = compilePatch(before, patch, context.selection);
      return canvasReceipt(
        currentNodes,
        currentEdges,
        graph.nodes,
        graph.edges,
        args.explanation,
      );
    } catch (error) {
      if (error instanceof DiagramError) return reject(error.message);
      throw error;
    }
  };
  const action =
    args?.action ?? (currentNodes.length === 0 ? "replace_all" : "add");
  if (
    !args ||
    !["replace_all", "add", "update", "delete", "reorganize"].includes(action)
  )
    return reject("Invalid canvas operation.");
  const rawNodes = args.nodes ?? [];
  const rawEdges = args.edges ?? [];
  if (
    !Array.isArray(rawNodes) ||
    !Array.isArray(rawEdges) ||
    !Array.isArray(args.deleteNodeIds ?? []) ||
    !Array.isArray(args.deleteEdgeIds ?? []) ||
    rawNodes.some((n) => typeof n?.type !== "string" || !n.type.trim()) ||
    rawEdges.some(
      (e) =>
        typeof e?.source !== "string" ||
        typeof e?.target !== "string" ||
        (e.kind !== undefined &&
          !["sync", "primary", "async"].includes(e.kind)),
    )
  )
    return reject("Invalid canvas items.");
  // Allocate stable IDs in input order without colliding with explicit IDs.
  const reserved = new Set(
    [...currentNodes, ...currentEdges, ...rawNodes, ...rawEdges].map(
      (item) => item.id,
    ),
  );
  const allocate = (prefix: string, index: number) => {
    let candidate = prefix + "-" + (index + 1);
    while (reserved.has(candidate)) candidate = prefix + "-" + (++index + 1);
    reserved.add(candidate);
    return candidate;
  };
  const ids = rawNodes.flatMap((n) => (n.id === undefined ? [] : [n.id]));
  if (ids.some((id) => !id) || new Set(ids).size !== ids.length)
    return reject("Expected unique, nonempty node IDs.");
  if (action === "delete" && (rawNodes.length || rawEdges.length))
    return reject("Use deleteNodeIds or deleteEdgeIds to remove items.");
  const deleteNodeIds = expandNodeSubtreeIds(
    currentNodes,
    args.deleteNodeIds || [],
  );
  const deleteEdgeIds = new Set(args.deleteEdgeIds || []);

  if (
    action !== "replace_all" &&
    (args.deleteNodeIds?.some((id) => !currentNodes.some((n) => n.id === id)) ||
      args.deleteEdgeIds?.some((id) => !currentEdges.some((e) => e.id === id)))
  )
    return reject("Use existing deletion targets.");
  // 1. Full Replacement Action
  if (action === "replace_all") {
    const layoutPositions = computeTieredLayout(
      rawNodes,
      viewportCenter,
      undefined,
      rawEdges,
    );

    const rawPayload = {
      nodes: rawNodes.map((n, idx) => ({
        id: n.id || `node-${idx + 1}`,
        type: TYPE_ALIASES[n.type?.toLowerCase()] || n.type,
        position: n.position ||
          layoutPositions.get(idx) || {
            x: viewportCenter.x + (idx % 3) * 260 - 260,
            y: viewportCenter.y + Math.floor(idx / 3) * 160 - 80,
          },
        data: {
          ...n.data,
          label: n.label || n.data?.label || n.type,
          description: n.description ?? n.data?.description ?? "",
          provider: n.provider ?? n.data?.provider,
          technology:
            n.technology ??
            n.data?.technology ??
            getNodeIdentity(n.type).technology,
          tags: n.tags || n.data?.tags || [],
          accentColor: n.accentColor ?? n.data?.accentColor,
          note: n.note ?? n.data?.note,
        },
        style: n.style,
        width: n.width,
        height: n.height,
        parentId: n.parentId,
      })),
      edges: rawEdges.map((e, idx) => ({
        id: e.id || `edge-${idx + 1}`,
        source: e.source,
        target: e.target,
        label: e.label,
        kind: e.kind,
        relationshipType: e.relationshipType,
        protocol: e.protocol,
        dataExchanged: e.dataExchanged,
        dashed: e.dashed,
        animated: e.animated,
        color: e.color,
      })),
    };

    // Legacy import repairs dangling connections and duplicate IDs silently.
    // A tool call must preserve every requested object or fail as a whole.
    const repaired = validateAndRepairCanvas(rawPayload);
    if (
      !repaired ||
      repaired.edges.length !== rawEdges.length ||
      repaired.nodes.some((n, i) => n.id !== rawPayload.nodes[i].id)
    )
      return reject(
        "The replacement contains duplicate nodes or missing endpoints.",
      );

    const automaticChildIds = new Set(
      rawNodes.flatMap((node, index) =>
        node.parentId && !node.position ? [node.id || `node-${index + 1}`] : [],
      ),
    );
    const nodes = arrangeAutomaticChildren(repaired.nodes, automaticChildIds);
    const byId = new Map(nodes.map((node) => [node.id, node]));
    const edges: Edge[] = [];
    for (const edge of repaired.edges) {
      const source = byId.get(edge.source);
      const target = byId.get(edge.target);
      const routed =
        source && target
          ? { ...edge, ...getSmartHandleIds(source, target, nodes) }
          : edge;
      edges.push(separateGeneratedReturn(routed, edges, nodes));
    }

    return finish(nodes, edges);
  }

  // 2. Incremental Mutations (add, update, delete)
  let workingNodes = [...currentNodes];
  let workingEdges = [...currentEdges];

  // A. Process Deletions
  if (deleteNodeIds.size > 0) {
    workingNodes = workingNodes.filter((n) => !deleteNodeIds.has(n.id));
    workingEdges = workingEdges.filter(
      (e) => !deleteNodeIds.has(e.source) && !deleteNodeIds.has(e.target),
    );
  }
  if (deleteEdgeIds.size > 0) {
    workingEdges = workingEdges.filter((e) => !deleteEdgeIds.has(e.id));
  }

  // B. Process Updates to existing nodes
  const existingNodeMap = new Map(workingNodes.map((n) => [n.id, n]));
  const idRemap = new Map<string, string>();
  const automaticChildIds = new Set<string>();
  if (
    (action === "update" || action === "reorganize") &&
    rawNodes.some((n) => !n.id || !existingNodeMap.has(n.id))
  )
    return reject("An update must reference an existing node.");

  // Replays reuse identical additions. A different object with the same ID
  // keeps its own identity and references, without overwriting local work.
  const requestedIds = new Set(ids);
  const replayed = new Set<string>();
  if (action === "add") {
    for (const incoming of rawNodes) {
      if (!incoming.id) continue;
      let candidate = incoming.id;
      let suffix = 2;
      while (existingNodeMap.has(candidate)) {
        if (matchesAddition(existingNodeMap.get(candidate)!, incoming)) {
          replayed.add(incoming.id);
          break;
        }
        do {
          candidate = `${incoming.id}-ai-${suffix++}`;
        } while (requestedIds.has(candidate));
      }
      if (candidate !== incoming.id) idRemap.set(incoming.id, candidate);
    }
  }

  // Reusing a child of a different container would connect the wrong subtree.
  if (
    rawNodes.some(
      (n) =>
        n.id && replayed.has(n.id) && n.parentId && idRemap.has(n.parentId),
    )
  )
    return reject("A reused child belongs to a different parent.");

  // Calculate placement baseline for newly added nodes avoiding collision
  const maxX = workingNodes
    .filter((node) => !node.parentId)
    .reduce(
      (max, n) => Math.max(max, n.position.x + getNodeDimensions(n).width),
      viewportCenter.x - 200,
    );
  const automaticPositions = computeTieredLayout(
    rawNodes,
    {
      x: workingNodes.length ? maxX + 500 : viewportCenter.x,
      y: viewportCenter.y,
    },
    workingNodes.length ? maxX + 120 : undefined,
    rawEdges,
  );

  rawNodes.forEach((incoming, index) => {
    if (incoming.id && replayed.has(incoming.id)) return;
    const id = incoming.id
      ? (idRemap.get(incoming.id) ?? incoming.id)
      : undefined;
    const existing = id ? existingNodeMap.get(id) : undefined;
    const resolved = resolveNodeType(incoming.type);
    const resolvedType = resolved.type;

    if (existing && action !== "add") {
      // Update existing node
      const updated: Node = {
        ...existing,
        type: resolvedType || existing.type,
        data: {
          ...existing.data,
          label: incoming.label || existing.data?.label || resolvedType,
          description:
            incoming.description !== undefined
              ? incoming.description
              : existing.data?.description,
          provider: incoming.provider ?? existing.data?.provider,
          technology: incoming.technology ?? existing.data?.technology,
          tags: incoming.tags || existing.data?.tags,
          accentColor: incoming.accentColor || existing.data?.accentColor,
          note: incoming.note || existing.data?.note,
          ...(resolved.originalType
            ? { originalType: resolved.originalType }
            : { originalType: existing.data?.originalType }),
        },
        position: incoming.position || existing.position,
        parentId:
          incoming.parentId !== undefined
            ? incoming.parentId
            : existing.parentId,
      };
      existingNodeMap.set(existing.id, updated);
    } else {
      // Create new node
      const newId = id || allocate("node", index);
      const { type, originalType } = resolved;
      const dim = getNodeSize(type);

      // Calculate position relative to viewport or offset to the right of existing canvas
      const isAutomaticChild = !incoming.position && Boolean(incoming.parentId);
      const automatic = automaticPositions.get(index);
      const posX = incoming.position?.x ?? automatic?.x ?? maxX + 60;
      const posY = incoming.position?.y ?? automatic?.y ?? viewportCenter.y;

      const newNode: Node = {
        id: newId,
        type,
        position: { x: posX, y: posY },
        width: requestedDimension(incoming.width, dim.w),
        height: requestedDimension(incoming.height, dim.h),
        data: {
          ...incoming.data,
          label: incoming.label || type,
          category: "Core",
          description: incoming.description || "",
          tags: incoming.tags || [],
          provider: incoming.provider,
          technology:
            incoming.technology ??
            incoming.data?.technology ??
            getNodeIdentity(incoming.type).technology,
          accentColor: incoming.accentColor,
          note: incoming.note,
          theme: "default",
          ai: { summary: "", notes: "", lastAnalyzed: null },
          ...(originalType ? { originalType } : {}),
        },
        ...(incoming.style ? { style: incoming.style as Node["style"] } : {}),
        ...(incoming.parentId
          ? {
              parentId: idRemap.get(incoming.parentId) ?? incoming.parentId,
              extent: "parent" as const,
            }
          : {}),
      };

      existingNodeMap.set(newId, newNode);
      if (isAutomaticChild) automaticChildIds.add(newId);
    }
  });

  workingNodes = arrangeAutomaticChildren(
    Array.from(existingNodeMap.values()),
    automaticChildIds,
  );
  for (const node of workingNodes) existingNodeMap.set(node.id, node);
  const byEdgeId = new Map(workingEdges.map((edge) => [edge.id, edge]));
  const messages = new Set(workingEdges.map(messageKey));
  for (const incoming of rawEdges) {
    const source = idRemap.get(incoming.source) ?? incoming.source;
    const target = idRemap.get(incoming.target) ?? incoming.target;
    const from = existingNodeMap.get(source);
    const to = existingNodeMap.get(target);
    if (!from || !to)
      return reject("Both endpoints of a connection must exist.");
    const id = incoming.id ?? allocate("edge", byEdgeId.size);
    const edge = createGeneratedEdge(
      { ...incoming, source, target },
      id,
      from,
      to,
      workingNodes,
    );
    const key = messageKey(edge);
    const existing = byEdgeId.get(id);
    if (existing) {
      if (messageKey(existing) !== key)
        return reject("A connection ID refers to two different messages.");
      continue;
    }
    if (!incoming.id && messages.has(key)) continue;
    messages.add(key);
    byEdgeId.set(id, edge);
    workingEdges.push(
      separateGeneratedReturn(edge, workingEdges, workingNodes),
    );
  }
  return finish(workingNodes, workingEdges);
}

/** Replays native AI operations against the latest canvas as one transaction. */
export function executeCanvasToolCalls(
  currentNodes: Node[],
  currentEdges: Edge[],
  operations: EditCanvasToolArgs[],
  viewportCenter?: { x: number; y: number },
  context?: EditContext,
): CanvasExecutionResult {
  let nodes = currentNodes;
  let edges = currentEdges;
  for (const operation of operations) {
    const result = executeEditCanvas(
      nodes,
      edges,
      operation,
      viewportCenter,
      context,
    );
    if (result.error)
      return rejectCanvasEdit(currentNodes, currentEdges, result.error);
    nodes = result.nodes;
    edges = result.edges;
  }
  return canvasReceipt(currentNodes, currentEdges, nodes, edges);
}
