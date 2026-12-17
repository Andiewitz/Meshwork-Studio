import { registerViewLinks } from "./view-links";
import { registerRepositoryMap } from "./repository-map";
import type { Express } from "express";
import { canvasStorage } from "../db/storage";
import {
  cacheCanvas,
  canvasEtag,
  etagMatches,
  invalidateCanvas,
  readCachedCanvas,
} from "../cache";
import {
  CanvasDocConfigError,
  CanvasInvalidGraphError,
  CanvasRevisionConflictError,
  CanvasWriteIncompleteError,
  CanvasWriteLockedError,
} from "../db/dynamo";
import { api } from "@shared/routes";
import type { CanvasSnapshot } from "../db/model";
import { csrfProtect } from "../../../auth";
import { createChildLogger } from "@server/lib/logger";
import type { CanvasRouteDependencies } from "../dependencies";
import { getWorkspaceSummary } from "@services/workspace/public";
import {
  getRouteParamId,
  isWorkspaceOwner,
  workspaceAccess,
  workspaceRoleResolver,
} from "@server/lib/workspace-access";
import { fail } from "@server/lib/error-envelope";
import { canEditWorkspace } from "@server/lib/permissions";
import { rejectPendingCanvasCopy } from "./canvas-copy-guard";
import { registerCanvasImportRoutes } from "./canvas-import-routes";

const log = createChildLogger("canvas-routes");

/** Reads a string field from an untrusted JSON body. */
function bodyString(body: unknown, key: string): string | undefined {
  if (typeof body !== "object" || body === null) return undefined;
  const value = (body as Record<string, unknown>)[key];
  return typeof value === "string" ? value : undefined;
}

export function registerCanvasRoutes(
  app: Express,
  context: CanvasRouteDependencies,
) {
  const { isAuthenticated } = context;
  registerRepositoryMap(app, context);
  registerViewLinks(app, context);
  const getWorkspace = (id: string) =>
    getWorkspaceSummary(context.workspaces, id);
  const access = workspaceAccess(context.directAccess);
  const resolveRole = workspaceRoleResolver(access);

  // Canvas logic routes
  app.get(api.workspaces.getCanvas.path, isAuthenticated, async (req, res) => {
    const id = getRouteParamId(req);
    const workspace = await getWorkspace(id);
    if (!workspace) return fail(req, res, "NOT_FOUND", "Workspace not found");
    if (rejectPendingCanvasCopy(req, res, workspace)) return;

    const userId = req.user!.id;
    const hasAccess =
      isWorkspaceOwner(workspace, userId) ||
      (await access.canAccessWorkspace(userId, workspace.id));
    if (!hasAccess)
      return fail(
        req,
        res,
        "FORBIDDEN",
        "You do not have access to this workspace",
      );

    try {
      let snapshot = await readCachedCanvas(id);
      if (
        snapshot &&
        snapshot.revision !== (await canvasStorage.getCanvasRevision(id))
      )
        snapshot = null;
      if (!snapshot) {
        snapshot = await canvasStorage.getCanvas(id);
        await cacheCanvas(id, snapshot);
      }
      res.set("ETag", canvasEtag(snapshot.revision));
      res.set("Cache-Control", "private, no-cache");
      if (etagMatches(req.headers["if-none-match"], snapshot.revision)) {
        return res.status(304).end();
      }
      res.json(snapshot);
    } catch (err) {
      if (err instanceof CanvasDocConfigError) {
        return fail(
          req,
          res,
          err.code,
          "Canvas storage is not configured for this document size.",
        );
      }
      throw err;
    }
  });

  app.post(
    api.workspaces.syncCanvas.path,
    csrfProtect,
    isAuthenticated,
    async (req, res) => {
      const id = getRouteParamId(req);
      const workspace = await getWorkspace(id);
      if (!workspace) return fail(req, res, "NOT_FOUND", "Workspace not found");
      if (rejectPendingCanvasCopy(req, res, workspace)) return;

      const userId = req.user!.id;
      const role = await resolveRole(workspace, userId);
      if (!canEditWorkspace(role)) {
        return fail(
          req,
          res,
          "FORBIDDEN",
          "Forbidden: Insufficient permissions to modify canvas",
        );
      }

      const input = api.workspaces.syncCanvas.input.safeParse(req.body);
      if (!input.success) {
        return fail(
          req,
          res,
          "INVALID_CANVAS",
          "Canvas contains invalid nodes or connections.",
          {
            issues: input.error.issues.slice(0, 10).map((issue) => ({
              path: issue.path.join("."),
              message: issue.message,
            })),
          },
        );
      }
      const { baseRevision } = input.data;
      try {
        let snapshot: CanvasSnapshot;
        if ("changes" in input.data) {
          snapshot = await canvasStorage.syncCanvasChanges(
            id,
            input.data.changes,
            baseRevision,
          );
        } else {
          const revision = await canvasStorage.syncCanvas(
            id,
            input.data.nodes,
            input.data.edges,
            baseRevision,
          );
          snapshot = {
            nodes: input.data.nodes,
            edges: input.data.edges,
            revision,
          };
        }
        await cacheCanvas(id, snapshot, baseRevision);
        res.set("ETag", canvasEtag(snapshot.revision));
        res.json({ success: true, revision: snapshot.revision });
      } catch (err) {
        if (err instanceof CanvasInvalidGraphError) {
          return fail(
            req,
            res,
            err.code,
            "Canvas contains invalid nodes or connections.",
            { issues: err.issues },
          );
        }
        if (err instanceof CanvasRevisionConflictError) {
          return fail(
            req,
            res,
            err.code,
            "Canvas changed elsewhere. Reload before saving again.",
            { extra: { revision: err.currentRevision } },
          );
        }
        if (err instanceof CanvasWriteLockedError) {
          return fail(
            req,
            res,
            err.code,
            "Another canvas save is in progress. Retry shortly.",
          );
        }
        if (err instanceof CanvasWriteIncompleteError) {
          return fail(
            req,
            res,
            err.code,
            "Canvas save was not fully written. Retry shortly.",
          );
        }
        if (err instanceof CanvasDocConfigError) {
          return fail(
            req,
            res,
            err.code,
            "Canvas storage is not configured for this document size.",
          );
        }
        throw err;
      }
    },
  );

  registerCanvasImportRoutes(app, context);

  // Duplicate canvas data when duplicating workspace
  app.post(
    "/api/v1/workspaces/:id/duplicate-canvas",
    csrfProtect,
    isAuthenticated,
    async (req, res) => {
      const id = getRouteParamId(req);
      const toWorkspaceId = bodyString(req.body, "toWorkspaceId");
      if (!toWorkspaceId) {
        return fail(req, res, "VALIDATION_FAILED", "toWorkspaceId is required");
      }

      const workspace = await getWorkspace(id);
      if (!workspace)
        return fail(req, res, "NOT_FOUND", "Source workspace not found");

      const userId = req.user!.id;
      const role = await resolveRole(workspace, userId);
      if (!canEditWorkspace(role)) {
        return fail(
          req,
          res,
          "FORBIDDEN",
          "Forbidden: Insufficient permissions to duplicate canvas",
        );
      }

      const destWorkspace = await getWorkspace(toWorkspaceId);
      if (destWorkspace?.userId !== userId) {
        return fail(
          req,
          res,
          "FORBIDDEN",
          "Cannot write to destination workspace",
        );
      }

      if (
        rejectPendingCanvasCopy(req, res, workspace) ||
        rejectPendingCanvasCopy(req, res, destWorkspace)
      )
        return;
      const revision =
        req.body.baseRevision === undefined ? 0 : req.body.baseRevision;
      const key = req.get("Idempotency-Key") ?? crypto.randomUUID();
      if (
        !Number.isSafeInteger(revision) ||
        revision < 0 ||
        !/^[-a-zA-Z0-9_]{1,128}$/.test(key) ||
        id === toWorkspaceId
      )
        return fail(
          req,
          res,
          "VALIDATION_FAILED",
          "Invalid destination, baseRevision or Idempotency-Key",
        );
      try {
        await canvasStorage.duplicateCanvas(
          id,
          toWorkspaceId,
          "direct:" + key,
          { expectedRevision: revision },
        );
      } catch (error) {
        if (error instanceof CanvasRevisionConflictError)
          return fail(
            req,
            res,
            error.code,
            "Reload before replacing this canvas.",
            { extra: { revision: error.currentRevision } },
          );
        throw error;
      }
      await invalidateCanvas(toWorkspaceId);
      res.json({ success: true });
    },
  );
}
