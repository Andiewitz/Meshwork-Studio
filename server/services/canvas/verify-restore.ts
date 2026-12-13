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
      if (!row.pk?.startsWith("ws#")) continue;
      const id = row.pk.slice(3);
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
      throw Error(`Unreadable restored canvas ${id}: ${String(e)}`);
    }
  }
  return ids;
}
