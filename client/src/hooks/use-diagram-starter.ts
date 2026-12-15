import { useCallback, useEffect, useState } from "react";
import {
  DIAGRAM_CONTEXTS,
  type DiagramContext,
} from "@/features/workspace/utils/diagram-starters";

/**
 * The first-run starter chooser: what this user picked for this workspace, and
 * whether the canvas is ready to offer the chooser at all.
 *
 * The choice lives in `sessionStorage`, so it survives a reload in the same
 * tab but never follows the user to another browser.
 */
export function useDiagramStarter(workspaceId: string, userId?: string) {
  const starterKey = `meshwork:diagram-starter:${userId ?? "anonymous"}:${workspaceId}`;
  const [starterPreference, setStarterPreference] = useState<{
    key: string;
    dismissed: boolean;
    context: DiagramContext;
  }>({ key: "", dismissed: false, context: "all" });
  // Set once the canvas has loaded, so the chooser never covers a half-loaded
  // diagram. It holds a workspace id, not a boolean, to drop a stale value when
  // the page moves to another workspace.
  const [starterReadyWorkspaceId, setStarterReadyWorkspaceId] = useState("");

  useEffect(() => {
    let dismissed = false;
    let context: DiagramContext = "all";
    try {
      const value: unknown = JSON.parse(
        sessionStorage.getItem(starterKey) || "null",
      );
      if (value && typeof value === "object") {
        const stored = value as Record<string, unknown>;
        dismissed = stored.dismissed === true;
        context =
          DIAGRAM_CONTEXTS.find((item) => item.id === stored.context)?.id ??
          "all";
      }
    } catch {
      /* Keep the default if session storage is unavailable. */
    }
    setStarterPreference({ key: starterKey, dismissed, context });
  }, [starterKey]);

  /**
   * Records the outcome of the chooser. The state updates even when storage
   * fails, so the chooser stays closed for the rest of the session.
   */
  const saveStarterPreference = useCallback(
    (dismissed: boolean, context: DiagramContext) => {
      setStarterPreference({ key: starterKey, dismissed, context });
      try {
        sessionStorage.setItem(
          starterKey,
          JSON.stringify({ dismissed, context }),
        );
      } catch {
        /* Preference remains available for this session. */
      }
    },
    [starterKey],
  );

  // A stored key from another workspace or user reads as "no choice yet".
  const activeDiagramContext =
    starterPreference.key === starterKey ? starterPreference.context : "all";

  return {
    starterKey,
    starterPreference,
    starterReadyWorkspaceId,
    setStarterReadyWorkspaceId,
    saveStarterPreference,
    activeDiagramContext,
  };
}
