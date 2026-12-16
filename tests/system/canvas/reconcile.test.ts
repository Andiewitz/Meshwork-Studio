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
import { assertLocalDynamoEndpoint } from "../helpers/local-dynamodb";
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
  assertLocalDynamoEndpoint(
    process.env.DYNAMODB_ENDPOINT || "http://127.0.0.1:8000",
  );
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
it("reconciles only offline, preserves active copies, and lets deletion finish", async () => {
  const workspaceId = "fixture",
    pk = "ws#" + workspaceId,
    copy = "copy#workspace:" + workspaceId,
    upload = "plan-upload#crashed";
  for (const item of [
    { pk, sk: copy, status: "pending", sourceId: "source" },
    { pk, sk: upload, started: 1 },
  ])
    await doc.send(new PutCommand({ TableName: table, Item: item }));
  const common = { doc, database, table, workspaceId };
  await expect(
    reconcileCanvasReservations({
      ...common,
      apply: true,
      writersStopped: false,
      uploadsSettled: true,
    }),
  ).rejects.toThrow("Stop all writers");
  await database.query("INSERT INTO workspaces(id) VALUES ($1)", [workspaceId]);
  expect(
    (
      await reconcileCanvasReservations({
        ...common,
        apply: false,
        writersStopped: false,
        uploadsSettled: false,
      })
    ).candidates.map((row) => row.sk),
  ).toEqual([upload]);
  await reconcileCanvasReservations({
    ...common,
    apply: true,
    writersStopped: true,
    uploadsSettled: true,
  });
  expect(
    (
      await doc.send(
        new GetCommand({ TableName: table, Key: { pk, sk: copy } }),
      )
    ).Item,
  ).toBeDefined();
  await database.query("DELETE FROM workspaces WHERE id=$1", [workspaceId]);
  await database.query(
    "INSERT INTO workspace_outbox_events VALUES ('workspace.duplicated',$1,NULL)",
    [{ newId: workspaceId }],
  );
  expect(
    (
      await reconcileCanvasReservations({
        ...common,
        apply: true,
        writersStopped: true,
        uploadsSettled: true,
      })
    ).candidates,
  ).toEqual([]);
  await database.query("DELETE FROM workspace_outbox_events");
  expect(
    (
      await reconcileCanvasReservations({
        ...common,
        apply: true,
        writersStopped: true,
        uploadsSettled: true,
      })
    ).candidates.map((row) => row.sk),
  ).toEqual([copy]);
  expect(
    (
      await doc.send(
        new GetCommand({ TableName: table, Key: { pk, sk: copy } }),
      )
    ).Item,
  ).toBeUndefined();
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

it("reconciles a copy left by a rolled-back SQL transaction", async () => {
  const store = new AtomicCanvasStorage(doc, table);
  await store.syncCanvas(
    "copy-source",
    [{ id: "node", position: { x: 0, y: 0 }, data: {} }],
    [],
    0,
  );
  await database.query("BEGIN");
  await database.query(
    "INSERT INTO workspaces(id) VALUES ('rolled-back-copy')",
  );
  await store.duplicateCanvas(
    "copy-source",
    "rolled-back-copy",
    "workspace:rolled-back-copy",
    { reserve: true },
  );
  await database.query("ROLLBACK");
  const result = await reconcileCanvasReservations({
    doc,
    database,
    table,
    workspaceId: "rolled-back-copy",
    apply: true,
    writersStopped: true,
    uploadsSettled: true,
  });
  expect(result.candidates.map((row) => row.sk)).toEqual([
    "copy#workspace:rolled-back-copy",
  ]);
});
