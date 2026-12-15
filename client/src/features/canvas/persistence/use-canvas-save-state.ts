import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MutableRefObject,
} from "react";
import type { Edge, Node } from "@xyflow/react";
import {
  clearCanvasLocalCache,
  getCanvasFromLocalCache,
  saveCanvasToLocalCache,
} from "@/features/canvas/persistence/use-canvas";
import {
  recoveryCanvasSnapshot,
  type NestedCanvasLevel,
} from "@/features/workspace/utils/nested-canvas";
import { useToast } from "@/hooks/use-toast";

export type SaveStatus = "saved" | "saving" | "unsaved" | "offline_saved";

interface CanvasSaveStateOptions {
  workspaceId: string;
  activeWorkspaceIdRef: MutableRefObject<string>;
  cacheOwner: string;
}

/**
 * Save bookkeeping for the canvas: save status, the revision and generation
 * counters, the draft guard, and the failure report.
 * Presence, saving and undo all read these, so they live in one place.
 */
export function useCanvasSaveState({
  workspaceId,
  activeWorkspaceIdRef,
  cacheOwner,
}: CanvasSaveStateOptions) {
  const { toast } = useToast();
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("saved");
  const [draftConflict, setDraftConflict] = useState(false);
  // Mirrors draftConflict for callbacks, which must not wait for a re-render.
  const draftConflictRef = useRef(false);
  // A reconnect can drop live changes, so the next load must treat them as lost.
  const pendingConnectionGapRef = useRef(false);
  // Revision the draft was based on; used when the draft is saved later.
  const draftBaseRevisionRef = useRef<number | undefined>(undefined);
  const lastLoadedId = useRef<string | null>(null);
  const cancelPendingSaveRef = useRef<(() => void) | null>(null);
  const pendingSinceRef = useRef<number | null>(null);
  const saveGenerationRef = useRef(0);
  const canvasRevisionRef = useRef(0);
  const lastSyncedCanvasRef = useRef<{
    nodes: Node[];
    edges: Edge[];
  } | null>(null);
  const isInitialLoad = useRef(true);
  const hydrationSerialRef = useRef(0);
  // Bumped to replay the save effect after a local draft is restored.
  const [hydrationEpoch, setHydrationEpoch] = useState(0);

  useEffect(() => {
    pendingConnectionGapRef.current = false;
  }, [workspaceId]);

  const reportCanvasSaveFailure = useCallback(
    (
      err: Error,
      draft: { nodes: Node[]; edges: Edge[] },
      generation: number,
      cached: boolean,
    ) => {
      if (
        activeWorkspaceIdRef.current !== workspaceId ||
        lastLoadedId.current !== workspaceId ||
        generation !== saveGenerationRef.current
      )
        return;
      const isConflict = (err as Error & { status?: number }).status === 409;
      if (isConflict) {
        draftConflictRef.current = true;
        draftBaseRevisionRef.current = canvasRevisionRef.current;
        setDraftConflict(true);
        cached = saveCanvasToLocalCache(
          workspaceId,
          draft.nodes,
          draft.edges,
          generation,
          draftBaseRevisionRef.current,
          true,
          cacheOwner,
        );
      }
      setSaveStatus(cached ? "offline_saved" : "unsaved");
      toast({
        title: isConflict
          ? "Canvas changed elsewhere"
          : "Could not save canvas",
        description: cached
          ? isConflict
            ? "Your local draft is preserved for review."
            : "Changes are saved locally and can be retried."
          : "Local storage is unavailable. Export a copy before leaving this page.",
        variant: "destructive",
      });
    },
    [workspaceId, toast, cacheOwner, activeWorkspaceIdRef],
  );

  const markConnectionGap = useCallback(
    (
      stack: NestedCanvasLevel[],
      current: { nodes: Node[]; edges: Edge[] },
      transition: "idle" | "entering" | "exiting",
    ) => {
      if (lastLoadedId.current !== workspaceId) {
        pendingConnectionGapRef.current = true;
        return;
      }
      if (draftConflictRef.current) return;
      draftConflictRef.current = true;
      const previousDraft = getCanvasFromLocalCache(workspaceId);
      draftBaseRevisionRef.current =
        transition !== "idle" && previousDraft
          ? previousDraft.baseRevision
          : canvasRevisionRef.current;
      setDraftConflict(true);
      cancelPendingSaveRef.current?.();
      cancelPendingSaveRef.current = null;
      pendingSinceRef.current = null;
      const draft = recoveryCanvasSnapshot(
        stack,
        current,
        transition,
        previousDraft ?? lastSyncedCanvasRef.current,
      );
      const cached =
        draft !== null &&
        saveCanvasToLocalCache(
          workspaceId,
          draft.nodes,
          draft.edges,
          ++saveGenerationRef.current,
          draftBaseRevisionRef.current,
          true,
          cacheOwner,
        );
      setSaveStatus(cached ? "offline_saved" : "unsaved");
      if (!cached)
        toast({
          title: "Could not save a local draft",
          description: "Export a copy before leaving or reloading this page.",
          variant: "destructive",
        });
    },
    [workspaceId, cacheOwner, toast],
  );

  const loadSavedCanvas = useCallback(
    async (
      refetch: () => Promise<{ isError: boolean; data?: unknown }>,
      isTransitionIdle: () => boolean,
      reload: () => void = () => window.location.reload(),
    ): Promise<string | null> => {
      const generation = saveGenerationRef.current;
      const cache = getCanvasFromLocalCache(workspaceId);
      let result: { isError: boolean; data?: unknown };
      try {
        result = await refetch();
      } catch {
        return "Could not reach the saved version. Your draft is still here; try again when connected.";
      }
      if (result.isError || !result.data)
        return "Could not reach the saved version. Your draft is still here; try again when connected.";
      if (
        activeWorkspaceIdRef.current !== workspaceId ||
        generation !== saveGenerationRef.current ||
        !isTransitionIdle()
      )
        return "The draft changed while checking. Review it and try again.";
      const current = getCanvasFromLocalCache(workspaceId);
      if (
        (cache === null) !== (current === null) ||
        (cache &&
          current &&
          (cache.timestamp !== current.timestamp ||
            cache.generation !== current.generation ||
            cache.owner !== current.owner))
      )
        return "The draft changed in another editor. Export it and close the other editor before reloading.";
      if (
        cache &&
        !clearCanvasLocalCache(workspaceId, cache.generation, cacheOwner)
      )
        return "The draft changed in another editor. Export it and close the other editor before reloading.";
      reload();
      return null;
    },
    [activeWorkspaceIdRef, workspaceId, cacheOwner],
  );

  return {
    saveStatus,
    setSaveStatus,
    draftConflict,
    setDraftConflict,
    draftConflictRef,
    pendingConnectionGapRef,
    draftBaseRevisionRef,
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
    reportCanvasSaveFailure,
    markConnectionGap,
    loadSavedCanvas,
  };
}

export type CanvasSaveState = ReturnType<typeof useCanvasSaveState>;
