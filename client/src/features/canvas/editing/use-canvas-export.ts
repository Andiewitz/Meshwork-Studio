import {
  useCallback,
  type ChangeEvent,
  type Dispatch,
  type SetStateAction,
} from "react";
import type { Edge, Node, ReactFlowInstance } from "@xyflow/react";
import {
  exportAsPng,
  exportAsSvg,
  exportAsJson,
  exportAsSemanticJson,
  importFromJson,
} from "@/features/workspace/utils/export-canvas";
import { normalizeNodeDimensions } from "@/features/canvas/nodes/node-geometry";
import { orderNodesByHierarchy } from "@/features/canvas/nodes/containment";
import { useToast } from "@/hooks/use-toast";

interface CanvasExportOptions {
  rfInstance: ReactFlowInstance;
  title?: string;
  nodes: Node[];
  edges: Edge[];
  setNodes: Dispatch<SetStateAction<Node[]>>;
  setEdges: Dispatch<SetStateAction<Edge[]>>;
  takeSnapshot: (snapshot: { nodes: Node[]; edges: Edge[] }) => void;
  canImport: boolean;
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
  takeSnapshot,
  canImport,
}: CanvasExportOptions) {
  const { toast } = useToast();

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

  const handleExportDiagramJson = useCallback(() => {
    exportAsSemanticJson(nodes, edges, title || "canvas");
    toast({ title: "Exported editable diagram JSON", variant: "success" });
  }, [nodes, edges, title, toast]);

  const handleImportJson = useCallback(
    async (e: ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        if (!canImport) {
          throw new Error(
            "Resolve the current save conflict before importing a diagram.",
          );
        }
        const { nodes: importedNodes, edges: importedEdges } =
          await importFromJson(file);
        const hasCurrentGraph = nodes.length > 0 || edges.length > 0;
        if (hasCurrentGraph) {
          const confirmed = window.confirm(
            `Replace the current diagram with ${importedNodes.length} components and ${importedEdges.length} connections? This can be undone.`,
          );
          if (!confirmed) {
            e.target.value = "";
            return;
          }
        }
        takeSnapshot({ nodes, edges });
        setNodes(orderNodesByHierarchy(normalizeNodeDimensions(importedNodes)));
        const normalizedEdges = importedEdges.map((edge) => ({
          ...edge,
          label: edge.label ?? edge.data?.label,
        }));
        setEdges(normalizedEdges);
        requestAnimationFrame(
          () => void rfInstance.fitView({ duration: 250, padding: 0.25 }),
        );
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
    [
      setNodes,
      setEdges,
      takeSnapshot,
      canImport,
      nodes,
      edges,
      rfInstance,
      toast,
    ],
  );

  /** Export a snapshot that is not the live canvas, such as a local draft. */
  const handleExportJsonDraft = useCallback(
    (draftNodes: Node[], draftEdges: Edge[], suffix: string) => {
      exportAsJson(draftNodes, draftEdges, `${title || "canvas"}-${suffix}`);
    },
    [title],
  );

  return {
    handleExportPng,
    handleExportSvg,
    handleExportJson,
    handleExportDiagramJson,
    handleExportJsonDraft,
    handleImportJson,
  };
}
