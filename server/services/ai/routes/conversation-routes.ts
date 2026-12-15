import type { Router, Request, Response } from "express";
import { ZodError } from "zod";
import { createChildLogger } from "@server/lib/logger";
import { fail } from "@server/lib/error-envelope";
import { firstIssueMessage, zodIssues } from "@server/lib/validation";
import { logTraceback } from "@server/lib/traceback";
import { csrfProtect } from "../../../auth";
import type { AIRouteDependencies } from "../dependencies";
import {
  createConversation,
  getConversations,
  getConversationById,
  updateConversation,
  deleteConversation,
  createMessage,
  MessageRetryConflict,
  getMessagesByConversationId,
} from "../db/storage";
import { insertConversationSchema, insertMessageSchema } from "../db/schema";

const log = createChildLogger("ai-routes");

export function registerConversationRoutes(
  router: Router,
  context: AIRouteDependencies,
) {
  const { isAuthenticated } = context;
  const conditionalCsrf = csrfProtect;
  // ─── Conversations API ──────────────────────────────────────────────────────

  // List conversations
  router.get(
    "/conversations",
    isAuthenticated,
    async (req: Request, res: Response) => {
      try {
        const userId = req.user!.id;
        const workspaceId = req.query.workspaceId as string | undefined;
        const scope = req.query.scope as string | undefined;

        const list = await getConversations(userId, { workspaceId, scope });
        res.json(list);
      } catch (error) {
        logTraceback(log, "Failed to list conversations", error, {
          userId: req.user?.id,
          requestId: req.requestId ?? "unscoped",
        });
        fail(req, res, "AI_UNAVAILABLE", "Failed to list conversations");
      }
    },
  );

  // Create conversation
  router.post(
    "/conversations",
    isAuthenticated,
    conditionalCsrf,
    async (req: Request, res: Response) => {
      try {
        const userId = req.user!.id;
        const parsed = insertConversationSchema.parse({
          ...req.body,
          userId,
        });

        const created = await createConversation(parsed);
        res.status(201).json(created);
      } catch (error) {
        if (error instanceof ZodError) {
          return fail(req, res, "VALIDATION_FAILED", firstIssueMessage(error), {
            issues: zodIssues(error),
          });
        }
        logTraceback(log, "Failed to create conversation", error, {
          userId: req.user?.id,
          requestId: req.requestId ?? "unscoped",
        });
        fail(req, res, "AI_UNAVAILABLE", "Failed to create conversation");
      }
    },
  );

  // Get single conversation
  router.get(
    "/conversations/:id",
    isAuthenticated,
    async (req: Request, res: Response) => {
      try {
        const userId = req.user!.id;
        const conversationId = req.params.id as string;
        const conversation = await getConversationById(conversationId, userId);

        if (!conversation) {
          return fail(req, res, "NOT_FOUND", "Conversation not found");
        }

        res.json(conversation);
      } catch (error) {
        logTraceback(log, "Failed to get conversation", error, {
          userId: req.user?.id,
          requestId: req.requestId ?? "unscoped",
        });
        fail(req, res, "AI_UNAVAILABLE", "Failed to get conversation");
      }
    },
  );

  // Update conversation
  router.patch(
    "/conversations/:id",
    isAuthenticated,
    conditionalCsrf,
    async (req: Request, res: Response) => {
      try {
        const userId = req.user!.id;
        const conversationId = req.params.id as string;
        const updated = await updateConversation(
          conversationId,
          userId,
          req.body,
        );

        if (!updated) {
          return fail(req, res, "NOT_FOUND", "Conversation not found");
        }

        res.json(updated);
      } catch (error) {
        logTraceback(log, "Failed to update conversation", error, {
          userId: req.user?.id,
          requestId: req.requestId ?? "unscoped",
        });
        fail(req, res, "AI_UNAVAILABLE", "Failed to update conversation");
      }
    },
  );

  // Delete conversation
  router.delete(
    "/conversations/:id",
    isAuthenticated,
    conditionalCsrf,
    async (req: Request, res: Response) => {
      try {
        const userId = req.user!.id;
        const conversationId = req.params.id as string;
        const deleted = await deleteConversation(conversationId, userId);

        if (!deleted) {
          return fail(req, res, "NOT_FOUND", "Conversation not found");
        }

        res.json({ success: true });
      } catch (error) {
        logTraceback(log, "Failed to delete conversation", error, {
          userId: req.user?.id,
          requestId: req.requestId ?? "unscoped",
        });
        fail(req, res, "AI_UNAVAILABLE", "Failed to delete conversation");
      }
    },
  );

  // Get messages for conversation
  router.get(
    "/conversations/:id/messages",
    isAuthenticated,
    async (req: Request, res: Response) => {
      try {
        const userId = req.user!.id;
        const conversationId = req.params.id as string;
        const conversation = await getConversationById(conversationId, userId);

        if (!conversation) {
          return fail(req, res, "NOT_FOUND", "Conversation not found");
        }

        const limit = Number(req.query.limit ?? 100);
        const before = req.query.before;
        if (
          !Number.isSafeInteger(limit) ||
          limit < 1 ||
          limit > 100 ||
          (before !== undefined &&
            (typeof before !== "string" || !before || before.length > 128))
        )
          return fail(
            req,
            res,
            "VALIDATION_FAILED",
            "Use a limit of 1 to 100 and an optional message ID cursor.",
          );
        const messageList = await getMessagesByConversationId(
          conversationId,
          limit,
          before,
        );
        if (messageList.length === limit)
          res.set("X-Next-Before", encodeURIComponent(messageList[0].id));
        res.json(messageList);
      } catch (error) {
        logTraceback(log, "Failed to get messages", error, {
          userId: req.user?.id,
          requestId: req.requestId ?? "unscoped",
        });
        fail(req, res, "AI_UNAVAILABLE", "Failed to get messages");
      }
    },
  );

  // Create message in conversation
  router.post(
    "/conversations/:id/messages",
    isAuthenticated,
    conditionalCsrf,
    async (req: Request, res: Response) => {
      try {
        const userId = req.user!.id;
        const conversationId = req.params.id as string;
        const conversation = await getConversationById(conversationId, userId);

        if (!conversation) {
          return fail(req, res, "NOT_FOUND", "Conversation not found");
        }

        const parsed = insertMessageSchema.parse({
          ...req.body,
          conversationId,
        });

        const key = req.get("Idempotency-Key");
        if (key !== undefined && !/^[-a-zA-Z0-9_]{1,128}$/.test(key))
          return fail(req, res, "VALIDATION_FAILED", "Invalid Idempotency-Key");
        const created = await createMessage(parsed, key);
        res.status(201).json(created);
      } catch (error) {
        if (error instanceof ZodError) {
          return fail(req, res, "VALIDATION_FAILED", firstIssueMessage(error), {
            issues: zodIssues(error),
          });
        }
        if (error instanceof MessageRetryConflict)
          return fail(req, res, "CONFLICT", error.message);
        logTraceback(log, "Failed to create message", error, {
          userId: req.user?.id,
          requestId: req.requestId ?? "unscoped",
        });
        fail(req, res, "AI_UNAVAILABLE", "Failed to create message");
      }
    },
  );
}
