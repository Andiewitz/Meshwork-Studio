import type { Node, Edge } from "@xyflow/react";
import { z } from "zod";
import { arrangeCanvas } from "./canvas-layout";
import { getNodeDimensions, initialNodeDimensions } from "./node-geometry";
import {
  NODE_DEFINITIONS,
  CONTAINER_TYPES,
  resolveNodeType,
} from "./node-registry";
import { canvasSnapshotSyncSchema } from "../server/shared/canvas";
export const catalog = NODE_DEFINITIONS.map(
  ({ id, aliases, palette, container, description }) => ({
    type: id,
    aliases,
    label: palette?.label,
    container,
    description,
  }),
);
const id = z.string().trim().min(1).max(160);
const label = z.string().trim().min(1).max(160);
const color = z.string().regex(/^#[0-9a-f]{6}$/i);
const component = z.strictObject({
  id,
  type: id,
  label,
  description: z.string().max(1000).optional(),
  color: color.optional(),
  parentId: id.optional(),
  fold: z.string().trim().min(1).max(48).optional(),
});
const connection = z.strictObject({
  id,
  source: id,
  target: id,
  label: label.optional(),
  kind: z.enum(["sync", "async", "primary", "stream"]).optional(),
});
const write = {
  requestKey: z
    .string()
    .min(8)
    .max(128)
    .describe("Unique stable key for this edit. Reuse only on retry."),
};
const project = { projectId: z.uuid() };
const edit = { ...project, ...write, baseRevision: z.number().int().min(0) };
const drawing = {
  components: z.array(component).max(100),
  connections: z.array(connection).max(200),
};
export const inputs = {
  list_projects: z.strictObject({}),
  get_component_catalog: z.strictObject({}),
  get_diagram: z.strictObject(project),
  inspect_diagram: z.strictObject(project),
  preview_diagram: z.strictObject(project),
  create_diagram: z.strictObject({ ...write, title: label, ...drawing }),
  update_diagram: z.strictObject({
    ...edit,
    ...drawing,
    edits: z
      .array(
        z.strictObject({
          id,
          label: label.optional(),
          color: color.optional(),
        }),
      )
      .max(50)
      .optional(),
  }),
  organize_diagram: z.strictObject({
    ...edit,
    strategy: z.enum(["flow", "grid", "hierarchy", "swimlanes"]),
  }),
  propose_destructive_change: z.strictObject({
    ...edit,
    removeNodes: z.array(id).max(5000),
    removeEdges: z.array(id).max(10000),
    replaceAll: z.boolean(),
    ...drawing,
  }),
  get_change_status: z.strictObject({ changeId: z.uuid() }),
};
export type Action = keyof typeof inputs;
export interface Graph {
  nodes: Node[];
  edges: Edge[];
  revision: number;
}
export class DiagramError extends Error {}
function ensure(valid: unknown, message: string): asserts valid {
  if (!valid) throw new DiagramError(message);
}
export function draw(old: Graph, action: Action, raw: unknown) {
  let nodes = old.nodes.slice(),
    edges = old.edges.slice();
  if (action === "organize_diagram") {
    const { strategy } = inputs.organize_diagram.parse(raw);
    const result = arrangeCanvas(nodes, edges, { strategy, scope: "canvas" });
    ensure(!result.error, result.error ?? "Layout failed");
    nodes = result.nodes;
  } else {
    const data =
      action === "create_diagram"
        ? inputs.create_diagram.parse(raw)
        : action === "update_diagram"
          ? inputs.update_diagram.parse(raw)
          : inputs.propose_destructive_change.parse(raw);
    if ("replaceAll" in data) {
      const deleted = new Set(data.removeNodes),
        removed = new Set(data.removeEdges);
      for (const key of deleted)
        ensure(
          nodes.some((n) => n.id === key),
          "Unknown component " + key,
        );
      for (const key of removed)
        ensure(
          edges.some((n) => n.id === key),
          "Unknown connection " + key,
        );
      if (data.replaceAll) {
        nodes = [];
        edges = [];
      } else {
        nodes = nodes.filter((n) => !deleted.has(n.id));
        edges = edges.filter(
          (e) =>
            !removed.has(e.id) &&
            !deleted.has(e.source) &&
            !deleted.has(e.target),
        );
      }
    }
    if ("edits" in data)
      for (const e of data.edits ?? []) {
        const index = nodes.findIndex((n) => n.id === e.id);
        ensure(index >= 0, "Unknown component " + e.id);
        const n = nodes[index];
        ensure(
          n.type !== "note" && n.type !== "annotation",
          "Replace notes through review",
        );
        nodes[index] = {
          ...n,
          data: {
            ...n.data,
            ...(e.label ? { label: e.label } : {}),
            ...(e.color ? { accentColor: e.color } : {}),
          },
        };
      }
    const existing = new Set([...nodes, ...edges].map((n) => n.id));
    const fresh: Node[] = [];
    const folds = new Map<string, string>();
    for (const c of data.components) {
      ensure(!existing.has(c.id), "ID already used " + c.id);
      existing.add(c.id);
      const { type, originalType } = resolveNodeType(c.type);
      ensure(
        !originalType,
        "Unknown component type " + c.type + " — check get_component_catalog",
      );
      const size = initialNodeDimensions(type, c.label);
      const content: Node["data"] = { label: c.label };
      if (c.color) content.accentColor = c.color;
      if (c.description) content.description = c.description;
      if (c.fold) {
        ensure(
          !c.parentId && !CONTAINER_TYPES.has(type),
          "Only ungrouped components can fold",
        );
        const key = folds.get(c.fold) ?? crypto.randomUUID();
        folds.set(c.fold, key);
        content.fold = { id: key, label: c.fold, closed: true };
      }
      fresh.push({
        id: c.id,
        type,
        ...size,
        style: size,
        position: { x: 0, y: 0 },
        data: content,
        ...(c.parentId
          ? { parentId: c.parentId, extent: "parent" as const }
          : {}),
      });
    }
    for (const key of folds.values())
      ensure(
        fresh.filter(
          (n) => (n.data.fold as { id: string } | undefined)?.id === key,
        ).length >= 2,
        "Folds need two or more members",
      );
    const roots = fresh.filter((n) => !n.parentId);
    for (const child of fresh.filter((n) => n.parentId)) {
      const parent = roots.find((n) => n.id === child.parentId);
      ensure(
        parent && CONTAINER_TYPES.has(parent.type ?? ""),
        "Supply a new top-level container for " + child.id,
      );
      const size = getNodeDimensions(child);
      child.position = {
        x: 32,
        y: Math.max(
          60,
          ...fresh
            .filter((n) => n.parentId === parent.id && n.position.y > 0)
            .map((n) => n.position.y + getNodeDimensions(n).height + 32),
        ),
      };
      parent.width = Math.max(parent.width ?? 0, size.width + 64);
      parent.height = Math.max(
        parent.height ?? 0,
        child.position.y + size.height + 32,
      );
      parent.style = { width: parent.width, height: parent.height };
    }
    for (const c of data.connections) {
      ensure(
        !existing.has(c.id) && c.source !== c.target,
        "Invalid connection " + c.id,
      );
      existing.add(c.id);
      edges.push({
        id: c.id,
        source: c.source,
        target: c.target,
        sourceHandle: "right",
        targetHandle: "left-target",
        label: c.label,
        type: "sketch",
        data: { connectionKind: c.kind ?? "sync" },
      });
    }
    const layout =
      roots.length > 1
        ? arrangeCanvas(
            roots,
            edges.filter(
              (e) =>
                roots.some((n) => n.id === e.source) &&
                roots.some((n) => n.id === e.target),
            ),
            { strategy: "flow", scope: "canvas" },
          ).nodes
        : roots;
    const offset = nodes.length
      ? Math.max(
          ...nodes
            .filter((n) => !n.parentId)
            .map((n) => n.position.x + getNodeDimensions(n).width),
        ) + 96
      : 0;
    for (const n of layout)
      nodes.push({
        ...n,
        position: { ...n.position, x: n.position.x + offset },
      });
    nodes.push(...fresh.filter((n) => n.parentId));
  }
  const validated = canvasSnapshotSyncSchema.safeParse({
    nodes,
    edges,
    baseRevision: old.revision,
  });
  ensure(
    validated.success,
    validated.error?.issues[0]?.message ?? "Invalid graph",
  );
  return { nodes, edges, revision: old.revision };
}
export function inspect(graph: Graph) {
  const connected = new Set(graph.edges.flatMap((e) => [e.source, e.target]));
  const boxes = graph.nodes.map((n) => ({
    ...getNodeDimensions(n),
    ...n.position,
  }));
  return {
    isolated: graph.nodes.filter((n) => !connected.has(n.id)).map((n) => n.id),
    unlabeled: graph.edges.filter((e) => !e.label).map((e) => e.id),
    overlaps: graph.nodes
      .filter((n, i) => {
        const b = boxes[i];
        return boxes.some(
          (a, j) =>
            j < i &&
            graph.nodes[j].parentId === n.parentId &&
            a.x < b.x + b.width &&
            a.x + a.width > b.x &&
            a.y < b.y + b.height &&
            a.y + a.height > b.y,
        );
      })
      .map((n) => n.id),
  };
}
