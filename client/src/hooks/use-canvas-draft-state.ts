import { useEffect, useRef, useState } from "react";

/**
 * The canvas draft guard shared by presence, saving and undo.
 * `draftConflictRef` mirrors `draftConflict` so that callbacks and effects read
 * the latest value without a re-render, and writes pause until a draft is
 * reviewed.
 */
export function useCanvasDraftState(workspaceId: string) {
  const [draftConflict, setDraftConflict] = useState(false);
  const draftConflictRef = useRef(false);
  // A reconnect can drop live changes, so the next load must treat them as lost.
  const pendingConnectionGapRef = useRef(false);
  // Revision the draft was based on; used when the draft is saved later.
  const draftBaseRevisionRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    pendingConnectionGapRef.current = false;
  }, [workspaceId]);

  return {
    draftConflict,
    setDraftConflict,
    draftConflictRef,
    pendingConnectionGapRef,
    draftBaseRevisionRef,
  };
}
