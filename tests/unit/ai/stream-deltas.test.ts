import { it, expect } from "vitest";
import { sseDeltas, openAiDeltas } from "@services/ai/providers/stream";
const source = (text: string) =>
  new ReadableStream({
    start(c) {
      for (const byte of Buffer.from(text)) c.enqueue(Uint8Array.of(byte));
      c.close();
    },
  });
it("rejects errors and premature EOF after split text", async () => {
  for (const end of ["", 'data: {"type":"error"}\n\n']) {
    const result = sseDeltas(
      source(
        'data: {"type":"content_block_delta","delta":{"text":"hi"}}\n\n' + end,
      ),
      "anthropic",
    );
    expect((await result.next()).value).toEqual({ content: "hi" });
    await expect(result.next()).rejects.toThrow();
  }
});
it("preserves tool-only deltas", async () => {
  const result = openAiDeltas(
    (async function* () {
      yield {
        choices: [
          {
            delta: { tool_calls: [{ index: 0 }] },
            finish_reason: "tool_calls",
          },
        ],
      } as never;
    })(),
  );
  expect((await result.next()).value).toEqual({ tool_calls: [{ index: 0 }] });
  expect((await result.next()).done).toBe(true);
});

it("parses multiline SSE events, CRLF and split UTF-8", async () => {
  const body = source(
    'data: {"type":"content_block_delta",\r\n' +
      'data: "delta":{"text":"héllo"}}\r\n\r\n' +
      'data: {"type":"message_stop"}\r\n\r\n',
  );
  const result = sseDeltas(body, "anthropic");
  expect((await result.next()).value).toEqual({ content: "héllo" });
  expect((await result.next()).done).toBe(true);
});
