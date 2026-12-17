import type { Edge, Node } from "@xyflow/react";

export function caption(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

export function componentName(node: Node) {
  return caption(node.data.label) || caption(node.type) || "Component";
}

export function connectionName(edge: Edge) {
  return (
    caption(edge.label) ||
    caption(edge.data?.label) ||
    caption(edge.data?.protocol) ||
    caption(edge.data?.relationshipType) ||
    "Connects to"
  );
}

/** Follow declared directions only. Keep parallel arrows distinct and in author order. */
export function presentationGraph(nodes: Node[], edges: Edge[]) {
  const all = new Map(nodes.map((n) => [n.id, n]));
  const byId = new Map(
    nodes
      .filter((n) => {
        const seen = new Set<string>();
        let item: Node | undefined = n;
        while (item) {
          if (item.hidden || seen.has(item.id)) return false;
          seen.add(item.id);
          item = item.parentId ? all.get(item.parentId) : undefined;
        }
        return true;
      })
      .map((n) => [n.id, n]),
  );
  const outgoing = new Map<string, Edge[]>();
  const incoming = new Set<string>();
  const links = edges.filter(
    (e) => !e.hidden && byId.has(e.source) && byId.has(e.target),
  );
  for (const edge of links) {
    const group = outgoing.get(edge.source) ?? [];
    group.push(edge);
    outgoing.set(edge.source, group);
    incoming.add(edge.target);
  }
  const visible = [...byId.values()];
  const selected = visible.filter((n) => n.selected);
  const start =
    (selected.length === 1 ? selected[0] : undefined) ??
    visible.find((n) => outgoing.has(n.id) && !incoming.has(n.id)) ??
    visible.find((n) => outgoing.has(n.id)) ??
    visible.at(0);
  return { nodes: visible, edges: links, byId, outgoing, start };
}

export type PresentationGraph = ReturnType<typeof presentationGraph>;

export interface Route {
  start: string;
  steps: Edge[];
}

/** Reuse only the continuous part of a walk still visible after a fold.
 * Opening a stack can expose different arrival and departure components.
 * Never invent a connection between them. */
export function reframeRoute(
  route: Route,
  visible: Edge[],
  fallback: string,
): Route {
  const byId = new Map(visible.map((edge) => [edge.id, edge]));
  const steps: Edge[] = [];
  for (const original of route.steps) {
    const link = byId.get(original.id);
    if (!link) continue;
    if (steps.length && steps.at(-1)?.target !== link.source) steps.length = 0;
    steps.push(link);
  }
  return { start: steps[0]?.source ?? fallback, steps };
}

export function currentFrame(graph: PresentationGraph, route: Route) {
  const edge = route.steps.at(-1);
  const current = graph.byId.get(edge?.target ?? route.start);
  const previous = edge ? graph.byId.get(edge.source) : undefined;
  const choices = current ? (graph.outgoing.get(current.id) ?? []) : [];
  // Stop automatic playback as soon as a component is revisited.
  const loop = route.steps.some((step) => step.source === current?.id);
  return {
    edge,
    current,
    previous,
    choices,
    loop,
    automatic: !loop && choices.length === 1,
  };
}
