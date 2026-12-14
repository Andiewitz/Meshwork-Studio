import { useLocation } from "wouter";
import { useProjectDeletion } from "./use-project-deletion";
import { useProjectMutations } from "./use-project-mutations";

export function useWorkspaceActions({
  workspaceId,
  title,
}: {
  workspaceId: string;
  title?: string;
}) {
  const [, setLocation] = useLocation();
  const deletion = useProjectDeletion();
  const project = useProjectMutations(workspaceId);
  return {
    handleDuplicate: () => {
      void project.duplicate();
    },
    handleDeleteWorkspace: () =>
      deletion.requestDeletion(workspaceId, title || "Untitled", () =>
        setLocation("/home"),
      ),
    deletion,
    handleRename: (name: string) => {
      void project.rename(name);
    },
    updateWorkspace: project.updateWorkspace,
  };
}
