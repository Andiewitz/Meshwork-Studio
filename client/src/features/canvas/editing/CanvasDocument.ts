import { createContext, useContext } from "react";
import type { Node, Edge } from "@xyflow/react";

// Assistant edits target the complete drawing, even when React Flow is showing stacks.
export interface CanvasDocument {
  nodes: Node[];
  edges: Edge[];
  getNodes: () => Node[];
  getEdges: () => Edge[];
  setNodes: (nodes: Node[]) => void;
  setEdges: (edges: Edge[]) => void;
}
export const CanvasDocumentContext = createContext<CanvasDocument | null>(null);
export function useCanvasDocument(fallback: CanvasDocument) {
  return useContext(CanvasDocumentContext) ?? fallback;
}
