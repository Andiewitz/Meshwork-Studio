import { describe, expect, it, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";
import type { RunReaders } from "@services/ai/dependencies";
import type { WorkspaceAccess } from "@shared/schema/workspace-contract";
import { createAIRoutes } from "@services/ai/routes/ai-routes";
import { resolveProviderForRequest } from "@services/ai/resolver";
import { searchMemories } from "@services/ai/db/storage";

vi.mock("@services/ai/db/storage", () => ({ searchMemories: vi.fn() }));
vi.mock("@services/ai/resolver", () => ({
  resolveProviderForRequest: vi.fn(),
}));
vi.mock("../../../server/auth", () => ({
  csrfProtect: (
    _req: express.Request,
    res: express.Response,
    next: express.NextFunction,
  ) => (_req.get("x-test-csrf") ? next() : res.sendStatus(403)),
}));

const url = "/workspaces/studio/runs/resolve";
const ref = {
  id: "plan-a",
  kind: "plan" as const,
  revision: "2026-01-01T00:00:00.000Z",
};
const input = {
  intent: "propose",
  baseRevision: 3,
  sources: [ref],
  selection: { nodeIds: ["api"], edgeIds: ["post"] },
};
function setup(role: WorkspaceAccess = "owner") {
  const eligible = vi.fn<RunReaders["eligible"]>().mockResolvedValue(true);
  const getAccessVersion = vi
    .fn<NonNullable<RunReaders["directAccess"]["getAccessVersion"]>>()
    .mockResolvedValue({
      status: "available",
      value: { access: role, epoch: role === "none" ? null : "1" },
    });
  const source = vi
    .fn<RunReaders["source"]>()
    .mockResolvedValue({
      ...ref,
      visibility: "workspace",
      workspaceId: "studio",
    });
  const canvas = vi
    .fn<RunReaders["canvas"]>()
    .mockResolvedValue({
      revision: 3,
      nodes: [{ id: "api" }],
      edges: [{ id: "post" }],
    });
  const readers: RunReaders = {
    eligible,
    source,
    canvas,
    directAccess: { getAccess: vi.fn(), getAccessVersion },
    workspaces: {
      lookup: async () => ({
        status: "found",
        value: { id: "studio", userId: "owner" },
      }),
    },
  };
  const app = express();
  app.use(express.json());
  app.use(
    createAIRoutes({
      runs: readers,
      isAuthenticated(req, res, next) {
        if (!req.get("x-test-session")) return res.sendStatus(401);
        req.user = { id: role } as typeof req.user;
        next();
      },
    }),
  );
  const post = (body: unknown = input) =>
    request(app)
      .post(url)
      .set("x-test-session", "yes")
      .set("x-test-csrf", "yes")
      .send(body as object);
  return { app, post, eligible, getAccessVersion, source, canvas };
}

describe("Cleo workspace run authorization", () => {
  beforeEach(() => vi.clearAllMocks());

  it.each(["owner", "edit"] as const)(
    "resolves a scoped proposal for %s without returning graph fields",
    async (role) => {
      const { post, source, getAccessVersion } = setup(role);
      const response = await post().expect(200);
      expect(response.headers["cache-control"]).toBe("no-store");
      expect(response.body).toEqual({
        workspaceId: "studio",
        intent: "propose",
        revision: 3,
        sources: [ref],
      });
      expect(source).toHaveBeenCalledWith("studio", ref);
      expect(getAccessVersion).toHaveBeenCalledTimes(2);
      expect(getAccessVersion).toHaveBeenCalledWith("studio", role);
    },
  );

  it("limits viewers to read-only intents", async () => {
    const { post, canvas, source } = setup("view");
    await post().expect(403);
    expect(canvas).not.toHaveBeenCalled();
    expect(source).not.toHaveBeenCalled();
    await post({ ...input, intent: "explain", sources: [] }).expect(200);
    expect(source).not.toHaveBeenCalled();
  });

  it("checks session, CSRF and the strict request before any readers", async () => {
    const { post, app, eligible } = setup();
    await request(app).post(url).send(input).expect(401);
    await request(app)
      .post(url)
      .set("x-test-session", "yes")
      .send(input)
      .expect(403);
    for (const extra of [
      { role: "owner" },
      { userId: "other" },
      { tools: [] },
      { messages: [] },
      { sources: Array(9).fill(ref) },
    ])
      await post({ ...input, ...extra }).expect(400);
    expect(eligible).not.toHaveBeenCalled();
  });

  it("denies suspended and removed users before reading project data", async () => {
    const suspended = setup();
    suspended.eligible.mockResolvedValue(false);
    const removed = setup("none");
    for (const test of [suspended, removed]) {
      await test.post().expect(403);
      expect(test.canvas).not.toHaveBeenCalled();
      expect(test.source).not.toHaveBeenCalled();
    }
    expect(suspended.getAccessVersion).not.toHaveBeenCalled();
    expect(resolveProviderForRequest).not.toHaveBeenCalled();
    expect(searchMemories).not.toHaveBeenCalled();
  });

  it("rejects cross-project, forged, private, missing and stale references uniformly", async () => {
    const { source, post, canvas } = setup("edit");
    const evidence = {
      kind: "evidence" as const,
      id: "chunk",
      revision: "sha",
    };
    const grant = {
      ...evidence,
      workspaceId: "studio",
      visibility: "workspace" as const,
    };
    for (const bad of [
      { ...grant, workspaceId: "other" },
      { ...grant, id: "another" },
      { ...grant, revision: "older" },
      { ...grant, visibility: "private" as const, userId: "another" },
      null,
    ]) {
      source.mockResolvedValueOnce(bad);
      const response = await post({ ...input, sources: [evidence] }).expect(
        403,
      );
      expect(response.body.code).toBe("FORBIDDEN");
      expect(JSON.stringify(response.body)).not.toContain("chunk");
    }
    expect(canvas).not.toHaveBeenCalled();
    expect(resolveProviderForRequest).not.toHaveBeenCalled();
    expect(searchMemories).not.toHaveBeenCalled();
  });

  it("detects membership changes during resolution, even after the same role was restored", async () => {
    const { getAccessVersion, post } = setup("edit");
    getAccessVersion.mockResolvedValueOnce({
      status: "available",
      value: { access: "edit", epoch: "0" },
    });
    await post().expect(403);
  });

  it("rejects stale revisions and unrecognized selections", async () => {
    const { post } = setup();
    await post({ ...input, baseRevision: 2 }).expect(409);
    await post({
      ...input,
      selection: { nodeIds: [], edgeIds: ["gone"] },
    }).expect(409);
  });

  it("distinguishes an unavailable reader from a denial and hides private errors", async () => {
    const { getAccessVersion, post } = setup();
    getAccessVersion.mockResolvedValue({
      status: "unavailable",
      cause: new Error("private detail"),
    });
    const response = await post().expect(503);
    expect(response.text).not.toContain("private detail");
    expect(resolveProviderForRequest).not.toHaveBeenCalled();
  });
});
