import { z } from "zod";
import type { ChatMessage, ToolDeclaration } from "./providers/types";

const replySchema = z.object({
  usage: z.object({ total_tokens: z.number().int().nonnegative() }).optional(),
  choices: z
    .array(
      z.object({
        message: z.object({
          role: z.literal("assistant"),
          content: z.string().nullable().optional(),
          geminiParts: z.array(z.record(z.string(), z.unknown())).optional(),
          tool_calls: z
            .array(
              z.object({
                id: z.string(),
                nativeId: z.string().optional(),
                type: z.literal("function"),
                function: z.object({
                  name: z.string(),
                  arguments: z.string().max(40000),
                }),
              }),
            )
            .min(1)
            .max(6),
        }),
      }),
    )
    .min(1),
});
export class BudgetExceeded extends Error {}
export class ToolFailure extends Error {}
export interface RunTool {
  schema: z.ZodType;
  description: string;
  terminal?: boolean;
  execute: (args: unknown) => Promise<unknown>;
}
export type Complete = (request: {
  messages: ChatMessage[];
  tools: ToolDeclaration[];
  signal: AbortSignal;
  maxTokens: number;
}) => Promise<unknown>;
export async function runLoop(
  initial: ChatMessage[],
  registry: Record<string, RunTool>,
  complete: Complete,
  signal: AbortSignal,
) {
  const messages = initial.slice();
  const completed = new Set<string>();
  let tokens = 0,
    calls = 0,
    repairs = 0;
  const tools = Object.entries(registry).map(([name, t]) => {
    const parameters = z.toJSONSchema(t.schema, {
      target: "draft-7",
    }) as Record<string, unknown>;
    delete parameters.$schema;
    return {
      type: "function" as const,
      function: { name, description: t.description, parameters },
    };
  });
  for (let turn = 0; turn < 6; turn++) {
    signal.throwIfAborted();
    const bytes = Buffer.byteLength(JSON.stringify({ messages, tools }));
    if (bytes > 96000 || tokens >= 32000) throw new BudgetExceeded();
    const response = replySchema.parse(
      await complete({
        messages: messages.slice(),
        tools,
        signal,
        maxTokens: 4096,
      }),
    );
    signal.throwIfAborted();
    tokens +=
      response.usage?.total_tokens ||
      Math.ceil((bytes + Buffer.byteLength(JSON.stringify(response))) / 3);
    const reply = response.choices[0].message;
    const batch = reply.tool_calls;
    calls += batch.length;
    if (
      calls > 12 ||
      tokens > 32000 ||
      new Set(batch.map((c) => c.id)).size !== batch.length
    )
      throw new BudgetExceeded();
    messages.push(reply);
    const results = new Map<string, unknown>();
    for (const call of batch) {
      signal.throwIfAborted();
      const name = call.function.name;
      const tool = Object.hasOwn(registry, name) ? registry[name] : undefined;
      let value: unknown;
      try {
        if (!tool || (tool.terminal && batch.length !== 1))
          throw new ToolFailure("Choose one allowed final action alone.");
        let args: unknown;
        try {
          args = JSON.parse(call.function.arguments);
        } catch {
          throw new ToolFailure("Use JSON arguments.");
        }
        const parsed = tool.schema.safeParse(args);
        if (!parsed.success)
          throw new ToolFailure(
            "Check fields: " +
              parsed.error.issues
                .slice(0, 4)
                .map((i) => i.path.join("."))
                .join(", "),
          );
        const key = JSON.stringify([name, parsed.data]);
        if (completed.has(key)) throw new BudgetExceeded();
        // Preserve every native call ID in parallel replies while reading once.
        value = results.has(key)
          ? results.get(key)
          : await tool.execute(parsed.data);
        results.set(key, value);
        signal.throwIfAborted();
        if (tool.terminal)
          return {
            result: value,
            metrics: { turns: turn + 1, tokens, calls, repairs },
          };
      } catch (error) {
        if (!(error instanceof ToolFailure) || repairs++ >= 1) throw error;
        value = { error: error.message.slice(0, 500), remainingRepairs: 0 };
      }
      messages.push({
        role: "tool",
        name,
        tool_call_id: call.id,
        nativeCallId: call.nativeId,
        content: JSON.stringify(value),
      });
    }
    for (const key of results.keys()) completed.add(key);
  }
  throw new BudgetExceeded();
}
