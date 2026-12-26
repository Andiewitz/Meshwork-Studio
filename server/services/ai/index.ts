import type { Express } from "express";
import { createAIRoutes } from "./routes/ai-routes";
import { createChildLogger } from "@server/lib/logger";
import type { AIRouteDependencies } from "./dependencies";
import { deleteAllUserAiData } from "./db/storage";

import { EvidenceStore } from "./evidence/store";
const log = createChildLogger("ai-service");

/**
 * AI Service - BYOK (Bring Your Own Key) & Free-Tier AI Service
 *
 * This service provides:
 * - Secure encrypted storage of user API keys
 * - Server-side proxy to AI providers (OpenAI, Anthropic, Gemini, OpenRouter)
 * - Decoupled rate-limiting, key encryption, and resolver boundaries
 * - Key management endpoints
 */
export class AIService {
  static projectEvidence(pool: import("pg").Pool) {
    return new EvidenceStore(pool);
  }
  static initialize(app: Express, context: AIRouteDependencies) {
    const aiRouter = createAIRoutes(context);
    // Mount Cleo AI routes under /api/v1/jenkos and legacy /api/v1/ai
    app.use("/api/v1/jenkos", aiRouter);
    app.use("/api/v1/ai", aiRouter);

    context.eventBus?.registerRequired(
      "account.cleanup.ai",
      async ({ userId }, { operationId }) => {
        await deleteAllUserAiData(userId);
        return { operationId, status: "completed" };
      },
    );

    log.info("Cleo AI service initialized at /api/v1/jenkos and /api/v1/ai");
  }
}
