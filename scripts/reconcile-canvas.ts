import "dotenv/config";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import pg from "pg";
import { reconcileCanvasReservations } from "./canvas-reconcile-lib";

async function main() {
  const workspaceId = process.argv[2];
  const apply = process.argv[3] === "--apply";
  if (
    !workspaceId ||
    (process.argv[3] !== undefined && !apply) ||
    process.argv.length > 4
  )
    throw Error("Usage: reconcile-canvas WORKSPACE_ID [--apply]");
  const table = process.env.CANVAS_DDB_TABLE,
    url = process.env.WORKSPACE_DATABASE_URL;
  if (!table || !url)
    throw Error("CANVAS_DDB_TABLE and WORKSPACE_DATABASE_URL are required");
  const endpoint = process.env.DYNAMODB_ENDPOINT;
  const client = new DynamoDBClient({
    region: process.env.AWS_REGION || "us-east-1",
    endpoint,
    ...(endpoint
      ? { credentials: { accessKeyId: "local", secretAccessKey: "local" } }
      : {}),
  });
  const database = new pg.Client({ connectionString: url });
  try {
    await database.connect();
    const result = await reconcileCanvasReservations({
      doc: DynamoDBDocumentClient.from(client),
      database,
      table,
      workspaceId,
      apply,
      writersStopped: process.env.BACKUP_WRITERS_STOPPED === "1",
      uploadsSettled: process.env.CANVAS_UPLOADS_SETTLED === "1",
    });
    console.log(JSON.stringify({ workspaceId, apply, ...result }, null, 2));
  } finally {
    client.destroy();
    await database.end();
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
