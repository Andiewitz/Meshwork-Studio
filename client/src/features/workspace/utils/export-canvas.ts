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

export type CanvasJson = z.infer<typeof canvasJsonSchema>;

/** Imported items keep any passthrough fields the file carried. */
export interface ImportedCanvas {
  nodes: (Node & Record<string, unknown>)[];
  edges: (Edge & Record<string, unknown>)[];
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
    width: view.width * IMAGE_QUALITY,
    height: view.height * IMAGE_QUALITY,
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

export function exportAsJson(
  nodes: Node[],
  edges: Edge[],
  title = "canvas",
): void {
  const payload: CanvasJson = {
    title,
    nodes,
    edges,
    exportedAt: new Date().toISOString(),
    version: 1,
  };

  const json = JSON.stringify(payload, null, 2);
  downloadText(json, `${sanitizeFilename(title)}.json`);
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
  };
}
