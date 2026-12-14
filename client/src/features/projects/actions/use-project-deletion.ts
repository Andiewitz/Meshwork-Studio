import { useRef, useState } from "react";
import { useDeleteWorkspace } from "@/features/projects/api/use-workspaces";
import { useToast } from "@/hooks/use-toast";

interface DeletionRequest {
  id: string;
  title: string;
  onSuccess?: () => void;
}

export function useProjectDeletion() {
  const deletion = useDeleteWorkspace();
  const { toast } = useToast();
  const pending = useRef(false);
  const [request, setRequest] = useState<DeletionRequest | null>(null);

  function requestDeletion(id: string, title: string, onSuccess?: () => void) {
    if (!pending.current) setRequest({ id, title, onSuccess });
  }
  function cancelDeletion() {
    if (!pending.current) setRequest(null);
  }
  async function confirmDeletion() {
    if (!request || pending.current) return;
    pending.current = true;
    try {
      await deletion.mutateAsync(request.id);
      setRequest(null);
      toast({ title: "Project deleted" });
      request.onSuccess?.();
    } catch (error) {
      toast({
        title: "Could not delete project",
        description:
          error instanceof Error ? error.message : "Please try again.",
        variant: "destructive",
      });
    } finally {
      pending.current = false;
    }
  }
  return {
    requestDeletion,
    cancelDeletion,
    confirmDeletion,
    request,
    isDeleting: deletion.isPending,
  };
}
export type ProjectDeletion = ReturnType<typeof useProjectDeletion>;
