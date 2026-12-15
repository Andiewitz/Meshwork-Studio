import {
  ScanCommand,
  type DynamoDBDocumentClient,
} from "@aws-sdk/lib-dynamodb";
import { ListObjectsV2Command, type S3Client } from "@aws-sdk/client-s3";
export interface Candidate {
  pk: string;
  sk?: string;
  key?: string;
  bytes: number;
}
export interface Inventory {
  table: string;
  bucket?: string;
  observed: number;
  candidates: Candidate[];
  reservations: string[];
}
export function unreferenced(
  rows: Record<string, unknown>[],
  objects: Candidate[],
) {
  const live = new Set<string>();
  const chunks: Candidate[] = [];
  const reservations: string[] = [];
  for (const row of rows) {
    const pk = String(row.pk),
      sk = String(row.sk);
    if (sk.startsWith("snapshot#")) {
      if (
        !row.chunk ||
        typeof row.chunk !== "object" ||
        !("length" in row.chunk) ||
        typeof row.chunk.length !== "number"
      )
        throw Error("Invalid chunk " + pk);
      chunks.push({ pk, sk, bytes: row.chunk.length });
    }
    if (sk.startsWith("copy#") && row.status === "pending")
      reservations.push(pk + "/" + sk);
    if (
      (sk === "doc" && !row.deleted) ||
      (sk.startsWith("copy#") && row.status !== "completed")
    ) {
      const p = row.pointer as {
        objectKey?: string;
        generation?: string;
        compressed?: Uint8Array;
      };
      if (!p || (!p.generation && !p.compressed && !p.objectKey))
        throw Error("Cannot determine references for " + pk);
      if (p.objectKey) live.add(p.objectKey);
      if (p.generation) live.add(pk + "/snapshot#" + p.generation);
    }
  }
  return {
    reservations,
    candidates: [
      ...chunks.filter(
        (c) => !live.has(c.pk + "/" + c.sk!.split("#").slice(0, 2).join("#")),
      ),
      ...objects.filter((c) => !live.has(c.key!)),
    ],
  };
}
export async function inventory(
  doc: DynamoDBDocumentClient,
  s3: S3Client,
  table: string,
  bucket?: string,
): Promise<Inventory> {
  const rows: Record<string, unknown>[] = [];
  let cursor: Record<string, unknown> | undefined;
  do {
    const page = await doc.send(
      new ScanCommand({
        TableName: table,
        ConsistentRead: true,
        ExclusiveStartKey: cursor,
      }),
    );
    for (const row of page.Items ?? []) {
      // Keep only metadata during the table walk.
      rows.push({
        ...row,
        chunk:
          row.chunk instanceof Uint8Array
            ? { length: row.chunk.length }
            : undefined,
        pointer: row.pointer
          ? { ...row.pointer, compressed: !!row.pointer.compressed }
          : undefined,
      });
    }
    cursor = page.LastEvaluatedKey;
  } while (cursor);
  const objects: Candidate[] = [];
  if (bucket) {
    const Prefix =
      (process.env.CANVAS_S3_PREFIX || "canvases").replace(/^\/+|\/+$/g, "") +
      "/";
    let token: string | undefined;
    do {
      const page = await s3.send(
        new ListObjectsV2Command({
          Bucket: bucket,
          Prefix,
          ContinuationToken: token,
        }),
      );
      for (const entry of page.Contents ?? []) {
        const key = entry.Key;
        if (!key?.startsWith(Prefix)) throw Error("Invalid inventory prefix");
        const match = /^([^/]+)\/[a-f0-9-]{36}\.json\.gz$/.exec(
          key.slice(Prefix.length),
        );
        if (match)
          objects.push({
            pk: "ws#" + decodeURIComponent(match[1]),
            key,
            bytes: entry.Size ?? 0,
          });
      }
      if (
        page.IsTruncated &&
        (!page.NextContinuationToken || token === page.NextContinuationToken)
      )
        throw Error("Incomplete S3 listing");
      token = page.IsTruncated ? page.NextContinuationToken : undefined;
    } while (token);
  }
  return {
    table,
    bucket,
    observed: Date.now(),
    ...unreferenced(rows, objects),
  };
}
