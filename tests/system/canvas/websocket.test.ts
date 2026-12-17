import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import express from "express";
import cookieParser from "cookie-parser";
import http from "node:http";
import crypto from "node:crypto";
import WebSocket from "ws";

/**
 * Canvas + WebSocket END-TO-END proof (real routes, real DynamoDB).
 *
 * Flow under test — identical to production:
 *   1. Alice & Bob authenticate via Go-signed assertions (verified locally)
 *   2. Alice syncs a canvas through the REAL canvas route → dynamo-local
 *   3. GET /canvas returns exactly what was stored
 *   4. Bob's live socket receives Alice's node-move broadcast
 */

const assertionKeyPair = crypto.generateKeyPairSync("ed25519");
const assertionPublicKey = assertionKeyPair.publicKey
  .export({ format: "der", type: "spki" })
  .subarray(-32)
  .toString("base64");
process.env.AUTH_ASSERTION_PUBLIC_KEY = assertionPublicKey;
vi.hoisted(() => {
  process.env.CANVAS_DDB_TABLE =
    "meshwork-canvas-ws-test-" + globalThis.crypto.randomUUID();
  process.env.DYNAMODB_ENDPOINT ||= "http://127.0.0.1:8000";
});

const { initAuth, optionalAuth, requireAuth } =
  await import("../../../server/auth");
const { initializeWebSocket } =
  await import("../../../server/services/collaboration/websocket/presence");
import { registerCanvasRoutes } from "../../../server/services/canvas/routes/canvas-routes";
import { teamStorage } from "@services/team/db/storage";
import { workspaceStorage } from "@services/workspace/db/storage";
import { createWorkspaceSummaryReader } from "@services/workspace/public";
import { createTeamWorkspaceAccess } from "@services/team/public";
import { workspaceAccess } from "@server/lib/workspace-access";
import type { CanvasRouteDependencies } from "@services/canvas/dependencies";

// Workspace ownership: alice owns ws-shared; outsider knows nothing.
vi.mock("@services/workspace/db/storage", () => ({
  workspaceStorage: {
    getWorkspace: async (_id: string) => ({
      id: _id,
      title: "Shared",
      userId: "alice",
      type: "system",
      icon: null,
      isFavorite: false,
      collectionId: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      description: null,
      author: null,
      aiContext: null,
      groups: [],
      tags: [],
    }),
  },
}));
vi.mock("@services/team/db/storage", () => ({
  teamStorage: {
    canAccessWorkspace: async (u: string, _w: string) => u !== "outsider",
    getWorkspaceRole: async (w: string, u: string) =>
      w === "ws-shared" && u === "alice" ? "workspace-owner" : "viewer",
    getTeamsForWorkspace: async () => [],
    getTeamMembers: async () => [],
  },
}));

function signAssertion(sub: string, sid: string): string {
  const payload = Buffer.from(
    JSON.stringify({
      sub,
      sid,
      adm: false,
      exp: Math.floor(Date.now() / 1000) + 240,
    }),
  );
  const sig = crypto.sign(null, payload, assertionKeyPair.privateKey);
  return `v1.${payload.toString("base64url")}.${sig.toString("base64url")}`;
}

describe("canvas + websocket e2e", () => {
  let server: http.Server;
  let baseUrl: string;
  let origin: string;
  let tableCreated = false;
  const sockets: WebSocket[] = [];

  beforeAll(async () => {
    // Provision an isolated table only on a local DynamoDB endpoint.
    const endpoint = new URL(process.env.DYNAMODB_ENDPOINT!);
    if (
      endpoint.protocol !== "http:" ||
      !["localhost", "127.0.0.1", "::1"].includes(endpoint.hostname)
    ) {
      throw new Error(
        `WebSocket system test requires local DynamoDB, got ${endpoint.origin}`,
      );
    }
    const { CreateTableCommand, DynamoDBClient } =
      await import("@aws-sdk/client-dynamodb");
    const c = new DynamoDBClient({
      endpoint: process.env.DYNAMODB_ENDPOINT!,
      region: "us-east-1",
      credentials: { accessKeyId: "local", secretAccessKey: "local" },
    });
    await c.send(
      new CreateTableCommand({
        TableName: process.env.CANVAS_DDB_TABLE!,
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
    tableCreated = true;

    initAuth();

    const app = express();
    app.use(express.json());
    app.use(cookieParser());

    const ctx: CanvasRouteDependencies = {
      isAuthenticated: requireAuth,
      directAccess: {
        getAccess: async (_w, u) => ({
          status: "available",
          value: u === "alice" ? "owner" : u === "outsider" ? "none" : "view",
        }),
      },
      workspaces: createWorkspaceSummaryReader(workspaceStorage),
    };

    app.use(optionalAuth); // populate req.user from assertions
    registerCanvasRoutes(app, ctx);

    server = http.createServer(app);
    initializeWebSocket(server, workspaceAccess(ctx.directAccess));
    await new Promise<void>((r) => server.listen(0, r));
    const addr = server.address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}`;
    origin = baseUrl;
  });

  afterAll(async () => {
    const { DynamoDBClient, DeleteTableCommand } =
      await import("@aws-sdk/client-dynamodb");
    const client = new DynamoDBClient({
      endpoint: process.env.DYNAMODB_ENDPOINT,
      region: "us-east-1",
      credentials: { accessKeyId: "local", secretAccessKey: "local" },
    });
    try {
      if (tableCreated) {
        await client.send(
          new DeleteTableCommand({ TableName: process.env.CANVAS_DDB_TABLE! }),
        );
      }
    } finally {
      client.destroy();
    }
    for (const socket of sockets) socket.terminate();
    server?.close();
  });

  it("imports canvas data into DynamoDB and enforces revision and viewer access", async () => {
    const aliceAssertion = signAssertion("alice", "import-owner");
    const bobAssertion = signAssertion("bob", "import-viewer");
    const endpoint = `${baseUrl}/api/v1/workspaces/ws-import/import-canvas`;
    const headers = (assertion: string) => ({
      "Content-Type": "application/json",
      Origin: origin,
      Cookie: `meshwork_assertion=${assertion}; meshwork_csrf=tok123`,
      "X-CSRF-Token": "tok123",
    });
    const nodes = [
      {
        id: "import-a",
        type: "service",
        position: { x: 1, y: 2 },
        data: { label: "Imported A" },
      },
      {
        id: "import-b",
        type: "database",
        position: { x: 3, y: 4 },
        data: { label: "Imported B" },
      },
    ];
    const edges = [
      { id: "import-edge", source: "import-a", target: "import-b" },
    ];
    const imported = await fetch(endpoint, {
      method: "POST",
      headers: headers(aliceAssertion),
      body: JSON.stringify({ nodes, edges, baseRevision: 0 }),
    });
    expect(imported.status, await imported.text()).toBe(200);
    const saved = await fetch(`${baseUrl}/api/v1/workspaces/ws-import/canvas`, {
      headers: { Cookie: `meshwork_assertion=${aliceAssertion}` },
    });
    expect(saved.status).toBe(200);
    const graph = (await saved.json()) as {
      nodes: unknown[];
      edges: unknown[];
      revision: number;
    };
    expect(graph.nodes).toEqual(nodes);
    expect(graph.edges).toEqual(edges);
    expect(graph.revision).toBe(1);

    const stale = await fetch(endpoint, {
      method: "POST",
      headers: headers(aliceAssertion),
      body: JSON.stringify({ nodes, edges, baseRevision: 0 }),
    });
    expect(stale.status).toBe(409);
    const viewer = await fetch(endpoint, {
      method: "POST",
      headers: headers(bobAssertion),
      body: JSON.stringify({ nodes, edges, baseRevision: 1 }),
    });
    expect(viewer.status).toBe(403);
  });

  it("sync_via_rest_persists_reads_back_and_broadcasts_over_ws", async () => {
    const aliceAssertion = signAssertion("alice", "sid-alice");
    const bobAssertion = signAssertion("bob", "sid-bob");

    // Bob connects + joins first.
    const bobWs = new WebSocket(`ws://${new URL(baseUrl).host}/ws`, {
      headers: { Cookie: `meshwork_assertion=${bobAssertion}` },
    });
    sockets.push(bobWs);
    await open(bobWs);
    bobWs.send(JSON.stringify({ type: "join", workspaceId: "ws-shared" }));
    await nextMessage(bobWs); // presence

    // Alice joins too.
    const aliceWs = new WebSocket(`ws://${new URL(baseUrl).host}/ws`, {
      headers: { Cookie: `meshwork_assertion=${aliceAssertion}` },
    });
    sockets.push(aliceWs);
    await open(aliceWs);
    aliceWs.send(JSON.stringify({ type: "join", workspaceId: "ws-shared" }));
    await nextMessage(aliceWs); // presence

    const second = new WebSocket(`ws://${new URL(baseUrl).host}/ws`, {
      headers: { Cookie: `meshwork_assertion=${aliceAssertion}` },
    });
    sockets.push(second);
    await open(second);
    second.send(JSON.stringify({ type: "join", workspaceId: "ws-shared" }));
    const presence = await nextMessage(second);
    expect(presence.users).toHaveLength(2);
    // Alice syncs the canvas over REST (real route → real Dynamo storage).
    const nodes = [
      { id: "n-1", position: { x: 42, y: 7 }, data: { label: "API" } },
      { id: "n-2", position: { x: 99, y: 9 }, data: { label: "DB" } },
    ];
    const edges = [{ id: "e-1", source: "n-1", target: "n-2" }];
    const syncRes = await fetch(
      `${baseUrl}/api/v1/workspaces/ws-shared/canvas`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: origin,
          Cookie: `meshwork_assertion=${aliceAssertion}; meshwork_csrf=tok123`,
          "X-CSRF-Token": "tok123",
        },
        body: JSON.stringify({ nodes, edges, baseRevision: 0 }),
      },
    );
    expect(syncRes.status, await syncRes.text()).toBe(200);

    // Persistence proof: GET returns exactly what was synced.
    const getRes = await fetch(
      `${baseUrl}/api/v1/workspaces/ws-shared/canvas`,
      {
        headers: { Cookie: `meshwork_assertion=${aliceAssertion}` },
      },
    );
    expect(getRes.status).toBe(200);
    const stored = (await getRes.json()) as {
      nodes: { id: string }[];
      edges: unknown[];
    };
    expect(stored.nodes.map((n) => n.id).sort()).toEqual(["n-1", "n-2"]);
    expect(stored.edges).toHaveLength(1);

    // Live proof: Alice moves a node → Bob receives the broadcast.
    const sibling = nextMessage(second, (m) => m.type === "node-move");
    aliceWs.send(
      JSON.stringify({
        type: "node-move",
        nodeId: "n-1",
        nodeX: 50,
        nodeY: 10,
      }),
    );
    const msg = await nextMessage(bobWs, (m) => m.type === "node-move");
    expect(msg.nodeId).toBe("n-1");
    expect(msg.nodeX).toBe(50);
    expect((await sibling).nodeX).toBe(50);

    const finalPosition = nextMessage(
      bobWs,
      (m) => m.type === "cursor" && m.x === 199,
    );
    for (let i = 0; i < 200; i++)
      aliceWs.send(JSON.stringify({ type: "cursor", x: i, y: 1 }));
    expect((await finalPosition).x).toBe(199);
    aliceWs.close();
    bobWs.close();
  }, 20_000);
});

// ─── helpers ────────────────────────────────────────────────────────────────

function open(ws: WebSocket): Promise<void> {
  return new Promise((resolve, reject) => {
    ws.once("open", resolve);
    ws.once("error", reject);
  });
}

function nextMessage(
  ws: WebSocket,
  filter?: (m: Record<string, unknown>) => boolean,
): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const onMsg = (raw: WebSocket.RawData) => {
      const msg = JSON.parse(raw.toString()) as Record<string, unknown>;
      if (!filter || filter(msg)) {
        ws.off("message", onMsg);
        clearTimeout(timer);
        resolve(msg);
      }
    };
    ws.on("message", onMsg);
    const timer = setTimeout(() => {
      ws.off("message", onMsg);
      reject(new Error("timeout waiting for ws message"));
    }, 5000);
  });
}
