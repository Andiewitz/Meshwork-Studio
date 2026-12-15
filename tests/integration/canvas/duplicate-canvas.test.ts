import { describe, expect, it, vi, beforeEach } from "vitest";
import request from "supertest";
import express from "express";
import { requestIdMiddleware } from "@server/middleware/request-id";
import { createWorkspaceSummaryReader } from "@services/workspace/public";
import type { CanvasRouteDependencies } from "@services/canvas/dependencies";
import type { WorkspaceAccess } from "@shared/schema/workspace-contract";

const { duplicateCanvas, invalidateCanvas } = vi.hoisted(() => ({
  duplicateCanvas: vi.fn(async (_from: string, _to: string) => {}),
  invalidateCanvas: vi.fn(async (_workspaceId: string) => {}),
}));

vi.mock("@services/canvas/db/storage", () => ({
  canvasStorage: {
    duplicateCanvas,
    getCanvas: vi.fn(async () => ({ nodes: [], edges: [], revision: 1 })),
    getCanvasRevision: vi.fn(async () => 1),
    syncCanvas: vi.fn(async () => 2),
  },
}));

vi.mock("@services/canvas/cache", async () => {
  const actual = await vi.importActual<typeof import("@services/canvas/cache")>(
    "@services/canvas/cache",
  );
  return { ...actual, invalidateCanvas };
});

vi.mock("../../../server/auth", async () => {
  const actual = await vi.importActual<typeof import("../../../server/auth")>(
    "../../../server/auth",
  );
  return {
    ...actual,
    csrfProtect: (_req: any, _res: any, next: any) => next(),
  };
});

const workspaces = new Map<string, { id: string; userId: string }>([
  ["src-ws", { id: "src-ws", userId: "user-1" }],
  ["dest-ws", { id: "dest-ws", userId: "user-1" }],
  ["other-dest", { id: "other-dest", userId: "user-2" }],
  ["shared-src", { id: "shared-src", userId: "user-2" }],
]);

const workspaceStorage = {
  getWorkspace: vi.fn(async (id: string) => workspaces.get(id) ?? null),
};

async function buildApp(access: WorkspaceAccess = "none") {
  const { registerCanvasRoutes } =
    await import("@services/canvas/routes/canvas-routes");
  const app = express();
  app.use(requestIdMiddleware);
  app.use(express.json({ limit: "5mb" }));
  const context: CanvasRouteDependencies = {
    isAuthenticated: (req, _res, next) => {
      req.user = { id: "user-1" } as typeof req.user;
      next();
    },
    workspaces: createWorkspaceSummaryReader(workspaceStorage),
    directAccess: {
      getAccess: async () => ({ status: "available", value: access }),
    },
  };
  registerCanvasRoutes(app, context);
  return app;
}

describe("POST /api/v1/workspaces/:id/duplicate-canvas", () => {
  beforeEach(() => vi.clearAllMocks());

  it("400s a body without a usable destination workspace id", async () => {
    const app = await buildApp();
    for (const body of [
      {},
      { toWorkspaceId: "" },
      { toWorkspaceId: 42 },
      { toWorkspaceId: null },
      { toWorkspace: "dest-ws" },
      [],
    ]) {
      const res = await request(app)
        .post("/api/v1/workspaces/src-ws/duplicate-canvas")
        .send(body);

      expect(res.status).toBe(400);
      expect(res.body.code).toBe("VALIDATION_FAILED");
      expect(res.body.message).toBe("toWorkspaceId is required");
      expect(res.body.requestId).toMatch(/^req-[0-9a-f]{24}$/);
    }
    expect(duplicateCanvas).not.toHaveBeenCalled();
    expect(invalidateCanvas).not.toHaveBeenCalled();
  });

  it("copies into an owned destination and invalidates only that destination", async () => {
    const app = await buildApp();
    const res = await request(app)
      .post("/api/v1/workspaces/src-ws/duplicate-canvas")
      .set("Idempotency-Key", "copy1")
      .send({ toWorkspaceId: "dest-ws", baseRevision: 1 });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true });
    expect(duplicateCanvas.mock.calls).toEqual([
      ["src-ws", "dest-ws", "direct:copy1", { expectedRevision: 1 }],
    ]);
    expect(invalidateCanvas.mock.calls).toEqual([["dest-ws"]]);
  });

  it("403s a destination owned by another user without copying", async () => {
    const app = await buildApp();
    const res = await request(app)
      .post("/api/v1/workspaces/src-ws/duplicate-canvas")
      .send({ toWorkspaceId: "other-dest" });

    expect(res.status).toBe(403);
    expect(res.body.code).toBe("FORBIDDEN");
    expect(res.body.message).toBe("Cannot write to destination workspace");
    expect(duplicateCanvas).not.toHaveBeenCalled();
  });

  it("403s a destination workspace that does not exist", async () => {
    const app = await buildApp();
    const res = await request(app)
      .post("/api/v1/workspaces/src-ws/duplicate-canvas")
      .send({ toWorkspaceId: "ghost-ws" });

    expect(res.status).toBe(403);
    expect(res.body.code).toBe("FORBIDDEN");
    expect(duplicateCanvas).not.toHaveBeenCalled();
  });

  it("403s a source workspace the caller may only view", async () => {
    const app = await buildApp("view");
    const res = await request(app)
      .post("/api/v1/workspaces/shared-src/duplicate-canvas")
      .send({ toWorkspaceId: "dest-ws" });

    expect(res.status).toBe(403);
    expect(res.body.code).toBe("FORBIDDEN");
    expect(res.body.message).toBe(
      "Forbidden: Insufficient permissions to duplicate canvas",
    );
    expect(duplicateCanvas).not.toHaveBeenCalled();
  });

  it("validates the destination before touching either workspace", async () => {
    const app = await buildApp();
    const res = await request(app)
      .post("/api/v1/workspaces/ghost-src/duplicate-canvas")
      .send({});

    expect(res.status).toBe(400);
    expect(res.body.code).toBe("VALIDATION_FAILED");
    expect(workspaceStorage.getWorkspace).not.toHaveBeenCalled();
  });
});
