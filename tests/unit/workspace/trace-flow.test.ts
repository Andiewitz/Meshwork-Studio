import { expect, it } from "vitest";
import { traceFlow } from "../../../diagram/trace";
import { inspect } from "../../../diagram/operations";
const graph = {
  revision: 3,
  nodes: ["group", "api", "db", "other"].map((id, i) => ({
    id,
    type: i ? "server" : "vpc",
    data: { label: id },
    position: { x: i * 400, y: 0 },
    parentId: i === 1 ? "group" : undefined,
  })),
  edges: [
    { id: "call", source: "api", target: "db" },
    { id: "ok", source: "db", target: "api" },
    { id: "retry", source: "db", target: "api" },
  ],
};
it("preserves parallel responses, parent and retry cycles", () => {
  const result = traceFlow(graph, { ids: ["api"] });
  expect(result.nodes[0].parentId).toBe("group");
  expect(result.paths.filter((p) => p.cycle).map((p) => p.edges)).toEqual([
    ["call", "ok"],
    ["call", "retry"],
  ]);
  expect(inspect(graph).isolated).toEqual(["other"]);
});
it("advertises bounds and traverses backwards without reversing facts", () => {
  expect(traceFlow(graph, { ids: ["api"], limit: 1 })).toMatchObject({
    truncated: true,
    boundary: ["api"],
  });
  expect(
    traceFlow(graph, { ids: ["api"], depth: 1, direction: "in" }).edges.map(
      (e) => e.source,
    ),
  ).toEqual(["db", "db"]);
  expect(() => traceFlow(graph, { ids: ["missing"] })).toThrow();
});
