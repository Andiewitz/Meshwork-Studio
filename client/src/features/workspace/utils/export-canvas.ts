import { toPng, toSvg } from "html-to-image";
import {
  getNodesBounds,
  getViewportForBounds,
  type Edge,
  type Node,
  type ReactFlowInstance,
} from "@xyflow/react";
import { z } from "zod";
import { canvasSnapshotSyncSchema } from "@shared/canvas";

// ─── Constants ───────────────────────────────────────────────────────

const EXPORT_PADDING = 50;
const EXPORT_BG = "#0A0A0A";
const IMAGE_QUALITY = 2;

// ─── JSON Schema ─────────────────────────────────────────────────────

export const canvasJsonSchema = z.object({
  title: z
    .preprocess((val) => {
      if (val === undefined || val === null) return "Untitled";
      if (typeof val === "string" && val.trim() === "") return "Untitled";
      return val;
    }, z.string())
    .default("Untitled"),
  nodes: z.array(
    z
      .object({
        id: z.string(),
        type: z.string().optional(),
        position: z.object({ x: z.number(), y: z.number() }),
        data: z.record(z.string(), z.any()),
      })
      .passthrough(),
  ),
  edges: z.array(
    z
      .object({
        id: z.string(),
        source: z.string(),
        target: z.string(),
      })
      .passthrough(),
  ),
  exportedAt: z.string().optional(),
  version: z.literal(1).optional(),
});

export const semanticDiagramSchema = z.object({
  format: z.literal("meshwork-diagram"),
  version: z.literal(1),
  title: z.string().optional(),
  components: z.array(
    z.object({
      id: z.string().min(1),
      type: z.string().min(1),
      label: z.string().min(1),
      description: z.string().optional(),
      parentId: z.string().optional(),
      position: z.object({ x: z.number(), y: z.number() }).optional(),
    }),
  ),
  connections: z.array(
    z.object({
      id: z.string().optional(),
      source: z.string().min(1),
      target: z.string().min(1),
      label: z.string().optional(),
    }),
  ),
});

export type CanvasJson = z.infer<typeof canvasJsonSchema>;

/** Imported items keep any passthrough fields the file carried. */
export interface ImportedCanvas {
  nodes: (Node & Record<string, unknown>)[];
  edges: (Edge & Record<string, unknown>)[];
  title?: string;
}

// ─── Helpers ─────────────────────────────────────────────────────────

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function downloadText(
  content: string,
  filename: string,
  mime = "application/json",
) {
  const blob = new Blob([content], { type: mime });
  downloadBlob(blob, filename);
}

function sanitizeFilename(title: string): string {
  return (
    title
      .replace(/[^a-zA-Z0-9\-_\s]/g, "")
      .replace(/\s+/g, "-")
      .replace(/^-+|-+$/g, "")
      .toLowerCase() || "canvas"
  );
}

function getViewportElement(): HTMLElement | null {
  return document.querySelector(".react-flow__viewport");
}

interface ExportViewport {
  element: HTMLElement;
  width: number;
  height: number;
  style: { width: string; height: string; transform: string };
}

/** Bounds, capture size, and CSS transform shared by the PNG and SVG exports. */
function prepareExportViewport(rfInstance: ReactFlowInstance): ExportViewport {
  const nodes = rfInstance.getNodes();
  if (nodes.length === 0) throw new Error("No nodes to export");

  const bounds = getNodesBounds(nodes);
  const width = bounds.width + EXPORT_PADDING * 2;
  const height = bounds.height + EXPORT_PADDING * 2;
  const viewport = getViewportForBounds(
    bounds,
    width,
    height,
    0.5,
    2,
    `${EXPORT_PADDING}px`,
  );
  const element = getViewportElement();
  if (!element) throw new Error("Canvas viewport element not found");

  return {
    element,
    width,
    height,
    style: {
      width: String(width),
      height: String(height),
      transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.zoom})`,
    },
  };
}

// ─── Export as PNG ───────────────────────────────────────────────────

export async function exportAsPng(
  rfInstance: ReactFlowInstance,
  title = "canvas",
): Promise<void> {
  const view = prepareExportViewport(rfInstance);

  const dataUrl = await toPng(view.element, {
    backgroundColor: EXPORT_BG,
    width: view.width,
    height: view.height,
    pixelRatio: IMAGE_QUALITY,
    style: view.style,
  });

  const [metadata, encoded] = dataUrl.split(",");
  const mime = /data:([^;]+)/.exec(metadata)?.[1] || "image/png";
  const binary = atob(encoded || "");
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  const blob = new Blob([bytes], { type: mime });
  downloadBlob(blob, `${sanitizeFilename(title)}.png`);
}

// ─── Export as SVG ───────────────────────────────────────────────────

export async function exportAsSvg(
  rfInstance: ReactFlowInstance,
  title = "canvas",
): Promise<void> {
  const view = prepareExportViewport(rfInstance);

  const svgData = await toSvg(view.element, {
    backgroundColor: EXPORT_BG,
    width: view.width,
    height: view.height,
    style: view.style,
  });

  // SVG data URL → raw SVG
  const svgContent = decodeURIComponent(svgData.split(",")[1] || "");
  downloadText(svgContent, `${sanitizeFilename(title)}.svg`, "image/svg+xml");
}

// ─── Export as JSON ──────────────────────────────────────────────────

export function canvasFile(
  nodes: Node[],
  edges: Edge[],
  title = "canvas",
): CanvasJson {
  return {
    title,
    nodes,
    edges,
    exportedAt: new Date().toISOString(),
    version: 1,
  };
}
export function exportAsJson(
  nodes: Node[],
  edges: Edge[],
  title = "canvas",
): void {
  const json = JSON.stringify(canvasFile(nodes, edges, title), null, 2);
  downloadText(json, `${sanitizeFilename(title)}.json`);
}

export function exportAsSemanticJson(
  nodes: Node[],
  edges: Edge[],
  title = "canvas",
): void {
  const payload = {
    format: "meshwork-diagram",
    version: 1,
    title,
    components: nodes.map((node) => ({
      id: node.id,
      type: node.type || "server",
      label: String(node.data?.label || node.type || "Component"),
      position: node.position,
      ...(node.data?.description
        ? { description: String(node.data.description) }
        : {}),
      ...(node.parentId ? { parentId: node.parentId } : {}),
    })),
    connections: edges.map((edge) => ({
      id: edge.id,
      source: edge.source,
      target: edge.target,
      ...(edge.label || edge.data?.label
        ? { label: String(edge.label || edge.data?.label) }
        : {}),
    })),
  };
  downloadText(
    JSON.stringify(payload, null, 2),
    `${sanitizeFilename(title)}-diagram.json`,
  );
}

// ─── Import from JSON ────────────────────────────────────────────────

export async function importFromJson(file: File): Promise<ImportedCanvas> {
  const text = await file.text();

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("Invalid JSON file");
  }

  const semantic = semanticDiagramSchema.safeParse(parsed);
  if (semantic.success) {
    const { components, connections } = semantic.data;
    const columns = new Map<string, number>();
    const ranks = new Map(components.map((component) => [component.id, 0]));
    for (let pass = 0; pass < components.length; pass += 1) {
      let changed = false;
      for (const connection of connections) {
        const source = ranks.get(connection.source);
        const target = ranks.get(connection.target);
        if (source !== undefined && target !== undefined && target <= source) {
          ranks.set(connection.target, source + 1);
          changed = true;
        }
      }
      if (!changed) break;
    }
    const nodes: Node[] = components.map((component, index) => {
      const column = component.position
        ? Math.round(component.position.x / 250)
        : (ranks.get(component.id) ?? index);
      const row = columns.get(String(column)) ?? 0;
      columns.set(String(column), row + 1);
      return {
        id: component.id,
        type: component.type,
        position: component.position ?? {
          x: 100 + column * 250,
          y: 100 + row * 150,
        },
        ...(component.parentId ? { parentId: component.parentId } : {}),
        data: {
          label: component.label,
          ...(component.description
            ? { description: component.description }
            : {}),
        },
      };
    });
    const edges: Edge[] = connections.map((connection, index) => ({
      id: connection.id ?? `connection-${index + 1}`,
      source: connection.source,
      target: connection.target,
      type: "default",
      ...(connection.label
        ? { label: connection.label, data: { label: connection.label } }
        : {}),
      markerEnd: { type: "arrowclosed" },
    }));
    const graph = canvasSnapshotSyncSchema.safeParse({
      nodes,
      edges,
      baseRevision: 0,
    });
    if (!graph.success) {
      const issue = graph.error.issues[0];
      throw new Error(
        `Invalid diagram: ${issue?.path.join(".")} — ${issue?.message}`,
      );
    }
    return { nodes, edges, title: semantic.data.title };
  }

  const result = canvasJsonSchema.safeParse(parsed);
  if (!result.success) {
    const firstError = result.error.issues[0];
    throw new Error(
      `Invalid canvas file: ${firstError?.path.join(".")} — ${firstError?.message}`,
    );
  }

  const graph = canvasSnapshotSyncSchema.safeParse({
    nodes: result.data.nodes,
    edges: result.data.edges,
    baseRevision: 0,
  });
  if (!graph.success) {
    const issue = graph.error.issues[0];
    throw new Error(
      `Invalid canvas graph: ${issue?.path.join(".")} — ${issue?.message}`,
    );
  }

  return {
    nodes: result.data.nodes,
    edges: result.data.edges,
    title: result.data.title,
  };
}
