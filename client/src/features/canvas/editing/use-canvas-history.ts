import { useCallback, useRef } from "react";
import type { Edge, Node } from "@xyflow/react";
import { useToast } from "@/hooks/use-toast";

/** One point in the canvas undo history. */
export interface CanvasSnapshot {
  nodes: Node[];
  edges: Edge[];
}

const MAX_HISTORY = 50;

function copySnapshot(snapshot: CanvasSnapshot): CanvasSnapshot {
  return {
    nodes: JSON.parse(JSON.stringify(snapshot.nodes)),
    edges: JSON.parse(JSON.stringify(snapshot.edges)),
  };
}

/**
 * Undo and redo stacks for the workspace canvas.
 * Holds the stacks only: the page decides when a change may be applied, and
 * writes the returned snapshot back into the canvas.
 */
export function useCanvasHistory() {
  const { toast } = useToast();
  const history = useRef<CanvasSnapshot[]>([]);
  const redoStack = useRef<CanvasSnapshot[]>([]);

  // A remote change makes older local steps unsafe, so drop them all.
  const clearHistoryForRemoteChange = useCallback(() => {
    if (history.current.length || redoStack.current.length) {
      history.current = [];
      redoStack.current = [];
      toast({
        title: "Undo history cleared",
        description:
          "A collaborator changed the canvas, so older undo steps are no longer safe to apply.",
      });
    }
  }, [toast]);

  const resetHistory = useCallback(() => {
    history.current = [];
    redoStack.current = [];
  }, []);

  const takeSnapshot = useCallback((snapshot: CanvasSnapshot) => {
    history.current.push(copySnapshot(snapshot));
    if (history.current.length > MAX_HISTORY) history.current.shift();
    // A new change makes any redo target stale.
    redoStack.current = [];
  }, []);

  /** Pops the last undo step and parks `current` on the redo stack. */
  const undoFrom = useCallback((current: CanvasSnapshot) => {
    const previous = history.current.pop();
    if (!previous) return null;
    redoStack.current.push(copySnapshot(current));
    return previous;
  }, []);

  /** Pops the last redo step and parks `current` on the undo stack. */
  const redoFrom = useCallback((current: CanvasSnapshot) => {
    const next = redoStack.current.pop();
    if (!next) return null;
    history.current.push(copySnapshot(current));
    return next;
  }, []);

  return {
    clearHistoryForRemoteChange,
    resetHistory,
    takeSnapshot,
    undoFrom,
    redoFrom,
  };
}
