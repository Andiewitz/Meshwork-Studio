import {
  DeleteCommand,
  QueryCommand,
  type DynamoDBDocumentClient,
} from "@aws-sdk/lib-dynamodb";
import type pg from "pg";

/** Run while every writer is stopped and in-flight object uploads have settled. */
export async function reconcileCanvasReservations(options: {
  doc: DynamoDBDocumentClient;
  database: Pick<pg.Client, "query">;
  table: string;
  workspaceId: string;
  apply: boolean;
  writersStopped: boolean;
  uploadsSettled: boolean;
}) {
  const { doc, database, table, workspaceId, apply } = options;
  if (!workspaceId || workspaceId.length > 128)
    throw Error("A workspace ID is required");
  if (apply && (!options.writersStopped || !options.uploadsSettled))
    throw Error(
      "Stop all writers and confirm uploads have settled before applying",
    );
  const result = await database.query<{ protected: boolean }>(
    `SELECT EXISTS(SELECT 1 FROM workspaces WHERE id=$1) OR EXISTS(SELECT 1 FROM workspace_outbox_events WHERE event_type='workspace.duplicated' AND payload->>'newId'=$1 AND processed_at IS NULL) AS protected`,
    [workspaceId],
  );
  const protectedCopy = result.rows[0]?.protected;
  if (typeof protectedCopy !== "boolean")
    throw Error("Could not establish workspace state");
  let cursor: Record<string, unknown> | undefined;
  const candidates: {
    sk: string;
    started?: number;
    sourceId?: string;
    status?: string;
  }[] = [];
  do {
    const page = await doc.send(
      new QueryCommand({
        TableName: table,
        ConsistentRead: true,
        KeyConditionExpression: "pk = :pk",
        ExpressionAttributeValues: { ":pk": "ws#" + workspaceId },
        ExclusiveStartKey: cursor,
      }),
    );
    for (const row of page.Items ?? []) {
      if (typeof row.sk !== "string") throw Error("Invalid canvas record");
      if (row.sk.startsWith("plan-upload#")) {
        if (!Number.isSafeInteger(row.started))
          throw Error("Invalid upload reservation");
        candidates.push({ sk: row.sk, started: row.started });
      } else if (
        row.sk === "copy#workspace:" + workspaceId &&
        row.status === "pending" &&
        !protectedCopy
      ) {
        if (typeof row.sourceId !== "string")
          throw Error("Invalid copy reservation");
        candidates.push({
          sk: row.sk,
          sourceId: row.sourceId,
          status: row.status,
        });
      }
    }
    cursor = page.LastEvaluatedKey;
  } while (cursor);
  if (apply)
    for (const candidate of candidates) {
      const upload = candidate.started !== undefined;
      await doc.send(
        new DeleteCommand({
          TableName: table,
          Key: { pk: "ws#" + workspaceId, sk: candidate.sk },
          ConditionExpression: upload
            ? "#started = :started"
            : "#status = :status AND #source = :source",
          ExpressionAttributeNames: upload
            ? { "#started": "started" }
            : { "#status": "status", "#source": "sourceId" },
          ExpressionAttributeValues: upload
            ? { ":started": candidate.started }
            : { ":status": "pending", ":source": candidate.sourceId },
        }),
      );
    }
  return { protectedCopy, candidates };
}
