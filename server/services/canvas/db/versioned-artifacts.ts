import { createHash, randomUUID } from "node:crypto";
import { GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import {
  artifactId,
  folderFor,
  artifactArchive,
  artifactHistory,
  artifactSave,
  type ArtifactDocument,
  type ArtifactSave,
  type ArtifactVersion,
} from "@shared/artifacts";
import {
  architectureArtifacts,
  bucket,
  keys,
  prefix,
  s3,
} from "./architecture-artifacts";
import { artifactDrawing } from "../../../../diagram/artifact";
import { z } from "zod";
type Archive = z.infer<typeof artifactArchive>;
export class ArtifactConflict extends Error {}
const hash = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
const key = (workspace: string, id: string) =>
  prefix(workspace) + "versions-" + artifactId.parse(id) + ".json";
const version = (
  document: ArtifactDocument,
  parent: string | null,
  author: string,
  id: string = randomUUID(),
  createdAt = new Date().toISOString(),
): ArtifactVersion => ({
  id,
  parent,
  author,
  document,
  createdAt,
  schemaVersion: 1,
  contentHash: hash(document),
});
async function load(
  workspace: string,
  id: string,
): Promise<{ archive: Archive; etag?: string }> {
  try {
    const result = await s3().send(
      new GetObjectCommand({ Bucket: bucket(), Key: key(workspace, id) }),
    );
    if (!result.Body || !result.ETag || (result.ContentLength ?? 0) > 4000000)
      throw Error("Incomplete artifact");
    const archive = artifactArchive.parse(
      JSON.parse(await result.Body.transformToString()),
    );
    if (archive.id !== id) throw Error("Artifact mismatch");
    return { archive, etag: result.ETag };
  } catch (error) {
    if ((error as { name?: string }).name !== "NoSuchKey") throw error;
  }
  const archive: Archive = { id, versions: [], drafts: [], requests: [] };
  if (id.length > 36) {
    const old = await architectureArtifacts.get(workspace, id);
    if (!old) throw new ArtifactConflict();
    const { components, connections, ...details } = old.plan;
    const source = JSON.stringify(
      {
        components,
        connections: connections.map((edge, i) => ({
          ...edge,
          id: edge.id ?? "legacy-edge-" + i,
        })),
        details,
      },
      null,
      2,
    );
    archive.versions.push(
      version(
        {
          kind: "diagram",
          title: old.plan.title,
          baseRevision: old.baseRevision,
          source,
          references: [],
        },
        null,
        "Legacy plan",
        id,
        old.createdAt,
      ),
    );
  }
  return { archive };
}
export async function readArtifact(workspace: string, id: string) {
  const { archive } = await load(workspace, id);
  return archive.versions.length
    ? artifactHistory.strip().parse(archive)
    : null;
}
export async function listArtifacts(workspace: string) {
  const ids = new Set<string>();
  for (const name of await keys(workspace)) {
    const id = name
      .slice(prefix(workspace).length)
      .replace(/^versions-/, "")
      .replace(/\.json$/, "");
    if (artifactId.safeParse(id).success) ids.add(id);
  }
  return [...ids].sort();
}
export async function appendArtifact(
  workspace: string,
  author: string,
  input: ArtifactSave,
  proposal = false,
  reserve: (write: () => Promise<boolean>) => Promise<boolean> = (write) =>
    write(),
) {
  const { id, expectedHead, requestKey, document, acceptDraft } =
    artifactSave.parse(input);
  if (document.kind === "diagram") {
    artifactDrawing.parse(JSON.parse(document.source));
  }
  const fingerprint = hash([
    author,
    expectedHead,
    document,
    proposal,
    acceptDraft,
  ]);
  for (let attempt = 0; attempt < 3; attempt++) {
    const { archive, etag } = await load(workspace, id);
    const previous = archive.requests.find((r) => r.key === requestKey);
    if (previous) {
      if (previous.fingerprint !== fingerprint) throw new ArtifactConflict();
      return {
        version: previous.version,
        history: artifactHistory.strip().parse(archive),
      };
    }
    const head = archive.versions.at(-1)?.id ?? null;
    if (expectedHead !== head || (proposal && (!head || acceptDraft)))
      throw new ArtifactConflict();
    if (
      acceptDraft &&
      !archive.drafts.some((d) => d.id === acceptDraft && d.parent === head)
    )
      throw new ArtifactConflict();
    const next = version(document, head, author);
    if (proposal) archive.drafts.push(next);
    else {
      archive.versions.push(next);
      // Drafts based on a superseded head cannot be promoted.
      archive.drafts = [];
    }
    archive.requests.push({ key: requestKey, fingerprint, version: next.id });
    const body = JSON.stringify(artifactArchive.parse(archive));
    if (Buffer.byteLength(body) > 4000000) throw new ArtifactConflict();
    // Reserve only after validation and deduplication. A rejected S3
    // precondition is a known non-write, so release its purge barrier.
    const committed = await reserve(async () => {
      try {
        await s3().send(
          new PutObjectCommand({
            Bucket: bucket(),
            Key: key(workspace, id),
            Body: body,
            ContentType: "application/json",
            ...(etag ? { IfMatch: etag } : { IfNoneMatch: "*" }),
          }),
        );
        return true;
      } catch (error) {
        if (
          !["PreconditionFailed", "ConditionalRequestConflict"].includes(
            (error as { name: string }).name,
          )
        )
          throw error;
        return false;
      }
    });
    if (committed)
      return {
        version: next.id,
        history: artifactHistory.strip().parse(archive),
      };
  }
  throw new ArtifactConflict();
}

export async function artifactPage(workspace: string, after?: string) {
  const ids = await listArtifacts(workspace);
  const start = after ? ids.indexOf(after) + 1 : 0;
  if (after && !start) throw new ArtifactConflict();
  const selected = ids.slice(start, start + 12);
  const items = [];
  for (let i = 0; i < selected.length; i += 3) {
    const batch = await Promise.all(
      selected.slice(i, i + 3).map(async (id) => {
        const history = await readArtifact(workspace, id);
        const head = history?.versions.at(-1);
        return head
          ? {
              id,
              title: head.document.title,
              kind: head.document.kind,
              folder: folderFor(head.document),
              language: head.document.language,
              head: head.id,
              versions: history!.versions.length,
              drafts: history!.drafts.length,
            }
          : null;
      }),
    );
    items.push(...batch.filter((item) => item !== null));
  }
  return {
    items,
    next: start + selected.length < ids.length ? selected.at(-1) : undefined,
  };
}
