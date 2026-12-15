import { useEffect, useState } from "react";
import { useToast } from "./use-toast";
import type { useUpdateWorkspace } from "@/features/projects/api/use-workspaces";

/** The workspace fields the settings dialog edits. */
interface WorkspaceSettingsSource {
  description?: string | null;
  author?: string | null;
  aiContext?: string | null;
  tags?: string[] | null;
  groups?: string[] | null;
}

interface WorkspaceSettingsFormOptions {
  workspaceId: string;
  workspace?: WorkspaceSettingsSource | null;
  isSettingsOpen: boolean;
  setIsSettingsOpen: (open: boolean) => void;
  updateWorkspace: ReturnType<typeof useUpdateWorkspace>;
}

/** Everything the settings dialog reads and writes. */
export type WorkspaceSettingsForm = ReturnType<typeof useWorkspaceSettingsForm>;

/**
 * Form state for the workspace settings dialog.
 * Loads the workspace fields when the dialog opens and saves them back on submit.
 */
export function useWorkspaceSettingsForm({
  workspaceId,
  workspace,
  isSettingsOpen,
  setIsSettingsOpen,
  updateWorkspace,
}: WorkspaceSettingsFormOptions) {
  const { toast } = useToast();
  const [wsDescription, setWsDescription] = useState("");
  const [wsAuthor, setWsAuthor] = useState("");
  const [wsAiContext, setWsAiContext] = useState("");
  const [wsTags, setWsTags] = useState<string[]>([]);
  const [newWsTag, setNewWsTag] = useState("");
  const [wsGroups, setWsGroups] = useState<string[]>([]);
  const [newWsGroup, setNewWsGroup] = useState("");

  // Fill the form from the server copy each time the dialog opens, so edits
  // that were cancelled are dropped.
  useEffect(() => {
    if (workspace && isSettingsOpen) {
      setWsDescription(workspace.description || "");
      setWsAuthor(workspace.author || "");
      setWsAiContext(workspace.aiContext || "");
      setWsTags(workspace.tags || []);
      setWsGroups(workspace.groups || []);
    }
  }, [workspace, isSettingsOpen]);

  const handleSaveWorkspaceSettings = () => {
    updateWorkspace.mutate(
      {
        id: workspaceId,
        description: wsDescription,
        author: wsAuthor,
        aiContext: wsAiContext,
        tags: wsTags,
        groups: wsGroups,
      },
      {
        onSuccess: () => {
          toast({ title: "Project settings updated successfully" });
          setIsSettingsOpen(false);
        },
        onError: (err: any) => {
          toast({
            title: "Failed to update project settings",
            description: err.message,
            variant: "destructive",
          });
        },
      },
    );
  };

  return {
    wsDescription,
    setWsDescription,
    wsAuthor,
    setWsAuthor,
    wsAiContext,
    setWsAiContext,
    wsTags,
    setWsTags,
    newWsTag,
    setNewWsTag,
    wsGroups,
    setWsGroups,
    newWsGroup,
    setNewWsGroup,
    handleSaveWorkspaceSettings,
  };
}
