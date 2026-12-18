import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, buildUrl } from "@shared/routes";
import type { WorkspaceCollaboratorPermission } from "@shared/schema/workspace-contract";
import { secureFetch } from "@/lib/secure-fetch";
import type { z } from "zod";

export type CollaboratorPermission = WorkspaceCollaboratorPermission;
const roster = api.workspaces.collaborators.responses[200];
export type Collaborator = z.infer<typeof roster>["collaborators"][number];
type Change =
  | {
      method: "POST";
      data: { email: string; permission: CollaboratorPermission };
    }
  | {
      method: "PATCH";
      userId: string;
      data: { permission: CollaboratorPermission };
    }
  | { method: "DELETE"; userId: string }
  | { method: "DELETE"; invitationId: string };

export async function projectRequest(
  path: string,
  init?: RequestInit,
): Promise<unknown> {
  const base = (import.meta.env.VITE_API_URL as string) || "";
  const response = await secureFetch(base + path, {
    ...init,
    cache: "no-store",
  });
  if (!response.ok) {
    const error = (await response.json().catch(() => null)) as {
      message?: string;
    } | null;
    throw new Error(
      error?.message ?? "Could not update access. Please try again.",
    );
  }
  return response.status === 204 ? null : response.json();
}

export function useCollaborators(
  workspaceId: string,
  enabled: boolean,
  watch = false,
) {
  const client = useQueryClient();
  const key = ["workspace-collaborators", workspaceId];
  const id = encodeURIComponent(workspaceId);
  const path = buildUrl(api.workspaces.collaborators.path, { id });
  const query = useQuery({
    queryKey: key,
    enabled: enabled && Boolean(workspaceId),
    queryFn: async () => roster.parse(await projectRequest(path)),
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
    staleTime: 0,
    refetchInterval: watch ? 15000 : false,
  });
  const change = useMutation({
    mutationFn: (action: Change) => {
      const url =
        "invitationId" in action
          ? buildUrl(api.workspaces.cancelInvitation.path, {
              id,
              invitationId: encodeURIComponent(action.invitationId),
            })
          : "userId" in action
            ? path + "/" + encodeURIComponent(action.userId)
            : path;
      return projectRequest(url, {
        method: action.method,
        ...("data" in action
          ? {
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(action.data),
            }
          : {}),
      });
    },
    onSettled: () => client.invalidateQueries({ queryKey: key }),
  });
  return { ...query, change };
}
