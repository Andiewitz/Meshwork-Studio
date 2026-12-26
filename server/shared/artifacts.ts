import { z } from "zod";

export const artifactId = z.union([
  z.uuid(),
  z
    .string()
    .regex(
      /^\d{13}-[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i,
    ),
]);
const text = z.string().trim().min(1).max(200);
const reference = z.strictObject({ id: text, revision: text });
export const artifactFolder = z.enum(["plans", "documents", "instructions"]);
export type ArtifactFolder = z.infer<typeof artifactFolder>;
export const artifactDocument = z.strictObject({
  folder: artifactFolder.optional(),
  title: text,
  kind: z.enum(["diagram", "markdown", "code"]),
  language: z
    .string()
    .regex(/^[\w.+-]{1,40}$/)
    .optional(),
  source: z.string().min(1).max(100000),
  baseRevision: z.number().int().nonnegative().optional(),
  references: z.array(reference).max(32).default([]),
});
export const artifactSave = z.strictObject({
  id: artifactId,
  expectedHead: artifactId.nullable(),
  requestKey: z.uuid(),
  document: artifactDocument,
  acceptDraft: z.uuid().optional(),
});
export const artifactVersion = z.strictObject({
  id: artifactId,
  parent: artifactId.nullable(),
  author: text,
  schemaVersion: z.literal(1),
  createdAt: z.iso.datetime(),
  contentHash: z.string().regex(/^[a-f0-9]{64}$/),
  document: artifactDocument,
});
export const artifactHistory = z.strictObject({
  id: artifactId,
  versions: z.array(artifactVersion).min(1).max(50),
  drafts: z.array(artifactVersion).max(10),
});
export const artifactArchive = artifactHistory.extend({
  requests: z
    .array(
      z.strictObject({
        key: z.string(),
        fingerprint: z.string(),
        version: artifactId,
      }),
    )
    .max(100),
});
export type ArtifactDocument = z.infer<typeof artifactDocument>;
// Older plans and notes keep their original shape and content hash on disk.
export function folderFor(
  doc: Pick<ArtifactDocument, "title" | "kind" | "folder">,
): ArtifactFolder {
  if (doc.folder) return doc.folder;
  if (doc.kind === "diagram" || /\bplan(s)?\b/i.test(doc.title)) return "plans";
  if (/^(instructions?|agents|guidelines)(\b|_)/i.test(doc.title))
    return "instructions";
  return "documents";
}
export type ArtifactHistory = z.infer<typeof artifactHistory>;
export type ArtifactVersion = z.infer<typeof artifactVersion>;
export type ArtifactSave = z.infer<typeof artifactSave>;

export const artifactActions = {
  list_artifacts: z.strictObject({
    projectId: z.uuid(),
    cursor: z.string().max(180).optional(),
  }),
  read_artifact: z.strictObject({
    projectId: z.uuid(),
    id: artifactId,
    version: artifactId,
    grantVersion: z.number().int().optional(),
  }),
  compare_artifact_versions: z.strictObject({
    projectId: z.uuid(),
    id: artifactId,
    from: artifactId,
    to: artifactId,
  }),
  propose_artifact_revision: z.strictObject({
    projectId: z.uuid(),
    id: artifactId,
    expectedHead: artifactId,
    requestKey: z.uuid(),
    document: artifactDocument.omit({ references: true }),
  }),
};
export const artifactCommand = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("list_artifacts"),
    args: artifactActions.list_artifacts,
  }),
  z.strictObject({
    action: z.literal("read_artifact"),
    args: artifactActions.read_artifact,
  }),
  z.strictObject({
    action: z.literal("compare_artifact_versions"),
    args: artifactActions.compare_artifact_versions,
  }),
  z.strictObject({
    action: z.literal("propose_artifact_revision"),
    args: artifactActions.propose_artifact_revision,
  }),
]);
export type ArtifactCommand = z.infer<typeof artifactCommand>;
