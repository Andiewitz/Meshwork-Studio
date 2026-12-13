// Local integration fixture. The S3 protocol double denies all source reads during restore.
import { createServer } from "node:http";
import { once } from "node:events";
import { strict as assert } from "node:assert";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import pg from "pg";
import {
  CreateTableCommand,
  DeleteTableCommand,
  DynamoDBClient,
  waitUntilTableExists,
} from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { AtomicCanvasStorage } from "@services/canvas/db/snapshots";
import { MIGRATIONS } from "@services/workspace/db/migrations";

const endpoint = process.env.DYNAMODB_ENDPOINT!;
const dbUrl = new URL(process.env.MIGRATION_TEST_DATABASE_URL!);
for (const url of [dbUrl, new URL(endpoint)])
  assert(["localhost", "127.0.0.1"].includes(url.hostname));
assert(dbUrl.pathname.includes("test"));
const id = randomUUID().slice(0, 8);
const dir = await mkdtemp("/tmp/meshwork-drill-");
const env: NodeJS.ProcessEnv = {
  ...process.env,
  NODE_ENV: "test",
  BACKUP_OUTPUT_DIR: dir,
  BACKUP_S3_URI: "s3://archives/test",
  BACKUP_WRITERS_STOPPED: "1",
  BACKUP_POSTGRES_SUPERUSER_URL: "",
  CANVAS_DDB_TABLE: "fixture-" + id,
  RESTORE_CANVAS_DDB_TABLE: "restore-" + id,
  RESTORE_DYNAMODB_ENDPOINT: endpoint,
  RESTORE_DRILL_ID: id,
  RESTORE_MODE: "drill",
  ARTIFACT_S3_BUCKET: "plans",
  CANVAS_S3_BUCKET: "canvas",
  RESTORE_ARTIFACT_S3_BUCKET: "plans-restore-" + id,
  RESTORE_CANVAS_S3_BUCKET: "canvas-restore-" + id,
  S3_ACCESS_KEY_ID: "fixture",
  S3_SECRET_ACCESS_KEY: "fixture",
};
const objects = new Map<string, Buffer>();
let restoring = false;
let failArchiveUpload = false;
const plan = "projects/source/plans/1700000000000-" + randomUUID() + ".json";
objects.set(
  "/plans/" + plan,
  Buffer.from(
    JSON.stringify({
      prompt: "Plan it",
      baseSnapshot: "{}",
      plan: {
        title: "API",
        summary: "An API",
        assumptions: [],
        risks: [],
        components: [{ id: "api", type: "server", label: "API" }],
        connections: [],
      },
    }),
  ),
);
const server = createServer(async (req, res) => {
  const url = new URL(req.url!, "http://localhost");
  const name = url.pathname;
  if (restoring && !name.includes("-restore-" + id + "/")) {
    res.writeHead(403).end();
    return;
  }
  if (req.method === "DELETE" && name.startsWith("/canvas/canvases/")) {
    assert(objects.delete(name));
    res.writeHead(204).end();
    return;
  }
  if (req.method === "PUT") {
    if (
      failArchiveUpload &&
      name.startsWith("/archives/") &&
      name.endsWith("/canvas.ndjson")
    ) {
      res.writeHead(400).end("Injected upload failure");
      return;
    }
    const parts: Buffer[] = [];
    for await (const chunk of req) parts.push(Buffer.from(chunk));
    objects.set(name, Buffer.concat(parts));
    res.end();
    return;
  }
  if (url.searchParams.get("list-type") === "2") {
    res.setHeader("content-type", "application/xml");
    if (name.startsWith("/canvas")) {
      const entries = [...objects.keys()]
        .filter((k) => k.startsWith("/canvas/canvases/"))
        .map(
          (k) =>
            "<Contents><Key>" +
            k.slice(8) +
            "</Key><Size>" +
            objects.get(k)!.length +
            "</Size></Contents>",
        );
      res.end(
        "<ListBucketResult><IsTruncated>false</IsTruncated>" +
          entries.join("") +
          "</ListBucketResult>",
      );
      return;
    }
    res.end(
      "<ListBucketResult><IsTruncated>false</IsTruncated><Contents><Key>" +
        plan +
        "</Key></Contents></ListBucketResult>",
    );
    return;
  }
  if (!objects.has(name)) {
    res.writeHead(404).end();
    return;
  }
  res.end(objects.get(name));
});
const admin = new pg.Client({ connectionString: dbUrl.href });
const ddb = new DynamoDBClient({
  endpoint,
  region: "us-east-1",
  credentials: { accessKeyId: "local", secretAccessKey: "local" },
});
const doc = DynamoDBDocumentClient.from(ddb);
const databases: string[] = [],
  tables: string[] = [];
const run = async (script: string, expectedFailure = false) => {
  try {
    const { stdout } = await promisify(execFile)(
      process.execPath,
      ["--import", "tsx", script],
      { env, timeout: 90000 },
    );
    console.info(stdout);
  } catch (error) {
    if (!expectedFailure) console.error((error as { stderr: string }).stderr);
    throw error;
  }
};
await admin.connect();
try {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert(address && typeof address === "object");
  env.S3_ENDPOINT =
    env.RESTORE_S3_ENDPOINT =
    env.BACKUP_S3_ENDPOINT =
      "http://127.0.0.1:" + address.port;
  for (const service of ["auth", "team", "workspace", "jenkos", "metrics"]) {
    for (const restore of [false, true]) {
      const name = (restore ? "restore-" : "fixture-") + id + "-" + service;
      await admin.query('CREATE DATABASE "' + name + '"');
      databases.push(name);
      const url = new URL(dbUrl);
      url.pathname = "/" + name;
      env[
        (restore ? "RESTORE_" : "") + service.toUpperCase() + "_DATABASE_URL"
      ] = url.href;
      if (restore) continue;
      const client = new pg.Client({ connectionString: url.href });
      await client.connect();
      try {
        if (service === "workspace") {
          for (const migration of MIGRATIONS) await client.query(migration.up);
          await client.query(
            "INSERT INTO workspaces(id,title,user_id) VALUES ('source','A','owner'),('dest','B','owner'); UPDATE workspaces SET canvas_copy_source_id='source',canvas_copy_status='copying' WHERE id='dest'; INSERT INTO workspace_collaborators(workspace_id,user_id,permission,added_by) VALUES ('source','collab','view','owner')",
          );
          await client.query(
            "INSERT INTO workspace_outbox_events(event_type,payload) VALUES ('workspace.duplicated',$1),('workspace.deleted',$2)",
            [{ originalId: "source", newId: "dest" }, { id: "gone" }],
          );
        } else
          await client.query(
            "CREATE TABLE fixture(id integer);INSERT INTO fixture VALUES(1)",
          );
      } finally {
        await client.end();
      }
    }
  }
  for (const TableName of [
    env.CANVAS_DDB_TABLE!,
    env.RESTORE_CANVAS_DDB_TABLE!,
  ]) {
    await ddb.send(
      new CreateTableCommand({
        TableName,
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
    tables.push(TableName);
    await waitUntilTableExists(
      { client: ddb, maxWaitTime: 20, minDelay: 1, maxDelay: 2 },
      { TableName },
    );
  }
  const store = (table: string, bucket: string) =>
    new AtomicCanvasStorage(doc, table, {
      inlineLimit: () => 1,
      useObjects: () => true,
      objects: {
        async put(ws, bytes) {
          const key = "canvases/" + ws + "/" + randomUUID() + ".json.gz";
          objects.set("/" + bucket + "/" + key, Buffer.from(bytes));
          return key;
        },
        async get(key) {
          const data = objects.get("/" + bucket + "/" + key);
          assert(data);
          return data;
        },
        async remove() {
          throw Error("unexpected removal");
        },
        async purge() {
          throw Error("unexpected purge");
        },
      },
    });
  const source = store(tables[0], "canvas");
  const nodes = [
    { id: "a", position: { x: 1, y: 2 }, data: { label: "fixture" } },
  ];
  await source.syncCanvas("source", nodes, [], 0);
  await source.duplicateCanvas("source", "dest", "workspace:dest", {
    reserve: true,
  });
  for (let revision = 1; revision < 5; revision++)
    await source.syncCanvas("source", nodes, [], revision);
  // A pending copy refers to an independent object. Removing it proves capture
  // fails before publishing an archive, even if the current head is readable.
  const pendingObject = [...objects.keys()].find((key) =>
    key.startsWith("/canvas/canvases/dest/"),
  );
  assert(pendingObject);
  const savedPending = objects.get(pendingObject)!;
  objects.delete(pendingObject);
  env.BACKUP_OUTPUT_DIR = await mkdtemp("/tmp/meshwork-missing-");
  await assert.rejects(run("scripts/backup-db.ts", true));
  assert.equal(
    [...objects.keys()].filter((key) => key.startsWith("/archives/")).length,
    0,
  );
  console.info(
    "Verified missing pending-copy object prevents archive publication",
  );
  objects.set(pendingObject, savedPending);
  env.BACKUP_OUTPUT_DIR = await mkdtemp("/tmp/meshwork-interrupted-");
  failArchiveUpload = true;
  try {
    await assert.rejects(run("scripts/backup-db.ts", true));
  } finally {
    failArchiveUpload = false;
  }
  assert(
    ![...objects.keys()].some(
      (key) => key.startsWith("/archives/") && key.endsWith("/manifest.json"),
    ),
  );
  console.info("Verified failed data upload does not publish a manifest");
  env.BACKUP_OUTPUT_DIR = dir;
  await run("scripts/backup-db.ts");
  assert([...objects.keys()].at(-1)?.endsWith("/manifest.json"));
  env.RESTORE_ARCHIVE_DIR = dir + "/" + (await readdir(dir))[0];
  restoring = true;
  const canvasFile = env.RESTORE_ARCHIVE_DIR + "/canvas.ndjson";
  const archivedCanvas = await readFile(canvasFile);
  await writeFile(
    canvasFile,
    Buffer.concat([archivedCanvas, Buffer.from("corruption")]),
  );
  await assert.rejects(run("scripts/restore-drill.ts", true));
  assert(
    ![...objects.keys()].some((key) =>
      key.startsWith("/" + env.RESTORE_CANVAS_S3_BUCKET + "/"),
    ),
  );
  await writeFile(canvasFile, archivedCanvas);
  console.info("Verified archive corruption fails before restore writes");
  await run("scripts/restore-drill.ts");
  const restored = store(tables[1], env.RESTORE_CANVAS_S3_BUCKET!);
  assert.deepEqual((await restored.getCanvas("source")).nodes, nodes);
  assert.equal(await restored.syncCanvas("source", [], [], 5), 6);
  await restored.duplicateCanvas("source", "dest", "workspace:dest");
  assert.deepEqual((await restored.getCanvas("dest")).nodes, nodes);
  assert(objects.has("/" + env.RESTORE_ARTIFACT_S3_BUCKET + "/" + plan));
  console.info(
    "Verified restored edit, pending copy, object and plan with source reads denied",
  );
  restoring = false;
  env.CANVAS_CLEANUP = "report";
  env.CANVAS_REPORT_DIR = dir;
  env.CANVAS_S3_PREFIX = "canvases";
  await run("scripts/canvas-cleanup.ts");
  const report =
    dir +
    "/" +
    (await readdir(dir)).find((file) => file.startsWith("inventory-"));
  const inventory = JSON.parse(await readFile(report, "utf8"));
  assert.equal(inventory.candidates.length, 4);
  assert.equal(inventory.reservations.length, 1);
  // Simulate the grace period only on the fixture's private object server.
  inventory.observed -= 8 * 86400000;
  env.REVIEWED_INVENTORY = dir + "/reviewed.json";
  await writeFile(env.REVIEWED_INVENTORY, JSON.stringify(inventory));
  env.VERIFIED_DRILL_ID = id;
  env.CANVAS_CLEANUP = "apply";
  await run("scripts/canvas-cleanup.ts");
  assert.equal(
    [...objects.keys()].filter((k) => k.startsWith("/canvas/canvases/")).length,
    2,
  );
  assert.deepEqual((await source.getCanvas("source")).nodes, nodes);
  await source.verifyPendingCopy("dest", "workspace:dest");
  console.info(
    "Verified four retired objects reclaimed with both live and pending bodies intact",
  );
} finally {
  server.close();
  for (const TableName of tables)
    await ddb.send(new DeleteTableCommand({ TableName }));
  ddb.destroy();
  for (const name of databases)
    await admin.query('DROP DATABASE "' + name + '"');
  await admin.end();
}
