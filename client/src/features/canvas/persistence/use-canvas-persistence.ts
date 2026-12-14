import {
  useEffect,
  useRef,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from "react";
import type { Edge, Node } from "@xyflow/react";
import {
  useCanvas,
  saveCanvasToLocalCache,
  getCanvasFromLocalCache,
  clearCanvasLocalCache,
} from "@/features/canvas/persistence/use-canvas";
import { isCanvasDraftCurrent } from "@/features/canvas/persistence/canvas-cache";
import { planCanvasSave } from "@/features/canvas/persistence/canvas-delta";
import {
  canvasSaveDelay,
  scheduleCanvasSave,
} from "@/features/canvas/persistence/canvas-save-scheduler";
import {
  materializeRootCanvas,
  type NestedCanvasLevel,
} from "@/features/workspace/utils/nestedCanvas";
import { normalizeNodeDimensions } from "@/features/workspace/utils/nodeGeometry";
import { orderNodesByHierarchy } from "@/features/workspace/utils/containment";
import { useToast } from "@/hooks/use-toast";
import type { CanvasSaveState } from "@/features/canvas/persistence/use-canvas-save-state";

type CanvasTransition = "idle" | "entering" | "exiting";

/**
 * What the persistence hook needs from the page, grouped by what it is.
 * Five groups read better than seventeen loose values, and each group has one
 * owner in the page.
 */
interface CanvasPersistenceOptions<Level extends NestedCanvasLevel> {
  /** Save bookkeeping: status, revisions, draft guard. */
  state: CanvasSaveState;
  /** The server canvas and the call that writes it. */
  server: Pick<ReturnType<typeof useCanvas>, "data" | "syncAsync">;
  /** The graph on screen, and the setters that load it. */
  graph: {
    nodes: Node[];
    edges: Edge[];
    setNodes: Dispatch<SetStateAction<Node[]>>;
    setEdges: Dispatch<SetStateAction<Edge[]>>;
  };
  /**
   * The open nested canvases. A save flattens the stack, and a load closes it:
   * the saved document is always the root canvas.
   */
  nested: {
    stack: Level[];
    transition: CanvasTransition;
    setStack: Dispatch<SetStateAction<Level[]>>;
    setTransition: (value: CanvasTransition) => void;
  };
  /** Which canvas to load and where to keep its local draft. */
  workspace: {
    id: string;
    cacheOwner: string;
    activeIdRef: MutableRefObject<string>;
    /** Called after a load settles, so the page can show the starter. */
    onHydrated: (id: string) => void;
  };
  /** True while a live update writes the graph. The save effect must skip. */
  isRemoteUpdate: MutableRefObject<boolean>;
}

/**
 * Loads the saved canvas into the page and saves edits back.
 * The load effect decides between the server canvas, a local draft, and a
 * conflict. The save effect debounces a write and falls back to local storage.
 */
export function useCanvasPersistence<Level extends NestedCanvasLevel>({
  state,
  server,
  graph,
  nested,
  workspace,
  isRemoteUpdate,
}: CanvasPersistenceOptions<Level>) {
  const { toast } = useToast();
  const { data: canvasData, syncAsync } = server;
  const { nodes, edges, setNodes, setEdges } = graph;
  const {
    stack: canvasStack,
    transition: canvasTransition,
    setStack: setCanvasStack,
    setTransition: setCanvasTransition,
  } = nested;
  const {
    id: workspaceId,
    cacheOwner,
    activeIdRef: activeWorkspaceIdRef,
    onHydrated: setStarterReadyWorkspaceId,
  } = workspace;
  const {
    setSaveStatus,
    draftConflictRef,
    draftBaseRevisionRef,
    pendingConnectionGapRef,
    lastLoadedId,
    cancelPendingSaveRef,
    pendingSinceRef,
    saveGenerationRef,
    canvasRevisionRef,
    lastSyncedCanvasRef,
    isInitialLoad,
    hydrationSerialRef,
    hydrationEpoch,
    setHydrationEpoch,
    setDraftConflict,
    reportCanvasSaveFailure,
  } = state;
  const inFlight = useRef(
    new Map<string, { next?: () => void; fail?: (error: Error) => void }>(),
  );

  useEffect(() => {
    if (canvasData && lastLoadedId.current !== workspaceId) {
      isInitialLoad.current = true;
      const hydrationSerial = ++hydrationSerialRef.current;
      canvasRevisionRef.current = canvasData.revision;
      pendingSinceRef.current = null;
      lastSyncedCanvasRef.current = {
        nodes: canvasData.nodes || [],
        edges: canvasData.edges || [],
      };
      const localCache = getCanvasFromLocalCache(workspaceId);

      if (localCache && localCache.nodes && localCache.edges) {
        const conflict =
          pendingConnectionGapRef.current ||
          !isCanvasDraftCurrent(localCache, canvasData.revision);
        draftConflictRef.current = conflict;
        draftBaseRevisionRef.current = localCache.baseRevision;
        setDraftConflict(conflict);
        const cached =
          !conflict ||
          saveCanvasToLocalCache(
            workspaceId,
            localCache.nodes,
            localCache.edges,
            ++saveGenerationRef.current,
            localCache.baseRevision,
            true,
            cacheOwner,
          );
        setNodes(
          orderNodesByHierarchy(normalizeNodeDimensions(localCache.nodes)),
        );
        setEdges(localCache.edges);
        setSaveStatus(cached ? "offline_saved" : "unsaved");
        toast({
          title: conflict
            ? "Local draft needs review"
            : "Restored Unsaved Changes",
          description: !cached
            ? "Local storage is unavailable. Export a copy before leaving this page."
            : conflict
              ? "The server canvas changed or the draft is from an older version. Export your draft before loading the server version."
              : "We found unsaved changes locally and restored them. They will sync automatically soon.",
        });
      } else {
        const conflict = pendingConnectionGapRef.current;
        draftConflictRef.current = conflict;
        draftBaseRevisionRef.current = canvasData.revision;
        setDraftConflict(conflict);
        setNodes(
          orderNodesByHierarchy(
            normalizeNodeDimensions(canvasData.nodes || []),
          ),
        );
        setEdges(canvasData.edges || []);
        if (conflict) {
          const cached = saveCanvasToLocalCache(
            workspaceId,
            canvasData.nodes || [],
            canvasData.edges || [],
            ++saveGenerationRef.current,
            canvasData.revision,
            true,
            cacheOwner,
          );
          setSaveStatus(cached ? "offline_saved" : "unsaved");
          toast({
            title: "Live connection was interrupted",
            description: cached
              ? "The canvas may be missing live changes; review it before saving."
              : "Local storage is unavailable. Export a copy before leaving this page.",
            variant: "destructive",
          });
        }
      }
      lastLoadedId.current = workspaceId;
      setCanvasStack([]);
      setCanvasTransition("idle");

      setTimeout(() => {
        if (
          hydrationSerialRef.current !== hydrationSerial ||
          lastLoadedId.current !== workspaceId
        )
          return;
        isInitialLoad.current = false;
        setStarterReadyWorkspaceId(workspaceId);
        if (localCache && !draftConflictRef.current)
          setHydrationEpoch((value) => value + 1);
      }, 500);
    }
  }, [canvasData, workspaceId, setNodes, setEdges, toast]);

  function executeSave(
    persistedCanvas: { nodes: Node[]; edges: Edge[] },
    cacheGeneration: number,
    cached: boolean,
    manual: boolean,
  ) {
    const visit = hydrationSerialRef.current;
    const isCurrentVisit = () =>
      activeWorkspaceIdRef.current === workspaceId &&
      lastLoadedId.current === workspaceId &&
      hydrationSerialRef.current === visit;
    const running = inFlight.current.get(workspaceId);
    if (running) {
      running.next = () => {
        if (isCurrentVisit() && !draftConflictRef.current)
          executeSave(persistedCanvas, cacheGeneration, cached, manual);
      };
      running.fail = (error) => {
        if (isCurrentVisit())
          reportCanvasSaveFailure(
            error,
            persistedCanvas,
            cacheGeneration,
            cached,
          );
      };
      return;
    }
    const baseline = lastSyncedCanvasRef.current;
    const plan = baseline
      ? planCanvasSave(
          persistedCanvas.nodes,
          persistedCanvas.edges,
          baseline.nodes,
          baseline.edges,
        )
      : ({ kind: "full" } as const);
    if (plan.kind === "none") {
      clearCanvasLocalCache(workspaceId, cacheGeneration, cacheOwner);
      setSaveStatus("saved");
      return;
    }
    setSaveStatus("saving");
    const flight: { next?: () => void; fail?: (error: Error) => void } = {};
    inFlight.current.set(workspaceId, flight);
    void syncAsync({
      nodes: persistedCanvas.nodes,
      edges: persistedCanvas.edges,
      baseRevision: canvasRevisionRef.current,
      cacheGeneration,
      cacheOwner,
      ...(plan.kind === "delta" ? { changes: plan.changes } : {}),
    }).then(
      ({ revision }) => {
        inFlight.current.delete(workspaceId);
        if (!isCurrentVisit()) {
          flight.next?.();
          return;
        }
        if (revision >= canvasRevisionRef.current) {
          canvasRevisionRef.current = revision;
          lastSyncedCanvasRef.current = {
            nodes: persistedCanvas.nodes,
            edges: persistedCanvas.edges,
          };
        }
        if (flight.next && !draftConflictRef.current) {
          flight.next();
          return;
        }
        if (cacheGeneration !== saveGenerationRef.current) return;
        setSaveStatus("saved");
        if (manual)
          toast({
            title: "Project changes saved",
            description:
              "Your architecture has been successfully synchronized.",
          });
      },
      (error: Error) => {
        inFlight.current.delete(workspaceId);
        if (!isCurrentVisit()) {
          flight.next?.();
          return;
        }
        if (flight.fail) flight.fail(error);
        else
          reportCanvasSaveFailure(
            error,
            persistedCanvas,
            cacheGeneration,
            cached,
          );
      },
    );
  }

  function saveNow() {
    if (isInitialLoad.current || lastLoadedId.current !== workspaceId) {
      toast({
        title: "Canvas is still loading",
        description: "Wait for the project to finish loading before saving.",
      });
      return;
    }
    if (draftConflictRef.current) {
      toast({
        title: "Local draft needs review",
        description: "Export your draft before loading the server version.",
        variant: "destructive",
      });
      return;
    }
    if (canvasTransition !== "idle") {
      toast({
        title: "Canvas is still changing views",
        description: "Wait for the canvas transition to finish before saving.",
      });
      return;
    }
    cancelPendingSaveRef.current?.();
    cancelPendingSaveRef.current = null;
    pendingSinceRef.current = null;
    const persistedCanvas = materializeRootCanvas(canvasStack, {
      nodes,
      edges,
    });
    const generation = ++saveGenerationRef.current;
    const cached = saveCanvasToLocalCache(
      workspaceId,
      persistedCanvas.nodes,
      persistedCanvas.edges,
      generation,
      canvasRevisionRef.current,
      false,
      cacheOwner,
    );
    executeSave(persistedCanvas, generation, cached, true);
  }

  useEffect(() => {
    if (isInitialLoad.current || lastLoadedId.current !== workspaceId) return;
    if (isRemoteUpdate.current) return;
    if (canvasTransition !== "idle") return;

    const persistedCanvas = materializeRootCanvas(canvasStack, {
      nodes,
      edges,
    });

    // Slow persist to DB (3s debounce)
    const cacheGeneration = ++saveGenerationRef.current;
    const cached = saveCanvasToLocalCache(
      workspaceId,
      persistedCanvas.nodes,
      persistedCanvas.edges,
      cacheGeneration,
      draftConflictRef.current
        ? draftBaseRevisionRef.current
        : canvasRevisionRef.current,
      draftConflictRef.current,
      cacheOwner,
    );
    setSaveStatus("unsaved");
    if (draftConflictRef.current) {
      pendingSinceRef.current = null;
      return;
    }

    const now = Date.now();
    pendingSinceRef.current ??= now;
    const delay = canvasSaveDelay(pendingSinceRef.current, now);
    cancelPendingSaveRef.current?.();
    cancelPendingSaveRef.current = scheduleCanvasSave(() => {
      pendingSinceRef.current = null;
      executeSave(persistedCanvas, cacheGeneration, cached, false);
    }, delay);

    return () => {
      cancelPendingSaveRef.current?.();
      cancelPendingSaveRef.current = null;
    };
  }, [
    nodes,
    edges,
    canvasStack,
    canvasTransition,
    workspaceId,
    syncAsync,
    reportCanvasSaveFailure,
    hydrationEpoch,
    cacheOwner,
  ]);

  return { saveNow };
}
