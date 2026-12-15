import type { Request, Response } from "express";
import { fail } from "@server/lib/error-envelope";
import { getWorkspaceSummary } from "@services/workspace/public";

type WorkspaceSummary = NonNullable<
  Awaited<ReturnType<typeof getWorkspaceSummary>>
>;

/** Copy states block every canvas read and write until they resolve. */
export function rejectPendingCanvasCopy(
  req: Request,
  res: Response,
  workspace: WorkspaceSummary,
): boolean {
  if (workspace.canvasCopyStatus === "copying") {
    fail(
      req,
      res,
      "CANVAS_COPY_IN_PROGRESS",
      "This workspace canvas is still being copied.",
    );
    return true;
  }
  if (workspace.canvasCopyStatus === "failed") {
    fail(
      req,
      res,
      "CANVAS_COPY_FAILED",
      "This workspace canvas copy failed. Retry it from the dashboard.",
    );
    return true;
  }
  return false;
}
