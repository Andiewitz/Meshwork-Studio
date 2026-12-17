import { it, vi, expect } from "vitest";
import request from "supertest";
import express from "express";
import { httpRequestsTotal, aiChatRequestsTotal } from "@server/lib/metrics";
import { registerMetricsRoutes } from "@services/metrics/routes/metrics-routes";
vi.mock("@server/auth", () => ({
  csrfProtect: (
    _req: express.Request,
    _res: express.Response,
    next: express.NextFunction,
  ) => next(),
  requireAuth: (
    req: express.Request,
    _res: express.Response,
    next: express.NextFunction,
  ) => {
    req.user = { isAdmin: true } as typeof req.user;
    next();
  },
}));
vi.mock("@services/metrics/db/storage", () => ({}));
it("serves actual status, endpoint and provider counters", async () => {
  const app = express();
  registerMetricsRoutes(app);
  httpRequestsTotal.labels("GET", "/fixture", "503").inc(2);
  aiChatRequestsTotal.labels("stub", "test", "success").inc(3);
  const { body } = await request(app).get("/api/v1/metrics/live").expect(200);
  expect(body).toMatchObject({
    requests5xx: 2,
    totalRequests: 2,
    aiRequests: 3,
    topEndpoints: [{ count: 2, errors: 2 }],
  });
});
