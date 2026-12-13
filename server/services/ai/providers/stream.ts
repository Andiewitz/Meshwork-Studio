import type { ChatCompletionChunk } from "openai/resources/chat/completions";

export async function* openAiDeltas(
  stream: AsyncIterable<ChatCompletionChunk>,
) {
  let complete = false;
  for await (const frame of stream) {
    if ("error" in frame && frame.error) throw Error("Provider stream failed");
    const choice = frame.choices[0];
    if (!choice) continue;
    if (choice.delta.content) yield { content: choice.delta.content };
    if (choice.delta.tool_calls?.length)
      yield { tool_calls: choice.delta.tool_calls };
    if (choice.finish_reason) {
      if (
        !["stop", "tool_calls", "function_call"].includes(choice.finish_reason)
      )
        throw Error("Incomplete provider response");
      complete = true;
    }
  }
  if (!complete) throw Error("Interrupted provider stream");
}

export async function* sseDeltas(
  body: ReadableStream<Uint8Array> | null,
  provider: "anthropic" | "gemini",
) {
  if (!body) throw Error("Empty provider stream");
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      const lines = buffer.split("\n");
      buffer = done ? "" : lines.pop()!;
      for (const line of lines) {
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (!data) continue;
        if (data === "[DONE]") throw Error("Missing provider completion");
        const frame = JSON.parse(data);
        if (frame.error || frame.type === "error")
          throw Error("Provider stream failed");
        if (provider === "anthropic") {
          if (frame.type === "message_stop") return;
          if (
            frame.type === "message_delta" &&
            ["max_tokens", "refusal"].includes(frame.delta?.stop_reason)
          )
            throw Error("Incomplete provider response");
          if (frame.type === "content_block_delta" && frame.delta?.text)
            yield { content: frame.delta.text };
        } else {
          const candidate = frame.candidates?.[0];
          for (const part of candidate?.content?.parts ?? []) {
            if (part.text) yield { content: part.text };
            if (part.functionCall)
              yield {
                tool_calls: [
                  {
                    id: "call_" + crypto.randomUUID(),
                    type: "function",
                    function: {
                      name: part.functionCall.name,
                      arguments:
                        typeof part.functionCall.args === "string"
                          ? part.functionCall.args
                          : JSON.stringify(part.functionCall.args ?? {}),
                    },
                  },
                ],
              };
          }
          if (candidate?.finishReason === "STOP") return;
          if (candidate?.finishReason)
            throw Error("Incomplete provider response");
        }
      }
      if (done) throw Error("Interrupted provider stream");
    }
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}
