import { useCallback, useState } from "react";
import { useToast } from "./use-toast";
import type { useUpdateWorkspace } from "./use-workspaces";

interface WorkspaceRenameOptions {
  workspaceId: string;
  title?: string;
  updateWorkspace: ReturnType<typeof useUpdateWorkspace>;
}

/** Rename dialog state for the workspace page header. */
export function useWorkspaceRename({
  workspaceId,
  title,
  updateWorkspace,
}: WorkspaceRenameOptions) {
  const { toast } = useToast();
  const [isRenaming, setIsRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState("");

  const handleStartRename = useCallback(() => {
    setRenameValue(title || "");
    setIsRenaming(true);
  }, [title]);

  const handleRename = useCallback(() => {
    const trimmed = renameValue.trim();
    const finalTitle = trimmed === "" ? "Untitled" : trimmed;
    if (finalTitle === title) {
      setIsRenaming(false);
      return;
    }
    updateWorkspace.mutate(
      { id: workspaceId, title: finalTitle },
      {
        onSuccess: () => {
          toast({ title: "Renamed" });
          setIsRenaming(false);
        },
        onError: (e: Error) => {
          toast({
            title: "Rename failed",
            description: e.message,
            variant: "destructive",
          });
        },
      },
    );
  }, [renameValue, title, workspaceId, updateWorkspace, toast]);

  return {
    isRenaming,
    setIsRenaming,
    renameValue,
    setRenameValue,
    handleStartRename,
    handleRename,
  };
}
