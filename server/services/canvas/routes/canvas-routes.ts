import type { Express, Request, Response } from "express";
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
import type { z } from "zod";
import {
  canvasEdgeSchema,
  canvasNodeSchema,
  canvasSnapshotSyncSchema,
} from "@shared/canvas";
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

const log = createChildLogger("canvas-routes");

type WorkspaceSummary = NonNullable<
  Awaited<ReturnType<typeof getWorkspaceSummary>>
>;

/** Reads an array field from an untrusted JSON body without trusting its shape. */
function bodyArray(body: unknown, key: string): unknown[] | undefined {
  if (typeof body !== "object" || body === null) return undefined;
  const value = (body as Record<string, unknown>)[key];
  return Array.isArray(value) ? value : undefined;
}

/** Reads a string field from an untrusted JSON body. */
function bodyString(body: unknown, key: string): string | undefined {
  if (typeof body !== "object" || body === null) return undefined;
  const value = (body as Record<string, unknown>)[key];
  return typeof value === "string" ? value : undefined;
}

/** Best-effort id for an import warning; the item may not be an object. */
function warningId(item: unknown): unknown {
  return typeof item === "object" && item !== null
    ? (item as { id?: unknown }).id
    : undefined;
}

/** Copy states block every canvas read and write until they resolve. */
function rejectPendingCanvasCopy(
  req: Request,
  res: Response,
  workspace: WorkspaceSummary,
): boolean {
  if (workspace.canvasCopyStatus === "copying") {
    fail(
      req,
      res,
      "CANVAS_COPY_IN_PROGRESS",
      "This workspace canvas is still being copied.",
    );
    return true;
  }
  if (workspace.canvasCopyStatus === "failed") {
    fail(
      req,
      res,
      "CANVAS_COPY_FAILED",
      "This workspace canvas copy failed. Retry it from the dashboard.",
    );
    return true;
  }
  return false;
}

export function registerCanvasRoutes(
  app: Express,
  context: CanvasRouteDependencies,
) {
  const { isAuthenticated } = context;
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

  // Import a canvas from an uploaded JSON file. Unlike syncCanvas (strict:
  // one bad field rejects everything), import is forgiving by design:
  // - body without nodes[]/edges[] → 422, it doesn't belong here at all
  // - items with bad fields are dropped individually, survivors import,
  //   and the response says exactly what got in and what didn't
  // - nothing usable at all → 422
  app.post(
    "/api/v1/workspaces/:id/import-canvas",
    csrfProtect,
    isAuthenticated,
    async (req, res) => {
      const requestId = req.requestId ?? "unscoped";
      const id = getRouteParamId(req);
      const workspace = await getWorkspace(id);
      if (!workspace) return fail(req, res, "NOT_FOUND", "Workspace not found");

      const userId = req.user!.id;
      const role = await resolveRole(workspace, userId);
      if (!canEditWorkspace(role)) {
        return fail(
          req,
          res,
          "FORBIDDEN",
          "Forbidden: Insufficient permissions to import canvas",
        );
      }

      if (rejectPendingCanvasCopy(req, res, workspace)) return;
      const rawNodes = bodyArray(req.body, "nodes");
      const rawEdges = bodyArray(req.body, "edges");
      if (!rawNodes || !rawEdges) {
        return fail(
          req,
          res,
          "NOT_A_CANVAS_FILE",
          "That file doesn't look like a canvas — it needs a nodes list and an edges list.",
        );
      }
      if (rawNodes.length > 5_000 || rawEdges.length > 10_000) {
        return fail(
          req,
          res,
          "IMPORT_TOO_LARGE",
          "That file is too big to import (max 5,000 nodes / 10,000 edges). Split it and try again.",
        );
      }

      interface ImportWarning {
        kind: "node" | "edge";
        index: number;
        id?: unknown;
        reasons: string[];
      }
      const MAX_WARNINGS = 10;
      const warnings: ImportWarning[] = [];
      const pushWarning = (w: ImportWarning) => {
        if (warnings.length < MAX_WARNINGS) warnings.push(w);
      };

      const validNodes: z.infer<typeof canvasNodeSchema>[] = [];
      const candidates = new Map<
        string,
        { node: z.infer<typeof canvasNodeSchema>; index: number }
      >();
      let droppedNodes = 0;
      rawNodes.forEach((item, index) => {
        const parsed = canvasNodeSchema.safeParse(item);
        if (parsed.success) {
          if (candidates.has(parsed.data.id)) {
            droppedNodes++;
            pushWarning({
              kind: "node",
              index,
              id: parsed.data.id,
              reasons: ["Duplicate node"],
            });
          } else candidates.set(parsed.data.id, { node: parsed.data, index });
          return;
        }
        droppedNodes += 1;
        pushWarning({
          kind: "node",
          index,
          id: warningId(item),
          reasons: parsed.error.issues.map(
            (issue) => `${issue.path.join(".") || "(item)"}: ${issue.message}`,
          ),
        });
      });

      const usable = new Map<string, boolean>();
      for (const id of candidates.keys()) {
        const path = new Set<string>();
        let current: string | null | undefined = id;
        while (
          current &&
          candidates.has(current) &&
          !path.has(current) &&
          !usable.has(current)
        ) {
          path.add(current);
          current = candidates.get(current)!.node.parentId;
        }
        const valid = !current || usable.get(current) === true;
        for (const key of path) usable.set(key, valid);
      }
      for (const [id, { node, index }] of candidates) {
        if (usable.get(id)) validNodes.push(node);
        else {
          droppedNodes++;
          pushWarning({
            kind: "node",
            index,
            id,
            reasons: ["Missing or cyclic parent"],
          });
        }
      }
      const edgeIds = new Set<string>();
      const validEdges: z.infer<typeof canvasEdgeSchema>[] = [];
      let droppedEdges = 0;
      rawEdges.forEach((item, index) => {
        const parsed = canvasEdgeSchema.safeParse(item);
        if (parsed.success) {
          const { source, target, id } = parsed.data;
          if (!usable.get(source) || !usable.get(target) || edgeIds.has(id)) {
            droppedEdges++;
            pushWarning({
              kind: "edge",
              index,
              id,
              reasons: ["Duplicate edge or missing endpoint"],
            });
            return;
          }
          edgeIds.add(id);
          validEdges.push(parsed.data);
          return;
        }
        droppedEdges += 1;
        pushWarning({
          kind: "edge",
          index,
          id: warningId(item),
          reasons: parsed.error.issues.map(
            (issue) => `${issue.path.join(".") || "(item)"}: ${issue.message}`,
          ),
        });
      });

      if (validNodes.length === 0 && validEdges.length === 0) {
        log.warn(
          { workspaceId: id, userId, requestId },
          "Canvas import rejected: nothing usable in file",
        );
        return fail(
          req,
          res,
          "NOTHING_IMPORTABLE",
          "Nothing in that file could be used — every node and edge failed validation. Check the warnings and try again.",
          {
            issues: warnings.map((w) => ({
              path: `${w.kind}[${w.index}]`,
              message: w.reasons.join("; "),
            })),
            extra: { warnings },
          },
        );
      }

      if (
        !canvasSnapshotSyncSchema.safeParse({
          nodes: validNodes,
          edges: validEdges,
          baseRevision: 0,
        }).success
      )
        return fail(req, res, "VALIDATION_FAILED", "Invalid canvas graph");
      const revision =
        req.body.baseRevision === undefined ? 0 : req.body.baseRevision;
      if (!Number.isSafeInteger(revision) || revision < 0)
        return fail(req, res, "VALIDATION_FAILED", "Invalid baseRevision");
      let nextRevision: number;
      try {
        nextRevision = await canvasStorage.syncCanvas(
          id,
          validNodes,
          validEdges,
          revision,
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
      await cacheCanvas(
        id,
        { nodes: validNodes, edges: validEdges, revision: nextRevision },
        revision,
      );
      log.info(
        {
          workspaceId: id,
          userId,
          requestId,
          importedNodes: validNodes.length,
          importedEdges: validEdges.length,
          droppedNodes,
          droppedEdges,
        },
        "Canvas import complete",
      );
      res.json({
        success: true,
        imported: { nodes: validNodes.length, edges: validEdges.length },
        dropped: { nodes: droppedNodes, edges: droppedEdges },
        warnings,
        revision: nextRevision,
        requestId,
      });
    },
  );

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
