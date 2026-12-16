import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  CreateTableCommand,
  DeleteTableCommand,
  DynamoDBClient,
  waitUntilTableExists,
} from "@aws-sdk/client-dynamodb";
import {
  DynamoDBDocumentClient,
  PutCommand,
  ScanCommand,
} from "@aws-sdk/lib-dynamodb";
import { assertLocalDynamoEndpoint } from "../helpers/local-dynamodb";
import { AtomicCanvasStorage } from "@services/canvas/db/snapshots";

const table = `canvas-archive-${randomUUID()}`;
const client = new DynamoDBClient({
  endpoint: process.env.DYNAMODB_ENDPOINT || "http://127.0.0.1:8000",
  region: "us-east-1",
  credentials: { accessKeyId: "local", secretAccessKey: "local" },
});
const doc = DynamoDBDocumentClient.from(client);
const store = new AtomicCanvasStorage(doc, table);
let created = false;
const node = (id: string) => ({
  id,
  position: { x: 0, y: 0 },
  data: { label: id },
});
describe("Canvas snapshot consistency against DynamoDB", () => {
  beforeAll(async () => {
    assertLocalDynamoEndpoint(
      process.env.DYNAMODB_ENDPOINT || "http://127.0.0.1:8000",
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
    if (created)
      await client.send(new DeleteTableCommand({ TableName: table }));
    client.destroy();
  });

  it.each([2, 3] as const)(
    "verifies archived bytes and edits v%i",
    async (version) => {
      const id = "original-" + version;
      const nodes = [
        {
          ...node("a"),
          data: {
            text: randomBytes(version === 2 ? 90000 : 1200000).toString(
              "base64",
            ),
          },
        },
      ];
      await store.syncCanvas(id, nodes, [], 0);
      let cursor: Record<string, unknown> | undefined;
      do {
        const page = await doc.send(
          new ScanCommand({
            TableName: table,
            ExclusiveStartKey: cursor,
            ConsistentRead: true,
          }),
        );
        for (const row of page.Items ?? []) {
          if (row.pk !== "ws#" + id) continue;
          const item = decodeRecord(
            version === 2 ? JSON.stringify(row) : encodeRecord(row),
            version,
          );
          await doc.send(
            new PutCommand({
              TableName: table,
              Item: { ...item, pk: "ws#restore-" + id },
            }),
          );
        }
        cursor = page.LastEvaluatedKey;
      } while (cursor);
      await verifyCanvas(doc, table);
      expect((await store.getCanvas("restore-" + id)).nodes).toEqual(nodes);
      expect(await store.syncCanvas("restore-" + id, [], [], 1)).toBe(2);
    },
    60000,
  );
  it("fails a count-preserving corruption", async () => {
    await doc.send(
      new PutCommand({
        TableName: table,
        Item: {
          pk: "ws#bad",
          sk: "doc",
          token: "x",
          format: 2,
          revision: 1,
          pointer: { compressed: Buffer.from("bad"), bytes: 3, hash: "wrong" },
        },
      }),
    );
    await expect(verifyCanvas(doc, table)).rejects.toThrow("bad");
  });
});
import { encodeRecord, decodeRecord } from "../../../scripts/canvas-codec";
import { verifyCanvas } from "@services/canvas/verify-restore";
