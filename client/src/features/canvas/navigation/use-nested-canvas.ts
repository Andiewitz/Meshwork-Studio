import {
  useCallback,
  useEffect,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import type { Edge, Node, ReactFlowInstance } from "@xyflow/react";
import type { NestedCanvasLevel } from "@/features/workspace/utils/nestedCanvas";
import { getNodeDimensions } from "@/features/workspace/utils/nodeGeometry";

/** One open level: the node that was opened, plus the canvas it hid. */
export interface CanvasLevel extends NestedCanvasLevel {
  label: string;
  viewport: { x: number; y: number; zoom: number };
}

export type CanvasTransition = "idle" | "entering" | "exiting";

interface NestedCanvasOptions {
  workspaceId: string;
  nodes: Node[];
  edges: Edge[];
  setNodes: Dispatch<SetStateAction<Node[]>>;
  setEdges: Dispatch<SetStateAction<Edge[]>>;
  setSelectedNodeId: Dispatch<SetStateAction<string | null>>;
  /** Clears undo history, because a level change is a different canvas. */
  resetHistory: () => void;
  getViewport: ReactFlowInstance["getViewport"];
  setViewport: ReactFlowInstance["setViewport"];
  fitView: ReactFlowInstance["fitView"];
}

/**
 * Going into a node's sub-canvas and coming back out.
 *
 * The parent canvas is kept on a stack so it can be restored exactly: nodes,
 * edges and viewport. `canvasTransition` blocks edits and saves while the
 * 200–300 ms swap plays, so a half-swapped canvas is never persisted.
 */
export function useNestedCanvas({
  workspaceId,
  nodes,
  edges,
  setNodes,
  setEdges,
  setSelectedNodeId,
  resetHistory,
  getViewport,
  setViewport,
  fitView,
}: NestedCanvasOptions) {
  const [canvasStack, setCanvasStack] = useState<CanvasLevel[]>([]);
  const isNested = canvasStack.length > 0;
  useEffect(resetHistory, [workspaceId, canvasStack, resetHistory]);
  const [canvasTransition, setCanvasTransition] =
    useState<CanvasTransition>("idle");

  // Smooth enter: zoom into node → fade → swap → fade back
  const enterNode = useCallback(
    (node: Node) => {
      if (canvasTransition !== "idle") return;
      setCanvasTransition("entering");

      const viewport = getViewport();
      // Save current state
      setCanvasStack((prev) => [
        ...prev,
        {
          nodeId: node.id,
          label: (node.data?.label as string) || "Untitled",
          nodes: JSON.parse(JSON.stringify(nodes)),
          edges: JSON.parse(JSON.stringify(edges)),
          viewport,
        },
      ]);

      // Phase 1: zoom into the node (200ms)
      const { width: nodeW, height: nodeH } = getNodeDimensions(node);
      const targetZoom =
        Math.min(4, window.innerWidth / nodeW, window.innerHeight / nodeH) *
        0.6;
      setViewport(
        {
          x:
            -(node.position.x + nodeW / 2) * targetZoom + window.innerWidth / 2,
          y:
            -(node.position.y + nodeH / 2) * targetZoom +
            window.innerHeight / 2,
          zoom: targetZoom,
        },
        { duration: 250 },
      );

      // Phase 2: after zoom, swap content and fade in
      setTimeout(() => {
        const subCanvas = (node.data?.subCanvas as
          { nodes?: Node[]; edges?: Edge[] } | undefined) ?? {
          nodes: [],
          edges: [],
        };
        setNodes(subCanvas.nodes || []);
        setEdges(subCanvas.edges || []);
        setSelectedNodeId(null);
        setTimeout(() => {
          fitView({ duration: 300, padding: 0.2 });
          setCanvasTransition("idle");
        }, 50);
      }, 250);
    },
    [
      canvasTransition,
      nodes,
      edges,
      setNodes,
      setEdges,
      setSelectedNodeId,
      getViewport,
      setViewport,
      fitView,
    ],
  );

  // Smooth exit: fade → swap → restore viewport
  const exitToLevel = useCallback(
    (targetIndex: number) => {
      if (canvasStack.length === 0 || canvasTransition !== "idle") return;
      setCanvasTransition("exiting");

      // Save current sub-canvas into the parent node's data
      const currentLevel = canvasStack[canvasStack.length - 1];
      const parentNodes = currentLevel.nodes.map((n) => {
        if (n.id === currentLevel.nodeId) {
          return { ...n, data: { ...n.data, subCanvas: { nodes, edges } } };
        }
        return n;
      });

      // Cascade save if jumping multiple levels
      let restoredNodes = parentNodes;
      let restoredEdges = currentLevel.edges;
      let restoredViewport = currentLevel.viewport;

      if (targetIndex < canvasStack.length - 1) {
        for (let i = canvasStack.length - 2; i >= targetIndex; i--) {
          const level = canvasStack[i];
          restoredNodes = level.nodes.map((n) => {
            if (n.id === level.nodeId) {
              return {
                ...n,
                data: {
                  ...n.data,
                  subCanvas: { nodes: restoredNodes, edges: restoredEdges },
                },
              };
            }
            return n;
          });
          restoredEdges = level.edges;
          restoredViewport = level.viewport;
        }
      }

      // Phase 1: fade out (200ms via CSS), then swap
      setTimeout(() => {
        setNodes(restoredNodes);
        setEdges(restoredEdges);
        setCanvasStack((prev) => prev.slice(0, targetIndex));
        setSelectedNodeId(null);
        setTimeout(() => {
          setViewport(restoredViewport, { duration: 300 });
          setCanvasTransition("idle");
        }, 50);
      }, 200);
    },
    [
      canvasStack,
      canvasTransition,
      nodes,
      edges,
      setNodes,
      setEdges,
      setSelectedNodeId,
      setViewport,
    ],
  );

  // The setters leave the hook because a load closes every level: the saved
  // document is always the root canvas, never the child on screen.
  return {
    canvasStack,
    setCanvasStack,
    canvasTransition,
    setCanvasTransition,
    isNested,
    enterNode,
    exitToLevel,
  };
}
