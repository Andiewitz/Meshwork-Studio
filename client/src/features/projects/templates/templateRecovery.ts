import type { TemplateDefinition } from "@/features/workspace/utils/preloaded-templates";
import { secureFetch } from "@/lib/secure-fetch";

export const PENDING_TEMPLATE_KEY = "meshwork_pending_template";

export interface PendingTemplate {
  template: TemplateDefinition;
  userId: string;
  projectId?: string;
  creationStarted?: boolean;
}

export function readPendingTemplate(userId: string): PendingTemplate | null {
  const raw = localStorage.getItem(PENDING_TEMPLATE_KEY);
  if (!raw) return null;
  const parsed: unknown = JSON.parse(raw);
  if (!parsed || typeof parsed !== "object")
    throw new Error("The saved template is invalid.");
  const record = parsed as Record<string, unknown>;
  const template = (record.template ?? record) as TemplateDefinition;
  if (
    typeof template.title !== "string" ||
    !Array.isArray(template.nodes) ||
    !Array.isArray(template.edges)
  )
    throw new Error("The saved template is invalid.");
  if (record.userId && record.userId !== userId)
    throw new Error(
      "This pending template belongs to another account. Sign in to that account or discard it.",
    );
  return {
    template,
    userId,
    ...(typeof record.projectId === "string"
      ? { projectId: record.projectId }
      : {}),
    ...(record.creationStarted === true ? { creationStarted: true } : {}),
  };
}

export function writePendingTemplate(pending: PendingTemplate): void {
  localStorage.setItem(PENDING_TEMPLATE_KEY, JSON.stringify(pending));
}

/** Only write to a new, untouched canvas. A previous request may have committed. */
export async function saveTemplateCanvas(
  pending: PendingTemplate,
): Promise<void> {
  const path = `/api/v1/workspaces/${encodeURIComponent(pending.projectId!)}/canvas`;
  const existing = await secureFetch(path);
  if (!existing.ok)
    throw new Error("Could not check the project's canvas. Try again.");
  const canvas = (await existing.json()) as {
    revision?: unknown;
    nodes?: unknown;
    edges?: unknown;
  };
  if (
    canvas.revision !== 0 ||
    !Array.isArray(canvas.nodes) ||
    !Array.isArray(canvas.edges) ||
    canvas.nodes.length ||
    canvas.edges.length
  )
    throw new Error(
      "This project already has canvas changes. Open it to review before continuing.",
    );
  const response = await secureFetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      nodes: pending.template.nodes,
      edges: pending.template.edges,
      baseRevision: 0,
    }),
  });
  if (!response.ok) throw new Error("Could not save the template. Try again.");
}
