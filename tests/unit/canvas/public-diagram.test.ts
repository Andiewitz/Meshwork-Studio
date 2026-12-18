import { expect, it } from "vitest";
import { publicDiagram } from "../../../server/services/canvas/public-diagram";

it("only exposes rendered geometry and labels with remapped references", () => {
  const graph = publicDiagram({
    revision: 8,
    nodes: [
      {
        id: "secret-1",
        position: { x: 1, y: 2 },
        data: {
          label: "API",
          description: "secret",
          canvas: { nodes: ["secret"] },
        },
      },
      {
        id: "secret-2",
        parentId: "secret-1",
        position: { x: 2, y: 4 },
        data: { label: "DB", notes: "secret" },
        style: { background: "url(secret)" },
      },
    ],
    edges: [
      {
        id: "secret",
        source: "secret-1",
        target: "secret-2",
        sourceHandle: "secret",
        data: { label: "write", note: "secret" },
        style: { stroke: "secret" },
      },
    ],
  });
  expect(JSON.stringify(graph)).not.toContain("secret");
  expect(graph.nodes[1].parentId).toBe("n0");
  expect(graph.edges[0]).toMatchObject({
    source: "n0",
    target: "n1",
    label: "write",
  });
});
