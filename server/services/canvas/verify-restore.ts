import { AtomicCanvasStorage } from "./db/snapshots";
import { canvasSnapshotSyncSchema } from "@shared/canvas";
import {
  ScanCommand,
  type DynamoDBDocumentClient,
} from "@aws-sdk/lib-dynamodb";
export async function verifyCanvas(
  doc: DynamoDBDocumentClient,
  table: string,
  getObject?: (key: string) => Promise<Uint8Array>,
  projects: string[] = [],
  copies = new Map<string, string>(),
) {
  const forbidden = async (): Promise<never> => {
    throw Error("Verification is read-only");
  };
  const store = new AtomicCanvasStorage(
    doc,
    table,
    getObject
      ? {
          objects: {
            get: getObject,
            put: forbidden,
            remove: forbidden,
            purge: forbidden,
          },
        }
      : {},
  );
  let cursor: Record<string, unknown> | undefined;
  const outstanding = new Map(copies);
  const ids = new Map<string, number | undefined>();
  do {
    const page = await doc.send(
      new ScanCommand({
        TableName: table,
        ConsistentRead: true,
        ExclusiveStartKey: cursor,
      }),
    );
    for (const row of page.Items ?? []) {
      if (
        typeof row.pk !== "string" ||
        !row.pk.startsWith("ws#") ||
        typeof row.sk !== "string"
      )
        throw Error("Invalid canvas key");
      const id = row.pk.slice(3);
      if (row.sk.startsWith("copy#")) {
        if (row.status === "pending")
          await store.verifyPendingCopy(id, row.sk.slice(5));
        else if (row.status !== "completed")
          throw Error("Unknown copy state for " + id);
        if (
          row.sk === "copy#workspace:" + id &&
          row.sourceId === copies.get(id)
        )
          outstanding.delete(id);
      }
      if (row.sk === "doc") {
        if (row.deleted) {
          ids.set(id, -1);
          continue;
        }
        if (
          !row.pointer ||
          !Number.isSafeInteger(row.revision) ||
          row.revision < 0
        )
          throw Error("Malformed head " + id);
        ids.set(id, row.revision);
      } else if (row.sk === "meta" || /^(node|edge)#/.test(row.sk)) {
        if (!ids.has(id)) ids.set(id, undefined);
      }
    }
    cursor = page.LastEvaluatedKey;
  } while (cursor);
  if (outstanding.size)
    throw Error(
      "No matching pinned copy for " + [...outstanding.keys()].join(","),
    );
  for (const id of projects) if (!ids.has(id)) ids.set(id, undefined);
  for (const [id, revision] of ids) {
    if (revision === -1) continue;
    try {
      const snapshot = await store.getCanvas(id);
      if (revision !== undefined && revision !== snapshot.revision)
        throw Error("Revision mismatch");
      canvasSnapshotSyncSchema.parse({
        ...snapshot,
        baseRevision: snapshot.revision,
      });
    } catch (e) {
      throw new Error(`Unreadable restored canvas ${id}: ${String(e)}`, {
        cause: e,
      });
    }
  }
  return ids;
}
