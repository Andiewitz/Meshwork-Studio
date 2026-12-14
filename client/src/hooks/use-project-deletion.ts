import { useRef } from "react";
import { useDeleteWorkspace } from "./use-workspaces";
import { useToast } from "./use-toast";

/** Confirm and delete a project, reporting failures without navigating away. */
export function useProjectDeletion() {
  const deletion = useDeleteWorkspace();
  const { toast } = useToast();
  const pending = useRef(false);

  async function deleteProject(id: string, title: string): Promise<boolean> {
    if (pending.current) return false;
    if (!window.confirm(`Delete "${title}"? Its diagram will also be deleted.`))
      return false;
    pending.current = true;
    try {
      await deletion.mutateAsync(id);
      toast({ title: "Project deleted" });
      return true;
    } catch (error) {
      toast({
        title: "Could not delete project",
        description:
          error instanceof Error ? error.message : "Please try again.",
        variant: "destructive",
      });
      return false;
    } finally {
      pending.current = false;
    }
  }

  return { deleteProject, isDeleting: deletion.isPending };
}
