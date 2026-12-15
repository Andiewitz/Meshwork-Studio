import type { Express } from "express";
import type { z } from "zod";
import {
  canvasNodeSchema,
  canvasEdgeSchema,
  canvasSnapshotSyncSchema,
} from "@shared/canvas";
import { createChildLogger } from "@server/lib/logger";
import { fail } from "@server/lib/error-envelope";
import { canEditWorkspace } from "@server/lib/permissions";
import {
  getRouteParamId,
  workspaceAccess,
  workspaceRoleResolver,
} from "@server/lib/workspace-access";
import { getWorkspaceSummary } from "@services/workspace/public";
import { csrfProtect } from "../../../auth";
import { cacheCanvas } from "../cache";
import { CanvasRevisionConflictError } from "../db/dynamo";
import { canvasStorage } from "../db/storage";
import type { CanvasRouteDependencies } from "../dependencies";
import { rejectPendingCanvasCopy } from "./canvas-copy-guard";

const log = createChildLogger("canvas-routes");

/** Reads an array field from an untrusted JSON body without trusting its shape. */
function bodyArray(body: unknown, key: string): unknown[] | undefined {
  if (typeof body !== "object" || body === null) return undefined;
  const value = (body as Record<string, unknown>)[key];
  return Array.isArray(value) ? value : undefined;
}

/** Best-effort id for an import warning; the item may not be an object. */
function warningId(item: unknown): unknown {
  return typeof item === "object" && item !== null
    ? (item as { id?: unknown }).id
    : undefined;
}

export function registerCanvasImportRoutes(
  app: Express,
  context: CanvasRouteDependencies,
) {
  const { isAuthenticated } = context;
  const getWorkspace = (id: string) =>
    getWorkspaceSummary(context.workspaces, id);
  const resolveRole = workspaceRoleResolver(
    workspaceAccess(context.directAccess),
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
}
