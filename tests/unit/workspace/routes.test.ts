import { describe, it, expect, vi, beforeEach } from "vitest";
import request from "supertest";
import express from "express";
// We use relative or @server imports properly now
import { registerWorkspaceRoutes } from "@services/workspace/routes";
import { createTeamWorkspaceAccess } from "@services/team/public";
import type { WorkspaceRouteDependencies } from "@services/workspace/dependencies";

// Mock dependencies
const mockGetWorkspace = vi.fn();
const mockUpdateWorkspace = vi.fn();
const mockGetWorkspaces = vi.fn();
const mockDuplicateWorkspace = vi.fn();
const mockGetCollection = vi.fn();
const mockUpdateCollection = vi.fn();

// We mock the storage module directly
vi.mock("@services/workspace/db/storage", () => ({
  workspaceStorage: {
    getWorkspaces: (...args: any[]) => mockGetWorkspaces(...args),
    getWorkspace: (...args: any[]) => mockGetWorkspace(...args),
    updateWorkspace: (...args: any[]) => mockUpdateWorkspace(...args),
    duplicateWorkspaceAndEnqueueCanvasCopy: (...args: any[]) =>
      mockDuplicateWorkspace(...args),
    getCollectionById: (...args: any[]) => mockGetCollection(...args),
    updateCollection: (...args: any[]) => mockUpdateCollection(...args),
  },
  WorkspaceDatabaseStorage: vi.fn(),
}));

vi.mock("@services/workspace/outbox-service", () => ({
  workspaceOutbox: { wake: vi.fn() },
}));

const mockGetWorkspaceRole = vi.fn();
vi.mock("@services/team/db/storage", () => ({
  teamStorage: {
    getWorkspaceRole: (...args: any[]) => mockGetWorkspaceRole(...args),
    canAccessWorkspace: (...args: any[]) => vi.fn()(...args),
  },
  TeamDatabaseStorage: vi.fn(),
}));

// We mock AuthModule for middleware
vi.mock("../../../server/auth", () => ({
  requireAuth: (req: any, res: any, next: any) => {
    if (req.headers["x-test-user-id"]) {
      req.user = { id: req.headers["x-test-user-id"] };
      next();
    } else {
      res.status(401).json({ message: "Not authenticated" });
    }
  },
  optionalAuth: (req: any, _res: any, next: any) => {
    if (req.headers["x-test-user-id"])
      req.user = { id: req.headers["x-test-user-id"] };
    next();
  },
  csrfProtect: (_req: any, _res: any, next: any) => next(),
}));

// Mock CSRF middleware since we don't need real CSRF for route tests
// Mock rate limiter
vi.mock("@server/middleware/rate-limit", () => ({
  apiLimiter: (req: any, res: any, next: any) => next(),
  authLimiter: (req: any, res: any, next: any) => next(),
}));

const setupTestApp = () => {
  const app = express();
  app.use(express.json());

  const mockContext: WorkspaceRouteDependencies = {
    isAuthenticated: (req, res, next) => {
      if (req.headers["x-test-user-id"]) {
        req.user = { id: req.headers["x-test-user-id"] } as typeof req.user;
        next();
      } else {
        res.status(401).json({ message: "Not authenticated" });
      }
    },
    directAccess: {
      getAccess: async (workspaceId, userId) => {
        try {
          const role = await mockGetWorkspaceRole(workspaceId, userId);
          return {
            status: "available",
            value:
              role === "editor"
                ? "edit"
                : role === "viewer"
                  ? "view"
                  : role === "workspace-owner" ||
                      role === "owner" ||
                      role === "admin"
                    ? "owner"
                    : "none",
          };
        } catch (cause) {
          return { status: "unavailable", cause };
        }
      },
    },
  };

  registerWorkspaceRoutes(app, mockContext);
  return app;
};

describe("Workspace route handlers (IDOR & Zod)", () => {
  it("only allows a folder owner to submit a valid update", async () => {
    mockGetCollection.mockResolvedValue({ id: 7, userId: "owner" });
    mockUpdateCollection.mockReset();
    const app = setupTestApp();
    expect(
      (await request(app).put("/api/v1/collections/7").send({ title: "New" }))
        .status,
    ).toBe(401);
    expect(
      (
        await request(app)
          .put("/api/v1/collections/7")
          .set("x-test-user-id", "other")
          .send({ title: "New" })
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .put("/api/v1/collections/7")
          .set("x-test-user-id", "owner")
          .send({ title: "" })
      ).status,
    ).toBe(400);
    expect(mockUpdateCollection).not.toHaveBeenCalled();
    mockUpdateCollection.mockResolvedValue({ id: 7, title: "New" });
    const updated = await request(app)
      .put("/api/v1/collections/7")
      .set("x-test-user-id", "owner")
      .send({ title: "New" });
    expect(updated.status).toBe(200);
    expect(mockUpdateCollection).toHaveBeenCalledWith(7, { title: "New" });
  });
  it("generates a valid duplicate title and rejects invalid supplied titles", async () => {
    mockGetWorkspace.mockResolvedValue({
      id: "1",
      title: "Checkout Service",
      userId: "owner",
      canvasCopyStatus: "ready",
    });
    mockDuplicateWorkspace.mockResolvedValue({
      id: "copy",
      title: "Copy of Checkout",
    });
    const app = setupTestApp();
    const copied = await request(app)
      .post("/api/v1/workspaces/1/duplicate")
      .set("x-test-user-id", "owner")
      .send({});
    expect(copied.status).toBe(201);
    expect(mockDuplicateWorkspace).toHaveBeenCalledWith(
      "1",
      "Copy of Checkout",
      undefined,
    );
    mockDuplicateWorkspace.mockClear();
    const invalid = await request(app)
      .post("/api/v1/workspaces/1/duplicate")
      .set("x-test-user-id", "owner")
      .send({ title: "Bad (Copy)" });
    expect(invalid.status).toBe(400);
    expect(mockDuplicateWorkspace).not.toHaveBeenCalled();
  });
  it("returns a dependency error instead of an empty list when sharing lookup fails", async () => {
    mockGetWorkspaces.mockRejectedValueOnce(new Error("sharing unavailable"));
    const response = await request(setupTestApp())
      .get("/api/v1/workspaces")
      .set("x-test-user-id", "owner");
    expect(response.status).toBe(503);
    expect(response.body).toMatchObject({
      code: "WORKSPACE_LIST_UNAVAILABLE",
      requestId: "unscoped",
    });
    expect(mockGetWorkspaces).toHaveBeenCalledWith("owner", null, "unscoped");
  });

  let app: express.Express;

  beforeEach(() => {
    app = setupTestApp();
    vi.clearAllMocks();
  });

  describe("PUT /api/workspaces/:id (Updating a Workspace)", () => {
    it("should return 403 Forbidden if a User attempts to modify another User s workspace (IDOR)", async () => {
      // Setup the mock database to return a workspace owned by "user_B"
      mockGetWorkspace.mockResolvedValue({
        id: 1,
        title: "Target Workspace",
        userId: "user_B",
      });

      // Role is null because they don't have access
      mockGetWorkspaceRole.mockResolvedValue(null);

      // Simulating a request coming from "user_A"
      const res = await request(app)
        .put("/api/v1/workspaces/1")
        .set("x-test-user-id", "user_A")
        .send({ title: "Hacked Title" });

      expect(res.status).toBe(403);
      expect(res.body.message).toContain("Forbidden");
      expect(mockUpdateWorkspace).not.toHaveBeenCalled();
    });

    it("should return 404 Not Found if workspace doesn't exist", async () => {
      mockGetWorkspace.mockResolvedValue(null);

      const res = await request(app)
        .put("/api/v1/workspaces/999")
        .set("x-test-user-id", "user_A")
        .send({ title: "Hello" });

      expect(res.status).toBe(404);
      expect(res.body.message).toBe("Not found");
    });

    it("should return 400 Bad Request if Zod validation fails (Injection Protection)", async () => {
      mockGetWorkspace.mockResolvedValue({
        id: 1,
        title: "My Workspace",
        userId: "user_A",
      });
      mockGetWorkspaceRole.mockResolvedValue("workspace-owner");

      // Sending a title that is longer than 16 chars (violating schema limits)
      // or attempting to inject weird fields.
      const res = await request(app)
        .put("/api/v1/workspaces/1")
        .set("x-test-user-id", "user_A")
        .send({ title: "ThisTitleIsWayTooLongForTheDatabaseLimit" });

      expect(res.status).toBe(400);
      // It should throw a Zod error message instead of crashing
      expect(res.body.message).toContain("Title must be 16");
      expect(mockUpdateWorkspace).not.toHaveBeenCalled();
    });

    it("should successfully update workspace if user is owner and payload is valid", async () => {
      mockGetWorkspace.mockResolvedValue({
        id: 1,
        title: "Old Title",
        userId: "user_A",
      });
      mockGetWorkspaceRole.mockResolvedValue("workspace-owner");

      mockUpdateWorkspace.mockResolvedValue({
        id: 1,
        title: "New Title",
        userId: "user_A",
      });

      const res = await request(app)
        .put("/api/v1/workspaces/1")
        .set("x-test-user-id", "user_A")
        .send({ title: "New Title" });

      expect(res.status).toBe(200);
      expect(res.body.title).toBe("New Title");
      expect(mockUpdateWorkspace).toHaveBeenCalledWith("1", {
        title: "New Title",
      });
    });

    it("should successfully toggle favorite status if user is owner", async () => {
      mockGetWorkspace.mockResolvedValue({
        id: "1",
        userId: "user-123",
        title: "My Workspace",
        isFavorite: false,
      });

      mockGetWorkspaceRole.mockResolvedValue("owner");

      mockUpdateWorkspace.mockResolvedValue({
        id: "1",
        userId: "user-123",
        title: "My Workspace",
        isFavorite: true,
      });

      const res = await request(app)
        .put("/api/v1/workspaces/1")
        .set("x-test-user-id", "user-123")
        .send({ isFavorite: true });

      expect(res.status).toBe(200);
      expect(res.body.isFavorite).toBe(true);
      expect(mockUpdateWorkspace).toHaveBeenCalledWith("1", {
        isFavorite: true,
      });
    });
  });
});
