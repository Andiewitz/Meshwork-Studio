import { copyFoldIds } from "../folds/folds";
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
  onApplied?: (
    before: { nodes: Node[]; edges: Edge[] },
    after: { nodes: Node[]; edges: Edge[] },
  ) => void;
  onOpenNewProject?: (diagram: {
    title?: string;
    nodes: Node[];
    edges: Edge[];
  }) => void;
}

export type DiagramImportMode = "NEW" | "INSERT" | "REPLACE";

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
  onApplied,
  onOpenNewProject,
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
    async (
      e: ChangeEvent<HTMLInputElement>,
      requestedMode?: DiagramImportMode,
    ) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        if (!canImport) {
          throw new Error(
            "Resolve the current save conflict before importing a diagram.",
          );
        }
        const imported = await importFromJson(file);
        const { nodes: importedNodes, edges: importedEdges } = imported;
        const hasCurrentGraph = nodes.length > 0 || edges.length > 0;
        const mode =
          requestedMode ??
          (hasCurrentGraph
            ? window.prompt(
                `Import ${importedNodes.length} components and ${importedEdges.length} connections. Type NEW to open in a new project, INSERT to add beside this diagram, or REPLACE to replace it.`,
                "NEW",
              )
            : "REPLACE");
        if (mode === "NEW") {
          onOpenNewProject?.({
            title: imported.title,
            nodes: importedNodes,
            edges: importedEdges,
          });
          e.target.value = "";
          return;
        }
        if (mode !== "INSERT" && mode !== "REPLACE") {
          e.target.value = "";
          return;
        }
        let nextNodes = importedNodes;
        let nextEdges = importedEdges;
        if (mode === "INSERT" && hasCurrentGraph) {
          const ids = new Map(
            importedNodes.map((node) => [node.id, crypto.randomUUID()]),
          );
          function importedId(original: string) {
            const id = ids.get(original);
            if (!id) throw new Error("Missing component in imported drawing");
            return id;
          }
          const maxRight = nodes.length
            ? Math.max(
                ...nodes.map((node) => node.position.x + (node.width ?? 168)),
              )
            : 0;
          const minLeft = importedNodes.length
            ? Math.min(...importedNodes.map((node) => node.position.x))
            : 0;
          const offset = importedNodes.length ? maxRight + 160 - minLeft : 0;
          nextNodes = copyFoldIds(importedNodes, () => crypto.randomUUID()).map(
            (node) => ({
              ...node,
              id: importedId(node.id),
              parentId: node.parentId ? ids.get(node.parentId) : undefined,
              position: { ...node.position, x: node.position.x + offset },
            }),
          );
          nextEdges = importedEdges.map((edge) => ({
            ...edge,
            id: crypto.randomUUID(),
            source: importedId(edge.source),
            target: importedId(edge.target),
          }));
          // Validate the combined graph before changing visible state.
          const { canvasSnapshotSyncSchema } = await import("@shared/canvas");
          const combined = canvasSnapshotSyncSchema.safeParse({
            nodes: [...nodes, ...nextNodes],
            edges: [...edges, ...nextEdges],
            baseRevision: 0,
          });
          if (!combined.success)
            throw new Error(
              `Cannot insert diagram: ${combined.error.issues[0]?.message}`,
            );
        }
        takeSnapshot({ nodes, edges });
        setNodes(
          orderNodesByHierarchy(
            normalizeNodeDimensions(
              mode === "INSERT" ? [...nodes, ...nextNodes] : nextNodes,
            ),
          ),
        );
        const normalizedEdges = nextEdges.map((edge) => ({
          ...edge,
          label:
            edge.label ??
            (typeof edge.data?.label === "string"
              ? edge.data.label
              : undefined),
        }));
        const appliedNodes =
          mode === "INSERT" ? [...nodes, ...nextNodes] : nextNodes;
        const appliedEdges =
          mode === "INSERT" ? [...edges, ...normalizedEdges] : normalizedEdges;
        onApplied?.(
          { nodes, edges },
          { nodes: appliedNodes, edges: appliedEdges },
        );
        setEdges(appliedEdges);
        requestAnimationFrame(
          () => void rfInstance.fitView({ duration: 250, padding: 0.25 }),
        );
        toast({
          title: `${mode === "INSERT" ? "Added" : "Imported"} ${importedNodes.length} components`,
        });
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
      onApplied,
      onOpenNewProject,
      nodes,
      edges,
      rfInstance,
      toast,
    ],
  );

  const previewImportJson = useCallback(async (text: string) => {
    const file = new File([text], "pasted-diagram.json", {
      type: "application/json",
    });
    return importFromJson(file);
  }, []);

  const handleImportText = useCallback(
    (text: string, mode: DiagramImportMode = "NEW") => {
      const file = new File([text], "pasted-diagram.json", {
        type: "application/json",
      });
      const target = {
        files: [file],
        value: "",
      } as unknown as HTMLInputElement;
      return handleImportJson(
        { target } as ChangeEvent<HTMLInputElement>,
        mode,
      );
    },
    [handleImportJson],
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
    previewImportJson,
    handleImportText,
  };
}
