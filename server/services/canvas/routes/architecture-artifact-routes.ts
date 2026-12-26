import { artifactSave, artifactId } from "@shared/artifacts";
import {
  ArtifactConflict,
  appendArtifact,
  artifactPage,
  readArtifact,
} from "../db/versioned-artifacts";
import { z } from "zod";
import type { Express, Request, Response } from "express";
import { canvasStorage } from "../db/storage";
import { csrfProtect } from "../../../auth";
import { fail } from "@server/lib/error-envelope";
import { canEditWorkspace } from "@server/lib/permissions";
import {
  getRouteParamId,
  workspaceAccess,
  workspaceRoleResolver,
} from "@server/lib/workspace-access";
import { getWorkspaceSummary } from "@services/workspace/public";
import { createArchitectureArtifactSchema } from "@shared/architecture-plan";
import type { CanvasRouteDependencies } from "../dependencies";
import {
  architectureArtifacts,
  type ArchitectureArtifactStore,
} from "../db/architecture-artifacts";

export function registerArchitectureArtifactRoutes(
  app: Express,
  context: CanvasRouteDependencies,
  store: ArchitectureArtifactStore = architectureArtifacts,
) {
  const path = "/api/v1/workspaces/:id/architecture-plans";
  const access = workspaceAccess(context.directAccess);
  const resolveRole = workspaceRoleResolver(access);
  async function authorize(req: Request, res: Response, edit: boolean) {
    const workspace = await getWorkspaceSummary(
      context.workspaces,
      getRouteParamId(req),
    );
    if (!workspace) {
      fail(req, res, "NOT_FOUND", "Project not found.");
      return false;
    }
    const role = await resolveRole(workspace, req.user!.id);
    if (edit ? !canEditWorkspace(role) : !role) {
      fail(req, res, "FORBIDDEN", "You do not have access to these plans.");
      return false;
    }
    return true;
  }
  const versions = "/api/v1/workspaces/:id/artifacts";
  app.get(versions, context.isAuthenticated, async (req, res) => {
    if (!(await authorize(req, res, false))) return;
    res.set("Cache-Control", "no-store");
    try {
      res.json(
        await artifactPage(
          getRouteParamId(req),
          artifactId.optional().parse(req.query.after),
        ),
      );
    } catch {
      fail(req, res, "SERVICE_UNAVAILABLE", "Artifact storage unavailable.");
    }
  });
  app.get(
    versions + "/:artifact",
    context.isAuthenticated,
    async (req, res) => {
      if (!(await authorize(req, res, false))) return;
      res.set("Cache-Control", "no-store");
      const id = artifactId.safeParse(getRouteParamId(req, "artifact"));
      if (!id.success) return fail(req, res, "NOT_FOUND", "Unknown artifact.");
      try {
        const history = await readArtifact(getRouteParamId(req), id.data);
        if (!history) return fail(req, res, "NOT_FOUND", "Unknown artifact.");
        res.json(history);
      } catch {
        fail(req, res, "SERVICE_UNAVAILABLE", "Artifact storage unavailable.");
      }
    },
  );
  app.post(versions, csrfProtect, context.isAuthenticated, async (req, res) => {
    if (!(await authorize(req, res, true))) return;
    const input = artifactSave.safeParse(req.body);
    if (!input.success)
      return fail(req, res, "VALIDATION_FAILED", "Invalid artifact.");
    const workspace = getRouteParamId(req);
    try {
      if (!process.env.ARTIFACT_S3_BUCKET) throw Error();
      const result = await appendArtifact(
        workspace,
        req.user!.id,
        input.data,
        false,
        (write) => canvasStorage.withPlanUpload(workspace, write),
      );
      res.status(201).json(result);
    } catch (error) {
      if (error instanceof ArtifactConflict)
        return fail(
          req,
          res,
          "CONFLICT",
          "Artifact changed or reached its limit. Save a copy or reopen.",
        );
      if (error instanceof SyntaxError || error instanceof z.ZodError)
        return fail(
          req,
          res,
          "VALIDATION_FAILED",
          "Invalid artifact content or version limit reached.",
        );
      fail(req, res, "SERVICE_UNAVAILABLE", "Artifact storage unavailable.");
    }
  });
  app.get(path, context.isAuthenticated, async (req, res) => {
    if (!(await authorize(req, res, false))) return;
    try {
      res.json(await store.list(getRouteParamId(req)));
    } catch {
      fail(
        req,
        res,
        "SERVICE_UNAVAILABLE",
        "Plan storage is unavailable or not configured.",
      );
    }
  });
  app.get(`${path}/:planId`, context.isAuthenticated, async (req, res) => {
    if (!(await authorize(req, res, false))) return;
    try {
      const artifact = await store.get(
        getRouteParamId(req),
        getRouteParamId(req, "planId"),
      );
      if (!artifact) return fail(req, res, "NOT_FOUND", "Plan not found.");
      res.json(artifact);
    } catch {
      fail(
        req,
        res,
        "SERVICE_UNAVAILABLE",
        "Plan storage is unavailable or not configured.",
      );
    }
  });
  app.post(path, csrfProtect, context.isAuthenticated, async (req, res) => {
    if (!(await authorize(req, res, true))) return;
    const input = createArchitectureArtifactSchema.safeParse(req.body);
    if (!input.success)
      return fail(
        req,
        res,
        "VALIDATION_FAILED",
        "The architecture plan is invalid.",
      );
    try {
      const id = getRouteParamId(req);
      const create = () => store.create(id, input.data);
      if (store === architectureArtifacts && !process.env.ARTIFACT_S3_BUCKET)
        throw Error("No plan bucket configured");
      res
        .status(201)
        .json(
          await (store === architectureArtifacts
            ? canvasStorage.withPlanUpload(id, create)
            : create()),
        );
    } catch {
      fail(
        req,
        res,
        "SERVICE_UNAVAILABLE",
        "Plan storage is unavailable or not configured.",
      );
    }
  });
}
