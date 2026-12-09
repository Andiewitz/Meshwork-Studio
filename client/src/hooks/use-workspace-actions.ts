import { useCallback } from "react";
import { useLocation } from "wouter";
import {
  useDeleteWorkspace,
  useDuplicateWorkspace,
  useUpdateWorkspace,
} from "@/hooks/use-workspaces";
import { useToast } from "./use-toast";

interface WorkspaceActionsOptions {
  workspaceId: string;
  title?: string;
}

/**
 * The three actions in the project menu that change the workspace itself, not
 * its canvas: duplicate, delete and rename.
 *
 * `updateWorkspace` is returned as well, because the settings form saves with
 * the same mutation instance. Two instances would keep two pending states for
 * one request.
 */
export function useWorkspaceActions({
  workspaceId,
  title,
}: WorkspaceActionsOptions) {
  const { toast } = useToast();
  const [, setLocation] = useLocation();
  const deleteWorkspace = useDeleteWorkspace();
  const updateWorkspace = useUpdateWorkspace();
  const duplicateWorkspace = useDuplicateWorkspace();

  const handleDuplicate = useCallback(() => {
    duplicateWorkspace.mutate(
      { id: workspaceId, title: `Copy of ${title || "Untitled"}` },
      {
        onSuccess: (ws: { title?: string }) => {
          toast({ title: `Duplicated as "${ws.title}"` });
        },
        onError: () => {
          toast({ title: "Duplicate failed", variant: "destructive" });
        },
      },
    );
  }, [workspaceId, title, duplicateWorkspace, toast]);

  /** Asks first, then deletes and returns to the project list. */
  const handleDeleteWorkspace = useCallback(() => {
    if (!confirm("Delete this project?")) return;
    deleteWorkspace.mutate(workspaceId, {
      onSuccess: () => {
        toast({ title: "Deleted" });
        setLocation("/home");
      },
    });
  }, [workspaceId, deleteWorkspace, toast, setLocation]);

  const handleRename = useCallback(
    (newTitle: string) => {
      updateWorkspace.mutate(
        { id: workspaceId, title: newTitle },
        {
          onSuccess: () => toast({ title: "Renamed project" }),
          onError: (e: Error) =>
            toast({
              title: "Rename failed",
              description: e.message,
              variant: "destructive",
            }),
        },
      );
    },
    [workspaceId, updateWorkspace, toast],
  );

  return {
    handleDuplicate,
    handleDeleteWorkspace,
    handleRename,
    updateWorkspace,
  };
}
