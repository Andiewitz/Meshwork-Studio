import { it, expect, vi, afterEach } from "vitest";
import request from "supertest";
import express, { type RequestHandler } from "express";
import { createWorkspaceSummaryReader } from "@services/workspace/public";
import { registerViewLinks } from "@services/canvas/routes/view-links";

const { entries, getCanvas } = vi.hoisted(() => ({
  entries: new Map<string, string>(),
  getCanvas: vi.fn(() =>
    Promise.resolve({ nodes: [], edges: [], revision: 1 }),
  ),
}));
vi.mock("@server/lib/redis", () => ({
  getRedis: () => ({
    get: (key: string) => entries.get(key),
    set: (key: string, value: string) => entries.set(key, value),
    del: (key: string) => entries.delete(key),
  }),
}));
vi.mock("@services/canvas/db/storage", () => ({
  canvasStorage: { getCanvas },
}));
vi.mock("../../../server/auth", () => ({
  csrfProtect: ((_req, _res, next) => next()) as RequestHandler,
}));
afterEach(() => {
  entries.clear();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

function viewer() {
  const app = express();
  app.use(express.json());
  const project = { id: "project", userId: "owner" };
  registerViewLinks(app, {
    isAuthenticated: (req, _res, next) => {
      req.user = { id: req.header("actor") ?? "owner" } as typeof req.user;
      next();
    },
    workspaces: createWorkspaceSummaryReader({
      getWorkspace: () => Promise.resolve(project),
    }),
    directAccess: {
      getAccess: () => Promise.resolve({ status: "available", value: "edit" }),
    },
  });
  return { app, project };
}
const manage = "/api/v1/workspaces/project/view-link";
const view = "/api/v1/view-diagram";
it("enforces expiry even if a stale Redis replica still has both keys", async () => {
  const { app } = viewer();
  const now = vi.spyOn(Date, "now").mockReturnValue(100000000);
  const { body } = await request(app)
    .post(manage)
    .send({ hours: 1 })
    .expect(201);
  expect(body.expiresAt).toBe(103600000);
  expect(JSON.stringify([...entries])).not.toContain(body.token);
  await request(app)
    .post(view)
    .send({ token: body.token })
    .expect(200)
    .expect("Cache-Control", /no-store/);
  now.mockReturnValue(body.expiresAt);
  await request(app).post(view).send({ token: body.token }).expect(404);
  expect(getCanvas).toHaveBeenCalledTimes(1);
});
it("blocks an editor from managing links and rejects stale ownership", async () => {
  const { app, project } = viewer();
  await request(app).post(manage).send({ hours: 0 }).expect(400);
  await request(app)
    .post(manage)
    .set("actor", "editor")
    .send({ hours: 24 })
    .expect(403);
  const { body } = await request(app)
    .post(manage)
    .send({ hours: 168 })
    .expect(201);
  await request(app).delete(manage).set("actor", "editor").expect(403);
  await request(app).get(manage).set("actor", "editor").expect(403);
  project.userId = "other";
  await request(app).post(view).send({ token: body.token }).expect(404);
  expect(getCanvas).not.toHaveBeenCalled();
});
