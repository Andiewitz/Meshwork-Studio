import { it, expect, vi, afterEach } from "vitest";
import { runJenkosAgent } from "@/features/workspace/agent/jenkos-agent";
import {
  inspectDiagram,
  searchArchitecture,
} from "@/features/workspace/agent/tools/architecture-tools";
import { secureFetch } from "@/lib/secure-fetch";
import { createGeminiChatCompletion } from "../../../server/services/ai/providers/gemini";
vi.mock("@/lib/secure-fetch", () => ({ secureFetch: vi.fn() }));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
const request = {
  currentNodes: [],
  currentEdges: [],
  userPrompt: "Design a pipeline",
  viewportCenter: { x: 0, y: 0 },
  history: [],
};
function reply(args: unknown) {
  vi.mocked(secureFetch).mockResolvedValueOnce(
    Response.json({
      choices: [
        {
          message: {
            tool_calls: [
              { function: { name: "edit_canvas", arguments: "{}" } },
              {
                function: {
                  name: "ask_questions",
                  arguments: JSON.stringify(args),
                },
              },
            ],
          },
        },
      ],
    }),
  );
}
it("pauses a mixed edit until questions have been answered", async () => {
  const questions = [{ question: "Delivery?", options: ["Sync", "Async"] }];
  reply({ questions });
  const result = await runJenkosAgent(request);
  expect(result.message.questions).toEqual(questions);
  expect(result.canvasResult).toBeUndefined();
  reply({ questions: [] });
  await expect(runJenkosAgent(request)).rejects.toThrow(/question/i);
});
it("checks the actual graph without a provider", () => {
  expect(
    inspectDiagram(
      [{ id: "a", position: { x: 0, y: 0 }, data: { label: "API" } }],
      [],
    ),
  ).toContain("Unconnected (1)");
  expect(secureFetch).not.toHaveBeenCalled();
});
it("separates web search from canvas instructions and reports missing evidence", async () => {
  vi.mocked(secureFetch).mockResolvedValueOnce(
    Response.json({ choices: [{ message: { content: "Answer" } }] }),
  );
  const result = await searchArchitecture("Compare queues", "default");
  expect(result.message.content).toContain("unverified");
  const body = JSON.parse(
    vi.mocked(secureFetch).mock.calls[0][1]?.body as string,
  );
  expect(body.messages).toEqual([{ role: "user", content: "Compare queues" }]);
  expect(body.tools).toBeUndefined();
  expect(body.webSearch).toBe(true);
});
it("enables Google Search and filters citations at the Gemini boundary", async () => {
  const mock = vi.fn().mockResolvedValue(
    Response.json({
      candidates: [
        {
          content: { parts: [{ text: "Answer" }] },
          groundingMetadata: {
            groundingChunks: [
              { web: { uri: "javascript:alert(1)" } },
              { web: { uri: "https://docs.example.org/", title: "Docs" } },
            ],
          },
        },
      ],
    }),
  );
  vi.stubGlobal("fetch", mock);
  const data = await createGeminiChatCompletion("test-key", {
    model: "gemini-3.5-flash",
    messages: [{ role: "user", content: "Which queue?" }],
    webSearch: true,
  });
  expect(mock.mock.calls[0][0]).not.toContain("test-key");
  expect(JSON.parse(mock.mock.calls[0][1].body).tools).toEqual([
    { google_search: {} },
  ]);
  expect(data).toMatchObject({
    choices: [
      {
        message: {
          sources: [{ url: "https://docs.example.org/", title: "Docs" }],
        },
      },
    ],
  });
});
