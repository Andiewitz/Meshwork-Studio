import { sseDeltas } from "./stream";
import type { ChatCompletionRequest } from "./types";

export * from "./types";

export const DEFAULT_GEMINI_MODEL = "gemini-4-helium";
export const BACKUP_GEMINI_MODELS = [
  "gemini-4-helium",
  "gemini-3.5-flash",
  "gemini-3.5-flash-lite",
  "gemini-2.5-flash",
];

const MAX_RETRIES = 2;
const BASE_RETRY_DELAY_MS = 800;

/** HTTP status/code attached to provider errors for retry decisions. */
export interface GeminiError extends Error {
  status?: number;
  code?: string;
}

interface GeminiRequest extends ChatCompletionRequest {
  pinnedRun?: boolean;
  onThrottledFallback?: (model: string) => void;
}

interface GeminiPart {
  text?: string;
  functionCall?: { name: string; args?: unknown; id?: string };
}

interface GeminiCandidate {
  groundingMetadata?: {
    groundingChunks?: { web?: { title?: string; uri?: string } }[];
    searchEntryPoint?: { renderedContent?: string };
  };
  content?: { parts?: GeminiPart[] };
  finishReason?: string;
}

interface GeminiResponse {
  candidates?: GeminiCandidate[];
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    totalTokenCount?: number;
  };
}

interface GeminiErrorBody {
  error?: { message?: string; code?: string };
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function sanitizeModelName(model?: string): string {
  if (!model) return DEFAULT_GEMINI_MODEL;
  // If model was legacy gemini-2.0-flash or gemini-2.5-flash-lite which are unavailable
  if (
    model.includes("gemini-2.0") ||
    model.includes("gemini-1.5") ||
    model.includes("2.5-flash-lite")
  ) {
    return DEFAULT_GEMINI_MODEL;
  }
  return model.replace(/^models\//, "");
}

function buildGeminiPayload(request: GeminiRequest, model: string) {
  const systemMsg = request.messages.find((m) => m.role === "system");
  const contents = request.messages
    .filter((m) => m.role !== "system")
    .map((m) => {
      const parts: Record<string, unknown>[] = [];

      if (request.pinnedRun && m.role === "assistant" && m.geminiParts)
        return { role: "model", parts: m.geminiParts };
      if (m.role === "tool") {
        let responseObj: unknown = { output: m.content };
        try {
          if (m.content) responseObj = JSON.parse(m.content);
        } catch {
          // Keep responseObj as { output: m.content }
        }
        parts.push({
          functionResponse: {
            name: m.name || "tool_result",
            ...(request.pinnedRun && m.nativeCallId
              ? { id: m.nativeCallId }
              : {}),
            // Gemini expects a Struct even for a list-valued tool (e.g. catalog).
            response:
              request.pinnedRun &&
              (typeof responseObj !== "object" ||
                responseObj === null ||
                Array.isArray(responseObj))
                ? { output: responseObj }
                : responseObj,
          },
        });
        return { role: "user", parts };
      }

      if (m.tool_calls && Array.isArray(m.tool_calls)) {
        for (const tc of m.tool_calls) {
          let args = {};
          try {
            args = JSON.parse(tc.function.arguments || "{}");
          } catch {
            args = {};
          }
          parts.push({
            functionCall: {
              name: tc.function.name,
              args,
            },
          });
        }
      }

      if (m.content) {
        parts.push({
          text:
            typeof m.content === "string"
              ? m.content
              : JSON.stringify(m.content),
        });
      }

      if (parts.length === 0) {
        parts.push({ text: "" });
      }

      return {
        role: m.role === "assistant" ? "model" : "user",
        parts,
      };
    });

  if (request.pinnedRun) {
    // Gemini requires all parallel function results in a single user turn.
    for (let i = contents.length - 1; i > 0; i--) {
      if (
        contents[i].parts[0]?.functionResponse &&
        contents[i - 1].parts[0]?.functionResponse
      ) {
        contents[i - 1].parts.push(...contents[i].parts);
        contents.splice(i, 1);
      }
    }
  }
  const payload: Record<string, unknown> = {
    contents:
      contents.length > 0
        ? contents
        : [{ role: "user", parts: [{ text: "Hello" }] }],
  };

  if (systemMsg?.content) {
    payload.system_instruction = {
      parts: [
        {
          text:
            typeof systemMsg.content === "string"
              ? systemMsg.content
              : JSON.stringify(systemMsg.content),
        },
      ],
    };
  }

  if (
    request.tools &&
    Array.isArray(request.tools) &&
    request.tools.length > 0
  ) {
    payload.tools = [
      {
        function_declarations: request.tools.map((t) => ({
          name: t.function.name,
          description: t.function.description,
          ...(request.pinnedRun
            ? { parametersJsonSchema: t.function.parameters }
            : { parameters: t.function.parameters }),
        })),
      },
    ];
  }

  if (request.tool_choice === "required" && request.tools?.length)
    payload.toolConfig = { functionCallingConfig: { mode: "ANY" } };
  if (request.webSearch) payload.tools = [{ google_search: {} }];

  // Gemini 3 models use a shared output/thinking budget. Keep reasoning low so
  // short interactive requests have room for text or a canvas tool call.
  const generationConfig: Record<string, unknown> = {
    thinkingConfig: model.startsWith("gemini-2.5")
      ? { thinkingBudget: 0 }
      : { thinkingLevel: "low" },
  };
  if (typeof request.temperature === "number") {
    generationConfig.temperature = request.temperature;
  }
  if (typeof request.maxTokens === "number" && request.maxTokens > 0) {
    generationConfig.maxOutputTokens = request.maxTokens;
  }
  if (Object.keys(generationConfig).length > 0) {
    payload.generationConfig = generationConfig;
  }

  return payload;
}

/**
 * Native Gemini Non-Streaming Chat Completion via REST API
 */
export async function createGeminiChatCompletion(
  apiKey: string,
  request: GeminiRequest,
): Promise<object> {
  const initialModel = sanitizeModelName(request.model);
  const modelsToTry = request.pinnedRun
    ? [initialModel]
    : [initialModel, ...BACKUP_GEMINI_MODELS.filter((m) => m !== initialModel)];

  let lastError: Error | null = null;
  let throttled = false;

  for (const model of modelsToTry) {
    const payload = buildGeminiPayload(request, model);
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      try {
        const response = await fetch(url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": apiKey,
          },
          redirect: "error",
          body: JSON.stringify(payload),
          signal: request.signal,
        });

        if (!response.ok) {
          const errData = await response.json().catch(() => ({}));
          const errorMsg =
            errData?.error?.message ||
            `HTTP ${response.status}: ${response.statusText}`;
          const err = new Error(errorMsg) as GeminiError;
          err.status = response.status;
          err.code = errData?.error?.code;

          // If rate-limited or transient, retry or fall back to next model
          if (response.status === 429 || response.status === 503) {
            if (!request.pinnedRun && attempt < MAX_RETRIES) {
              await sleep(BASE_RETRY_DELAY_MS * (attempt + 1));
              continue;
            }
            // Only report a switch caused by exhausting the original model's
            // rate-limit retries. Deprecations and outages can also switch models.
            if (model === initialModel && response.status === 429)
              throttled = true;
            lastError = err;
            break;
          }

          if (response.status === 404) {
            // Model deprecated or not found, try next backup model
            lastError = err;
            break;
          }

          throw err;
        }

        const data = (await response.json()) as GeminiResponse;
        const candidate = data.candidates?.[0];
        const parts = candidate?.content?.parts || [];
        const text = parts
          .filter((p) => p.text)
          .map((p) => p.text || "")
          .join("");

        const functionCallParts = parts.filter(
          (
            p,
          ): p is GeminiPart & {
            functionCall: NonNullable<GeminiPart["functionCall"]>;
          } => p.functionCall !== undefined,
        );
        const toolCalls = functionCallParts.map((p, idx: number) => ({
          id: p.functionCall.id ?? `call_${Date.now()}_${idx}`,
          ...(request.pinnedRun && p.functionCall.id
            ? { nativeId: p.functionCall.id }
            : {}),
          type: "function",
          function: {
            name: p.functionCall.name,
            arguments:
              typeof p.functionCall.args === "string"
                ? p.functionCall.args
                : JSON.stringify(p.functionCall.args || {}),
          },
        }));

        const message: Record<string, unknown> = {
          role: "assistant",
          content: text || (toolCalls.length > 0 ? null : ""),
        };
        if (request.webSearch) {
          const grounding = candidate?.groundingMetadata;
          const sources = new Map<string, string>();
          for (const { web } of grounding?.groundingChunks ?? []) {
            if (!web?.uri || !URL.canParse(web.uri)) continue;
            const url = new URL(web.uri);
            if (url.protocol !== "https:" || url.username || url.password)
              continue;
            sources.set(url.href, web.title?.slice(0, 140) ?? url.hostname);
          }
          message.sources = Array.from(sources, ([url, title]) => ({
            url,
            title,
          }));
          message.searchEntry = grounding?.searchEntryPoint?.renderedContent;
        } else if (toolCalls.length > 0) {
          message.tool_calls = toolCalls;
          if (request.pinnedRun) message.geminiParts = parts;
        }

        if (throttled && model !== initialModel)
          request.onThrottledFallback?.(model);
        return {
          id: `gemini-${Date.now()}`,
          object: "chat.completion",
          model,
          choices: [
            {
              index: 0,
              message,
              finish_reason:
                toolCalls.length > 0
                  ? "tool_calls"
                  : candidate?.finishReason || "stop",
            },
          ],
          usage: {
            prompt_tokens: data.usageMetadata?.promptTokenCount || 0,
            completion_tokens: data.usageMetadata?.candidatesTokenCount || 0,
            total_tokens: data.usageMetadata?.totalTokenCount || 0,
          },
        };
      } catch (err: unknown) {
        const status =
          err instanceof Error ? (err as GeminiError).status : undefined;
        lastError = err instanceof Error ? err : new Error(String(err));
        if (status === 429 || status === 503 || status === 404) {
          break; // Try next model in loop
        }
        throw lastError;
      }
    }
  }

  throw lastError || new Error("Failed to generate content with Gemini models");
}

/**
 * Native Gemini Streaming Chat Completion via REST SSE
 */
export async function* streamGeminiChatCompletion(
  apiKey: string,
  request: GeminiRequest,
): AsyncGenerator<string | object, void, unknown> {
  const initialModel = sanitizeModelName(request.model);
  const modelsToTry = [
    initialModel,
    ...BACKUP_GEMINI_MODELS.filter((m) => m !== initialModel),
  ];

  let streamBody: ReadableStream<Uint8Array> | null = null;
  let lastError: Error | null = null;
  let throttled = false;

  for (const model of modelsToTry) {
    const payload = buildGeminiPayload(request, model);
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse`;

    try {
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        redirect: "error",
        body: JSON.stringify(payload),
        signal: request.signal,
      });

      if (response.ok && response.body) {
        if (throttled && model !== initialModel)
          request.onThrottledFallback?.(model);
        streamBody = response.body;
        break;
      } else {
        if (model === initialModel && response.status === 429) throttled = true;
        const errData = await response.json().catch(() => ({}));
        const errorMsg =
          errData?.error?.message ||
          `HTTP ${response.status}: ${response.statusText}`;
        const err = new Error(errorMsg) as GeminiError;
        err.status = response.status;
        lastError = err;
      }
    } catch (err: unknown) {
      lastError = err instanceof Error ? err : new Error(String(err));
    }
  }

  if (!streamBody) {
    throw (
      lastError || new Error("Failed to open streaming connection to Gemini")
    );
  }

  yield* sseDeltas(streamBody, "gemini");
}

/**
 * Validate Gemini API Key using native endpoint
 */
export async function validateGeminiKey(apiKey: string): Promise<boolean> {
  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models`,
      {
        headers: { "x-goog-api-key": apiKey },
        redirect: "error",
        signal: AbortSignal.timeout(10000),
      },
    );
    return response.ok;
  } catch {
    return false;
  }
}
