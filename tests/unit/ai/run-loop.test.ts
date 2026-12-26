import { expect, it, vi, afterEach } from "vitest";
import { z } from "zod";
import { runLoop, BudgetExceeded, ToolFailure } from "@services/ai/run-loop";
import { createGeminiChatCompletion } from "@services/ai/providers/gemini";

const tool = {
  description: "test",
  schema: z.strictObject({}),
  execute: async () => ({ ok: true }),
};
const tools = { read: tool, done: { ...tool, terminal: true } };
const signal = new AbortController().signal;
const turn = (name: string) => ({
  choices: [
    {
      message: {
        role: "assistant",
        tool_calls: [
          { id: "x", type: "function", function: { name, arguments: "{}" } },
        ],
      },
    },
  ],
});
afterEach(() => vi.unstubAllGlobals());
it("replays signed Gemini calls and groups parallel results without leaking provider state into the answer", async () => {
  const part = (name: string, id: string) => ({
    functionCall: { id, name, args: {} },
    thoughtSignature: "opaque",
  });
  const parts = [part("read", "a"), part("read", "b")];
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({ candidates: [{ content: { parts } }] }),
    )
    .mockResolvedValueOnce(
      Response.json({
        candidates: [{ content: { parts: [part("done", "c")] } }],
      }),
    );
  vi.stubGlobal("fetch", fetch);
  const read = vi.fn(async () => ["server", "queue"]);
  const result = await runLoop(
    [{ role: "user", content: "read" }],
    { ...tools, read: { ...tool, execute: read } },
    (request) =>
      createGeminiChatCompletion("fixture", {
        ...request,
        model: "gemini-4-helium",
        pinnedRun: true,
      }),
    signal,
  );
  expect(result.metrics.calls).toBe(3);
  const body = JSON.parse(fetch.mock.calls[1][1].body);
  expect(body.contents[1].parts).toEqual(parts);
  expect(read).toHaveBeenCalledTimes(1);
  expect(body.contents[2].parts[0].functionResponse.response).toEqual({
    output: ["server", "queue"],
  });
  expect(
    body.contents[2].parts.map(
      (p: { functionResponse: { id: string } }) => p.functionResponse.id,
    ),
  ).toEqual(["a", "b"]);
  expect(JSON.stringify(result)).not.toContain("opaque");
});
it("allows one correction and stops on repeated invalid actions or budget exhaustion", async () => {
  const complete = vi
    .fn()
    .mockResolvedValueOnce(turn("bad"))
    .mockResolvedValueOnce(turn("done"));
  expect((await runLoop([], tools, complete, signal)).metrics.repairs).toBe(1);
  await expect(
    runLoop([], tools, async () => turn("bad"), signal),
  ).rejects.toThrow(ToolFailure);
  const repeating = vi.fn(async () => turn("read"));
  await expect(runLoop([], tools, repeating, signal)).rejects.toThrow(
    BudgetExceeded,
  );
  expect(repeating).toHaveBeenCalledTimes(2);
  await expect(
    runLoop([], tools, async () => turn("read"), AbortSignal.abort()),
  ).rejects.toThrow();
});
