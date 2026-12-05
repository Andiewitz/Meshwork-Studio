import type { Request } from "express";
import type { WorkspaceAccessReader } from "@services/workspace/public";
import { readQuery } from "@server/lib/module-outcomes";

/** A route `:param` that can arrive as an array under Express typings. */
export function getRouteParamId(req: Request, param = "id"): string {
  const value = req.params[param];
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

/**
 * Owning a workspace grants access without a membership lookup. Route guards
 * always accept a direct owner so an access-mirror outage cannot lock a
 * creator out of their own workspace.
 */
export function isWorkspaceOwner(
  workspace: { userId: string | null },
  userId: string,
): boolean {
  return workspace.userId === userId;
}

/** Translate Workspace-owned permissions to the existing role contract. */
export function workspaceAccess(direct: WorkspaceAccessReader) {
  async function getWorkspaceRole(workspaceId: string, userId: string) {
    const access = readQuery(await direct.getAccess(workspaceId, userId));
    if (access === "owner") return "workspace-owner" as const;
    if (access === "edit") return "editor" as const;
    if (access === "view") return "viewer" as const;
    return null;
  }
  return {
    getWorkspaceRole,
    ...(direct.getAccessVersion
      ? {
          async getAccessVersion(workspaceId: string, userId: string) {
            return readQuery(
              await direct.getAccessVersion!(workspaceId, userId),
            );
          },
        }
      : {}),
    ...(direct.getAccessBatch
      ? {
          async canAccessMany(workspaceId: string, userIds: string[]) {
            const grants = readQuery(
              await direct.getAccessBatch!(workspaceId, userIds),
            );
            return new Set(
              grants
                .filter(
                  ({ access }) =>
                    access === "owner" ||
                    access === "edit" ||
                    access === "view",
                )
                .map(({ userId }) => userId),
            );
          },
        }
      : {}),
    async canAccessWorkspace(userId: string, workspaceId: string) {
      return (await getWorkspaceRole(workspaceId, userId)) !== null;
    },
  };
}

type WorkspaceAccess = ReturnType<typeof workspaceAccess>;

/** Owner-first role resolution shared by every workspace route guard. */
export function workspaceRoleResolver(access: WorkspaceAccess) {
  return async function resolveWorkspaceRole(
    workspace: { id: string; userId: string | null },
    userId: string,
  ) {
    return isWorkspaceOwner(workspace, userId)
      ? ("workspace-owner" as const)
      : access.getWorkspaceRole(workspace.id, userId);
  };
}
