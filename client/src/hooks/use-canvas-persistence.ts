import {
  useEffect,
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
} from "./use-canvas";
import { isCanvasDraftCurrent } from "@/lib/canvas-cache";
import { planCanvasSave } from "@/lib/canvas-delta";
import {
  canvasSaveDelay,
  scheduleCanvasSave,
} from "@/lib/canvas-save-scheduler";
import {
  materializeRootCanvas,
  type NestedCanvasLevel,
} from "@/features/workspace/utils/nestedCanvas";
import { normalizeNodeDimensions } from "@/features/workspace/utils/nodeGeometry";
import { orderNodesByHierarchy } from "@/features/workspace/utils/containment";
import { useToast } from "./use-toast";
import type { CanvasSaveState } from "./use-canvas-save-state";

interface CanvasPersistenceOptions<Level extends NestedCanvasLevel> {
  state: CanvasSaveState;
  workspaceId: string;
  canvasData: ReturnType<typeof useCanvas>["data"];
  nodes: Node[];
  edges: Edge[];
  setNodes: Dispatch<SetStateAction<Node[]>>;
  setEdges: Dispatch<SetStateAction<Edge[]>>;
  canvasStack: Level[];
  setCanvasStack: Dispatch<SetStateAction<Level[]>>;
  canvasTransition: "idle" | "entering" | "exiting";
  setCanvasTransition: (value: "idle" | "entering" | "exiting") => void;
  isRemoteUpdate: MutableRefObject<boolean>;
  sync: ReturnType<typeof useCanvas>["sync"];
  cacheOwner: string;
  activeWorkspaceIdRef: MutableRefObject<string>;
  setStarterReadyWorkspaceId: (id: string) => void;
}

/**
 * Loads the saved canvas into the page and saves edits back.
 * The load effect decides between the server canvas, a local draft, and a
 * conflict. The save effect debounces a write and falls back to local storage.
 */
export function useCanvasPersistence<Level extends NestedCanvasLevel>({
  state,
  workspaceId,
  canvasData,
  nodes,
  edges,
  setNodes,
  setEdges,
  canvasStack,
  setCanvasStack,
  canvasTransition,
  setCanvasTransition,
  isRemoteUpdate,
  sync,
  cacheOwner,
  activeWorkspaceIdRef,
  setStarterReadyWorkspaceId,
}: CanvasPersistenceOptions<Level>) {
  const { toast } = useToast();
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
      sync(
        {
          nodes: persistedCanvas.nodes,
          edges: persistedCanvas.edges,
          baseRevision: canvasRevisionRef.current,
          cacheGeneration,
          cacheOwner,
          ...(plan.kind === "delta" ? { changes: plan.changes } : {}),
        },
        {
          onSuccess: ({ revision }) => {
            if (
              activeWorkspaceIdRef.current !== workspaceId ||
              lastLoadedId.current !== workspaceId
            )
              return;
            if (revision >= canvasRevisionRef.current) {
              canvasRevisionRef.current = revision;
              lastSyncedCanvasRef.current = {
                nodes: persistedCanvas.nodes,
                edges: persistedCanvas.edges,
              };
            }
            if (cacheGeneration === saveGenerationRef.current) {
              setSaveStatus("saved");
            }
          },
          onError: (err: Error) => {
            reportCanvasSaveFailure(
              err,
              persistedCanvas,
              cacheGeneration,
              cached,
            );
          },
        },
      );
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
    sync,
    reportCanvasSaveFailure,
    hydrationEpoch,
    cacheOwner,
  ]);
}
