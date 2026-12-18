import { Resvg } from "@resvg/resvg-js";
import { Sketch } from "@/lib/sketch/sketch";
import {
  nodePresentation,
  nodeLayerColors,
} from "@/features/canvas/nodes/node-presentation";
import { nodeOutline } from "@/features/canvas/nodes/node-outline";
import { foldScene, readFold } from "@/features/canvas/folds/folds";
import { getNodeDimensions } from "../../../diagram/node-geometry";
import type { Graph } from "../../../diagram/operations";
const escape = (v: unknown) =>
  String(v ?? "").replace(/[<>&"']/g, (c) => "&#" + c.charCodeAt(0) + ";");
export function picture(graph: Graph, expanded = false) {
  const overrides = new Map<string, boolean>();
  if (expanded)
    for (const n of graph.nodes) {
      const f = readFold(n);
      if (f) overrides.set(f.id, false);
    }
  const { nodes, edges } = foldScene(graph.nodes, graph.edges, overrides);
  const all = new Map(nodes.map((n) => [n.id, n]));
  const frames = nodes.map((n) => {
    let { x, y } = n.position;
    const visited = new Set<string>();
    let parent = n.parentId;
    while (parent && !visited.has(parent)) {
      visited.add(parent);
      const item = all.get(parent);
      if (!item) break;
      x += item.position.x;
      y += item.position.y;
      parent = item.parentId;
    }
    const size = getNodeDimensions(n);
    return {
      n,
      x,
      y,
      w: Math.min(size.width, 1600),
      h: Math.min(size.height, 1600),
    };
  });
  const positions = new Map(frames.map((f) => [f.n.id, f]));
  const left = Math.min(...frames.map((f) => f.x), frames[0]?.x ?? 0) - 48,
    top = Math.min(...frames.map((f) => f.y), frames[0]?.y ?? 0) - 48;
  const width =
      Math.max(left + 320, ...frames.map((f) => f.x + f.w + 48)) - left,
    height = Math.max(top + 200, ...frames.map((f) => f.y + f.h + 48)) - top;
  const cards = frames.map(({ n, x, y, w, h }) => {
    const { layer, shape } = nodePresentation(n.type ?? "server");
    const { a, b, detail } = nodeOutline(shape, w, h, n.id, 12, 1);
    const color = nodeLayerColors[layer]?.background ?? "#eee";
    const text = String(n.data.label ?? n.type ?? "");
    const max = Math.max(3, Math.floor((w - 16) / 8));
    const cy = nodes.some((v) => v.parentId === n.id) ? 24 : h / 2;
    return `<g transform="translate(${x} ${y})"><path d="${a}" fill="${color}"/><path d="${b} ${detail}" opacity=".65" fill="none"/><text x="${w / 2}" y="${cy + 5}">${escape(text.length > max ? text.slice(0, max - 1) + "…" : text)}</text></g>`;
  });
  const paths = edges.map((e) => {
    const s = positions.get(e.source),
      t = positions.get(e.target);
    if (!s || !t) return "";
    const down = Math.abs(t.x - s.x) < 32;
    const { d, head, middle } = Sketch.connector(
      down ? [s.x + s.w / 2, s.y + s.h] : [s.x + s.w, s.y + s.h / 2],
      down ? "b" : "r",
      down ? [t.x + t.w / 2, t.y] : [t.x, t.y + t.h / 2],
      down ? "t" : "l",
      e.id,
    );
    return `<path d="${d}" fill="none" ${e.data?.connectionKind === "async" ? 'stroke-dasharray="6 5"' : ""}/><path d="${head}" fill="none"/><text x="${middle[0]}" y="${middle[1] - 6}" style="font-size:12px;paint-order:stroke;stroke:#faf9f6;stroke-width:4">${escape(String(e.label ?? "").slice(0, 32))}</text>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="${Math.min(1100, Math.max(260, (1200 * height) / width))}" viewBox="${left} ${top} ${width} ${height}" stroke="#2c3039" stroke-width="1.5" stroke-linejoin="round" font-family="DejaVu Sans, sans-serif" font-size="14" text-anchor="middle"><style>text{stroke:none;fill:#242930}</style><rect x="${left}" y="${top}" width="${width}" height="${height}" stroke="none" fill="#faf9f6"/>${cards.join("")}${paths.join("")}</svg>`;
}
export function preview(graph: Graph) {
  const svg = picture(graph);
  // Slim Linux images install the typefaces without a fontconfig registry.
  const png = new Resvg(svg, {
    font: {
      defaultFontFamily: "DejaVu Sans",
      fontDirs:
        process.platform === "linux"
          ? ["/usr/share/fonts/truetype/dejavu"]
          : [],
    },
  })
    .render()
    .asPng()
    .toString("base64");
  const uri = (s: string) =>
    "data:image/svg+xml;base64," + Buffer.from(s).toString("base64");
  return {
    png,
    image: uri(svg),
    expanded: graph.nodes.some(readFold)
      ? uri(picture(graph, true))
      : undefined,
  };
}
