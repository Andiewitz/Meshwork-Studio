import { useCallback, useRef, useState } from "react";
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

  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  // Consecutive keystrokes in one property field are one edit. A blur,
  // another action or a history jump ends that edit.
  const field = useRef<Element | null>(null);
  const refresh = useCallback(() => {
    field.current = null;
    setCanUndo(history.current.length > 0);
    setCanRedo(redoStack.current.length > 0);
  }, []);

  // A remote change makes older local steps unsafe, so drop them all.
  const clearHistoryForRemoteChange = useCallback(() => {
    if (history.current.length || redoStack.current.length) {
      history.current = [];
      redoStack.current = [];
      refresh();
      toast({
        title: "Undo history cleared",
        description:
          "A collaborator changed the canvas, so older undo steps are no longer safe to apply.",
      });
    }
  }, [toast, refresh]);

  const resetHistory = useCallback(() => {
    history.current = [];
    redoStack.current = [];
    refresh();
  }, [refresh]);

  const takeSnapshot = useCallback(
    (snapshot: CanvasSnapshot) => {
      const active = document.activeElement;
      const input = active?.matches(
        ".workspace-properties-frame textarea, .workspace-properties-frame input:is([type=text], [type=number], :not([type]))",
      )
        ? active
        : null;
      if (input && field.current === input) return;
      history.current.push(copySnapshot(snapshot));
      if (history.current.length > MAX_HISTORY) history.current.shift();
      redoStack.current = [];
      refresh();
      field.current = input;
      input?.addEventListener(
        "blur",
        () => {
          if (field.current === input) field.current = null;
        },
        { once: true },
      );
    },
    [refresh],
  );

  /** Pops the last undo step and parks `current` on the redo stack. */
  const undoFrom = useCallback(
    (current: CanvasSnapshot) => {
      const previous = history.current.pop();
      if (!previous) return null;
      redoStack.current.push(copySnapshot(current));
      refresh();
      return previous;
    },
    [refresh],
  );

  /** Pops the last redo step and parks `current` on the undo stack. */
  const redoFrom = useCallback(
    (current: CanvasSnapshot) => {
      const next = redoStack.current.pop();
      if (!next) return null;
      history.current.push(copySnapshot(current));
      refresh();
      return next;
    },
    [refresh],
  );

  return {
    canUndo,
    canRedo,
    clearHistoryForRemoteChange,
    resetHistory,
    takeSnapshot,
    undoFrom,
    redoFrom,
  };
}
