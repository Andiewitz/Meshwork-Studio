import type { Express, Request } from "express";
import { z } from "zod";
import { projectInvitations } from "../db/invitations";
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
  const invitationId = (req: Request) =>
    z.string().uuid().safeParse(getParamId(req, "invitationId"));
  async function profilesFor(ids: string[], req: Request) {
    const byId = new Map<
      string,
      Awaited<ReturnType<typeof getCollaboratorProfiles>>["users"][number]
    >();
    for (let offset = 0; offset < ids.length; offset += 100) {
      const profiles = await getCollaboratorProfiles(
        ids.slice(offset, offset + 100),
        { requestId: req.requestId },
      );
      for (const user of profiles.users) byId.set(user.id, user);
    }
    return byId;
  }
  app.get(
    api.workspaces.invitations.path,
    isAuthenticated,
    async (req, res) => {
      res.set("Cache-Control", "private, no-store");
      const inbox = await projectInvitations.received(getUserId(req));
      const owners = await profilesFor(
        [...new Set(inbox.map((i) => i.addedBy))],
        req,
      );
      return res.json({
        invitations: inbox.map(({ addedBy, ...details }) => ({
          ...details,
          owner: owners.get(addedBy)?.name || "A Meshwork member",
        })),
      });
    },
  );
  app.post(
    api.workspaces.replyInvitation.path,
    csrfProtect,
    isAuthenticated,
    async (req, res) => {
      const id = invitationId(req);
      const response = api.workspaces.replyInvitation.input.safeParse(req.body);
      if (!id.success || !response.success)
        return fail(
          req,
          res,
          "VALIDATION_FAILED",
          "Invalid invitation response.",
        );
      const workspaceId = await projectInvitations.reply(
        id.data,
        getUserId(req),
        response.data.decision,
      );
      if (!workspaceId)
        return fail(
          req,
          res,
          "NOT_FOUND",
          "This invitation is no longer available.",
        );
      return res.status(204).end();
    },
  );
  app.delete(
    api.workspaces.cancelInvitation.path,
    csrfProtect,
    isAuthenticated,
    async (req, res) => {
      if (!(await ownerWorkspace(req)))
        return fail(
          req,
          res,
          "FORBIDDEN",
          "Only the owner can cancel invitations.",
        );
      const id = invitationId(req);
      if (
        !id.success ||
        !(await projectInvitations.cancel(
          id.data,
          getParamId(req),
          getUserId(req),
        ))
      )
        return fail(
          req,
          res,
          "NOT_FOUND",
          "This invitation is no longer pending. Check who has access.",
        );
      return res.status(204).end();
    },
  );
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
      res.set("Cache-Control", "private, no-store");
      const [grants, pending] = await Promise.all([
        workspaceStorage.listWorkspaceCollaborators(getParamId(req)),
        projectInvitations.sent(getParamId(req), getUserId(req)),
      ]);
      const byId = await profilesFor(
        [...grants, ...pending].map((g) => g.userId),
        req,
      );
      return res.json({
        invitations: pending.map(({ id, userId, permission, expiresAt }) => ({
          id,
          userId,
          permission,
          expiresAt,
          profile: byId.get(userId) ?? null,
        })),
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
          user
            ? "You already own this project."
            : "Use the email of a verified Meshwork account.",
        );
      const grant = await projectInvitations.create({
        workspaceId: getParamId(req),
        userId: user.id,
        permission: parsed.data.permission,
        addedBy: getUserId(req),
      });
      if (!grant)
        return fail(
          req,
          res,
          "DUPLICATE_VALUE",
          "This person already has access or a pending invitation.",
        );
      return res.status(201).json({
        id: grant.id,
        expiresAt: grant.expiresAt,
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
