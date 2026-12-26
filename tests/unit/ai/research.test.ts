import { it, expect, vi } from "vitest";
import { research } from "@services/ai/research";
import { pack } from "@services/ai/evidence/search";
const input = {
  graph: { nodes: [], edges: [], revision: 7 },
  question: "draw",
  intent: "propose",
  signal: new AbortController().signal,
  search: async () => pack([]),
};
const proposal = {
  answer: "A draft",
  claims: ["api", "db", "save"].map((elementId) => ({
    elementId,
    assertion: "Design",
    certainty: "proposed",
    citations: [],
  })),
  components: [
    { id: "api", label: "API", type: "server" },
    { id: "db", label: "DB", type: "database" },
  ],
  connections: [{ id: "save", source: "api", target: "db" }],
  risks: [],
  assumptions: [],
};
const turn = (args: unknown) => ({
  choices: [
    {
      message: {
        role: "assistant",
        tool_calls: [
          {
            id: "a",
            type: "function",
            function: {
              name: "propose_patch",
              arguments: JSON.stringify(args),
            },
          },
        ],
      },
    },
  ],
});
it("returns diagnostics and repairs a bad endpoint once without writing", async () => {
  const complete = vi
    .fn()
    .mockResolvedValueOnce(
      turn({
        ...proposal,
        connections: [{ ...proposal.connections[0], target: "missing" }],
      }),
    )
    .mockResolvedValueOnce(turn(proposal));
  expect(await research({ ...input, complete })).toMatchObject({
    metrics: { repairs: 1 },
    result: { revision: 7, connections: proposal.connections },
  });
  expect(input.graph.nodes).toEqual([]);
});
it("cannot emit proposals in read mode or invent evidence", async () => {
  await expect(
    research({
      ...input,
      intent: "explain",
      complete: async () => turn(proposal),
    }),
  ).rejects.toThrow();
  await expect(
    research({
      ...input,
      complete: async () =>
        turn({
          ...proposal,
          claims: proposal.claims.map((c) => ({
            ...c,
            citations: [{ id: "fake", revision: "1" }],
          })),
        }),
    }),
  ).rejects.toThrow();
});
