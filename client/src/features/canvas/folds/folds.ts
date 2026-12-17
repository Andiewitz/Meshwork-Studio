import type { Edge, Node, NodeChange } from "@xyflow/react";
import { getNodeDimensions } from "../nodes/node-geometry";
import { CONTAINER_TYPES } from "../nodes/node-registry";

export interface Fold {
  id: string;
  label: string;
  closed: boolean;
}
export const foldNameLimit = 48;
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface Stack extends Fold {
  members: Node[];
  bounds: Box;
  card: Box;
}

// Treat imported metadata as untrusted. Invalid groups stay individually visible.
export function readFold(node: Node): Fold | undefined {
  const value = node.data.fold as Partial<Fold> | undefined;
  if (
    typeof value?.id !== "string" ||
    !/^[a-zA-Z0-9_-]{1,80}$/.test(value.id) ||
    typeof value.label !== "string" ||
    !value.label.trim() ||
    value.label.length > foldNameLimit ||
    typeof value.closed !== "boolean"
  )
    return;
  return { id: value.id, label: value.label, closed: value.closed };
}
export function withFold(node: Node, fold?: Fold): Node {
  const data = { ...node.data };
  if (fold) data.fold = fold;
  else delete data.fold;
  return { ...node, data, selected: false };
}

// Imported copies are new stacks, even when the same JSON is inserted twice.
export function copyFoldIds(nodes: Node[], nextId: () => string) {
  const ids = new Map<string, string>();
  return nodes.map((n) => {
    const fold = readFold(n);
    if (!fold) return n;
    const id = ids.get(fold.id) ?? nextId();
    ids.set(fold.id, id);
    return withFold(n, { ...fold, id });
  });
}

export function canFold(nodes: Node[], selection: Node[]) {
  const parents = new Set(nodes.map((n) => n.parentId));
  return (
    selection.length >= 2 && selection.every((n) => eligibleMember(n, parents))
  );
}

function eligibleMember(node: Node, parents: ReadonlySet<string | undefined>) {
  return (
    !node.parentId &&
    !parents.has(node.id) &&
    !node.hidden &&
    !CONTAINER_TYPES.has(node.type ?? "")
  );
}

function box(n: Node) {
  return { ...n.position, ...getNodeDimensions(n) };
}
function boundsOf(members: Node[]): Box {
  let x = Infinity,
    y = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  for (const n of members) {
    const b = box(n);
    x = Math.min(x, b.x);
    y = Math.min(y, b.y);
    right = Math.max(right, b.x + b.width);
    bottom = Math.max(bottom, b.y + b.height);
  }
  return { x, y, width: right - x, height: bottom - y };
}

export const stackId = (id: string) => "fold-" + id;

export function foldScene(
  nodes: Node[],
  edges: Edge[],
  overrides?: ReadonlyMap<string, boolean>,
) {
  const groups = new Map<string, { fold: Fold; members: Node[] }>();
  const stacks = new Map<string, Stack>();
  const membership = new Map<string, Stack>();
  const hiddenBy = new Map<string, Stack>();
  const plain = { nodes, edges, stacks, membership, hiddenBy };
  for (const n of nodes) {
    const fold = readFold(n);
    if (!fold) continue;
    const group = groups.get(fold.id);
    if (group) group.members.push(n);
    else groups.set(fold.id, { fold, members: [n] });
  }
  if (!groups.size) return plain;
  const parents = new Set(nodes.map((n) => n.parentId));
  const ids = new Set(nodes.map((n) => n.id));
  const cards = new Map<string, Node>();
  for (const { fold, members } of groups.values()) {
    const id = stackId(fold.id);
    if (
      ids.has(id) ||
      members.length < 2 ||
      members.some((n) => {
        const value = readFold(n);
        return (
          !eligibleMember(n, parents) ||
          value?.label !== fold.label ||
          value.closed !== fold.closed
        );
      })
    )
      continue;
    const bounds = boundsOf(members);
    const width = 216,
      height = 82;
    const card = {
      x: bounds.x + (bounds.width - width) / 2,
      y: bounds.y + (bounds.height - height) / 2,
      width,
      height,
    };
    const stack = {
      ...fold,
      closed: overrides?.get(fold.id) ?? fold.closed,
      bounds,
      card,
      members,
    };
    stacks.set(id, stack);
    for (const n of members) membership.set(n.id, stack);
    if (!stack.closed) continue;
    for (const n of members) hiddenBy.set(n.id, stack);
    cards.set(id, {
      id,
      type: "foldStack",
      position: { x: card.x, y: card.y },
      width,
      height,
      selectable: false,
      connectable: false,
      focusable: false,
      deletable: false,
      ariaLabel: `${fold.label}, ${members.length} components`,
      data: {
        label: fold.label,
        count: members.length,
        description: "Open the stack to see its components.",
      },
    });
  }
  if (!cards.size) return plain;
  const visible = nodes
    .filter((n) => !hiddenBy.has(n.id))
    .concat([...cards.values()]);
  const centers = new Map(
    visible.map((n) => {
      const b = box(n);
      return [n.id, { x: b.x + b.width / 2, y: b.y + b.height / 2 }];
    }),
  );
  const links: Edge[] = [];
  const ports = new Map<string, { edge: Edge; end: "source" | "target" }[]>();
  function port(edge: Edge, end: "source" | "target") {
    const id = edge[end];
    const from = centers.get(id),
      to = centers.get(edge[end === "source" ? "target" : "source"]);
    if (!from || !to) return;
    const dx = to.x - from.x,
      dy = to.y - from.y;
    const side =
      Math.abs(dx) >= Math.abs(dy)
        ? dx < 0
          ? "left"
          : "right"
        : dy < 0
          ? "top"
          : "bottom";
    const key = id + ":" + side;
    const slot = ports.get(key) ?? [];
    slot.push({ edge, end });
    ports.set(key, slot);
  }
  for (const edge of edges) {
    const source = hiddenBy.get(edge.source),
      target = hiddenBy.get(edge.target);
    if (!source && !target) {
      links.push(edge);
      continue;
    }
    if (source === target) continue;
    const projected = {
      ...edge,
      source: source ? stackId(source.id) : edge.source,
      target: target ? stackId(target.id) : edge.target,
    };
    if (source) port(projected, "source");
    if (target) port(projected, "target");
    links.push(projected);
  }
  for (const [key, slot] of ports) {
    const [id, side] = key.split(":");
    const card = cards.get(id);
    if (!card) continue;
    const handles = (card.data.ports ??= []) as string[];
    slot.forEach(({ edge, end }, index) => {
      const handle = `${side}-${index}-${slot.length}`;
      handles.push(handle);
      if (end === "source") edge.sourceHandle = handle;
      else edge.targetHandle = handle;
    });
  }
  return { ...plain, nodes: visible, edges: links };
}
export type FoldScene = ReturnType<typeof foldScene>;

/** A layout-only card must never enter history, collaboration messages or saves. */
export function memberChanges(
  changes: NodeChange[],
  scene: FoldScene,
): NodeChange[] {
  if (!scene.hiddenBy.size) return changes;
  const result: NodeChange[] = [];
  for (const change of changes) {
    const stack = scene.stacks.get(
      change.type === "add" ? change.item.id : change.id,
    );
    if (!stack?.closed) {
      result.push(change);
      continue;
    }
    if (change.type !== "position" || !change.position) continue;
    const dx = change.position.x - stack.card.x,
      dy = change.position.y - stack.card.y;
    for (const n of stack.members)
      result.push({
        type: "position",
        id: n.id,
        position: { x: n.position.x + dx, y: n.position.y + dy },
      });
  }
  return result;
}

export function overlaps(stack: Stack, visible: Node[]) {
  const own = new Set(stack.members.map((n) => n.id));
  return visible.filter((n) => {
    if (n.id === stackId(stack.id) || n.hidden || n.parentId || own.has(n.id))
      return false;
    const a = box(n);
    return stack.members.some((member) => {
      const b = box(member);
      return (
        a.x < b.x + b.width &&
        b.x < a.x + a.width &&
        a.y < b.y + b.height &&
        b.y < a.y + a.height
      );
    });
  });
}
