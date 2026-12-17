import { describe, expect, it, vi, beforeEach } from "vitest";
import request from "supertest";
import express from "express";
import cookieParser from "cookie-parser";
import { requestIdMiddleware } from "@server/middleware/request-id";
import { InternalCallError } from "@server/lib/internal";
import { metricsMiddleware } from "@server/middleware/metrics-middleware";
import { metricsRegistry } from "@server/lib/metrics";

const { searchAudit, cleanupOldSnapshots } = vi.hoisted(() => ({
  searchAudit: vi.fn(),
  cleanupOldSnapshots: vi.fn(async () => 0),
}));
vi.mock("@server/auth/internal-client", () => ({
  searchIdentityAudit: searchAudit,
}));

vi.mock("@services/metrics/db/storage", () => ({
  getMetricsHistory: vi.fn(async () => []),
  getMetricsSummary: vi.fn(async () => ({ totalRequests: 1 })),
  cleanupOldSnapshots,
}));

vi.mock("../../../server/auth", async () => {
  const actual = await vi.importActual<typeof import("../../../server/auth")>(
    "../../../server/auth",
  );
  return {
    ...actual,
    csrfProtect: actual.csrfProtect,
    // metricsRoutes imports requireAuth directly (not via registry);
    // read the per-app flag so parallel apps don't share state.
    requireAuth: (req: any, res: any, next: any) => {
      const flag = req.app.get("testAdmin");
      if (flag === undefined) return res.status(401).json({ message: "nope" });
      req.user = { id: "u1", isAdmin: flag };
      next();
    },
  };
});

async function buildApp(isAdmin: boolean | undefined) {
  const { registerMetricsRoutes } =
    await import("@services/metrics/routes/metrics-routes");
  const app = express();
  app.set("testAdmin", isAdmin);
  app.use(requestIdMiddleware);
  app.use(express.json());
  app.use(cookieParser());
  app.use(metricsMiddleware);
  registerMetricsRoutes(app);
  app.get("/__metrics-fixture/ok", (_req, res) => res.sendStatus(204));
  app.get("/__metrics-fixture/client-error", (_req, res) =>
    res.sendStatus(422),
  );
  app.get("/__metrics-fixture/server-error", (_req, res) =>
    res.sendStatus(503),
  );
  return app;
}

describe("admin metrics surface (lockdown: admins only, JSON not text)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    searchAudit.mockReset();
    cleanupOldSnapshots.mockClear();
    metricsRegistry.resetMetrics();
  });

  it("live aggregates serve JSON with error split + uptime, no exposition text", async () => {
    const app = await buildApp(true);
    await request(app).get("/__metrics-fixture/ok").expect(204);
    await request(app).get("/__metrics-fixture/client-error").expect(422);
    await request(app).get("/__metrics-fixture/server-error").expect(503);
    const measured = await request(app).get("/api/v1/metrics/live");
    expect(measured.status).toBe(200);
    const endpointCounts = Object.fromEntries(
      measured.body.topEndpoints
        .filter((entry: { route: string }) =>
          entry.route.includes("/__metrics-fixture/"),
        )
        .map((entry: { route: string; count: number; errors: number }) => [
          entry.route,
          entry,
        ]),
    );
    expect(endpointCounts).toEqual({
      "GET /__metrics-fixture/ok 204": {
        route: "GET /__metrics-fixture/ok 204",
        count: 1,
        errors: 0,
      },
      "GET /__metrics-fixture/client-error 422": {
        route: "GET /__metrics-fixture/client-error 422",
        count: 1,
        errors: 0,
      },
      "GET /__metrics-fixture/server-error 503": {
        route: "GET /__metrics-fixture/server-error 503",
        count: 1,
        errors: 1,
      },
    });
    expect(measured.body.requests2xx).toBe(1);
    expect(measured.body.requests4xx).toBe(1);
    expect(measured.body.requests5xx).toBe(1);
    expect(measured.body.totalRequests).toBe(3);
    expect(measured.body.startedAt).toEqual(expect.any(String));
    expect(JSON.stringify(measured.body)).not.toContain("# HELP");
  });

  it("non-admins get 404 (route existence hidden), anonymous 401", async () => {
    const userApp = await buildApp(false);
    const anonApp = await buildApp(undefined);
    expect((await request(userApp).get("/api/v1/metrics/live")).status).toBe(
      404,
    );
    expect((await request(userApp).get("/api/v1/metrics/summary")).status).toBe(
      404,
    );
    expect((await request(anonApp).get("/api/v1/metrics/live")).status).toBe(
      401,
    );
  });

  it("requires CSRF validation before the destructive cleanup action", async () => {
    const app = await buildApp(true);
    const denied = await request(app).post("/api/v1/metrics/cleanup");
    expect(denied.status).toBe(403);
    expect(denied.body.code).toBe("CSRF_REJECTED");
    expect(cleanupOldSnapshots).not.toHaveBeenCalled();

    const accepted = await request(app)
      .post("/api/v1/metrics/cleanup")
      .set("Origin", "http://localhost:5000")
      .set("Host", "localhost:5000")
      .set("Cookie", "meshwork_csrf=csrf-test")
      .set("X-CSRF-Token", "csrf-test");
    expect(accepted.status).toBe(200);
    expect(cleanupOldSnapshots).toHaveBeenCalledWith(7);
  });

  it("audit-lookup validates input and returns 503 when Go is unavailable", async () => {
    const app = await buildApp(true);
    const bad = await request(app).get(
      "/api/v1/metrics/audit-lookup?requestId=***",
    );
    expect(bad.status).toBe(400);
    expect(bad.body.code).toBe("VALIDATION_FAILED");
    expect(searchAudit).not.toHaveBeenCalled();
    searchAudit.mockRejectedValue(new InternalCallError("auth", "http", 401));
    const res = await request(app).get(
      "/api/v1/metrics/audit-lookup?requestId=7c77",
    );
    expect(res.status).toBe(503);
    expect(res.body.code).toBe("AUDIT_UNAVAILABLE");
    expect(searchAudit).toHaveBeenCalledWith("7c77", {
      requestId: res.body.requestId,
    });
  });

  it("preserves a valid empty audit search as a successful result", async () => {
    searchAudit.mockResolvedValue({ hits: [] });
    const res = await request(await buildApp(true))
      .get("/api/v1/metrics/audit-lookup?requestId=7c77")
      .set("X-Request-Id", "aabb-ccdd");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ hits: [], requestId: "aabb-ccdd" });
  });
});
