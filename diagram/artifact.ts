import { z } from "zod";
import { draw, inputs, type Graph, DiagramError } from "./operations";
export const artifactDrawing = z.strictObject({
  components: inputs.create_diagram.shape.components,
  connections: inputs.create_diagram.shape.connections,
  details: z
    .strictObject({
      title: z.string(),
      summary: z.string(),
      assumptions: z.array(z.string()),
      risks: z.array(z.string()),
    })
    .optional(),
});
export function compileArtifact(
  graph: Graph,
  source: string,
  baseRevision?: number,
) {
  if (graph.revision !== baseRevision)
    throw new DiagramError(
      "Compare this draft against the latest canvas before applying.",
    );
  const { components, connections } = artifactDrawing.parse(JSON.parse(source));
  if (components.some((c) => c.fold))
    throw new DiagramError("Group draft components with parentId.");
  if (!components.length && !connections.length)
    throw new DiagramError("Add a component or a connection.");
  const next = draw(graph, "create_diagram", {
    title: "Artifact",
    requestKey: "artifact-preview",
    components,
    connections,
  });
  return { next, components, connections };
}
