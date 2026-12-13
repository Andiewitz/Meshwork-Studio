import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it } from "vitest";
import {
  CreateTableCommand,
  DeleteTableCommand,
  DynamoDBClient,
  waitUntilTableExists,
} from "@aws-sdk/client-dynamodb";
import {
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
} from "@aws-sdk/lib-dynamodb";
import pg from "pg";
import { reconcileCanvasReservations } from "../../../scripts/canvas-reconcile-lib";
import { AtomicCanvasStorage } from "@services/canvas/db/snapshots";

const table = "reconcile-" + randomUUID();
const client = new DynamoDBClient({
  endpoint: process.env.DYNAMODB_ENDPOINT || "http://127.0.0.1:8000",
  region: "us-east-1",
  credentials: { accessKeyId: "local", secretAccessKey: "local" },
});
const doc = DynamoDBDocumentClient.from(client);
const database = new pg.Client({
  connectionString: process.env.OUTBOX_TEST_DATABASE_URL,
});
let created = false;
beforeAll(async () => {
  if (!process.env.OUTBOX_TEST_DATABASE_URL)
    throw Error("A disposable database is required");
  await database.connect();
  await database.query(
    "CREATE TEMP TABLE workspaces(id text); CREATE TEMP TABLE workspace_outbox_events(event_type text,payload jsonb,processed_at timestamptz)",
  );
  await client.send(
    new CreateTableCommand({
      TableName: table,
      BillingMode: "PAY_PER_REQUEST",
      AttributeDefinitions: [
        { AttributeName: "pk", AttributeType: "S" },
        { AttributeName: "sk", AttributeType: "S" },
      ],
      KeySchema: [
        { AttributeName: "pk", KeyType: "HASH" },
        { AttributeName: "sk", KeyType: "RANGE" },
      ],
    }),
  );
  created = true;
  await waitUntilTableExists(
    { client, maxWaitTime: 20, minDelay: 1, maxDelay: 2 },
    { TableName: table },
  );
});
afterAll(async () => {
  if (created) await client.send(new DeleteTableCommand({ TableName: table }));
  client.destroy();
  await database.end();
});
it("retains an ambiguous upload until offline reconciliation allows cleanup", async () => {
  const store = new AtomicCanvasStorage(doc, table);
  await expect(
    store.withPlanUpload("upload-failed", async () => {
      throw new Error("ambiguous S3 failure");
    }),
  ).rejects.toThrow("ambiguous S3 failure");
  await expect(store.deleteWorkspaces(["upload-failed"])).rejects.toThrow(
    "Pending plan upload",
  );
  const result = await reconcileCanvasReservations({
    doc,
    database,
    table,
    workspaceId: "upload-failed",
    apply: true,
    writersStopped: true,
    uploadsSettled: true,
  });
  expect(result.candidates).toHaveLength(1);
  await expect(
    store.deleteWorkspaces(["upload-failed"]),
  ).resolves.toBeUndefined();
});
