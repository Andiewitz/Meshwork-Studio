import {
  useCallback,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from "react";
import {
  applyEdgeChanges,
  type Connection,
  type Edge,
  type EdgeChange,
  type Node,
} from "@xyflow/react";
import { nanoid } from "nanoid";
import type {
  EdgeStyle,
  EdgeType,
} from "@/features/workspace/utils/canvas-settings";
import {
  createConnections,
  type ConnectionPreset,
} from "@/features/workspace/utils/connection-styles";
import { useToast } from "@/hooks/use-toast";

interface CanvasEdgeEditsOptions {
  graph: {
    nodes: Node[];
    edges: Edge[];
    setEdges: Dispatch<SetStateAction<Edge[]>>;
  };
  guards: { canEdit: boolean; draftConflictRef: MutableRefObject<boolean> };
  selection: {
    selectedEdgeId: string | null;
    setSelectedEdgeId: Dispatch<SetStateAction<string | null>>;
  };
  /** The toolbar settings a new edge takes its look from. */
  connection: {
    preset: ConnectionPreset;
    edgeType: EdgeType;
    edgeStyle: EdgeStyle;
    hasArrow: boolean;
    dark: boolean;
  };
  takeSnapshot: () => void;
  /** Sends edge changes to the collaborators. */
  sendEdgesChange: (changes: EdgeChange[]) => void;
}

/**
 * Every change that touches edges: data, delete, bulk update of the selection,
 * and a new connection from the canvas drag.
 *
 * A refused connection is reported, not silently dropped, because React Flow
 * refuses duplicates by edge id.
 */
export function useCanvasEdgeEdits({
  graph,
  guards,
  selection,
  connection,
  takeSnapshot,
  sendEdgesChange,
}: CanvasEdgeEditsOptions) {
  const { nodes, edges, setEdges } = graph;
  const { canEdit, draftConflictRef } = guards;
  const { selectedEdgeId, setSelectedEdgeId } = selection;
  const { preset, edgeType, edgeStyle, hasArrow, dark } = connection;
  const { toast } = useToast();

  const updateEdgeData = useCallback(
    (id: string, newData: Partial<Record<string, unknown>>) => {
      if (!canEdit || draftConflictRef.current) return;
      takeSnapshot();
      setEdges((eds) =>
        eds.map((edge): Edge => {
          if (edge.id === id) {
            const labelVal =
              newData.label !== undefined
                ? newData.label
                : edge.data?.label || edge.label || "";
            return {
              ...edge,
              label: labelVal as string | undefined,
              data: { ...edge.data, ...newData },
            };
          }
          return edge;
        }),
      );
    },
    [takeSnapshot, setEdges, canEdit, draftConflictRef],
  );

  const deleteEdge = useCallback(
    (id: string) => {
      if (!canEdit || draftConflictRef.current) return;
      takeSnapshot();
      setEdges((eds) => eds.filter((edge) => edge.id !== id));
      if (selectedEdgeId === id) setSelectedEdgeId(null);
    },
    [
      takeSnapshot,
      setEdges,
      selectedEdgeId,
      setSelectedEdgeId,
      canEdit,
      draftConflictRef,
    ],
  );

  /** Applies one transform to every selected edge in a single history step. */
  const updateSelectedConnections = useCallback(
    (update: (edge: Edge) => Edge) => {
      if (!canEdit || draftConflictRef.current) return;
      const selected = edges.filter(
        (edge) => edge.selected || edge.id === selectedEdgeId,
      );
      if (!selected.length) return;
      takeSnapshot();
      const changes: EdgeChange[] = selected.map((edge) => ({
        type: "replace",
        id: edge.id,
        item: update(edge),
      }));
      setEdges((current) => applyEdgeChanges(changes, current));
      sendEdgesChange(changes);
    },
    [
      canEdit,
      draftConflictRef,
      edges,
      selectedEdgeId,
      takeSnapshot,
      setEdges,
      sendEdgesChange,
    ],
  );

  const onConnect = useCallback(
    (
      params: Connection,
      options: { recordHistory?: boolean; label?: string } = {},
    ) => {
      if (!canEdit || draftConflictRef.current) return;
      const result = createConnections(
        edges,
        params,
        preset,
        edgeType,
        edgeStyle,
        hasArrow,
        dark,
        nodes,
        () => nanoid(),
      );
      if (!result.added.length) {
        toast({
          title: "Connection already exists",
          description:
            "Choose different handles or remove the existing connection first.",
        });
        return;
      }
      if (options.recordHistory !== false) takeSnapshot();
      const labeledEdges = options.label
        ? result.edges.map((edge) =>
            result.added.some((added) => added.id === edge.id)
              ? {
                  ...edge,
                  label: options.label,
                  data: { ...edge.data, label: options.label },
                }
              : edge,
          )
        : result.edges;
      const labeledAdded = result.added.map((edge) =>
        options.label
          ? {
              ...edge,
              label: options.label,
              data: { ...edge.data, label: options.label },
            }
          : edge,
      );
      setEdges(labeledEdges);
      sendEdgesChange(
        labeledAdded.map((item) => ({ type: "add" as const, item })),
      );
    },
    [
      canEdit,
      draftConflictRef,
      edges,
      nodes,
      preset,
      edgeType,
      edgeStyle,
      hasArrow,
      dark,
      toast,
      takeSnapshot,
      setEdges,
      sendEdgesChange,
    ],
  );

  return { updateEdgeData, deleteEdge, updateSelectedConnections, onConnect };
}
