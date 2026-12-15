import type { Router, Request, Response } from "express";
import { ZodError } from "zod";
import { createChildLogger } from "@server/lib/logger";
import { fail } from "@server/lib/error-envelope";
import { firstIssueMessage, zodIssues } from "@server/lib/validation";
import { logTraceback } from "@server/lib/traceback";
import { csrfProtect } from "../../../auth";
import type { AIRouteDependencies } from "../dependencies";
import {
  createMemory,
  getMemories,
  searchMemories,
  deleteMemory,
  recallMemory,
} from "../db/storage";
import { insertMemorySchema } from "../db/schema";

const log = createChildLogger("ai-routes");

export function registerMemoryRoutes(
  router: Router,
  context: AIRouteDependencies,
) {
  const { isAuthenticated } = context;
  const conditionalCsrf = csrfProtect;
  // ─── Memories API ───────────────────────────────────────────────────────────

  // Get memories
  router.get(
    "/memories",
    isAuthenticated,
    async (req: Request, res: Response) => {
      try {
        const userId = req.user!.id;
        const workspaceId = req.query.workspaceId as string | undefined;
        const scope = req.query.scope as string | undefined;
        const category = req.query.category as string | undefined;
        const limit = req.query.limit
          ? parseInt(req.query.limit as string, 10)
          : 50;

        const memoryList = await getMemories(userId, {
          workspaceId,
          scope,
          category,
          limit,
        });
        res.json(memoryList);
      } catch (error) {
        logTraceback(log, "Failed to list memories", error, {
          userId: req.user?.id,
          requestId: req.requestId ?? "unscoped",
        });
        fail(req, res, "AI_UNAVAILABLE", "Failed to list memories");
      }
    },
  );

  // Search memories
  router.get(
    "/memories/search",
    isAuthenticated,
    async (req: Request, res: Response) => {
      try {
        const userId = req.user!.id;
        const query = req.query.q as string;
        const workspaceId = req.query.workspaceId as string | undefined;

        if (!query) {
          return fail(
            req,
            res,
            "VALIDATION_FAILED",
            "Search query 'q' is required",
          );
        }

        const results = await searchMemories(userId, query, { workspaceId });
        res.json(results);
      } catch (error) {
        logTraceback(log, "Failed to search memories", error, {
          userId: req.user?.id,
          requestId: req.requestId ?? "unscoped",
        });
        fail(req, res, "AI_UNAVAILABLE", "Failed to search memories");
      }
    },
  );

  // Create memory
  router.post(
    "/memories",
    isAuthenticated,
    conditionalCsrf,
    async (req: Request, res: Response) => {
      try {
        const userId = req.user!.id;
        const parsed = insertMemorySchema.parse({
          ...req.body,
          userId,
        });

        const created = await createMemory(parsed);
        res.status(201).json(created);
      } catch (error) {
        if (error instanceof ZodError) {
          return fail(req, res, "VALIDATION_FAILED", firstIssueMessage(error), {
            issues: zodIssues(error),
          });
        }
        logTraceback(log, "Failed to create memory", error, {
          userId: req.user?.id,
          requestId: req.requestId ?? "unscoped",
        });
        fail(req, res, "AI_UNAVAILABLE", "Failed to create memory");
      }
    },
  );

  // Recall / touch memory
  router.post(
    "/memories/:id/recall",
    isAuthenticated,
    conditionalCsrf,
    async (req: Request, res: Response) => {
      try {
        const userId = req.user!.id;
        const memoryId = req.params.id as string;
        const memory = await recallMemory(memoryId, userId);

        if (!memory) {
          return fail(req, res, "NOT_FOUND", "Memory not found");
        }

        res.json(memory);
      } catch (error) {
        logTraceback(log, "Failed to recall memory", error, {
          userId: req.user?.id,
          requestId: req.requestId ?? "unscoped",
        });
        fail(req, res, "AI_UNAVAILABLE", "Failed to recall memory");
      }
    },
  );

  // Delete memory
  router.delete(
    "/memories/:id",
    isAuthenticated,
    conditionalCsrf,
    async (req: Request, res: Response) => {
      try {
        const userId = req.user!.id;
        const memoryId = req.params.id as string;
        const deleted = await deleteMemory(memoryId, userId);

        if (!deleted) {
          return fail(req, res, "NOT_FOUND", "Memory not found");
        }

        res.json({ success: true });
      } catch (error) {
        logTraceback(log, "Failed to delete memory", error, {
          userId: req.user?.id,
          requestId: req.requestId ?? "unscoped",
        });
        fail(req, res, "AI_UNAVAILABLE", "Failed to delete memory");
      }
    },
  );
}
