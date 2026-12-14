import { useRef } from "react";
import {
  useDuplicateWorkspace,
  useRetryCanvasCopy,
  useUpdateWorkspace,
} from "@/features/projects/api/use-workspaces";
import { useToast } from "@/hooks/use-toast";

/** Shared project mutations used by the editor and dashboard. */
export function useProjectMutations(workspaceId: string) {
  const updateWorkspace = useUpdateWorkspace();
  const duplicateWorkspace = useDuplicateWorkspace();
  const retryCanvasCopy = useRetryCanvasCopy();
  const { toast } = useToast();
  const running = useRef(new Set<string>());

  async function run<T>(
    key: string,
    operation: () => Promise<T>,
    success: (value: T) => void,
    failure: string,
  ): Promise<boolean> {
    if (running.current.has(key)) return false;
    running.current.add(key);
    try {
      const result = await operation();
      success(result);
      return true;
    } catch (error) {
      toast({
        title: failure,
        description:
          error instanceof Error ? error.message : "Please try again.",
        variant: "destructive",
      });
      return false;
    } finally {
      running.current.delete(key);
    }
  }
  return {
    updateWorkspace,
    rename: (title: string) =>
      run(
        "rename",
        () => updateWorkspace.mutateAsync({ id: workspaceId, title }),
        () => toast({ title: "Renamed project" }),
        "Rename failed",
      ),
    duplicate: () =>
      run(
        "duplicate",
        () => duplicateWorkspace.mutateAsync({ id: workspaceId }),
        (workspace) => toast({ title: `Duplicated as "${workspace.title}"` }),
        "Duplicate failed",
      ),
    retryCopy: () =>
      run(
        "retry",
        () => retryCanvasCopy.mutateAsync(workspaceId),
        () => toast({ title: "Canvas copy retrying" }),
        "Retry failed",
      ),
    favorite: (isFavorite: boolean) =>
      run(
        "favorite",
        () => updateWorkspace.mutateAsync({ id: workspaceId, isFavorite }),
        () => {},
        "Could not update favorite",
      ),
  };
}
