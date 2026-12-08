import {
  useCallback,
  useRef,
  type ChangeEvent,
  type Dispatch,
  type SetStateAction,
} from "react";
import type { Edge, Node, ReactFlowInstance } from "@xyflow/react";
import {
  exportAsPng,
  exportAsSvg,
  exportAsJson,
  importFromJson,
} from "@/features/workspace/utils/exportCanvas";
import { normalizeNodeDimensions } from "@/features/workspace/utils/nodeGeometry";
import { orderNodesByHierarchy } from "@/features/workspace/utils/containment";
import { useToast } from "./use-toast";

interface CanvasExportOptions {
  rfInstance: ReactFlowInstance;
  title?: string;
  nodes: Node[];
  edges: Edge[];
  setNodes: Dispatch<SetStateAction<Node[]>>;
  setEdges: Dispatch<SetStateAction<Edge[]>>;
}

/**
 * Canvas export (PNG, SVG, JSON) and JSON import for the workspace page.
 * The file input is owned here so callers only wire up the returned ref.
 */
export function useCanvasExport({
  rfInstance,
  title,
  nodes,
  edges,
  setNodes,
  setEdges,
}: CanvasExportOptions) {
  const { toast } = useToast();
  const importFileRef = useRef<HTMLInputElement>(null);

  const handleExportPng = useCallback(async () => {
    try {
      await exportAsPng(rfInstance, title);
      toast({ title: "Exported as PNG", variant: "success" });
    } catch (e: unknown) {
      toast({
        title: "Export failed",
        description: e instanceof Error ? e.message : String(e),
        variant: "destructive",
      });
    }
  }, [rfInstance, title, toast]);

  const handleExportSvg = useCallback(async () => {
    try {
      await exportAsSvg(rfInstance, title);
      toast({ title: "Exported as SVG", variant: "success" });
    } catch (e: unknown) {
      toast({
        title: "Export failed",
        description: e instanceof Error ? e.message : String(e),
        variant: "destructive",
      });
    }
  }, [rfInstance, title, toast]);

  const handleExportJson = useCallback(() => {
    exportAsJson(nodes, edges, title || "canvas");
    toast({ title: "Exported as JSON", variant: "success" });
  }, [nodes, edges, title, toast]);

  const handleImportJson = useCallback(
    async (e: ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const { nodes: importedNodes, edges: importedEdges } =
          await importFromJson(file);
        setNodes(orderNodesByHierarchy(normalizeNodeDimensions(importedNodes)));
        setEdges(importedEdges);
        toast({ title: `Imported ${importedNodes.length} nodes` });
      } catch (err: unknown) {
        toast({
          title: "Import failed",
          description: err instanceof Error ? err.message : String(err),
          variant: "destructive",
        });
      }
      e.target.value = ""; // Reset file input
    },
    [setNodes, setEdges, toast],
  );

  /** Export a snapshot that is not the live canvas, such as a local draft. */
  const handleExportJsonDraft = useCallback(
    (draftNodes: Node[], draftEdges: Edge[], suffix: string) => {
      exportAsJson(draftNodes, draftEdges, `${title || "canvas"}-${suffix}`);
    },
    [title],
  );

  return {
    importFileRef,
    handleExportPng,
    handleExportSvg,
    handleExportJson,
    handleExportJsonDraft,
    handleImportJson,
  };
}
