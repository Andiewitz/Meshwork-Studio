import { artifactCommand, type ArtifactCommand } from "./shared/artifacts";
import { timingSafeEqual } from "node:crypto";
import type { Express } from "express";
import { z } from "zod";
import { csrfProtect, requireAuth } from "./auth";
import { getCollaboratorProfiles } from "./auth/internal-client";
import { canvasSnapshotSyncSchema } from "./shared/canvas";

interface Bridge {
  artifact?: (
    input: ArtifactCommand,
    assistant: string,
    owner: string,
  ) => Promise<unknown>;
  evidence?: (project: string, query: string, id?: string) => Promise<unknown>;
  projects: (owner: string) => Promise<unknown>;
  get: (
    project: string,
  ) => Promise<
    | { title: string; userId: string | null; canvasCopyStatus?: string | null }
    | undefined
  >;
  access: (project: string, owner: string) => Promise<string>;
  create: (
    project: string,
    owner: string,
    title: string,
    save: () => Promise<number>,
  ) => Promise<number>;
  read: (project: string) => Promise<unknown>;
  save: (
    project: string,
    graph: z.infer<typeof canvasSnapshotSyncSchema>,
  ) => Promise<number | null>;
  notify: (
    project: string,
    owner: string,
    id: string,
    assistant: string,
  ) => void;
  publish: (project: string, revision: number, assistant: string) => void;
}
const command = z.strictObject({
  owner: z.string().min(1),
  op: z.enum(["list", "read", "save", "notify", "evidence", "artifact"]),
  artifact: artifactCommand.optional(),
  query: z.string().max(512).optional(),
  evidenceId: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
  review: z.uuid().optional(),
  project: z.uuid().optional(),
  title: z.string().trim().min(1).max(160).optional(),
  assistant: z.string().max(64).optional(),
  graph: canvasSnapshotSyncSchema.optional(),
});
export function registerConnectorBridge(app: Express, bridge: Bridge) {
  const key = process.env.CONNECTOR_INTERNAL_KEY;
  const url = process.env.CONNECTOR_INTERNAL_URL;
  app.post("/api/v1/connectors", csrfProtect, requireAuth, async (req, res) => {
    res.set("Cache-Control", "no-store");
    const owner = req.user?.id;
    if (!owner) return void res.sendStatus(401);
    if (!url || !key || key.length < 32) return void res.sendStatus(503);
    try {
      const result = await fetch(new URL("/internal/manage", url), {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(22000),
        headers: { "content-type": "application/json", "x-connector-key": key },
        body: JSON.stringify({ owner, input: req.body as unknown }),
      });
      res.status(result.status).json(await result.json());
    } catch {
      res.sendStatus(503);
    }
  });
  if (!key || key.length < 32) return;
  app.post("/internal/connector", async (req, res) => {
    const token = Buffer.from(req.header("x-connector-key") ?? "");
    if (
      token.length !== Buffer.byteLength(key) ||
      !timingSafeEqual(token, Buffer.from(key))
    )
      return void res.sendStatus(403);
    const input = command.safeParse(req.body);
    if (!input.success) return void res.sendStatus(400);
    const { op, owner, project, title, assistant, graph } = input.data;
    // A long-lived assistant grant must stop working after account suspension or deletion.
    const { users } = await getCollaboratorProfiles([owner]);
    if (!users.some((user) => user.id === owner))
      return void res.sendStatus(403);
    if (op === "list") return void res.json(await bridge.projects(owner));
    if (!project) return void res.sendStatus(400);
    const row = await bridge.get(project);
    if (
      !row &&
      op === "save" &&
      title &&
      graph?.baseRevision === 0 &&
      assistant
    ) {
      const revision = await bridge.create(project, owner, title, async () => {
        const version = await bridge.save(project, graph);
        if (version === null) throw Error("Initial revision conflict");
        return version;
      });
      return void res.json({ revision });
    }
    if (row?.canvasCopyStatus !== "ready") return void res.sendStatus(404);
    const access = await bridge.access(project, owner);
    if (
      !["view", "edit", "owner"].includes(access) ||
      (title && row.userId !== owner)
    )
      return void res.sendStatus(403);
    if (op === "artifact") {
      const request = input.data.artifact;
      if (
        !request ||
        !bridge.artifact ||
        !assistant ||
        request.args.projectId !== project ||
        process.env.CLEO_MCP_ARTIFACTS !== "1"
      )
        return void res.sendStatus(403);
      if (request.action === "propose_artifact_revision" && access === "view")
        return void res.sendStatus(403);
      const result = await bridge.artifact(request, assistant, owner);
      if ((await bridge.access(project, owner)) !== access)
        return void res.sendStatus(403);
      return void res.json(result);
    }
    if (op === "evidence") {
      if (
        !bridge.evidence ||
        process.env.CLEO_MCP !== "1" ||
        process.env.CLEO_RETRIEVAL !== "1"
      )
        return void res.sendStatus(503);
      const result = await bridge.evidence(
        project,
        input.data.query ?? "",
        input.data.evidenceId,
      );
      if ((await bridge.access(project, owner)) !== access)
        return void res.sendStatus(403);
      return void res.json(result);
    }
    if (op === "read")
      return void res.json({
        title: row.title,
        editable: access !== "view",
        graph: await bridge.read(project),
      });
    if (!assistant || access === "view") return void res.sendStatus(403);
    if (op === "notify" && input.data.review) {
      bridge.notify(project, owner, input.data.review, assistant);
      return void res.json({ ok: true });
    }
    if (op !== "save" || !graph) return void res.sendStatus(400);
    const revision = await bridge.save(project, graph);
    if (revision === null) return void res.sendStatus(409);
    bridge.publish(project, revision, assistant);
    res.json({ revision });
  });
}
