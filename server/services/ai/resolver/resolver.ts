import { aiCatalog } from "@shared/ai-catalog";
import { createChildLogger } from "@server/lib/logger";
import { getActiveKeyForProvider, getApiKeyWithPlaintext } from "../db/storage";

const log = createChildLogger("ai-resolver");

export const DEFAULT_PROVIDER = "gemini";
export const DEFAULT_FREE_MODEL = "gemini-3.5-flash";
export const DEFAULT_OPENROUTER_FREE_MODEL = "openrouter/free";

const ALLOWED_MODELS: Record<string, readonly string[]> = Object.fromEntries(
  aiCatalog.map((p) => [p.id, p.models]),
);
function allowedModel(provider: string, requested?: string): string {
  const models = ALLOWED_MODELS[provider] ?? ALLOWED_MODELS.gemini;
  return requested && models.includes(requested) ? requested : models[0];
}

export interface ResolvedProvider {
  provider: string; // "gemini" | "anthropic" | "openai" | "openrouter"
  model: string;
  apiKey: string;
  source: "byok" | "fallback";
}

export type ProviderResolutionCode =
  | "INVALID_SELECTION"
  | "BYOK_DECRYPT_FAILED"
  | "NO_ACTIVE_KEY"
  | "FALLBACK_NOT_CONFIGURED";

export class ProviderResolutionError extends Error {
  public readonly code: ProviderResolutionCode;

  constructor(code: ProviderResolutionCode, message: string) {
    super(message);
    this.name = "ProviderResolutionError";
    this.code = code;
  }
}

export async function resolveProviderForRequest(
  userId: string,
  requestedProvider: string | undefined,
  requestedModel: string | undefined,
  funding?: "byok" | "app",
): Promise<ResolvedProvider> {
  const choice = aiCatalog.find((p) => p.id === requestedProvider);
  if (
    (funding !== undefined && funding !== "byok" && funding !== "app") ||
    (requestedProvider !== undefined && !choice) ||
    (funding === "byok" && !choice) ||
    (funding === "app" && choice?.requiresByok) ||
    (requestedModel !== undefined &&
      !(choice ?? aiCatalog[0]).models.includes(requestedModel))
  )
    throw new ProviderResolutionError(
      "INVALID_SELECTION",
      "Unsupported AI provider, model or funding source.",
    );
  // Legacy requests without funding keep the original default routing.
  const wantsDefault =
    funding !== "byok" &&
    (!requestedProvider ||
      requestedProvider === DEFAULT_PROVIDER ||
      requestedProvider === "openrouter");

  if (!wantsDefault && requestedProvider) {
    const activeKey = await getActiveKeyForProvider(userId, requestedProvider);

    if (activeKey) {
      const decrypted = await getApiKeyWithPlaintext(userId, activeKey.id);

      if (!decrypted) {
        log.warn(
          { userId, provider: requestedProvider, keyId: activeKey.id },
          "BYOK key exists but decryption failed",
        );
        throw new ProviderResolutionError(
          "BYOK_DECRYPT_FAILED",
          "Your stored API key could not be decrypted. Try removing and re-adding it.",
        );
      }

      log.debug(
        { userId, provider: requestedProvider, source: "byok" },
        "Resolved to BYOK key",
      );

      return {
        provider: requestedProvider,
        model: allowedModel(requestedProvider, requestedModel),
        apiKey: decrypted.plaintextKey,
        source: "byok",
      };
    }

    throw new ProviderResolutionError(
      "NO_ACTIVE_KEY",
      `No API key found for ${requestedProvider}. Add one in settings, or use the default provider.`,
    );
  }

  const geminiKey =
    process.env.GEMINI_API_KEY?.trim() ||
    process.env.GOOGLE_GENAI_API_KEY?.trim();
  if (geminiKey && !(funding === "app" && requestedProvider === "openrouter")) {
    log.debug({ userId, source: "fallback" }, "Resolved to Gemini fallback");
    return {
      provider: "gemini",
      model: allowedModel("gemini", requestedModel),
      apiKey: geminiKey,
      source: "fallback",
    };
  }

  const openRouterKey = process.env.OPENROUTER_API_KEY?.trim();
  if (openRouterKey && !(funding === "app" && requestedProvider === "gemini")) {
    log.debug(
      { userId, source: "fallback" },
      "Resolved to OpenRouter fallback",
    );
    return {
      provider: "openrouter",
      model: allowedModel("openrouter", requestedModel),
      apiKey: openRouterKey,
      source: "fallback",
    };
  }

  log.error("No default AI provider key configured");
  throw new ProviderResolutionError(
    "FALLBACK_NOT_CONFIGURED",
    "The default AI provider is not configured. Set GEMINI_API_KEY or OPENROUTER_API_KEY.",
  );
}
