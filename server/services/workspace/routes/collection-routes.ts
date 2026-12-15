import type { Express } from "express";
import { z } from "zod";
import { csrfProtect } from "../../../auth";
import { createChildLogger } from "@server/lib/logger";
import { fail } from "@server/lib/error-envelope";
import { logTraceback } from "@server/lib/traceback";
import { workspaceStorage } from "../db/storage";
import type { WorkspaceRouteDependencies } from "../dependencies";
import { getUserId } from "./authenticated-user";

const log = createChildLogger("workspace-routes");

function folderConflict(err: unknown) {
  const e = err as { code?: string; cause?: { code?: string } };
  return ["23503", "23514", "40P01"].includes(e.cause?.code ?? e.code ?? "");
}

export function registerCollectionRoutes(
  app: Express,
  { isAuthenticated }: WorkspaceRouteDependencies,
) {
  // Collections (Subcollections)
  app.get("/api/v1/collections", isAuthenticated, async (req, res) => {
    const userId = getUserId(req);
    const parentId = req.query.parentId ? Number(req.query.parentId) : null;
    const collections = await workspaceStorage.getCollections(userId, parentId);
    res.json(collections);
  });

  app.post(
    "/api/v1/collections",
    csrfProtect,
    isAuthenticated,
    async (req, res) => {
      try {
        const userId = getUserId(req);
        const collection = await workspaceStorage.createCollection({
          ...(req.body as {
            title: string;
            description?: string | null;
            parentId?: number | null;
          }),
          userId,
        });
        res.status(201).json(collection);
      } catch (err) {
        if (folderConflict(err))
          return fail(req, res, "CONFLICT", "Invalid folder parent.");
        logTraceback(log, "Failed to create collection", err, {
          userId: getUserId(req),
          requestId: req.requestId ?? "unscoped",
        });
        fail(req, res, "WORKSPACE_UNAVAILABLE", "Failed to create collection");
      }
    },
  );

  app.get("/api/v1/collections/:id", isAuthenticated, async (req, res) => {
    const id = Number(req.params.id);
    const collection = await workspaceStorage.getCollectionById(id);
    if (!collection) return fail(req, res, "NOT_FOUND", "Collection not found");

    const userId = getUserId(req);
    if (collection.userId !== userId)
      return fail(
        req,
        res,
        "FORBIDDEN",
        "You do not have access to this collection",
      );

    res.json(collection);
  });

  app.put(
    "/api/v1/collections/:id",
    csrfProtect,
    isAuthenticated,
    async (req, res) => {
      const id = Number(req.params.id);
      const existing = await workspaceStorage.getCollectionById(id);
      if (!existing) return fail(req, res, "NOT_FOUND", "Collection not found");

      const userId = getUserId(req);
      if (existing.userId !== userId)
        return fail(
          req,
          res,
          "FORBIDDEN",
          "You do not have access to this collection",
        );

      const change = z
        .object({
          title: z.string().min(1).optional(),
          description: z.string().nullable().optional(),
          parentId: z.number().int().positive().nullable().optional(),
        })
        .safeParse(req.body);
      if (!change.success || !Object.keys(change.data).length)
        return fail(req, res, "VALIDATION_FAILED", "Invalid folder update.");
      try {
        res.json(await workspaceStorage.updateCollection(id, change.data));
      } catch (error) {
        if (folderConflict(error))
          return fail(
            req,
            res,
            "CONFLICT",
            "Move would create an invalid folder hierarchy.",
          );
        throw error;
      }
    },
  );

  app.delete(
    "/api/v1/collections/:id",
    csrfProtect,
    isAuthenticated,
    async (req, res) => {
      const id = Number(req.params.id);
      const existing = await workspaceStorage.getCollectionById(id);
      if (!existing) return fail(req, res, "NOT_FOUND", "Collection not found");

      const userId = getUserId(req);
      if (existing.userId !== userId)
        return fail(
          req,
          res,
          "FORBIDDEN",
          "You do not have access to this collection",
        );

      try {
        await workspaceStorage.deleteCollection(id);
      } catch (error) {
        if (folderConflict(error))
          return fail(
            req,
            res,
            "CONFLICT",
            "Move the folder contents before deleting it.",
          );
        throw error;
      }
      res.status(204).send();
    },
  );
}
