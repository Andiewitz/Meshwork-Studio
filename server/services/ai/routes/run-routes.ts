import type { Router } from "express";
import { csrfProtect } from "../../../auth";
import { fail } from "@server/lib/error-envelope";
import type { AIRouteDependencies } from "../dependencies";
import { aiChatLimiter } from "../rate-limit/rate-limit";
import {
  resolveWorkspaceRun,
  RunConflict,
  RunDenied,
  workspaceRunRequest,
} from "../run-access";

export function registerRunRoutes(
  router: Router,
  context: AIRouteDependencies,
) {
  router.post(
    "/workspaces/:workspaceId/runs/resolve",
    context.isAuthenticated,
    csrfProtect,
    aiChatLimiter,
    async (req, res) => {
      res.set("Cache-Control", "no-store");
      const workspaceId = req.params.workspaceId;
      const input = workspaceRunRequest.safeParse(req.body);
      if (
        !input.success ||
        typeof workspaceId !== "string" ||
        !/^[a-zA-Z0-9_-]{1,128}$/.test(workspaceId)
      )
        return fail(
          req,
          res,
          "VALIDATION_FAILED",
          "Invalid workspace run request.",
        );
      if (!req.user?.id)
        return fail(req, res, "UNAUTHENTICATED", "Sign in to continue.");
      if (!context.runs)
        return fail(
          req,
          res,
          "AI_UNAVAILABLE",
          "Workspace runs are unavailable.",
        );
      try {
        const run = await resolveWorkspaceRun(
          context.runs,
          workspaceId,
          req.user.id,
          input.data,
        );
        res.json({
          workspaceId,
          revision: run.canvas.revision,
          intent: run.input.intent,
          sources: run.input.sources,
        });
      } catch (error) {
        if (error instanceof RunDenied)
          return fail(
            req,
            res,
            "FORBIDDEN",
            "Access to this workspace or source is unavailable.",
          );
        if (error instanceof RunConflict)
          return fail(
            req,
            res,
            "CANVAS_REVISION_CONFLICT",
            "Sync the canvas and review the selection before retrying.",
          );
        return fail(
          req,
          res,
          "SERVICE_UNAVAILABLE",
          "Could not verify workspace access. Try again later.",
        );
      }
    },
  );
}
