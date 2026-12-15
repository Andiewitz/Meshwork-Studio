import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import request from "supertest";
import express from "express";
import type { WorkspaceRole } from "@shared/permissions";
import { createWorkspaceSummaryReader } from "@services/workspace/public";
import { createTeamWorkspaceAccess } from "@services/team/public";
import type { CanvasRouteDependencies } from "@services/canvas/dependencies";

/**
 * Authorization matrix: proves the post-refactor route guards behave exactly
 * as before for every role — i.e. users NEVER get a 403 on their own data,
 * strangers never get in, viewers can read but not write.
 */

// ─── shared mock fabric ─────────────────────────────────────────────────────

const OWNER = "owner-1";
const EDITOR = "editor-1";
const VIEWER = "viewer-1";
const STRANGER = "stranger-1";
const WS_ID = "ws-1";

function makeRoleMock(
  roleByUser: Record<string, WorkspaceRole | null>,
  ownerOfWs: string,
  ownershipMirrorAvailable = true,
) {
  return {
    // Signatures per teamStorage interface:
    //   getWorkspaceRole(workspaceId, userId)
    //   canAccessWorkspace(userId, workspaceId)
    getWorkspaceRole: vi.fn(async (_wsId: string, userId: string) => {
      if (ownershipMirrorAvailable && userId === ownerOfWs)
        return "workspace-owner" as const;
      return roleByUser[userId] ?? null;
    }),
    canAccessWorkspace: vi.fn(async (userId: string, _wsId: string) => {
      if (ownershipMirrorAvailable && userId === ownerOfWs) return true;
      return Boolean(roleByUser[userId]);
    }),
  };
}

vi.mock("@services/team/db/storage", () => ({
  teamStorage: {},
  TeamDatabaseStorage: vi.fn(),
}));

// ─── workspace service ──────────────────────────────────────────────────────

const wsRows: Record<string, { id: string; title: string; userId: string }> =
  {};
const updateCalls: string[] = [];

vi.mock("@services/workspace/db/storage", () => ({
  workspaceStorage: {
    getWorkspace: vi.fn(async (id: string) => wsRows[id] ?? null),
    updateWorkspace: vi.fn(
      async (_id: string, data: Record<string, unknown>) => {
        updateCalls.push(JSON.stringify(data));
        return { id: _id, ...data };
      },
    ),
    getWorkspacesByUserId: vi.fn(async () => Object.values(wsRows)),
    createWorkspace: vi.fn(async (data: Record<string, unknown>) => ({
      id: "new-ws",
      ...data,
    })),
    deleteWorkspace: vi.fn(async () => undefined),
    duplicateWorkspace: vi.fn(async () => ({ id: "dup" })),
  },
  WorkspaceDatabaseStorage: vi.fn(),
}));

// ─── canvas service ────────────────────────────────────────────────────────

const canvasState: Record<string, { nodes: unknown[]; edges: unknown[] }> = {};

vi.mock("@services/canvas/db/storage", () => ({
  canvasStorage: {
    getCanvas: vi.fn(async () => ({ nodes: [], edges: [], revision: 0 })),
    getNodes: vi.fn(async () => []),
    getEdges: vi.fn(async () => []),
    getCanvasRevision: vi.fn(async () => 0),
    syncCanvas: vi.fn(
      async (id: string, nodes: unknown[], edges: unknown[]) => {
        canvasState[id] = { nodes, edges };
      },
    ),
  },
  CanvasDatabaseStorage: vi.fn(),
}));

// ─── auth stub keyed by x-test-user-id ─────────────────────────────────────

vi.mock("../../../server/auth", async () => {
  const actual = await vi.importActual<typeof import("../../../server/auth")>(
    "../../../server/auth",
  );
  return {
    ...actual,
    requireAuth: (req: any, res: any, next: any) => {
      const id = req.headers["x-test-user-id"];
      if (!id)
        return res
          .status(401)
          .json({ code: "UNAUTHENTICATED", message: "no user" });
      req.user = { id };
      req.auth = { userId: id, sessionId: "test", user: { id } };
      next();
    },
    optionalAuth: (req: any, _res: any, next: any) => {
      const id = req.headers["x-test-user-id"];
      if (id) req.user = { id };
      next();
    },
    csrfProtect: (_req: any, _res: any, next: any) => next(),
  };
});

vi.mock("@server/middleware/rate-limit", () => ({
  apiLimiter: (_r: any, _s: any, n: any) => n(),
  authLimiter: (_r: any, _s: any, n: any) => n(),
}));

// ─── build one app with both services mounted ──────────────────────────────

async function buildApp(
  roles: Record<string, WorkspaceRole | null>,
  ownershipMirrorAvailable = true,
  directRoles: Record<string, "owner" | "edit" | "view" | "none"> = {},
) {
  const teamMock = makeRoleMock(roles, OWNER, ownershipMirrorAvailable);
  const [{ registerWorkspaceRoutes }, { registerCanvasRoutes }, wsMod] =
    await Promise.all([
      import("@services/workspace/routes"),
      import("@services/canvas/routes/canvas-routes"),
      import("@services/workspace/db/storage"),
    ]);

  const app = express();
  app.use(express.json());
  const context: CanvasRouteDependencies = {
    isAuthenticated: (req, res, next) => {
      const id = req.headers["x-test-user-id"];
      if (!id)
        return res
          .status(401)
          .json({ code: "UNAUTHENTICATED", message: "no user" });
      req.user = { id } as typeof req.user;
      next();
    },
    directAccess: {
      getAccess: async (_workspaceId, userId) => ({
        status: "available",
        value:
          directRoles[userId] ??
          (roles[userId] === "editor"
            ? "edit"
            : roles[userId] === "viewer"
              ? "view"
              : roles[userId]
                ? "owner"
                : "none"),
      }),
    },
    workspaces: createWorkspaceSummaryReader(wsMod.workspaceStorage),
  };

  registerWorkspaceRoutes(app, context);
  registerCanvasRoutes(app, context);
  return app;
}

describe("authorization matrix — no 403 on your own data", () => {
  let app: express.Express;

  beforeEach(() => {
    vi.clearAllMocks();
    // Seed: WS_ID owned by OWNER, shared with editor+viewer.
    wsRows[WS_ID] = { id: WS_ID, title: "Shared", userId: OWNER };
    updateCalls.length = 0;
    delete canvasState[WS_ID];
  });

  afterEach(() => vi.unstubAllEnvs());

  it("returns the editor role for direct collaborators and denies strangers", async () => {
    app = await buildApp({}, false, { [EDITOR]: "edit", [VIEWER]: "view" });
    for (const [id, role] of [
      [OWNER, "workspace-owner"],
      [EDITOR, "editor"],
      [VIEWER, "viewer"],
    ]) {
      const response = await request(app)
        .get(`/api/v1/workspaces/${WS_ID}/role`)
        .set("x-test-user-id", id);
      expect(response.status).toBe(200);
      expect(response.body.role).toBe(role);
    }
    expect(
      (
        await request(app)
          .get(`/api/v1/workspaces/${WS_ID}/role`)
          .set("x-test-user-id", STRANGER)
      ).status,
    ).toBe(403);
    expect(
      (await request(app).get(`/api/v1/workspaces/${WS_ID}/role`)).status,
    ).toBe(401);
    expect(
      (
        await request(app)
          .get("/api/v1/workspaces/missing/role")
          .set("x-test-user-id", OWNER)
      ).status,
    ).toBe(404);
  });

  it("ignores Team-only shares after cutover while retaining direct shares", async () => {
    app = await buildApp({ [STRANGER]: "editor" }, false, {
      [VIEWER]: "view",
      [STRANGER]: "none",
    });
    expect(
      (
        await request(app)
          .get(`/api/v1/workspaces/${WS_ID}`)
          .set("x-test-user-id", STRANGER)
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .get(`/api/v1/workspaces/${WS_ID}/canvas`)
          .set("x-test-user-id", STRANGER)
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .get(`/api/v1/workspaces/${WS_ID}`)
          .set("x-test-user-id", VIEWER)
      ).status,
    ).toBe(200);
    expect(
      (
        await request(app)
          .get(`/api/v1/workspaces/${WS_ID}`)
          .set("x-test-user-id", OWNER)
      ).status,
    ).toBe(200);
  });

  it("direct workspace collaborators have consistent Workspace and Canvas read/write access", async () => {
    app = await buildApp({}, false, { [EDITOR]: "edit", [VIEWER]: "view" });
    for (const path of [
      `/api/v1/workspaces/${WS_ID}`,
      `/api/v1/workspaces/${WS_ID}/canvas`,
    ]) {
      expect(
        (await request(app).get(path).set("x-test-user-id", VIEWER)).status,
      ).toBe(200);
      expect(
        (await request(app).get(path).set("x-test-user-id", STRANGER)).status,
      ).toBe(403);
    }
    expect(
      (
        await request(app)
          .put(`/api/v1/workspaces/${WS_ID}`)
          .set("x-test-user-id", VIEWER)
          .send({ title: "read only" })
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .put(`/api/v1/workspaces/${WS_ID}`)
          .set("x-test-user-id", EDITOR)
          .send({ title: "edited" })
      ).status,
    ).toBe(200);
    expect(
      (
        await request(app)
          .post(`/api/v1/workspaces/${WS_ID}/canvas`)
          .set("x-test-user-id", VIEWER)
          .send({ nodes: [], edges: [], baseRevision: 0 })
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .post(`/api/v1/workspaces/${WS_ID}/canvas`)
          .set("x-test-user-id", EDITOR)
          .send({ nodes: [], edges: [], baseRevision: 0 })
      ).status,
    ).toBe(200);
  });

  it("owner_reads_own_workspace → 200", async () => {
    app = await buildApp({
      EDITOR: "editor",
      VIEWER: "viewer",
      STRANGER: null,
    });
    const res = await request(app)
      .get(`/api/v1/workspaces/${WS_ID}`)
      .set("x-test-user-id", OWNER);
    expect(res.status).toBe(200);
    expect(res.body.id).toBe(WS_ID);
  });

  it("stranger_gets_403_not_500_on_foreign_workspace_read", async () => {
    app = await buildApp({ VIEWER: "viewer" });
    const res = await request(app)
      .get(`/api/v1/workspaces/${WS_ID}`)
      .set("x-test-user-id", STRANGER);
    expect([403, 404]).toContain(res.status); // never 200, never 500
  });

  it("owner_updates_own_workspace → 200 and write lands", async () => {
    app = await buildApp({});
    const res = await request(app)
      .put(`/api/v1/workspaces/${WS_ID}`)
      .set("x-test-user-id", OWNER)
      .send({ title: "renamed" });
    expect(res.status).toBe(200);
    expect(updateCalls.length).toBe(1);
  });

  it("owner_can_save_canvas_when_the_team_ownership_mirror_is_unavailable", async () => {
    app = await buildApp({}, false);
    const response = await request(app)
      .post(`/api/v1/workspaces/${WS_ID}/canvas`)
      .set("x-test-user-id", OWNER)
      .send({ nodes: [], edges: [], baseRevision: 0 });

    expect(response.status).toBe(200);
    expect(canvasState[WS_ID]).toEqual({ nodes: [], edges: [] });
  });

  it("owner_can_read_and_update_a_workspace_when_the_team_ownership_mirror_is_unavailable", async () => {
    app = await buildApp({}, false);

    const read = await request(app)
      .get(`/api/v1/workspaces/${WS_ID}`)
      .set("x-test-user-id", OWNER);
    expect(read.status).toBe(200);

    const update = await request(app)
      .put(`/api/v1/workspaces/${WS_ID}`)
      .set("x-test-user-id", OWNER)
      .send({ title: "renamed" });
    expect(update.status).toBe(200);
    expect(updateCalls).toHaveLength(1);
  });

  it("viewer_can_read_but_cannot_write_shared_workspace", async () => {
    app = await buildApp({ [EDITOR]: "editor", [VIEWER]: "viewer" });

    const read = await request(app)
      .get(`/api/v1/workspaces/${WS_ID}`)
      .set("x-test-user-id", VIEWER);
    expect(read.status).toBe(200);

    const write = await request(app)
      .put(`/api/v1/workspaces/${WS_ID}`)
      .set("x-test-user-id", VIEWER)
      .send({ title: "viewer-edit" });
    expect(write.status).toBe(403);
    expect(updateCalls.length).toBe(0);
  });

  it("canvas: viewer_reads_ok_and_is_blocked_from_syncing; editor_syncs_fine", async () => {
    app = await buildApp({ [EDITOR]: "editor", [VIEWER]: "viewer" });

    const read = await request(app)
      .get(`/api/v1/workspaces/${WS_ID}/canvas`)
      .set("x-test-user-id", VIEWER);
    expect(read.status).toBe(200);
    expect(read.body).toEqual({ nodes: [], edges: [], revision: 0 });

    const viewerSync = await request(app)
      .post(`/api/v1/workspaces/${WS_ID}/canvas`)
      .set("x-test-user-id", VIEWER)
      .send({ nodes: [], edges: [], baseRevision: 0 });
    expect(viewerSync.status).toBe(403);
    expect(canvasState[WS_ID]).toBeUndefined();

    const editorSync = await request(app)
      .post(`/api/v1/workspaces/${WS_ID}/canvas`)
      .set("x-test-user-id", EDITOR)
      .send({
        nodes: [
          {
            id: "n1",
            type: "server",
            position: { x: 0, y: 0 },
            data: { label: "Editor server" },
          },
        ],
        edges: [],
        baseRevision: 0,
      });
    expect(editorSync.status).toBe(200);
    expect(canvasState[WS_ID]?.nodes).toHaveLength(1);
  });

  it("unauthenticated_requests_are_401_across_the_board", async () => {
    app = await buildApp({});
    const read = await request(app).get(`/api/v1/workspaces/${WS_ID}`);
    const write = await request(app)
      .post(`/api/v1/workspaces/${WS_ID}/canvas`)
      .send({ nodes: [], edges: [], baseRevision: 0 });
    expect(read.status).toBe(401);
    expect(write.status).toBe(401);
  });
});
