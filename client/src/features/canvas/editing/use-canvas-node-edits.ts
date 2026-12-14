import {
  useCallback,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from "react";
import { useReactFlow, type Edge, type Node } from "@xyflow/react";
import { nodeBrands } from "@/components/canvas/nodes/SystemNode";
import {
  legacyFallbackBrand,
  prepareLegacyNodeForEdit,
} from "@/components/canvas/nodes/legacyNodeAppearance";
import { mapNodeType } from "@/features/workspace/utils/unknownNode";
import {
  CONTAINER_TYPES,
  NODE_SIZES,
  VALID_TYPES,
} from "@/features/workspace/utils/nodeRegistry";
import {
  NODE_DESCRIPTIONS,
  nodeTypesList,
  trackNodeUsage,
} from "@/features/workspace/utils/nodeTypes";
import { withNodeDimensions } from "@/features/workspace/utils/nodeGeometry";
import {
  duplicateCanvasSubtrees,
  expandNodeSubtreeIds,
} from "@/features/workspace/utils/containment";
import type { WorkspaceTab } from "@/hooks/use-workspace-panels";
import { useToast } from "@/hooks/use-toast";

interface CanvasNodeEditsOptions {
  /** The graph on screen, and the setters that change it. */
  graph: {
    nodes: Node[];
    edges: Edge[];
    setNodes: Dispatch<SetStateAction<Node[]>>;
    setEdges: Dispatch<SetStateAction<Edge[]>>;
  };
  /** Who may edit, and whether a local draft is blocking edits. */
  guards: { canEdit: boolean; draftConflictRef: MutableRefObject<boolean> };
  /** The selected node, and the panels that follow it. */
  selection: {
    selectedNodeId: string | null;
    setSelectedNodeId: Dispatch<SetStateAction<string | null>>;
    setSelectedEdgeId: Dispatch<SetStateAction<string | null>>;
    setActiveTab: Dispatch<SetStateAction<WorkspaceTab>>;
  };
  /** Records the graph before a change, so undo can restore it. */
  takeSnapshot: () => void;
  /** Sends a whole-canvas change to the collaborators. */
  broadcastSnapshotChange: (
    previous: { nodes: Node[]; edges: Edge[] },
    next: { nodes: Node[]; edges: Edge[] },
  ) => void;
}

/**
 * Every change that touches nodes: add, delete, restyle, retype, duplicate,
 * focus. Each one takes a history snapshot first, so undo is one step behind.
 *
 * Edge-only changes live in `useCanvasEdgeEdits`.
 */
export function useCanvasNodeEdits({
  graph,
  guards,
  selection,
  takeSnapshot,
  broadcastSnapshotChange,
}: CanvasNodeEditsOptions) {
  const { nodes, edges, setNodes, setEdges } = graph;
  const { canEdit, draftConflictRef } = guards;
  const { selectedNodeId, setSelectedNodeId, setSelectedEdgeId, setActiveTab } =
    selection;
  const { toast } = useToast();
  const { fitView } = useReactFlow();

  /** Selects one node, centres it, and opens its properties. */
  const focusNode = useCallback(
    (nodeId: string) => {
      const node = nodes.find((n) => n.id === nodeId);
      if (node) {
        void fitView({
          nodes: [node],
          duration: 800,
          padding: 1.2,
        });
        setNodes((current) =>
          current.map((item) => ({ ...item, selected: item.id === nodeId })),
        );
        setSelectedNodeId(nodeId);
        setSelectedEdgeId(null);
        setActiveTab("properties");
      }
    },
    [
      nodes,
      fitView,
      setNodes,
      setSelectedNodeId,
      setSelectedEdgeId,
      setActiveTab,
    ],
  );

  const addNode = useCallback(
    (type: string, label: string, position = { x: 100, y: 100 }) => {
      if (!canEdit || draftConflictRef.current) return;
      takeSnapshot();
      const nodeTypeInfo = nodeTypesList.find((n) => n.type === type);
      const dim = NODE_SIZES[type] || { w: 168, h: 96 };
      const newNode: Node = {
        id: `${type}-${Date.now()}`,
        type,
        position,
        width: dim.w,
        height: dim.h,
        style: {},
        data: {
          label: label,
          category: nodeTypeInfo?.category || "Core",
          description: NODE_DESCRIPTIONS[type] || "",
          tags: [],
          icon: null,
          theme: "default",
          ai: {
            summary: "",
            notes: "",
            lastAnalyzed: null,
          },
        },
      };
      setNodes((nds) => nds.concat(newNode));
      trackNodeUsage(type);
      return newNode;
    },
    [takeSnapshot, setNodes, canEdit, draftConflictRef],
  );

  /** Deletes the nodes and every nested child; edges to them go too. */
  const deleteNodes = useCallback(
    (ids: string[]) => {
      if (!canEdit || draftConflictRef.current) return;
      takeSnapshot();
      const idsToDelete = expandNodeSubtreeIds(nodes, ids);
      setNodes((nds) => nds.filter((node) => !idsToDelete.has(node.id)));
      setEdges((eds) =>
        eds.filter(
          (edge) =>
            !idsToDelete.has(edge.source) && !idsToDelete.has(edge.target),
        ),
      );
      if (selectedNodeId && idsToDelete.has(selectedNodeId))
        setSelectedNodeId(null);
    },
    [
      takeSnapshot,
      nodes,
      setNodes,
      setEdges,
      canEdit,
      draftConflictRef,
      selectedNodeId,
      setSelectedNodeId,
    ],
  );

  const deleteNode = useCallback(
    (id: string) => deleteNodes([id]),
    [deleteNodes],
  );

  const updateNodeData = useCallback(
    (id: string, newData: Partial<Record<string, unknown>>) => {
      if (!canEdit || draftConflictRef.current) return;
      takeSnapshot();
      setNodes((nds) =>
        nds.map((node) => {
          if (node.id === id) {
            const editable = prepareLegacyNodeForEdit(
              node,
              nodeBrands[node.type || ""] || legacyFallbackBrand,
            );
            return { ...editable, data: { ...editable.data, ...newData } };
          }
          return node;
        }),
      );
    },
    [takeSnapshot, setNodes, canEdit, draftConflictRef],
  );

  const updateNodeType = useCallback(
    (id: string, type: string) => {
      if (!canEdit || draftConflictRef.current || !VALID_TYPES.has(type))
        return;
      const node = nodes.find((item) => item.id === id);
      if (!node) return;
      if (
        !CONTAINER_TYPES.has(type) &&
        nodes.some((item) => item.parentId === id)
      ) {
        toast({
          title: "Choose a container type",
          description:
            "This node contains other nodes. Move them out before mapping it to a non-container type.",
          variant: "destructive",
        });
        return;
      }
      const mapped = mapNodeType(node, type);
      const nextNodes = nodes.map((item) => (item.id === id ? mapped : item));
      takeSnapshot();
      setNodes(nextNodes);
      broadcastSnapshotChange({ nodes, edges }, { nodes: nextNodes, edges });
    },
    [
      nodes,
      edges,
      canEdit,
      draftConflictRef,
      toast,
      takeSnapshot,
      setNodes,
      broadcastSnapshotChange,
    ],
  );

  const updateNodeStyle = useCallback(
    (id: string, style: Partial<Record<string, unknown>>) => {
      if (!canEdit || draftConflictRef.current) return;
      takeSnapshot();
      const snappedStyle: Record<string, unknown> = { ...style };
      const width =
        typeof snappedStyle.width === "number"
          ? Math.round(snappedStyle.width / 24) * 24
          : undefined;
      const height =
        typeof snappedStyle.height === "number"
          ? Math.round(snappedStyle.height / 24) * 24
          : undefined;
      delete snappedStyle.width;
      delete snappedStyle.height;

      setNodes((nds) =>
        nds.map((node) => {
          if (node.id === id) {
            const editable = prepareLegacyNodeForEdit(
              node,
              nodeBrands[node.type || ""] || legacyFallbackBrand,
            );
            return withNodeDimensions(
              { ...editable, style: { ...editable.style, ...snappedStyle } },
              { width, height },
            );
          }
          return node;
        }),
      );
    },
    [takeSnapshot, setNodes, canEdit, draftConflictRef],
  );

  const duplicateNode = useCallback(
    (id: string) => {
      if (!canEdit || draftConflictRef.current) return;
      takeSnapshot();
      const timestamp = Date.now();
      const copies = duplicateCanvasSubtrees(
        nodes,
        edges,
        [id],
        (node, index) => `${node.id}-copy-${timestamp}-${index}`,
        (edge, index) => `${edge.id}-copy-${timestamp}-${index}`,
      );
      setNodes((nds) =>
        nds.concat(copies.nodes.map((node) => ({ ...node, selected: false }))),
      );
      setEdges((eds) =>
        eds.concat(copies.edges.map((edge) => ({ ...edge, selected: false }))),
      );
    },
    [nodes, edges, setNodes, setEdges, takeSnapshot, canEdit, draftConflictRef],
  );

  const duplicateSelection = useCallback(
    (ids: string[]) => {
      if (!canEdit || draftConflictRef.current || ids.length === 0) return;
      takeSnapshot();
      const timestamp = Date.now();
      const copies = duplicateCanvasSubtrees(
        nodes,
        edges,
        ids,
        (node, index) => `${node.id}-copy-${timestamp}-${index}`,
        (edge, index) => `${edge.id}-copy-${timestamp}-${index}`,
      );
      setNodes((nds) => [
        ...nds.map((n) => ({ ...n, selected: false })),
        ...copies.nodes,
      ]);
      setEdges((eds) => [...eds, ...copies.edges]);
    },
    [nodes, edges, setNodes, setEdges, takeSnapshot, canEdit, draftConflictRef],
  );

  return {
    focusNode,
    addNode,
    deleteNodes,
    deleteNode,
    updateNodeData,
    updateNodeType,
    updateNodeStyle,
    duplicateNode,
    duplicateSelection,
  };
}
