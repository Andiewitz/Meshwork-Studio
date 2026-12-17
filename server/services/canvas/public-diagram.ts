import type { CanvasSnapshot } from "./db/model";

// Rebuild a presentation-only graph. Never send notes, nested canvases,
// custom CSS, arbitrary data, original IDs or collaborator details to guests.
export function publicDiagram({ nodes, edges }: CanvasSnapshot) {
  const ids = new Map(nodes.map(({ id }, i) => [id, `n${i}`]));
  const label = (value: unknown) =>
    typeof value === "string" ? value.slice(0, 256) : "";
  const handle = (s: unknown) =>
    typeof s === "string" && /^(top|bottom|left|right)(-target)?$/.test(s)
      ? s
      : undefined;
  return {
    nodes: nodes.map((n) => ({
      id: ids.get(n.id),
      type: n.type ?? "component",
      parentId: n.parentId ? ids.get(n.parentId) : undefined,
      position: { x: n.position.x, y: n.position.y },
      width: n.width ?? undefined,
      height: n.height ?? undefined,
      data: { label: label(n.data.label) },
    })),
    edges: edges.map((e, i) => ({
      id: `e${i}`,
      source: ids.get(e.source),
      target: ids.get(e.target),
      sourceHandle: handle(e.sourceHandle),
      targetHandle: handle(e.targetHandle),
      label: label(e.data?.label ?? ("label" in e ? e.label : "")),
      markerEnd: e.markerEnd ? { type: "arrowclosed" } : undefined,
      style: e.style?.strokeDasharray ? { strokeDasharray: "8 6" } : undefined,
      data: {
        connectionKind:
          e.data?.connectionKind === "primary" ? "primary" : "sync",
      },
    })),
  };
}
