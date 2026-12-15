import type { Express, Request } from "express";
import { api } from "@shared/routes";
import { csrfProtect } from "../../../auth";
import { createChildLogger } from "@server/lib/logger";
import { fail } from "@server/lib/error-envelope";
import { logTraceback } from "@server/lib/traceback";
import {
  getRouteParamId as getParamId,
  workspaceAccess,
  workspaceRoleResolver,
} from "@server/lib/workspace-access";
import {
  lookupCollaboratorIdentity,
  getCollaboratorProfiles,
} from "@server/auth/internal-client";
import type { WorkspaceRouteDependencies } from "../dependencies";
import { workspaceStorage } from "../db/storage";
import { getUserId } from "./authenticated-user";

const log = createChildLogger("workspace-routes");

export function registerCollaboratorRoutes(
  app: Express,
  context: WorkspaceRouteDependencies,
) {
  const { isAuthenticated } = context;
  const resolveRole = workspaceRoleResolver(
    workspaceAccess(context.directAccess),
  );
  // Direct collaborator grants are managed only by the workspace owner.
  const ownerWorkspace = async (req: Request) => {
    const workspace = await workspaceStorage.getWorkspace(getParamId(req));
    return workspace?.userId === getUserId(req) ? workspace : undefined;
  };
  app.get(api.workspaces.role.path, isAuthenticated, async (req, res) => {
    try {
      const id = getParamId(req);
      const workspace = await workspaceStorage.getWorkspace(id);
      if (!workspace) return fail(req, res, "NOT_FOUND", "Workspace not found");
      const userId = getUserId(req);
      const role = await resolveRole(workspace, userId);
      if (!role)
        return fail(req, res, "FORBIDDEN", "No access to this workspace");
      return res.json({ role });
    } catch (error) {
      logTraceback(log, "Failed to load workspace role", error, {
        userId: getUserId(req),
        requestId: req.requestId ?? "unscoped",
      });
      return fail(
        req,
        res,
        "WORKSPACE_UNAVAILABLE",
        "Could not load workspace access",
      );
    }
  });
  app.get(
    api.workspaces.collaborators.path,
    isAuthenticated,
    async (req, res) => {
      if (!(await ownerWorkspace(req)))
        return fail(req, res, "FORBIDDEN", "Forbidden");
      const grants = await workspaceStorage.listWorkspaceCollaborators(
        getParamId(req),
      );
      const byId = new Map<
        string,
        Awaited<ReturnType<typeof getCollaboratorProfiles>>["users"][number]
      >();
      for (let offset = 0; offset < grants.length; offset += 100) {
        const profiles = await getCollaboratorProfiles(
          grants.slice(offset, offset + 100).map((grant) => grant.userId),
          { requestId: req.requestId },
        );
        for (const user of profiles.users) byId.set(user.id, user);
      }
      return res.json({
        collaborators: grants.map((grant) => ({
          userId: grant.userId,
          permission: grant.permission,
          profile: byId.get(grant.userId) ?? null,
        })),
      });
    },
  );
  app.post(
    api.workspaces.addCollaborator.path,
    csrfProtect,
    isAuthenticated,
    async (req, res) => {
      if (!(await ownerWorkspace(req)))
        return fail(req, res, "FORBIDDEN", "Forbidden");
      const parsed = api.workspaces.addCollaborator.input.safeParse(req.body);
      if (!parsed.success)
        return fail(req, res, "VALIDATION_FAILED", "Invalid collaborator");
      const { user } = await lookupCollaboratorIdentity(parsed.data.email, {
        requestId: req.requestId,
      });
      if (!user || user.id === getUserId(req))
        return fail(
          req,
          res,
          "VALIDATION_FAILED",
          "Unable to add this collaborator",
        );
      const grant = await workspaceStorage.upsertWorkspaceCollaborator({
        workspaceId: getParamId(req),
        userId: user.id,
        permission: parsed.data.permission,
        addedBy: getUserId(req),
      });
      return res.status(201).json({
        userId: grant.userId,
        permission: grant.permission,
        profile: user,
      });
    },
  );
  app.patch(
    api.workspaces.updateCollaborator.path,
    csrfProtect,
    isAuthenticated,
    async (req, res) => {
      if (!(await ownerWorkspace(req)))
        return fail(req, res, "FORBIDDEN", "Forbidden");
      const parsed = api.workspaces.updateCollaborator.input.safeParse(
        req.body,
      );
      if (!parsed.success)
        return fail(req, res, "VALIDATION_FAILED", "Invalid permission");
      const target = getParamId(req, "userId");
      if (target === getUserId(req))
        return fail(req, res, "VALIDATION_FAILED", "Cannot modify the owner");
      const grants = await workspaceStorage.listWorkspaceCollaborators(
        getParamId(req),
      );
      if (!grants.some((grant) => grant.userId === target))
        return fail(req, res, "NOT_FOUND", "Collaborator not found");
      const grant =
        await workspaceStorage.updateWorkspaceCollaboratorPermission(
          getParamId(req),
          target,
          parsed.data.permission,
        );
      return res.json({ userId: grant.userId, permission: grant.permission });
    },
  );
  app.delete(
    api.workspaces.removeCollaborator.path,
    csrfProtect,
    isAuthenticated,
    async (req, res) => {
      if (!(await ownerWorkspace(req)))
        return fail(req, res, "FORBIDDEN", "Forbidden");
      const target = getParamId(req, "userId");
      if (target === getUserId(req))
        return fail(req, res, "VALIDATION_FAILED", "Cannot remove the owner");
      await workspaceStorage.removeWorkspaceCollaborator(
        getParamId(req),
        target,
      );
      return res.status(204).end();
    },
  );
}
