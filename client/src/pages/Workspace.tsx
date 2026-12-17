import {
  FoldCanvas,
  FoldDialog,
  FoldFrames,
} from "@/features/canvas/folds/FoldControls";
import { foldScene, memberChanges } from "@/features/canvas/folds/folds";
import { useFoldEditor } from "@/features/canvas/folds/use-fold-editor";
import { CanvasDocumentContext } from "@/features/canvas/editing/CanvasDocument";
import { Layers } from "lucide-react";
import { Presentation } from "@/features/workspace/presentation/Presentation";
import { localizeChanges } from "@/features/canvas/editing/local-selection";
import { ConnectedStepDialog } from "@/features/workspace/components/ConnectedStepDialog";
import { connectStep } from "@/features/workspace/utils/connected-step";
import {
  arrangeSelection,
  selectionActions,
  type SelectionAction,
} from "@/features/canvas/editing/arrange-selection";
import { matchWorkspaceShortcut } from "@/features/canvas/shortcuts/shortcuts";
import { expandNodeSubtreeIds } from "@/features/canvas/nodes/containment";
import { useTheme } from "@/components/ThemeProvider";
import { DefaultLoading } from "@/components/loading-states";
import { ActionSearchBar } from "@/components/ui/action-searchbar";
import { ErrorState } from "@/components/ui/error-state";
import "@/workspace-theme.css";
import {
  ConnectionMode,
  Controls,
  MiniMap,
  ReactFlowProvider,
  SelectionMode,
  applyEdgeChanges,
  applyNodeChanges,
  useReactFlow,
  useViewport,
  type Edge,
  type EdgeChange,
  type Node,
  type NodeChange,
} from "@xyflow/react";
import { AnimatePresence, motion } from "framer-motion";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Helmet } from "react-helmet-async";

import { DeleteProjectDialog } from "@/features/projects/components/DeleteProjectDialog";
import { edgeTypes } from "@/features/canvas/edges/SketchEdge";
import { canvasChangeMessages } from "@/features/workspace/utils/canvas-change-messages";
import { nodeForRendering } from "@/features/canvas/nodes/unknown-node";
import { useAuth } from "@/hooks/use-auth";
import { useCanvas } from "@/features/canvas/persistence/use-canvas";
import { useToast } from "@/hooks/use-toast";
import { useWorkspaceActions } from "@/features/projects/actions/use-workspace-actions";
import {
  useWorkspace,
  useWorkspaceRole,
} from "@/features/projects/api/use-workspaces";
import { ApiError, formatUserErrorMessage } from "@/lib/error-utils";
import { boardLod } from "@/lib/sketch/lod";
import {
  handleSketchinessStorage,
  useSketchiness,
} from "@/lib/sketch/sketch-settings";
import {
  ArrowsRightLeftIcon as AlignHorizontalJustifyCenter,
  ArrowsUpDownIcon as AlignVerticalJustifyCenter,
  MinusIcon as Circle,
  DocumentDuplicateIcon as Copy,
  PencilSquareIcon as Edit2,
  Squares2X2Icon as Grid,
  TrashIcon as Trash2,
  HashtagIcon as Type,
} from "@heroicons/react/24/outline";
import {
  canDelete as canDeleteWorkspace,
  canEdit as canEditWorkspace,
} from "@shared/permissions";
import "@xyflow/react/dist/style.css";
import { useLocation, useParams } from "wouter";
import { PENDING_TEMPLATE_KEY } from "@/features/projects/templates/template-recovery";

import { nodeAccessibleLabel } from "@/features/canvas/nodes/node-presentation";
import { type ConnectionPreset } from "@/features/workspace/utils/connection-styles";

import { CollaboratorCursors } from "@/components/canvas/CollaboratorCursors";
import {
  CanvasLayoutDialog,
  layoutFingerprint,
} from "@/features/workspace/components/CanvasLayoutDialog";
import { CanvasNavigation } from "@/features/workspace/components/CanvasNavigation";
import { CanvasRecoveryNotice } from "@/features/workspace/components/CanvasRecoveryNotice";
import { ConnectionReviewDialog } from "@/features/workspace/components/ConnectionReviewDialog";
import { DiagramStarterChooser } from "@/features/workspace/components/DiagramStarterChooser";
import { WorkspaceHeader } from "@/features/workspace/components/WorkspaceHeader";
import { WorkspaceChatOverlay } from "@/features/workspace/components/WorkspaceChatOverlay";
import { WorkspacePropertiesPane } from "@/features/workspace/components/WorkspacePropertiesPane";
import { WorkspaceSettingsDialog } from "@/features/workspace/components/WorkspaceSettingsDialog";
import { WorkspaceToolbar } from "@/features/workspace/components/WorkspaceToolbar";
import {
  registerEnterNodeHandler,
  unregisterEnterNodeHandler,
} from "@/features/workspace/utils/canvas-events";
import {
  calculateContainment,
  calculateGlobalPosition,
} from "@/features/canvas/nodes/containment";
import {
  DIAGRAM_CONTEXTS,
  STARTER_RECOMMENDATIONS,
  canApplyDiagramStarter,
  createDiagramStarter,
  type DiagramContext,
  type DiagramStarter,
} from "@/features/workspace/utils/diagram-starters";
import { normalizeNodeDimensions } from "@/features/canvas/nodes/node-geometry";
import {
  nodeTypesList,
  searchNodeCatalog,
} from "@/features/canvas/nodes/node-types";
import { generateTemplate } from "@/features/workspace/utils/templates";
import { useCanvasEdgeEdits } from "@/features/canvas/editing/use-canvas-edge-edits";
import { useCanvasExport } from "@/features/canvas/editing/use-canvas-export";
import {
  useCanvasHistory,
  type CanvasSnapshot,
} from "@/features/canvas/editing/use-canvas-history";
import { useCanvasNodeEdits } from "@/features/canvas/editing/use-canvas-node-edits";
import { useCanvasPersistence } from "@/features/canvas/persistence/use-canvas-persistence";
import {
  useCanvasSaveState,
  type CanvasSaveState,
} from "@/features/canvas/persistence/use-canvas-save-state";
import { useDiagramStarter } from "@/hooks/use-diagram-starter";
import { useNestedCanvas } from "@/features/canvas/navigation/use-nested-canvas";
import { usePresence } from "@/hooks/use-presence";
import { useWorkspacePanels } from "@/hooks/use-workspace-panels";
import { useWorkspaceSettingsForm } from "@/hooks/use-workspace-settings-form";
import { useWorkspaceShortcuts } from "@/features/canvas/shortcuts/use-workspace-shortcuts";

import {
  type BgVariant,
  type EdgeStyle,
  type EdgeType,
} from "@/features/workspace/utils/canvas-settings";
import { materializeRootCanvas } from "@/features/workspace/utils/nested-canvas";

function WorkspaceView() {
  const [, setLocation] = useLocation();
  const { id } = useParams<{ id?: string }>();
  const workspaceId = id || "";
  const [cacheOwner] = useState(() =>
    Array.from(crypto.getRandomValues(new Uint8Array(16)), (value) =>
      value.toString(16).padStart(2, "0"),
    ).join(""),
  );
  const activeWorkspaceIdRef = useRef(workspaceId);
  activeWorkspaceIdRef.current = workspaceId;
  const {
    data: canvasData,
    isLoading: isCanvasLoading,
    syncAsync,
    isError: isCanvasError,
    error: canvasError,
    refetch: refetchCanvas,
  } = useCanvas(workspaceId);
  const {
    data: workspace,
    isLoading: isWorkspaceLoading,
    isError: isWorkspaceError,
    error: workspaceError,
    refetch: refetchWorkspace,
  } = useWorkspace(workspaceId);

  const isLoading = isCanvasLoading || isWorkspaceLoading;
  const isError = isCanvasError || isWorkspaceError;
  const { user } = useAuth();
  const { toast } = useToast();
  const {
    screenToFlowPosition,
    fitView,
    fitBounds,
    zoomIn,
    zoomOut,
    getViewport,
    setViewport,
  } = useReactFlow();
  const {
    handleDuplicate,
    handleDeleteWorkspace,
    deletion,
    handleRename,
    updateWorkspace,
  } = useWorkspaceActions({ workspaceId, title: workspace?.title });

  const [presenting, setPresenting] = useState(false);
  useEffect(() => setPresenting(false), [workspaceId]);
  const [nodes, setNodes] = useState<Node[]>([]);
  const accessibleNodeCache = useRef(new WeakMap<Node, Node>());
  const accessibleNodes = useMemo(
    () =>
      nodes.map((node) => {
        const rendered = nodeForRendering(node);
        if (node.ariaLabel && rendered === node) return node;
        const cached = accessibleNodeCache.current.get(node);
        if (cached) return cached;
        const accessible = {
          ...rendered,
          ariaLabel:
            node.ariaLabel || nodeAccessibleLabel(rendered.type, rendered.data),
        };
        accessibleNodeCache.current.set(node, accessible);
        return accessible;
      }),
    [nodes],
  );
  const [edges, setEdges] = useState<Edge[]>([]);
  const [localFolds, setLocalFolds] = useState(new Map<string, boolean>());
  const scene = useMemo(
    () => foldScene(accessibleNodes, edges, localFolds),
    [accessibleNodes, edges, localFolds],
  );
  const documentRef = useRef({ nodes, edges });
  documentRef.current = { nodes, edges };
  const documentGraph = useMemo(
    () => ({
      nodes,
      edges,
      setNodes,
      setEdges,
      getNodes: () => documentRef.current.nodes,
      getEdges: () => documentRef.current.edges,
    }),
    [nodes, edges],
  );
  function previewFold(id: string, closed: boolean | undefined) {
    setLocalFolds((previous) => {
      if (closed === undefined && !previous.has(id)) return previous;
      const next = new Map(previous);
      if (closed === undefined) next.delete(id);
      else next.set(id, closed);
      return next;
    });
  }
  const {
    starterKey,
    starterPreference,
    starterReadyWorkspaceId,
    setStarterReadyWorkspaceId,
    saveStarterPreference,
    activeDiagramContext,
  } = useDiagramStarter(workspaceId, user?.id);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [snapToGrid, setSnapToGrid] = useState(true);
  const { searchOpen, setSearchOpen } = useWorkspaceShortcuts();
  const {
    isLayoutOpen,
    setIsLayoutOpen,
    isSettingsOpen,
    setIsSettingsOpen,
    isConnectionReviewOpen,
    setIsConnectionReviewOpen,
    isSidebarOpen,
    setIsSidebarOpen,
    isChatExpanded,
    setIsChatExpanded,
    isChatCollapsed,
    setIsChatCollapsed,
    collapsedChatRef,
  } = useWorkspacePanels(workspaceId);

  // Workspace settings dialog
  const settingsForm = useWorkspaceSettingsForm({
    workspaceId,
    workspace,
    isSettingsOpen,
    setIsSettingsOpen,
    updateWorkspace,
  });

  const [edgeType, setEdgeType] = useState<EdgeType>("step");
  const [edgeStyle, setEdgeStyle] = useState<EdgeStyle>("solid");
  const [hasArrow, setHasArrow] = useState(true);
  const [connectionPreset, setConnectionPreset] =
    useState<ConnectionPreset>("sync");
  const [drawingMode, setDrawingMode] = useState<
    "select" | "pan" | "annotation" | "infrastructure"
  >("select");
  const [gridSize, setGridSize] = useState(20);
  const [bgVariant, setBgVariant] = useState<BgVariant>("dots");
  const { theme: workspaceTheme, toggleTheme } = useTheme();

  // Sketch LOD (R-6, D7 placeholder rule). Zoom comes from the viewport
  // subscription below via a ref so the attribute updates without
  // re-rendering the whole board on every pan frame; the render-cycle value
  // is recomputed from the live instance for first paint.
  const lodZoomRef = useRef(1);
  const [boardDetail, setBoardDetail] = useState(() =>
    boardLod(1, nodes.length),
  );
  const syncBoardLod = useCallback(
    (zoom: number) => {
      lodZoomRef.current = zoom;
      setBoardDetail(boardLod(zoom, nodes.length));
    },
    [nodes.length],
  );
  useEffect(() => {
    setBoardDetail(boardLod(lodZoomRef.current, nodes.length));
  }, [nodes.length]);
  const { zoom: viewportZoom } = useViewport();
  useEffect(() => {
    if (Math.abs(viewportZoom - lodZoomRef.current) > 0.02)
      syncBoardLod(viewportZoom);
  }, [viewportZoom, syncBoardLod]);

  // Sketchiness changes must redraw seeded paths with the same seeds (R-13).
  useSketchiness();
  useEffect(() => {
    const onStorage = (event: StorageEvent) => handleSketchinessStorage(event);
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  // ── Role-based access control ──
  const {
    data: roleData,
    isError: roleError,
    error: accessError,
    refetch: refetchRole,
  } = useWorkspaceRole(workspaceId);
  const userRole = roleError ? "none" : (roleData?.role ?? "none");
  const canEdit = canEditWorkspace(userRole);
  const docked = isSidebarOpen && canEdit && !isChatCollapsed;
  useEffect(() => {
    if (!docked) return;
    // React Flow measures its new flex viewport after layout.
    let timer: ReturnType<typeof setTimeout>;
    const refit = () => {
      clearTimeout(timer);
      timer = setTimeout(
        () =>
          void fitView({
            padding: 0.18,
            minZoom: 0.05,
            maxZoom: 1.2,
            duration: 220,
          }),
        100,
      );
    };
    refit();
    window.addEventListener("resize", refit);
    return () => {
      window.removeEventListener("resize", refit);
      clearTimeout(timer);
    };
  }, [docked, isChatExpanded, fitView]);
  const canDelete = canDeleteWorkspace(userRole);

  const rfInstance = useReactFlow();

  // ── Real-time collaboration (cursors & presence) ──
  const {
    canUndo,
    canRedo,
    clearHistoryForRemoteChange,
    resetHistory,
    takeSnapshot: pushHistorySnapshot,
    undoFrom,
    redoFrom,
  } = useCanvasHistory();
  const takeSnapshot = useCallback(
    (snapshot?: CanvasSnapshot) =>
      pushHistorySnapshot({
        nodes: snapshot?.nodes ?? nodes,
        edges: snapshot?.edges ?? edges,
      }),
    [pushHistorySnapshot, nodes, edges],
  );
  const isRemoteUpdate = useRef(false);
  const canvasSaveState: CanvasSaveState = useCanvasSaveState({
    workspaceId,
    activeWorkspaceIdRef,
    cacheOwner,
  });
  const {
    saveStatus,
    draftConflict,
    draftConflictRef,
    lastLoadedId,
    isInitialLoad,
  } = canvasSaveState;

  const handleRemoteNodeMove = useCallback(
    (nodeId: string, x: number, y: number, parentId?: string | null) => {
      if (draftConflictRef.current) return;
      clearHistoryForRemoteChange();
      isRemoteUpdate.current = true;
      setNodes((nds) =>
        nds.map((n) => {
          if (n.id === nodeId) {
            return {
              ...n,
              position: { x, y },
              ...(parentId !== undefined
                ? { parentId: parentId || undefined }
                : {}),
            };
          }
          return n;
        }),
      );
      // Reset after React processes the batch
      requestAnimationFrame(() => {
        isRemoteUpdate.current = false;
      });
    },
    [setNodes, clearHistoryForRemoteChange],
  );

  const handleRemoteNodesChange = useCallback(
    (changes: NodeChange[]) => {
      if (draftConflictRef.current) return;
      if (changes.every((change) => change.type === "select")) return;
      clearHistoryForRemoteChange();
      isRemoteUpdate.current = true;
      setNodes((nds) =>
        normalizeNodeDimensions(
          applyNodeChanges(localizeChanges(changes, nds), nds),
        ),
      );
      requestAnimationFrame(() => {
        isRemoteUpdate.current = false;
      });
    },
    [setNodes, clearHistoryForRemoteChange],
  );

  const handleRemoteEdgesChange = useCallback(
    (changes: EdgeChange[]) => {
      if (draftConflictRef.current) return;
      if (changes.every((change) => change.type === "select")) return;
      clearHistoryForRemoteChange();
      isRemoteUpdate.current = true;
      setEdges((eds) => applyEdgeChanges(localizeChanges(changes, eds), eds));
      requestAnimationFrame(() => {
        isRemoteUpdate.current = false;
      });
    },
    [setEdges, clearHistoryForRemoteChange],
  );

  const {
    collaborators,
    sendCursor,
    sendNodeMove: sendLiveNodeMove,
    sendNodesChange: sendLiveNodesChange,
    sendEdgesChange: sendLiveEdgesChange,
  } = usePresence(
    workspaceId,
    handleRemoteNodeMove,
    undefined, // onCanvasSync unused
    handleRemoteNodesChange,
    handleRemoteEdgesChange,
    () => {
      toast({
        title: "Reconnected to collaborators",
        description:
          "Some changes made while disconnected may be missing. Export a copy of your work before reloading the project.",
        variant: "destructive",
      });
    },
    () =>
      canvasSaveState.markConnectionGap(
        canvasStack,
        { nodes, edges },
        canvasTransition,
      ),
  );
  const sendNodeMove = useCallback(
    (id: string, x: number, y: number, parentId?: string | null) => {
      if (!draftConflictRef.current) sendLiveNodeMove(id, x, y, parentId);
    },
    [sendLiveNodeMove],
  );
  const sendNodesChange = useCallback(
    (changes: NodeChange[]) => {
      const edits = changes.filter(
        (c) =>
          c.type !== "select" &&
          (c.type !== "dimensions" ||
            c.resizing !== undefined ||
            c.setAttributes),
      );
      if (edits.length && !draftConflictRef.current) sendLiveNodesChange(edits);
    },
    [sendLiveNodesChange],
  );
  const sendEdgesChange = useCallback(
    (changes: EdgeChange[]) => {
      const edits = changes.filter((c) => c.type !== "select");
      if (edits.length && !draftConflictRef.current) sendLiveEdgesChange(edits);
    },
    [sendLiveEdgesChange],
  );
  const lastCursorSent = useRef(0);
  const lastNodeMoveSent = useRef(0);
  const canvasWrapperRef = useRef<HTMLDivElement>(null);

  const onNodesChange = useCallback(
    (input: NodeChange[]) => {
      const changes = memberChanges(input, scene);
      if (!changes.length) return;
      setNodes((nds) => {
        const next = applyNodeChanges(changes, nds);
        return changes.some(
          (c) =>
            c.type === "replace" ||
            c.type === "add" ||
            (c.type === "dimensions" && c.setAttributes),
        )
          ? normalizeNodeDimensions(next)
          : next;
      });
      // Prevent broadcasting updates caused by remote changes
      if (!isRemoteUpdate.current) {
        sendNodesChange(changes);
      }
    },
    [setNodes, sendNodesChange, scene],
  );

  const onEdgesChange = useCallback(
    (changes: EdgeChange[]) => {
      setEdges((eds) => applyEdgeChanges(changes, eds));
      if (!isRemoteUpdate.current) {
        sendEdgesChange(changes);
      }
    },
    [setEdges, sendEdgesChange],
  );

  // Throttled cursor broadcast on mouse move (uses React Flow's native event)
  const handlePaneMouseMove = useCallback(
    (event: React.MouseEvent) => {
      const now = Date.now();
      if (now - lastCursorSent.current < 50) return; // Throttle to ~20fps
      lastCursorSent.current = now;
      try {
        const pos = screenToFlowPosition({
          x: event.clientX,
          y: event.clientY,
        });
        sendCursor(pos.x, pos.y);
      } catch {
        // screenToFlowPosition may throw if ReactFlow isn't ready
      }
    },
    [screenToFlowPosition, sendCursor],
  );

  // ── Nested canvas navigation stack ──
  const {
    canvasStack,
    setCanvasStack,
    canvasTransition,
    setCanvasTransition,
    isNested,
    enterNode,
    exitToLevel,
  } = useNestedCanvas({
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
  });
  const canvasTransitionRef = useRef(canvasTransition);
  canvasTransitionRef.current = canvasTransition;

  useEffect(() => {
    const updateMousePosition = (ev: PointerEvent) => {
      document.documentElement.style.setProperty(
        "--mouse-x",
        `${ev.clientX}px`,
      );
      document.documentElement.style.setProperty(
        "--mouse-y",
        `${ev.clientY}px`,
      );
    };
    window.addEventListener("pointermove", updateMousePosition);
    return () => window.removeEventListener("pointermove", updateMousePosition);
  }, []);

  // Register enter-node event bus handler (arrow badge in SystemNode fires this)
  useEffect(() => {
    registerEnterNodeHandler((nodeId: string) => {
      const node = nodes.find((n) => n.id === nodeId);
      if (node) enterNode(node);
    });
    return () => unregisterEnterNodeHandler();
  }, [nodes, enterNode]);

  const broadcastSnapshotChange = useCallback(
    (
      before: { nodes: Node[]; edges: Edge[] },
      after: { nodes: Node[]; edges: Edge[] },
    ) => {
      if (isNested) return;
      const changes = canvasChangeMessages(before, after);
      if (changes.removedEdges.length) sendEdgesChange(changes.removedEdges);
      if (changes.nodes.length) sendNodesChange(changes.nodes);
      if (changes.edges.length) sendEdgesChange(changes.edges);
    },
    [isNested, sendEdgesChange, sendNodesChange],
  );

  // ── Export / Import handlers ──
  const {
    handleExportPng,
    handleExportSvg,
    handleExportJson,
    handleExportDiagramJson,
    handleExportJsonDraft,
    handleImportJson,
    previewImportJson,
    handleImportText,
  } = useCanvasExport({
    rfInstance,
    title: workspace?.title,
    nodes,
    edges,
    setNodes,
    setEdges,
    takeSnapshot,
    onApplied: broadcastSnapshotChange,
    onOpenNewProject: (diagram) => {
      localStorage.setItem(
        PENDING_TEMPLATE_KEY,
        JSON.stringify({
          template: {
            title: diagram.title || "Imported diagram",
            description: "Imported from a diagram JSON file",
            category: "Featured",
            nodes: diagram.nodes,
            edges: diagram.edges,
          },
        }),
      );
      setLocation("/home");
    },
    canImport:
      canEdit &&
      !draftConflict &&
      !isInitialLoad.current &&
      lastLoadedId.current === workspaceId &&
      canvasTransition === "idle",
  });

  const handleExportWholeJson = useCallback(() => {
    const root = materializeRootCanvas(canvasStack, { nodes, edges });
    handleExportJsonDraft(root.nodes, root.edges, "whole-diagram");
  }, [canvasStack, nodes, edges, handleExportJsonDraft]);

  const updateNodePin = (id: string, pinned: boolean) => {
    if (
      !canEdit ||
      draftConflictRef.current ||
      canvasTransition !== "idle" ||
      isInitialLoad.current ||
      lastLoadedId.current !== workspaceId
    )
      return;
    const current = documentRef.current;
    const node = current.nodes.find((item) => item.id === id);
    if (!node || (node.data.layoutPinned === true) === pinned) return;
    const nextNodes = current.nodes.map((item) =>
      item.id === id
        ? { ...item, data: { ...item.data, layoutPinned: pinned } }
        : item,
    );
    takeSnapshot(current);
    setNodes(nextNodes);
    broadcastSnapshotChange(current, {
      nodes: nextNodes,
      edges: current.edges,
    });
  };

  const undo = useCallback(() => {
    if (!canEdit || draftConflictRef.current || canvasTransition !== "idle")
      return;
    const prevState = undoFrom({ nodes, edges });
    if (prevState) {
      setSelectedNodeId(null);
      setSelectedEdgeId(null);
      setNodes(prevState.nodes);
      setEdges(prevState.edges);
      broadcastSnapshotChange({ nodes, edges }, prevState);
    }
  }, [
    nodes,
    edges,
    setNodes,
    setEdges,
    canEdit,
    canvasTransition,
    broadcastSnapshotChange,
    undoFrom,
  ]);

  const redo = useCallback(() => {
    if (!canEdit || draftConflictRef.current || canvasTransition !== "idle")
      return;
    const nextState = redoFrom({ nodes, edges });
    if (nextState) {
      setSelectedNodeId(null);
      setSelectedEdgeId(null);
      setNodes(nextState.nodes);
      setEdges(nextState.edges);
      broadcastSnapshotChange({ nodes, edges }, nextState);
    }
  }, [
    nodes,
    edges,
    setNodes,
    setEdges,
    canEdit,
    canvasTransition,
    broadcastSnapshotChange,
    redoFrom,
  ]);

  const [menu, setMenu] = useState<{
    id: string;
    top: number;
    left: number;
    type: "node" | "pane";
  } | null>(null);
  const [extendId, setExtendId] = useState<string | null>(null);
  const editable =
    canEdit &&
    !draftConflict &&
    canvasTransition === "idle" &&
    starterReadyWorkspaceId === workspaceId;
  const source = nodes.find((n) => n.id === extendId);
  const picked = nodes.filter((n) => n.selected && !scene.hiddenBy.has(n.id));
  const folds = useFoldEditor({
    nodes,
    scene,
    editable,
    preview: previewFold,
    reveal: ({ bounds }) => {
      const canvas = canvasWrapperRef.current;
      if (!canvas) return;
      const { x, y, zoom } = getViewport();
      const frame = {
        x: bounds.x - 22,
        y: bounds.y - 58,
        width: bounds.width + 44,
        height: bounds.height + 80,
      };
      if (
        x + frame.x * zoom < 0 ||
        y + frame.y * zoom < 56 ||
        x + (frame.x + frame.width) * zoom > canvas.clientWidth ||
        y + (frame.y + frame.height) * zoom > canvas.clientHeight - 65
      ) {
        void fitBounds(frame, {
          padding: 0.24,
          duration: window.matchMedia("(prefers-reduced-motion: reduce)")
            .matches
            ? 0
            : 300,
        });
      }
    },
    commit: (nextNodes) => {
      if (!editable || draftConflictRef.current) return;
      const next = {
        nodes: nextNodes,
        edges: edges.map((e) => (e.selected ? { ...e, selected: false } : e)),
      };
      takeSnapshot({ nodes, edges });
      setNodes(next.nodes);
      setEdges(next.edges);
      setSelectedNodeId(null);
      setSelectedEdgeId(null);
      setMenu(null);
      broadcastSnapshotChange({ nodes, edges }, next);
    },
  });
  useEffect(() => {
    setLocalFolds(new Map());
  }, [workspaceId, canvasStack.length, userRole]);

  const arrangePicked = (selection: Node[], action: SelectionAction) => {
    if (!editable || draftConflictRef.current) return;
    const next = arrangeSelection(nodes, selection, action, gridSize);
    if (next === nodes) return;
    takeSnapshot();
    setNodes(next);
    broadcastSnapshotChange({ nodes, edges }, { nodes: next, edges });
  };
  const [catalogSearch, setCatalogSearch] = useState("");
  const [catalogBrowse, setCatalogBrowse] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const {
    focusNode,
    addNode,
    deleteNodes,
    deleteNode,
    updateNodeData,
    updateNodeType,
    updateNodeStyle,
    duplicateSelection,
  } = useCanvasNodeEdits({
    graph: { nodes, edges, setNodes, setEdges },
    guards: { canEdit: editable, draftConflictRef },
    selection: {
      selectedNodeId,
      setSelectedNodeId,
      setSelectedEdgeId,
    },
    takeSnapshot,
    broadcastSnapshotChange,
  });

  const { saveNow: handleSave } = useCanvasPersistence({
    state: canvasSaveState,
    server: { data: canvasData, syncAsync },
    graph: { nodes, edges, setNodes, setEdges },
    nested: {
      stack: canvasStack,
      transition: canvasTransition,
      setStack: setCanvasStack,
      setTransition: setCanvasTransition,
    },
    workspace: {
      id: workspaceId,
      cacheOwner,
      activeIdRef: activeWorkspaceIdRef,
      onHydrated: setStarterReadyWorkspaceId,
    },
    isRemoteUpdate,
  });

  useEffect(() => {
    const handleClickOutside = () => {
      setMenu(null);
    };
    document.addEventListener("click", handleClickOutside);
    return () => document.removeEventListener("click", handleClickOutside);
  }, []);

  const { updateEdgeData, deleteEdge, updateSelectedConnections, onConnect } =
    useCanvasEdgeEdits({
      graph: { nodes, edges, setEdges },
      guards: { canEdit: editable, draftConflictRef },
      selection: {
        selectedEdgeId: edges.some((e) => e.id === selectedEdgeId && e.selected)
          ? selectedEdgeId
          : null,
        setSelectedEdgeId,
      },
      connection: {
        preset: connectionPreset,
        edgeType,
        edgeStyle,
        hasArrow,
        dark: workspaceTheme === "dark",
      },
      takeSnapshot,
      sendEdgesChange,
    });

  const onPaneClick = useCallback(
    (event: React.MouseEvent) => {
      setSelectedNodeId(null);
      setSelectedEdgeId(null);
      const position = screenToFlowPosition({
        x: event.clientX,
        y: event.clientY,
      });

      if (drawingMode === "annotation") {
        addNode("annotation", "Click to edit...", position);
      } else if (drawingMode === "infrastructure") {
        addNode("vpc", "New VPC", position);
      }
    },
    [drawingMode, screenToFlowPosition, addNode],
  );

  const onNodeContextMenu = useCallback(
    (event: React.MouseEvent, node: Node) => {
      event.preventDefault();
      setMenu({
        id: node.id,
        top: event.clientY,
        left: event.clientX,
        type: "node",
      });
    },
    [setMenu],
  );

  const onSelectionContextMenu = useCallback(
    (event: React.MouseEvent, nodesList: Node[]) => {
      event.preventDefault();
      if (nodesList.length === 0) return;
      setMenu({
        id: "selection",
        top: event.clientY,
        left: event.clientX,
        type: "node", // Reuses the node menu but enables multi-select features organically
      });
    },
    [setMenu],
  );

  const onPaneContextMenu = useCallback(
    (event: MouseEvent | React.MouseEvent) => {
      event.preventDefault();
      setCatalogSearch("");
      setCatalogBrowse(false);
      setMenu({
        id: "pane",
        top: event.clientY,
        left: event.clientX,
        type: "pane",
      });
    },
    [setMenu],
  );

  const onDragStart = (
    event: React.DragEvent,
    nodeType: string,
    label: string,
  ) => {
    event.dataTransfer.setData(
      "application/reactflow",
      JSON.stringify({ type: nodeType, label }),
    );
    event.dataTransfer.effectAllowed = "move";
  };

  const onDragOver = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
  }, []);

  const applyTemplate = (
    templateType: string,
    position: { x: number; y: number },
  ) => {
    takeSnapshot();
    const { nodes: newNodes, edges: newEdges } = generateTemplate(
      templateType,
      position,
    );

    setNodes((nds) => nds.concat(newNodes));
    setEdges((eds) => eds.concat(newEdges));
  };

  const applyDiagramStarter = (kind: DiagramStarter) => {
    const current = documentRef.current;
    if (
      !canApplyDiagramStarter(current, {
        canEdit,
        conflict: draftConflictRef.current,
        ready: !isInitialLoad.current && lastLoadedId.current === workspaceId,
        root: !isNested,
        idle: canvasTransition === "idle",
      })
    ) {
      toast({
        title: "Starter not applied",
        description:
          "The canvas is no longer empty or ready. Your existing diagram was left unchanged.",
        variant: "destructive",
      });
      return;
    }
    const center = screenToFlowPosition({
      x: window.innerWidth / 2,
      y: window.innerHeight / 2,
    });
    const count = kind === "architecture" ? 3 : kind === "orders" ? 5 : 4;
    const graph = createDiagramStarter(
      kind,
      { x: center.x - ((count - 1) * 250 + 168) / 2, y: center.y - 45 },
      () => crypto.randomUUID(),
      workspaceTheme === "dark",
    );
    takeSnapshot(current);
    setNodes(graph.nodes);
    setEdges(graph.edges);
    broadcastSnapshotChange(current, graph);
    saveStarterPreference(true, kind === "orders" ? "architecture" : kind);
    setTimeout(
      () => fitView({ duration: 300, padding: 0.25, maxZoom: 1.25 }),
      50,
    );
  };

  const onDelete = (id: string) => {
    deleteNode(id);
  };

  const onDrop = useCallback(
    (event: React.DragEvent) => {
      event.preventDefault();
      const dataJSON = event.dataTransfer.getData("application/reactflow");
      if (!dataJSON) return;
      const data = JSON.parse(dataJSON);
      if (!data.type) return;

      const position = screenToFlowPosition({
        x: event.clientX,
        y: event.clientY,
      });

      if (!editable) return;
      const snappedPosition = snapToGrid
        ? {
            x: Math.round(position.x / gridSize) * gridSize,
            y: Math.round(position.y / gridSize) * gridSize,
          }
        : position;

      if (data.type.startsWith("template:")) {
        applyTemplate(data.type, snappedPosition);
      } else {
        addNode(data.type, data.label, snappedPosition);
      }
    },
    [
      editable,
      snapToGrid,
      gridSize,
      screenToFlowPosition,
      addNode,
      takeSnapshot,
      setNodes,
      setEdges,
    ],
  );

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (presenting || folds.prompt) return;
      const command = matchWorkspaceShortcut(event);
      if (!command) return;
      if (command === "help") {
        event.preventDefault();
        setMenu(null);
        window.dispatchEvent(new Event("meshwork:show-shortcuts"));
        return;
      }
      if (command === "search") {
        event.preventDefault();
        setSearchOpen((value) => !value);
        return;
      }
      if (command === "escape") {
        if (menu) {
          setMenu(null);
          return;
        }
        if (drawingMode !== "select") {
          setDrawingMode("select");
          return;
        }
        if (canvasStack.length) exitToLevel(canvasStack.length - 1);
        else {
          setNodes((old) =>
            old.map((n) => (n.selected ? { ...n, selected: false } : n)),
          );
          setEdges((old) =>
            old.map((e) => (e.selected ? { ...e, selected: false } : e)),
          );
          setSelectedNodeId(null);
          setSelectedEdgeId(null);
        }
        return;
      }
      if (command === "fit") {
        event.preventDefault();
        void fitView({ duration: 400 });
        return;
      }
      if (command === "zoomIn") {
        event.preventDefault();
        void zoomIn();
        return;
      }
      if (command === "zoomOut") {
        event.preventDefault();
        void zoomOut();
        return;
      }
      if (command === "select" || command === "pan") {
        event.preventDefault();
        setDrawingMode(command);
        return;
      }
      if (!editable || draftConflictRef.current) return;
      if (command === "fold") {
        event.preventDefault();
        if (folds.create) folds.create();
        else
          toast({
            title: "Select two or more ungrouped components on this canvas.",
          });
        return;
      }
      if (command === "selectAll") {
        event.preventDefault();
        setSelectedNodeId(null);
        setSelectedEdgeId(null);
        setNodes((items) =>
          items.map((n) => ({
            ...n,
            selected: n.selectable !== false && !scene.hiddenBy.has(n.id),
          })),
        );
        setEdges((items) =>
          items.map((e) => (e.selected ? { ...e, selected: false } : e)),
        );
        return;
      }
      if (command === "annotation" || command === "infrastructure") {
        event.preventDefault();
        setDrawingMode(command);
        return;
      }
      if (command === "undo") {
        event.preventDefault();
        undo();
        return;
      }
      if (command === "redo") {
        event.preventDefault();
        redo();
        return;
      }
      if (command === "save") {
        event.preventDefault();
        handleSave();
        return;
      }
      if (command === "duplicate" && picked.length) {
        event.preventDefault();
        duplicateSelection(picked.map((n) => n.id));
        return;
      }
      if (command === "delete") {
        const current = { nodes, edges };
        const ids = current.nodes
          .filter((node) => node.selected && !scene.hiddenBy.has(node.id))
          .map((node) => node.id);
        const removed = expandNodeSubtreeIds(current.nodes, ids);
        const next = {
          nodes: current.nodes.filter((node) => !removed.has(node.id)),
          edges: current.edges.filter(
            (edge) =>
              !edge.selected &&
              !removed.has(edge.source) &&
              !removed.has(edge.target),
          ),
        };
        if (
          next.nodes.length === current.nodes.length &&
          next.edges.length === current.edges.length
        )
          return;
        event.preventDefault();
        takeSnapshot(current);
        setNodes(next.nodes);
        setEdges(next.edges);
        setSelectedNodeId(null);
        setSelectedEdgeId(null);
        broadcastSnapshotChange(current, next);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  });

  function revealNode(id: string) {
    const stack = scene.hiddenBy.get(id);
    if (!stack) {
      focusNode(id);
      return;
    }
    previewFold(stack.id, false);
    requestAnimationFrame(() => focusNode(id));
  }
  const onNodeClick = useCallback((_: React.MouseEvent, node: Node) => {
    setSelectedNodeId(node.id);
    setSelectedEdgeId(null);
  }, []);

  const onNodeDoubleClick = useCallback((_: React.MouseEvent, node: Node) => {
    // Double-click always opens properties for inline editing
    setSelectedNodeId(node.id);
    setSelectedEdgeId(null);
    window.setTimeout(() => {
      const input = document.querySelector(
        `[data-node-label-input="${CSS.escape(node.id)}"]`,
      );
      if (input instanceof HTMLElement) {
        input.focus();
        if (
          input instanceof HTMLTextAreaElement ||
          input instanceof HTMLInputElement
        ) {
          input.select();
        }
      }
    }, 100);
  }, []);

  const selectEdge = useCallback((edge: Edge) => {
    const kind = edge.data?.connectionKind;
    setConnectionPreset(
      kind === "async" || kind === "primary" || kind === "sync" ? kind : "sync",
    );
    const dash = edge.style?.strokeDasharray;
    setEdgeStyle(
      dash ? (String(dash).startsWith("2") ? "dotted" : "dashed") : "solid",
    );
    setHasArrow(Boolean(edge.markerEnd));
    setEdgeType(
      edge.type === "straight" ||
        edge.type === "step" ||
        edge.type === "smoothstep"
        ? edge.type
        : "default",
    );
    setSelectedEdgeId(edge.id);
    setSelectedNodeId(null);
  }, []);
  const onEdgeClick = useCallback(
    (_: React.MouseEvent, edge: Edge) => selectEdge(edge),
    [selectEdge],
  );

  const onNodeDragStart = useCallback(() => {
    takeSnapshot();
  }, [takeSnapshot]);

  const onNodeDrag = useCallback(
    (_: React.MouseEvent, node: Node) => {
      if (node.type === "foldStack") return;
      const now = Date.now();
      if (now - lastNodeMoveSent.current < 50) return; // Throttle to ~20fps
      lastNodeMoveSent.current = now;
      sendNodeMove(node.id, node.position.x, node.position.y, node.parentId);
    },
    [sendNodeMove],
  );

  const onNodeDragStop = useCallback(
    (_: React.MouseEvent, node: Node) => {
      if (node.type === "foldStack" || scene.membership.has(node.id)) return;
      const { parentId, localPosition } = calculateContainment(node, nodes);

      if (parentId && localPosition) {
        setNodes((nds) =>
          nds.map((n) => {
            if (n.id === node.id) {
              return {
                ...n,
                parentId,
                extent: "parent",
                position: localPosition,
              };
            }
            return n;
          }),
        );
        sendNodeMove(node.id, localPosition.x, localPosition.y, parentId);
      } else {
        if (node.parentId) {
          const globalPos = calculateGlobalPosition(node, nodes);
          if (globalPos) {
            setNodes((nds) =>
              nds.map((n) => {
                if (n.id === node.id) {
                  return {
                    ...n,
                    parentId: undefined,
                    extent: undefined,
                    position: globalPos,
                  };
                }
                return n;
              }),
            );
            sendNodeMove(node.id, globalPos.x, globalPos.y, null);
          }
        } else {
          // Send final position even if no containment change
          sendNodeMove(
            node.id,
            node.position.x,
            node.position.y,
            node.parentId,
          );
        }
      }
    },
    [nodes, setNodes, sendNodeMove, scene],
  );

  const displayedEdges = useMemo(
    () =>
      scene.edges.map((edge) => ({
        ...edge,
        type: edge.type || "sketch",
        animated: false,
      })),
    [scene.edges],
  );
  const selectedNode =
    picked.length === 1
      ? (nodes.find((n) => n.id === selectedNodeId && n.selected) ?? null)
      : null;
  const selectedEdge = !picked.length
    ? (edges.find((e) => e.id === selectedEdgeId && e.selected) ?? null)
    : null;
  const suggestedNodes = STARTER_RECOMMENDATIONS[activeDiagramContext].flatMap(
    (type) => {
      const entry = nodeTypesList.find((node) => node.type === type);
      return entry ? [entry] : [];
    },
  );

  if (isLoading) {
    return <DefaultLoading />;
  }

  if (
    accessError instanceof ApiError &&
    (accessError.status === 403 || accessError.status === 404)
  ) {
    return (
      <div className="ws-error-screen min-h-screen flex items-center">
        <ErrorState
          title="Project unavailable"
          description="Check Home for an invitation or ask the project owner for access."
          home
        />
      </div>
    );
  }

  if (isError || (!isLoading && !workspace)) {
    return (
      <div className="ws-error-screen min-h-screen flex items-center">
        <ErrorState
          title={isError ? "Couldn’t load this project" : "Project not found"}
          description={
            isError
              ? "Check your connection and try again. Your project may still be available."
              : "This project may have been deleted, or you may not have access."
          }
          detail={
            (canvasError ?? workspaceError)
              ? formatUserErrorMessage(canvasError ?? workspaceError)
              : undefined
          }
          onRetry={
            isError
              ? () => {
                  void refetchWorkspace();
                  void refetchCanvas();
                }
              : undefined
          }
          home
        />
      </div>
    );
  }

  return (
    <div className="workspace-editor-shell isolate h-screen w-screen overflow-hidden font-sans text-sm selection:bg-white/10 bg-[#09090b] ws-ink flex flex-col relative">
      <Helmet>
        <title>{workspace?.title || "Project"}</title>
      </Helmet>

      {folds.prompt && (
        <FoldDialog
          prompt={folds.prompt}
          close={folds.close}
          confirm={folds.confirm}
        />
      )}
      {/* Top Navigation Header & Project Menu (Image 3) */}
      {presenting && userRole !== "none" && (
        <Presentation
          localFolds={localFolds}
          nodes={accessibleNodes}
          edges={edges}
          theme={workspaceTheme}
          title={canvasStack.at(-1)?.label ?? workspace?.title ?? "Diagram"}
          onClose={() => setPresenting(false)}
        />
      )}
      <WorkspaceHeader
        onPresent={() => {
          setMenu(null);
          setPresenting(true);
        }}
        presentDisabled={
          userRole === "none" ||
          canvasTransition !== "idle" ||
          !accessibleNodes.some((n) => !n.hidden)
        }
        theme={workspaceTheme}
        onToggleTheme={toggleTheme}
        onOpenSearch={() => setSearchOpen(true)}
        onReviewConnections={() => setIsConnectionReviewOpen(true)}
        onArrangeNodes={() => setIsLayoutOpen(true)}
        arrangeDisabled={
          draftConflict ||
          canvasTransition !== "idle" ||
          starterReadyWorkspaceId !== workspaceId
        }
        workspace={workspace}
        workspaceId={workspaceId}
        user={user}
        userRole={userRole}
        canEdit={canEdit}
        canDelete={canDelete}
        saveStatus={saveStatus}
        canUndo={canUndo && !draftConflict && canvasTransition === "idle"}
        canRedo={canRedo && !draftConflict && canvasTransition === "idle"}
        undo={undo}
        redo={redo}
        isSidebarOpen={isSidebarOpen}
        setIsSidebarOpen={(open) => {
          if (open) setIsChatCollapsed(false);
          setIsSidebarOpen(open);
        }}
        collaborators={collaborators}
        handleExportPng={handleExportPng}
        handleExportSvg={handleExportSvg}
        handleExportJson={handleExportJson}
        handleExportWholeJson={handleExportWholeJson}
        handleExportDiagramJson={handleExportDiagramJson}
        handleImportJson={handleImportJson}
        previewImportJson={previewImportJson}
        handleImportText={handleImportText}
        handleDuplicate={handleDuplicate}
        handleDeleteWorkspace={handleDeleteWorkspace}
        handleRename={handleRename}
        openSettings={() => setIsSettingsOpen(true)}
        snapToGrid={snapToGrid}
        setSnapToGrid={setSnapToGrid}
        gridSize={gridSize}
        setGridSize={setGridSize}
        bgVariant={bgVariant}
        setBgVariant={setBgVariant}
      />

      {/* Main workspace */}
      <div className="workspace-editor-body relative flex-1 min-h-0 overflow-hidden flex bg-[#111114]">
        {/* Canvas & Properties Section */}
        <div className="workspace-editor-body workspace-with-dock flex-1 min-h-0 flex overflow-hidden relative bg-[#111114]">
          <CanvasDocumentContext.Provider value={documentGraph}>
            <WorkspaceChatOverlay
              key={workspaceId}
              visible={isSidebarOpen && canEdit}
              collapsed={isChatCollapsed}
              expanded={isChatExpanded}
              collapsedRef={collapsedChatRef}
              onClose={() => setIsSidebarOpen(false)}
              onCollapse={() => setIsChatCollapsed(true)}
              onExpand={() => setIsChatCollapsed(false)}
              onToggleWidth={() => setIsChatExpanded((expanded) => !expanded)}
              workspaceId={workspaceId}
              planDisabled={!editable}
              onBeforePlanApply={takeSnapshot}
              onPlanApplied={(result, oldNodes, oldEdges) =>
                broadcastSnapshotChange(
                  { nodes: oldNodes, edges: oldEdges },
                  result,
                )
              }
            />
          </CanvasDocumentContext.Provider>
          {/* Canvas viewport */}
          <motion.main
            ref={canvasWrapperRef}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
            className="workspace-canvas board min-w-0 min-h-0 flex-1 h-full relative overflow-hidden"
            data-cursor={drawingMode}
            data-lod={boardDetail}
            style={{ cursor: drawingMode === "pan" ? "grab" : undefined }}
          >
            {roleError && (
              <div
                role="alert"
                className="paper sketch-menu absolute top-16 left-4 right-4 z-[1000] p-3 text-sm"
              >
                Could not load your workspace permissions. Editing is
                temporarily unavailable.{" "}
                <button
                  type="button"
                  className="underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500"
                  onClick={() => void refetchRole()}
                >
                  Retry
                </button>
              </div>
            )}
            {draftConflict && (
              <CanvasRecoveryNotice
                disabled={canvasTransition !== "idle"}
                onExport={() => {
                  const draft = materializeRootCanvas(canvasStack, {
                    nodes,
                    edges,
                  });
                  handleExportJsonDraft(
                    draft.nodes,
                    draft.edges,
                    "local-draft",
                  );
                }}
                onLoadSaved={() =>
                  canvasSaveState.loadSavedCanvas(
                    refetchCanvas,
                    () => canvasTransitionRef.current === "idle",
                  )
                }
              />
            )}
            {/* ── Canvas transition overlay ── */}
            <AnimatePresence>
              {canvasTransition !== "idle" && (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.18, ease: "easeInOut" }}
                  className="workspace-canvas-overlay absolute inset-0 z-[999] pointer-events-none"
                />
              )}
            </AnimatePresence>

            {starterReadyWorkspaceId === workspaceId &&
              Boolean(user?.id) &&
              starterPreference.key === starterKey &&
              !starterPreference.dismissed &&
              !isLoading &&
              !isError &&
              !draftConflict &&
              canEdit &&
              !isNested &&
              canvasTransition === "idle" &&
              nodes.length === 0 &&
              edges.length === 0 && (
                <DiagramStarterChooser
                  onChoose={applyDiagramStarter}
                  onBlank={() => saveStarterPreference(true, "all")}
                />
              )}
            <CanvasNavigation
              key={`${workspaceId}:${canvasStack.map((level) => level.nodeId).join(":")}`}
              workspaceTitle={workspace?.title || "Untitled project"}
              path={canvasStack}
              chatOffset={isSidebarOpen && canEdit && isChatCollapsed ? 170 : 0}
              nodes={nodes}
              selectedCount={picked.length}
              onFold={folds.create}
              onDuplicate={
                editable && picked.length > 1
                  ? () => duplicateSelection(picked.map((n) => n.id))
                  : undefined
              }
              onArrange={
                editable && picked.length > 1
                  ? () => setIsLayoutOpen(true)
                  : undefined
              }
              disabled={canvasTransition !== "idle"}
              onExit={exitToLevel}
              onFitSelection={() => {
                const selected = nodes
                  .filter((node) => node.selected)
                  .map((node) => ({ id: node.id }));
                if (selected.length)
                  void fitView({
                    nodes: selected,
                    duration: 400,
                    padding: 0.3,
                  });
              }}
              onFocusNode={revealNode}
            />
            <FoldCanvas
              toggle={folds.toggle}
              nodes={scene.nodes}
              edges={displayedEdges}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onConnect={(link) => {
                if (
                  !scene.stacks.has(link.source) &&
                  !scene.stacks.has(link.target)
                )
                  onConnect(link);
              }}
              onNodeClick={(event, node) => {
                if (scene.stacks.has(node.id)) folds.toggle(node.id);
                else onNodeClick(event, node);
              }}
              onNodeDoubleClick={(event, node) => {
                if (!scene.stacks.has(node.id)) onNodeDoubleClick(event, node);
              }}
              onEdgeClick={onEdgeClick}
              onNodeDragStart={onNodeDragStart}
              onNodeDrag={onNodeDrag}
              onNodeDragStop={onNodeDragStop}
              onNodeContextMenu={(event, node) => {
                if (scene.stacks.has(node.id)) event.preventDefault();
                else onNodeContextMenu(event, node);
              }}
              onSelectionContextMenu={onSelectionContextMenu}
              onEdgeContextMenu={(event, edge) => {
                event.preventDefault();
                if (!editable) return;
                setMenu(null);
                setNodes((items) =>
                  items.map((n) =>
                    n.selected ? { ...n, selected: false } : n,
                  ),
                );
                setEdges((items) =>
                  items.map((e) => ({ ...e, selected: e.id === edge.id })),
                );
                selectEdge(edge);
              }}
              onPaneContextMenu={onPaneContextMenu}
              onPointerMove={handlePaneMouseMove}
              deleteKeyCode={null}
              onNodesDelete={() => takeSnapshot()}
              onEdgesDelete={() => takeSnapshot()}
              onPaneClick={onPaneClick}
              onDragOver={onDragOver}
              onDrop={onDrop}
              minZoom={0.05}
              fitView
              edgeTypes={edgeTypes}
              className={
                drawingMode === "select"
                  ? "[&_.react-flow__pane]:!cursor-default"
                  : ""
              }
              defaultEdgeOptions={{
                type: "sketch",
              }}
              snapToGrid={snapToGrid}
              snapGrid={[gridSize, gridSize]}
              colorMode={workspaceTheme}
              connectionMode={ConnectionMode.Loose}
              panOnScroll={true}
              panOnDrag={drawingMode === "pan" ? true : [1, 2]}
              selectionOnDrag={
                drawingMode === "select" ||
                drawingMode === "infrastructure" ||
                drawingMode === "annotation"
              }
              selectionMode={SelectionMode.Partial}
              nodesDraggable={
                editable && (drawingMode === "pan" || drawingMode === "select")
              }
              nodesConnectable={editable}
              elementsSelectable={canEdit}
              onMove={(_event, viewport) => syncBoardLod(viewport.zoom)}
            >
              <FoldFrames
                scene={scene}
                rename={folds.rename}
                release={folds.release}
              />
              <Controls
                position="bottom-left"
                className="paper workspace-flow-controls overflow-hidden !m-6 !rounded-2xl"
              />
              <MiniMap
                position="bottom-right"
                pannable
                zoomable
                className="paper workspace-minimap !mr-6 !mb-6 overflow-hidden !rounded-2xl"
              />
              {/* Sketch board dot grid (R-5) replaces the RF Background layer. */}

              {/* Collaborator cursors */}
              <CollaboratorCursors collaborators={collaborators} />

              {editable && menu && (
                <motion.div
                  ref={menuRef}
                  initial={{ opacity: 0, scale: 0.95 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ type: "spring", damping: 20, stiffness: 300 }}
                  style={{
                    top: Math.max(
                      8,
                      Math.min(
                        menu.top,
                        window.innerHeight -
                          Math.min(448, window.innerHeight * 0.75) -
                          8,
                      ),
                    ),
                    left: Math.max(
                      8,
                      Math.min(menu.left, window.innerWidth - 216),
                    ),
                  }}
                  className="paper sketch-menu fixed z-[100] min-w-[200px] max-h-[min(28rem,75vh)] overflow-y-auto"
                  onClick={() => setMenu(null)}
                >
                  {menu.type === "node" ? (
                    (() => {
                      const selectedNodes =
                        menu.id === "selection" ||
                        picked.some((n) => n.id === menu.id)
                          ? picked
                          : nodes.filter((n) => n.id === menu.id);
                      if (!selectedNodes.length) return null;
                      const itemId = selectedNodes[0].id;
                      const sameParent = selectedNodes.every(
                        (n) => n.parentId === selectedNodes[0].parentId,
                      );
                      const isMultiSelect = selectedNodes.length > 1;

                      return (
                        <>
                          {isMultiSelect && folds.create && (
                            <button
                              className="sketch-mi"
                              onClick={folds.create}
                            >
                              <Layers size={15} />
                              Fold selection
                              <span className="sketch-mi__hint">Ctrl/⌘ G</span>
                            </button>
                          )}
                          {!isMultiSelect && (
                            <>
                              <button
                                onClick={() => {
                                  setNodes((items) =>
                                    items.map((n) => ({
                                      ...n,
                                      selected: n.id === itemId,
                                    })),
                                  );
                                  setEdges((items) =>
                                    items.map((e) =>
                                      e.selected
                                        ? { ...e, selected: false }
                                        : e,
                                    ),
                                  );
                                  setSelectedNodeId(itemId);
                                  setSelectedEdgeId(null);
                                }}
                                className="sketch-mi"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                                <span className="flex-1 text-left">
                                  Edit Properties
                                </span>
                                <span className="sketch-mi__hint">
                                  Dbl-click
                                </span>
                              </button>
                              <button
                                type="button"
                                className="sketch-mi"
                                onClick={() => setExtendId(itemId)}
                              >
                                <span aria-hidden="true">+</span>Add connected
                                step
                              </button>
                            </>
                          )}
                          <button
                            onClick={() =>
                              duplicateSelection(selectedNodes.map((n) => n.id))
                            }
                            className="sketch-mi"
                          >
                            <Copy className="w-3.5 h-3.5" />
                            <span className="flex-1 text-left">
                              Duplicate{isMultiSelect ? " All" : ""}
                            </span>
                            <span className="sketch-mi__hint">⌘D</span>
                          </button>
                          <div className="sketch-msep" />
                          {sameParent &&
                            (
                              Object.keys(selectionActions) as SelectionAction[]
                            ).map((action) => {
                              const min =
                                action === "snap"
                                  ? 1
                                  : action === "row" || action === "column"
                                    ? 2
                                    : 3;
                              if (selectedNodes.length < min) return null;
                              const Icon =
                                action === "snap"
                                  ? Grid
                                  : action === "column" || action === "vertical"
                                    ? AlignVerticalJustifyCenter
                                    : AlignHorizontalJustifyCenter;
                              return (
                                <button
                                  type="button"
                                  key={action}
                                  className="sketch-mi"
                                  onClick={() =>
                                    arrangePicked(selectedNodes, action)
                                  }
                                >
                                  <Icon
                                    aria-hidden="true"
                                    className="w-3.5 h-3.5"
                                  />
                                  {selectionActions[action]}
                                </button>
                              );
                            })}
                          <div className="sketch-msep" />
                          <button
                            onClick={() => {
                              const selectedIds = selectedNodes.map(
                                (n) => n.id,
                              );
                              deleteNodes(selectedIds);
                            }}
                            className="sketch-mi sketch-mi--danger"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span className="flex-1 text-left">
                              Delete
                              {selectedNodes.length > 1
                                ? ` (${selectedNodes.length})`
                                : ""}
                            </span>
                            <span className="sketch-mi__hint">⌫</span>
                          </button>
                        </>
                      );
                    })()
                  ) : (
                    /* ── Pane context menu: quick-add favorites ── */
                    <>
                      <div className="sketch-mlabel">Quick Add</div>
                      {canEdit &&
                        !isNested &&
                        nodes.length === 0 &&
                        edges.length === 0 &&
                        starterReadyWorkspaceId === workspaceId &&
                        !draftConflict && (
                          <button
                            type="button"
                            onClick={() =>
                              saveStarterPreference(false, activeDiagramContext)
                            }
                            className="sketch-mi"
                          >
                            Choose a starter
                          </button>
                        )}
                      <div
                        className="px-1 py-1"
                        onClick={(event) => event.stopPropagation()}
                      >
                        <div className="field">
                          <input
                            aria-label="Search node catalog"
                            autoFocus
                            value={catalogSearch}
                            onChange={(event) =>
                              setCatalogSearch(event.target.value)
                            }
                            onKeyDown={(event) => {
                              if (event.key === "Escape") setMenu(null);
                              if (event.key === "Enter") {
                                event.preventDefault();
                                const match = catalogSearch.trim()
                                  ? searchNodeCatalog(catalogSearch)[0]
                                  : suggestedNodes[0];
                                if (match) {
                                  const pos = screenToFlowPosition({
                                    x: menu.left,
                                    y: menu.top,
                                  });
                                  addNode(match.type, match.label, {
                                    x: Math.round(pos.x / gridSize) * gridSize,
                                    y: Math.round(pos.y / gridSize) * gridSize,
                                  });
                                  setMenu(null);
                                }
                              }
                              event.stopPropagation();
                            }}
                            placeholder="Search all nodes"
                          />
                        </div>
                      </div>
                      <div
                        className="px-2 pb-1"
                        onClick={(event) => event.stopPropagation()}
                      >
                        <label
                          htmlFor="node-suggestion-context"
                          className="sketch-mlabel block"
                        >
                          Suggested nodes
                        </label>
                        <select
                          id="node-suggestion-context"
                          value={activeDiagramContext}
                          onChange={(event) =>
                            saveStarterPreference(
                              starterPreference.dismissed,
                              event.target.value as DiagramContext,
                            )
                          }
                          onKeyDown={(event) => {
                            if (event.key === "Escape") setMenu(null);
                            event.stopPropagation();
                          }}
                          className="sketch-select mt-1 w-full"
                        >
                          {DIAGRAM_CONTEXTS.map((context) => (
                            <option key={context.id} value={context.id}>
                              {context.label}
                            </option>
                          ))}
                        </select>
                        <p className="px-2 pt-1 pb-1 text-[11px] ws-muted">
                          Search includes all node types.
                        </p>
                      </div>
                      {!catalogBrowse && !catalogSearch.trim() && (
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation();
                            setCatalogBrowse(true);
                          }}
                          className="sketch-mi"
                        >
                          Browse all nodes
                        </button>
                      )}
                      {(catalogSearch.trim() || catalogBrowse
                        ? searchNodeCatalog(catalogSearch)
                        : suggestedNodes
                      ).map((node) => (
                        <button
                          key={node.type}
                          onClick={() => {
                            const pos = screenToFlowPosition({
                              x: menu.left,
                              y: menu.top,
                            });
                            addNode(node.type, node.label, {
                              x: Math.round(pos.x / gridSize) * gridSize,
                              y: Math.round(pos.y / gridSize) * gridSize,
                            });
                          }}
                          className="sketch-mi"
                        >
                          <node.icon className="w-3.5 h-3.5 ws-muted" />
                          {node.label}
                        </button>
                      ))}
                      {catalogSearch.trim() &&
                        searchNodeCatalog(catalogSearch).length === 0 && (
                          <p className="px-3.5 py-2 text-xs ws-muted">
                            No matching nodes.
                          </p>
                        )}
                      <div className="sketch-msep" />
                      <button
                        onClick={() => {
                          const pos = screenToFlowPosition({
                            x: menu.left,
                            y: menu.top,
                          });
                          addNode("note", "Note...", {
                            x: Math.round(pos.x / gridSize) * gridSize,
                            y: Math.round(pos.y / gridSize) * gridSize,
                          });
                        }}
                        className="sketch-mi"
                      >
                        <Type className="w-3.5 h-3.5 ws-muted" />
                        Sticky Note
                      </button>
                      <button
                        onClick={() => {
                          const pos = screenToFlowPosition({
                            x: menu.left,
                            y: menu.top,
                          });
                          addNode("junction", "Junction", {
                            x: Math.round(pos.x / gridSize) * gridSize,
                            y: Math.round(pos.y / gridSize) * gridSize,
                          });
                        }}
                        className="sketch-mi"
                      >
                        <Circle className="w-3.5 h-3.5 ws-muted" />
                        Junction
                      </button>
                    </>
                  )}
                </motion.div>
              )}

              {/* ── Bottom-center horizontal toolbar ── */}
              <WorkspaceToolbar
                drawingMode={drawingMode}
                setDrawingMode={setDrawingMode}
                edgeStyle={edgeStyle}
                setEdgeStyle={setEdgeStyle}
                hasArrow={hasArrow}
                setHasArrow={setHasArrow}
                edgeType={edgeType}
                setEdgeType={setEdgeType}
                preset={connectionPreset}
                setPreset={setConnectionPreset}
                dark={workspaceTheme === "dark"}
                canEdit={editable}
                onUpdateSelected={updateSelectedConnections}
                fitView={fitView}
                onAddNote={() => {
                  const pos = screenToFlowPosition({
                    x: window.innerWidth / 2,
                    y: window.innerHeight / 2,
                  });
                  const occupied = new Set(
                    nodes.map(
                      (n) =>
                        Math.round(n.position.x) +
                        "," +
                        Math.round(n.position.y),
                    ),
                  );
                  let x = Math.round(pos.x / gridSize) * gridSize;
                  let y = Math.round(pos.y / gridSize) * gridSize;
                  while (occupied.has(x + "," + y)) {
                    x += gridSize;
                    y += gridSize;
                  }
                  addNode("note", "Sticky Note", { x, y });
                }}
                onAddComponent={() => {
                  setCatalogSearch("");
                  setCatalogBrowse(true);
                  setMenu({
                    id: "pane",
                    top: Math.round(window.innerHeight / 2),
                    left: Math.round(window.innerWidth / 2),
                    type: "pane",
                  });
                }}
              />
            </FoldCanvas>
            <JenkosZoneOverlay />
          </motion.main>

          {/* ── Right properties panel ── */}
          <WorkspacePropertiesPane
            workspaceTheme={workspaceTheme}
            onExtend={editable ? setExtendId : undefined}
            selectedNode={selectedNode}
            selectedEdge={selectedEdge}
            updateNodeData={updateNodeData}
            updateNodeStyle={updateNodeStyle}
            updateNodeType={updateNodeType}
            updateNodePin={updateNodePin}
            layoutPinDisabled={
              !canEdit ||
              draftConflict ||
              canvasTransition !== "idle" ||
              starterReadyWorkspaceId !== workspaceId
            }
            updateEdgeData={updateEdgeData}
            deleteNode={onDelete}
            deleteEdge={deleteEdge}
            onClose={() => {
              setSelectedNodeId(null);
              setSelectedEdgeId(null);
            }}
          />
        </div>
      </div>

      {editable && source && (
        <ConnectedStepDialog
          key={source.id}
          nodes={nodes}
          source={source}
          initialPreset={connectionPreset}
          onClose={() => setExtendId(null)}
          onApply={(step) => {
            if (
              draftConflictRef.current ||
              isInitialLoad.current ||
              lastLoadedId.current !== workspaceId
            )
              return false;
            const before = { nodes, edges };
            const next = connectStep(
              before,
              source.id,
              step,
              edgeType,
              workspaceTheme === "dark",
              () => crypto.randomUUID(),
            );
            if (!next) return false;
            takeSnapshot(before);
            setNodes(next.nodes);
            setEdges(next.edges);
            setSelectedNodeId(null);
            setSelectedEdgeId(null);
            broadcastSnapshotChange(before, next);
            requestAnimationFrame(
              () =>
                void fitView({
                  nodes: [{ id: source.id }, { id: next.targetId }],
                  duration: 300,
                  padding: 0.35,
                  maxZoom: 1.25,
                }),
            );
            return true;
          }}
        />
      )}
      {/* Workspace Settings Dialog */}
      <CanvasLayoutDialog
        key={workspaceId}
        open={isLayoutOpen}
        onOpenChange={setIsLayoutOpen}
        nodes={nodes}
        edges={edges}
        selectedIds={nodes
          .filter((node) => node.selected)
          .map((node) => node.id)}
        disabled={
          !canEdit ||
          draftConflict ||
          canvasTransition !== "idle" ||
          starterReadyWorkspaceId !== workspaceId
        }
        onApply={(proposedNodes, base, selection) => {
          if (
            !canEdit ||
            draftConflictRef.current ||
            canvasTransition !== "idle" ||
            isInitialLoad.current ||
            lastLoadedId.current !== workspaceId
          )
            return "The canvas is not ready to edit.";
          const current = documentRef.current;
          const currentSelection = selection.length
            ? current.nodes
                .filter((node) => node.selected)
                .map((node) => node.id)
            : [];
          if (
            layoutFingerprint(
              current.nodes,
              current.edges,
              currentSelection,
            ) !== base
          )
            return "The canvas or selection changed. Preview again before applying.";
          takeSnapshot(current);
          setNodes(proposedNodes);
          broadcastSnapshotChange(current, {
            nodes: proposedNodes,
            edges: current.edges,
          });
          return null;
        }}
      />
      <ConnectionReviewDialog
        open={isConnectionReviewOpen}
        onOpenChange={setIsConnectionReviewOpen}
        nodes={nodes}
        edges={edges}
        onSelectEdge={(edge) => {
          selectEdge(edge);
          const endpoints = [edge.source, edge.target];
          for (const id of endpoints) {
            const stack = scene.hiddenBy.get(id);
            if (stack) previewFold(stack.id, false);
          }
          requestAnimationFrame(() => {
            void fitView({
              nodes: endpoints.map((id) => ({ id })),
              duration: 300,
              padding: 0.4,
            });
          });
        }}
      />
      <DeleteProjectDialog deletion={deletion} />
      <WorkspaceSettingsDialog
        open={isSettingsOpen}
        onOpenChange={setIsSettingsOpen}
        form={settingsForm}
      />

      <ActionSearchBar
        nodes={nodes}
        onSelectNode={revealNode}
        isModal
        isOpen={searchOpen}
        onClose={() => setSearchOpen(false)}
      />
    </div>
  );
}

export default function Workspace() {
  return (
    <ReactFlowProvider>
      <WorkspaceView />
    </ReactFlowProvider>
  );
}

function JenkosZoneOverlay() {
  const [zone, setZone] = useState<{ active: boolean; x: number; y: number }>({
    active: false,
    x: 0,
    y: 0,
  });
  const { x, y, zoom } = useViewport();

  useEffect(() => {
    const handleDesigning = (e: Event) => {
      const detail = (
        e as CustomEvent<{ active?: boolean; x?: number; y?: number }>
      ).detail;
      if (detail?.active) {
        setZone({ active: true, x: detail.x ?? 0, y: detail.y ?? 0 });
      } else {
        setZone((prev) => ({ ...prev, active: false }));
      }
    };
    window.addEventListener("jenkos:designing", handleDesigning);
    return () =>
      window.removeEventListener("jenkos:designing", handleDesigning);
  }, []);

  if (!zone.active) return null;

  // Fixed size for the fake node
  const width = 800;
  const height = 600;

  // Project canvas coordinates to screen coordinates
  const screenX = zone.x * zoom + x;
  const screenY = zone.y * zoom + y;

  return (
    <div
      className="absolute top-0 left-0 pointer-events-none z-[10]"
      style={{
        transform: `translate(${screenX - (width * zoom) / 2}px, ${screenY - (height * zoom) / 2}px) scale(${zoom})`,
        transformOrigin: "top left",
        width: `${width}px`,
        height: `${height}px`,
      }}
    >
      <AnimatePresence>
        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 1.05 }}
          transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
          className="absolute inset-0"
        >
          <div className="paper absolute inset-0 overflow-hidden">
            {/* Scanning Laser */}
            <motion.div
              className="absolute left-0 right-0 h-[1px] bg-white shadow-[0_0_16px_2px_rgba(255,255,255,0.6)]"
              animate={{ top: ["0%", "100%", "0%"] }}
              transition={{ duration: 3, ease: "linear", repeat: Infinity }}
            />
          </div>
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
