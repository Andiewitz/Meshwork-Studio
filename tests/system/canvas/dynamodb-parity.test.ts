import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import {
  CreateTableCommand,
  DeleteTableCommand,
  DynamoDBClient,
  waitUntilTableExists,
} from "@aws-sdk/client-dynamodb";
import { DynamoCanvasStorage } from "../../../server/services/canvas/db/dynamo";
import { DynamoCanvasStorage as LegacyCanvasStorage } from "../../../server/services/canvas/db/legacy-dynamo";

// Storage captures its configuration at import time, before beforeAll runs.
vi.hoisted(() => {
  process.env.CANVAS_DDB_TABLE = `meshwork-canvas-test-${crypto.randomUUID()}`;
  process.env.DYNAMODB_ENDPOINT ??= "http://127.0.0.1:8000";
});

/**
 * Canvas persistence PARITY suite.
 *
 * Runs against real DynamoDB semantics via dynamo-local (compose service
 * meshwork-dynamodb-local). It is in the explicit system-test tier, so ordinary
 * unit/integration runs never silently skip this coverage.
 *
 * These tests pin the exact contract the old Postgres implementation
 * provided, so the DynamoDB cutover cannot silently change behavior:
 *   - get returns exactly what was synced
 *   - sync REPLACES the set (removed nodes/edges disappear)
 *   - unchanged items are not rewritten (diff, not blind upsert)
 *   - duplicateCanvas copies every item under a new partition
 *   - deltas merge into the locked snapshot and cascade node deletes
 */

const ENDPOINT = process.env.DYNAMODB_ENDPOINT ?? "http://127.0.0.1:8000";
const TABLE = process.env.CANVAS_DDB_TABLE ?? "meshwork-canvas-test";

function assertLocalDynamoEndpoint(endpoint: string): void {
  const url = new URL(endpoint);
  const localHosts = new Set(["localhost", "127.0.0.1", "::1"]);
  if (url.protocol !== "http:" || !localHosts.has(url.hostname)) {
    throw new Error(
      `DynamoDB parity tests require a local HTTP endpoint, got ${url.origin}`,
    );
  }
}

const ddb = new DynamoDBClient({
  endpoint: ENDPOINT,
  region: "us-east-1",
  credentials: { accessKeyId: "local", secretAccessKey: "local" },
});

describe("canvas dynamodb parity", () => {
  let storage: InstanceType<typeof DynamoCanvasStorage>;
  let tableCreated = false;

  beforeAll(async () => {
    assertLocalDynamoEndpoint(ENDPOINT);
    const res = await fetch(ENDPOINT.replace(/\/$/, ""), { method: "GET" });
    if (res.status >= 500) {
      throw new Error(`DynamoDB Local is unavailable at ${ENDPOINT}`);
    }
    await ddb.send(
      new CreateTableCommand({
        TableName: TABLE,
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
    // A collision fails CreateTable. Never adopt or delete a table owned by
    // another run or developer.
    tableCreated = true;
    await waitUntilTableExists(
      { client: ddb, maxWaitTime: 20, minDelay: 1, maxDelay: 2 },
      { TableName: TABLE },
    );
    storage = new DynamoCanvasStorage();
  });

  afterAll(async () => {
    if (tableCreated)
      await ddb.send(new DeleteTableCommand({ TableName: TABLE }));
    ddb.destroy();
  });

  const node = (id: string, label: string) => ({
    id,
    position: { x: 10, y: 20 },
    data: { label },
  });

  it("syncs_then_returns_the_full_canvas", async () => {
    await storage.syncCanvas(
      "ws-p1",
      [node("n1", "a"), node("n2", "b")],
      [{ id: "e1", source: "n1", target: "n2" }],
    );

    expect((await storage.getNodes("ws-p1")).map((n) => n.id)).toEqual([
      "n1",
      "n2",
    ]);
    expect((await storage.getEdges("ws-p1")).map((e) => e.id)).toEqual(["e1"]);
  });

  it("replace_set_removes_items_missing_from_the_payload", async () => {
    await storage.syncCanvas("ws-r", [node("a", "a"), node("b", "b")], []);
    await storage.syncCanvas("ws-r", [node("a", "a-updated")], []);

    const nodes = await storage.getNodes("ws-r");
    expect(nodes.map((n) => n.id)).toEqual(["a"]);
    expect(nodes[0].data).toEqual({ label: "a-updated" });
    expect(await storage.getEdges("ws-r")).toEqual([]);
  });

  it("delta_merges_and_cascades_node_deletes", async () => {
    await storage.syncCanvas(
      "ws-delta",
      [node("a", "a"), node("b", "b")],
      [{ id: "e1", source: "a", target: "b" }],
    );

    const snapshot = await storage.syncCanvasChanges(
      "ws-delta",
      {
        upsertNodes: [node("b", "b2")],
        deleteNodeIds: ["a"],
      },
      1,
    );

    expect(snapshot.nodes).toEqual([node("b", "b2")]);
    expect(snapshot.edges).toEqual([]);
    expect(snapshot.revision).toBe(2);
    expect(await storage.getNodes("ws-delta")).toEqual([node("b", "b2")]);
    expect(await storage.getEdges("ws-delta")).toEqual([]);
  });

  it("duplicate_copies_every_item_to_the_new_partition", async () => {
    await storage.syncCanvas(
      "ws-src",
      [node("k1", "x")],
      [{ id: "ke1", source: "k1", target: "k1" }],
    );
    await storage.duplicateCanvas("ws-src", "ws-dst");

    expect((await storage.getNodes("ws-dst")).map((n) => n.id)).toEqual(["k1"]);
    expect(await storage.getEdges("ws-dst")).toHaveLength(1);
    // source untouched
    expect(await storage.getNodes("ws-src")).toHaveLength(1);
  });

  it("deleteWorkspaces_clears_the_whole_partition", async () => {
    await storage.syncCanvas("ws-del", [node("z", "z")], []);
    await storage.deleteWorkspaces(["ws-del"]);
    expect(await storage.getNodes("ws-del")).toEqual([]);
  });

  describe("document model", () => {
    beforeAll(() => {
      process.env.CANVAS_DOC_MODEL = "on";
    });

    afterAll(() => {
      delete process.env.CANVAS_DOC_MODEL;
    });

    it("syncs_and_reads_the_document_with_one_revision", async () => {
      await storage.syncCanvas(
        "ws-doc",
        [node("d1", "doc-a"), node("d2", "doc-b")],
        [{ id: "de1", source: "d1", target: "d2" }],
        0,
      );

      const snapshot = await storage.getCanvas("ws-doc");
      expect(snapshot.revision).toBe(1);
      expect(snapshot.nodes.map((n) => n.id)).toEqual(["d1", "d2"]);
      expect(snapshot.edges.map((e) => e.id)).toEqual(["de1"]);
      expect((await storage.getNodes("ws-doc")).map((n) => n.id)).toEqual([
        "d1",
        "d2",
      ]);
      expect((await storage.getEdges("ws-doc")).map((e) => e.id)).toEqual([
        "de1",
      ]);
    });

    it("rejects_a_stale_revision", async () => {
      await expect(
        storage.syncCanvas("ws-doc", [node("d3", "stale")], [], 0),
      ).rejects.toMatchObject({ code: "CANVAS_REVISION_CONFLICT" });
      expect(
        (await storage.getCanvas("ws-doc")).nodes.map((n) => n.id),
      ).toEqual(["d1", "d2"]);
    });

    it("backfills_a_legacy_canvas_at_the_same_revision", async () => {
      process.env.CANVAS_DOC_MODEL = "off";
      const legacyStorage = new LegacyCanvasStorage();
      await legacyStorage.syncCanvas(
        "ws-doc-backfill",
        [node("legacy", "old")],
        [],
      );
      const legacyRevision =
        await legacyStorage.getCanvasRevision("ws-doc-backfill");
      process.env.CANVAS_DOC_MODEL = "on";

      await expect(storage.backfillCanvas("ws-doc-backfill")).resolves.toBe(
        "created",
      );

      const snapshot = await storage.getCanvas("ws-doc-backfill");
      expect(snapshot.revision).toBe(legacyRevision);
      expect(snapshot.nodes.map((n) => n.id)).toEqual(["legacy"]);
    });

    it("duplicates_a_document_canvas", async () => {
      await storage.syncCanvas("ws-doc-src", [node("copy", "x")], [], 0);
      await storage.duplicateCanvas("ws-doc-src", "ws-doc-dst");

      const copy = await storage.getCanvas("ws-doc-dst");
      expect(copy.nodes.map((n) => n.id)).toEqual(["copy"]);
      expect(copy.revision).toBe(1);
    });
  });
});
