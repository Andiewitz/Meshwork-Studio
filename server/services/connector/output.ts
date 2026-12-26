import { z } from "zod";
import type { Action } from "../../../diagram/operations";
import { artifactId } from "../../shared/artifacts";

const trace = z.looseObject({
  projectId: z.uuid(),
  basis: z.literal("canvas"),
  revision: z.number().int(),
  nodes: z.array(z.looseObject({ id: z.string() })),
  edges: z.array(
    z.looseObject({ id: z.string(), source: z.string(), target: z.string() }),
  ),
  paths: z.array(
    z.looseObject({
      id: z.string(),
      edges: z.array(z.string()),
      cycle: z.boolean(),
    }),
  ),
  truncated: z.boolean(),
});
const evidence = z.looseObject({
  hits: z.array(
    z.looseObject({
      id: z.string(),
      revision: z.string(),
      uri: z.string(),
      excerpt: z.string(),
    }),
  ),
  grantVersion: z.number().int(),
  truncated: z.boolean(),
  nextCursor: z.string().optional(),
});
const changes = z.object({
  added: z.array(z.string()),
  removed: z.array(z.string()),
  changed: z.array(z.string()),
});
const preview = z.looseObject({
  valid: z.boolean(),
  baseRevision: z.number().int().optional(),
  digest: z.string().optional(),
  requiredAccess: z.enum(["conservative", "full"]).optional(),
  humanReview: z.literal(true).optional(),
  diff: z.object({ nodes: changes, edges: changes }).optional(),
  diagnostics: z
    .array(z.looseObject({ rule: z.string(), correction: z.string() }))
    .optional(),
});
export const outputs: Partial<Record<Action, z.ZodObject>> = {
  trace_flow: trace,
  get_subgraph: trace,
  read_project_evidence: evidence,
  search_project_evidence: evidence,
  validate_patch: preview,
  preview_patch: preview,
  propose_patch: z.looseObject({
    changeId: z.uuid(),
    projectId: z.uuid(),
    status: z.string(),
    url: z.string(),
  }),
  list_artifacts: z.looseObject({
    items: z.array(
      z.looseObject({ id: artifactId, head: artifactId, uri: z.string() }),
    ),
    nextCursor: z.string().optional(),
  }),
  read_artifact: z.looseObject({
    id: artifactId,
    version: artifactId,
    uri: z.string(),
    document: z.looseObject({ source: z.string() }),
  }),
  compare_artifact_versions: z.looseObject({
    id: artifactId,
    from: artifactId,
    to: artifactId,
    lines: z.array(z.looseObject({ line: z.number().int() })),
    truncated: z.boolean(),
  }),
  propose_artifact_revision: z.looseObject({
    pending: z.literal(true),
    url: z.string(),
  }),
};
