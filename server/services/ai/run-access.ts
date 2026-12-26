import { z } from "zod";
import type { RunReaders } from "./dependencies";
import { readLookup, readQuery } from "@server/lib/module-outcomes";

const id = z
  .string()
  .min(1)
  .max(200)
  .refine((value) => value.trim() === value);
const source = z.strictObject({
  kind: z.enum(["plan", "evidence", "artifact"]),
  id,
  revision: id,
});

export const workspaceRunRequest = z.strictObject({
  intent: z.enum(["explain", "review", "propose"]),
  baseRevision: z.number().int().nonnegative(),
  sources: z
    .array(source)
    .max(8)
    .refine((list) => list.filter((v) => v.kind === "artifact").length <= 2)
    .default([]),
  selection: z
    .strictObject({
      nodeIds: z.array(id).max(100),
      edgeIds: z.array(id).max(200),
    })
    .optional(),
});
export type RunRequest = z.infer<typeof workspaceRunRequest>;

export class RunDenied extends Error {}
export class RunConflict extends Error {}

/**
 * Resolve on every turn and before using the result. The public preflight
 * response is informational and cannot authorize a later tool call.
 */
export async function resolveWorkspaceRun(
  readers: RunReaders,
  workspaceId: string,
  userId: string,
  input: RunRequest,
) {
  const access = async () => {
    if (!(await readers.eligible(userId))) throw new RunDenied();
    const read = readers.directAccess.getAccessVersion;
    if (!read) throw new Error("Access version reader unavailable");
    const { access: role, epoch } = readQuery(await read(workspaceId, userId));
    if (
      !epoch ||
      !(
        role === "owner" ||
        role === "edit" ||
        (role === "view" && input.intent !== "propose")
      )
    )
      throw new RunDenied();
    return { role, epoch };
  };
  const initial = await access();
  const workspace = readLookup(await readers.workspaces.lookup(workspaceId));
  if (
    !workspace ||
    workspace.id !== workspaceId ||
    (initial.role === "owner" && workspace.userId !== userId)
  )
    throw new RunDenied();
  if (workspace.canvasCopyStatus && workspace.canvasCopyStatus !== "ready")
    throw new RunConflict();

  // Metadata resolution is scoped to this project. No full-text query or
  // model call may run while any requested reference is unresolved.
  for (const ref of input.sources) {
    const grant = await readers.source(workspaceId, ref);
    if (
      !grant ||
      grant.workspaceId !== workspaceId ||
      grant.id !== ref.id ||
      grant.kind !== ref.kind ||
      grant.revision !== ref.revision ||
      !(
        grant.visibility === "workspace" ||
        (grant.visibility === "private" && grant.userId === userId)
      )
    )
      throw new RunDenied();
  }

  const canvas = await readers.canvas(workspaceId, Boolean(input.selection));
  if (canvas.revision !== input.baseRevision) throw new RunConflict();
  if (input.selection) {
    const nodes = new Set(canvas.nodes.map((node) => node.id));
    const edges = new Set(canvas.edges.map((edge) => edge.id));
    if (
      input.selection.nodeIds.some((id) => !nodes.has(id)) ||
      input.selection.edgeIds.some((id) => !edges.has(id))
    )
      throw new RunConflict();
  }
  const current = await access();
  if (current.role !== initial.role || current.epoch !== initial.epoch)
    throw new RunDenied();
  return {
    workspaceId,
    userId,
    role: current.role,
    epoch: current.epoch,
    canvas,
    input,
  };
}
