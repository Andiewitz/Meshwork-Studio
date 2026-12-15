import type { Router, Request, Response } from "express";
import { createChildLogger } from "@server/lib/logger";
import { fail } from "@server/lib/error-envelope";
import { logTraceback } from "@server/lib/traceback";
import { csrfProtect } from "../../../auth";
import { createApiKey, deleteApiKey, getUserApiKeys } from "../db/storage";
import { validateKeyFormat } from "../encryption";
import type { AIRouteDependencies } from "../dependencies";

const log = createChildLogger("ai-routes");

export function registerKeyRoutes(
  router: Router,
  context: AIRouteDependencies,
) {
  const { isAuthenticated } = context;
  const conditionalCsrf = csrfProtect;
  // List keys
  router.get("/keys", isAuthenticated, async (req: Request, res: Response) => {
    try {
      const userId = req.user!.id;
      const keys = await getUserApiKeys(userId);

      res.json(
        keys.map((key) => ({
          id: key.id,
          provider: key.provider,
          keyHint: key.keyHint,
          isActive: key.isActive,
          createdAt: key.createdAt,
        })),
      );
    } catch (error) {
      logTraceback(log, "Failed to list keys", error, {
        userId: req.user?.id,
        requestId: req.requestId ?? "unscoped",
      });
      fail(req, res, "AI_UNAVAILABLE", "Failed to retrieve API keys");
    }
  });

  // Add a new API key
  router.post(
    "/keys",
    isAuthenticated,
    conditionalCsrf,
    async (req: Request, res: Response) => {
      try {
        const userId = req.user!.id;
        const { provider, apiKey } = req.body;

        if (!provider || !apiKey) {
          return fail(
            req,
            res,
            "VALIDATION_FAILED",
            "Provider and apiKey are required",
          );
        }

        if (!validateKeyFormat(provider, apiKey)) {
          return fail(
            req,
            res,
            "VALIDATION_FAILED",
            `Invalid API key format for ${provider}`,
          );
        }

        const key = await createApiKey({ userId, provider, apiKey });

        res.status(201).json({
          id: key.id,
          provider: key.provider,
          keyHint: key.keyHint,
          isActive: key.isActive,
          createdAt: key.createdAt,
        });
      } catch (error) {
        logTraceback(log, "Failed to create key", error, {
          userId: req.user?.id,
          provider: req.body?.provider,
          requestId: req.requestId ?? "unscoped",
        });
        fail(req, res, "AI_UNAVAILABLE", "Failed to store API key");
      }
    },
  );

  // Test an API key without storing it
  router.post(
    "/keys/test",
    isAuthenticated,
    async (req: Request, res: Response) => {
      try {
        const { provider, apiKey } = req.body;

        if (!provider || !apiKey) {
          return fail(
            req,
            res,
            "VALIDATION_FAILED",
            "Provider and apiKey are required",
          );
        }

        if (!validateKeyFormat(provider, apiKey)) {
          return fail(
            req,
            res,
            "VALIDATION_FAILED",
            `Invalid API key format for ${provider}`,
          );
        }

        let valid = false;
        let validationError = "";

        try {
          if (provider === "gemini") {
            const { validateGeminiKey } = await import("../providers/gemini");
            valid = await validateGeminiKey(apiKey);
          } else if (provider === "openai") {
            const { validateOpenAIKey } = await import("../providers/openai");
            valid = await validateOpenAIKey(apiKey);
          } else if (provider === "anthropic") {
            const { validateAnthropicKey } =
              await import("../providers/anthropic");
            valid = await validateAnthropicKey(apiKey);
          } else if (provider === "openrouter") {
            const { validateOpenRouterKey } =
              await import("../providers/openrouter");
            valid = await validateOpenRouterKey(apiKey);
          } else {
            return fail(
              req,
              res,
              "VALIDATION_FAILED",
              `Unsupported provider: ${provider}`,
            );
          }
        } catch (validationErr: unknown) {
          logTraceback(log, "Key validation call failed", validationErr, {
            provider,
            requestId: req.requestId ?? "unscoped",
          });
          validationError = "Could not reach provider to validate key";
        }

        if (!valid && !validationError) {
          validationError = `API key is not valid for ${provider}`;
        }

        res.json({
          valid,
          message: valid ? "API key is valid and working" : validationError,
        });
      } catch (error) {
        logTraceback(log, "Failed to test key", error, {
          provider: req.body?.provider,
          requestId: req.requestId ?? "unscoped",
        });
        fail(req, res, "AI_UNAVAILABLE", "Failed to test API key");
      }
    },
  );

  // Delete an API key
  router.delete(
    "/keys/:id",
    isAuthenticated,
    conditionalCsrf,
    async (req: Request, res: Response) => {
      try {
        const userId = req.user!.id;
        const keyId = req.params.id as string;

        const deleted = await deleteApiKey(userId, keyId);

        if (!deleted) {
          return fail(req, res, "NOT_FOUND", "API key not found");
        }

        res.json({ success: true });
      } catch (error) {
        logTraceback(log, "Failed to delete key", error, {
          userId: req.user?.id,
          keyId: req.params.id,
          requestId: req.requestId ?? "unscoped",
        });
        fail(req, res, "AI_UNAVAILABLE", "Failed to delete API key");
      }
    },
  );
}
