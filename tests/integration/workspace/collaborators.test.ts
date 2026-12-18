import { beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import request from "supertest";

const mocks = vi.hoisted(() => ({
  getWorkspace: vi.fn(),
  listWorkspaceCollaborators: vi.fn(),
  create: vi.fn(),
  cancel: vi.fn(),
  reply: vi.fn(),
  sent: vi.fn(),
  received: vi.fn(),
  updateWorkspaceCollaboratorPermission: vi.fn(),
  removeWorkspaceCollaborator: vi.fn(),
  lookup: vi.fn(),
  profiles: vi.fn(),
}));
vi.mock("@services/workspace/db/invitations", () => ({
  projectInvitations: mocks,
}));
vi.mock("@services/workspace/db/storage", () => ({ workspaceStorage: mocks }));
vi.mock("@server/auth/internal-client", () => ({
  lookupCollaboratorIdentity: mocks.lookup,
  getCollaboratorProfiles: mocks.profiles,
}));
vi.mock("../../../server/auth", () => ({
  csrfProtect: (_req: unknown, _res: unknown, next: () => void) => next(),
}));
import { registerWorkspaceRoutes } from "@services/workspace/routes/workspace-routes";
function app() {
  const a = express();
  a.use(express.json());
  registerWorkspaceRoutes(a, {
    isAuthenticated: (req, _res, next) => {
      req.user = { id: String(req.headers["x-test-user"]) } as typeof req.user;
      next();
    },
    directAccess: {
      getAccess: async () => ({ status: "available", value: "none" }),
    },
  });
  return a;
}
beforeEach(() => {
  vi.clearAllMocks();
  mocks.getWorkspace.mockResolvedValue({ id: "w", userId: "owner" });
  mocks.listWorkspaceCollaborators.mockResolvedValue([]);
});
describe("workspace collaborator management", () => {
  it("only the owner can invite a verified identity", async () => {
    const a = app();
    const denied = await request(a)
      .post("/api/v1/workspaces/w/collaborators")
      .set("x-test-user", "stranger")
      .send({ email: "u@example.com", permission: "view" });
    expect(denied.status).toBe(403);
    expect(mocks.lookup).not.toHaveBeenCalled();
    mocks.lookup.mockResolvedValueOnce({ user: null });
    const unknown = await request(a)
      .post("/api/v1/workspaces/w/collaborators")
      .set("x-test-user", "owner")
      .send({ email: "u@example.com", permission: "view" });
    expect(unknown.status).toBe(400);
    expect(mocks.create).not.toHaveBeenCalled();
    mocks.lookup.mockResolvedValueOnce({
      user: {
        id: "u",
        email: "u@example.com",
        name: "U",
        profileImageUrl: null,
      },
    });
    mocks.create.mockResolvedValueOnce({
      userId: "u",
      permission: "view",
    });
    const added = await request(a)
      .post("/api/v1/workspaces/w/collaborators")
      .set("x-test-user", "owner")
      .send({ email: "u@example.com", permission: "view" });
    expect(added.status).toBe(201);
    expect(mocks.create).toHaveBeenCalledWith({
      workspaceId: "w",
      userId: "u",
      permission: "view",
      addedBy: "owner",
    });
  });
  it("only the owner can change or remove collaborators", async () => {
    const a = app();
    mocks.listWorkspaceCollaborators.mockResolvedValue([
      { userId: "u", permission: "edit" },
    ]);
    mocks.updateWorkspaceCollaboratorPermission.mockResolvedValue({
      userId: "u",
      permission: "view",
    });
    expect(
      (
        await request(a)
          .patch("/api/v1/workspaces/w/collaborators/u")
          .set("x-test-user", "u")
          .send({ permission: "edit" })
      ).status,
    ).toBe(403);
    expect(
      (
        await request(a)
          .patch("/api/v1/workspaces/w/collaborators/u")
          .set("x-test-user", "owner")
          .send({ permission: "view" })
      ).status,
    ).toBe(200);
    expect(
      (
        await request(a)
          .delete("/api/v1/workspaces/w/collaborators/u")
          .set("x-test-user", "owner")
      ).status,
    ).toBe(204);
    expect(mocks.removeWorkspaceCollaborator).toHaveBeenCalledWith("w", "u");
  });
});
const invite = "4183c981-8061-4bed-a961-17ca7179fda6";
it("defaults invitations to view and rejects duplicate invitations without changing a grant", async () => {
  const a = app();
  mocks.lookup.mockResolvedValue({ user: { id: "guest" } });
  mocks.create.mockResolvedValueOnce({
    userId: "guest",
    permission: "view",
    id: invite,
  });
  const send = () =>
    request(a)
      .post("/api/v1/workspaces/w/collaborators")
      .set("x-test-user", "owner")
      .send({ email: "guest@example.org" });
  expect((await send()).status).toBe(201);
  expect(mocks.create).toHaveBeenCalledWith({
    workspaceId: "w",
    userId: "guest",
    permission: "view",
    addedBy: "owner",
  });
  expect((await send()).status).toBe(409);
  expect(mocks.updateWorkspaceCollaboratorPermission).not.toHaveBeenCalled();
});
it("binds replies to the signed-in recipient and refuses role overrides and stale invitations", async () => {
  const a = app();
  const reply = (body: object) =>
    request(a)
      .post("/api/v1/project-invitations/" + invite)
      .set("x-test-user", "guest")
      .send(body);
  expect((await reply({ decision: "accept", permission: "edit" })).status).toBe(
    400,
  );
  expect(mocks.reply).not.toHaveBeenCalled();
  expect((await reply({ decision: "accept" })).status).toBe(404);
  expect(mocks.reply).toHaveBeenCalledWith(invite, "guest", "accept");
  mocks.reply.mockResolvedValueOnce("w");
  expect((await reply({ decision: "decline" })).status).toBe(204);
});
it("keeps the roster and invitations owner-only", async () => {
  const a = app();
  const path = "/api/v1/workspaces/w";
  for (const id of ["editor", "viewer"]) {
    expect(
      (
        await request(a)
          .get(path + "/collaborators")
          .set("x-test-user", id)
      ).status,
    ).toBe(403);
    expect(
      (
        await request(a)
          .delete(path + "/invitations/" + invite)
          .set("x-test-user", id)
      ).status,
    ).toBe(403);
    expect(
      (
        await request(a)
          .delete(path + "/collaborators/guest")
          .set("x-test-user", id)
      ).status,
    ).toBe(403);
  }
  expect(mocks.cancel).not.toHaveBeenCalled();
  mocks.cancel.mockResolvedValueOnce({ id: invite });
  expect(
    (
      await request(a)
        .delete(path + "/invitations/" + invite)
        .set("x-test-user", "owner")
    ).status,
  ).toBe(204);
  expect(mocks.cancel).toHaveBeenCalledWith(invite, "w", "owner");
});
