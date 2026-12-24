import { useCanvasDocument } from "@/features/canvas/editing/CanvasDocument";
import { useState } from "react";
import { FolderOpen } from "lucide-react";
import type { Node, Edge } from "@xyflow/react";
import { GeminiFallbackNotice } from "./GeminiFallbackNotice";
import { ChatMarkdown } from "@/components/ui/streaming-text";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { useEdges, useNodes, useReactFlow } from "@xyflow/react";
import { secureFetch } from "@/lib/secure-fetch";
import {
  planToMarkdown,
  type ArchitectureArtifact,
  type CreateArchitectureArtifact,
} from "@shared/architecture-plan";
import {
  canvasFingerprint,
  generateArchitecturePlan,
  validatePlanGraph,
} from "../agent/architecture-planner";
import { executeCanvasToolCalls } from "../agent/tools/canvas-tool-executor";

export function ArchitecturePlans({
  workspaceId,
  prompt,
  model,
  disabled,
  onBeforeApply,
  onApplied,
}: {
  workspaceId: string;
  prompt: string;
  model: string;
  disabled: boolean;
  onBeforeApply: () => void;
  onApplied: (
    result: ReturnType<typeof executeCanvasToolCalls>,
    oldNodes: Node[],
    oldEdges: Edge[],
  ) => void;
}) {
  const flow = useReactFlow();
  const { getViewport, fitView } = flow;
  const { nodes, edges, getNodes, getEdges, setNodes, setEdges } =
    useCanvasDocument({ ...flow, nodes: useNodes(), edges: useEdges() });
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [fallbackModel, setFallbackModel] = useState<string>();
  const [error, setError] = useState("");
  const [draft, setDraft] = useState<CreateArchitectureArtifact | null>(null);
  const [artifact, setArtifact] = useState<ArchitectureArtifact | null>(null);
  const [saved, setSaved] = useState<{ id: string; createdAt: string }[]>([]);
  const path = `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/architecture-plans`;
  const stale = Boolean(
    artifact && artifact.baseSnapshot !== canvasFingerprint(nodes, edges),
  );
  async function readResponse(response: Response) {
    const data = await response.json();
    if (!response.ok)
      throw new Error(data.message || `Request failed (${response.status}).`);
    return data;
  }
  async function refresh() {
    setSaved(await readResponse(await secureFetch(path)));
  }
  async function save(value: CreateArchitectureArtifact) {
    const savedPlan = await readResponse(
      await secureFetch(path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(value),
      }),
    );
    setArtifact(savedPlan);
    setDraft(null);
    try {
      await refresh();
    } catch {
      /* The saved plan remains available. */
    }
  }
  async function generate() {
    if (!prompt.trim() || disabled) return;
    setOpen(true);
    setBusy(true);
    setError("");
    setDraft(null);
    setArtifact(null);
    setFallbackModel(undefined);
    try {
      const currentNodes = getNodes();
      const currentEdges = getEdges();
      const baseSnapshot = canvasFingerprint(currentNodes, currentEdges);
      if (baseSnapshot.length > 500000)
        throw new Error("This canvas is too large to create a plan.");
      const result = await generateArchitecturePlan(
        prompt,
        model,
        currentNodes,
        currentEdges,
      );
      setFallbackModel(result.fallbackModel);
      const value = { prompt, baseSnapshot, plan: result.plan };
      setDraft(value);
      await save(value);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not create the plan.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function showSaved() {
    setOpen(true);
    setBusy(true);
    setError("");
    try {
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load plans.");
    } finally {
      setBusy(false);
    }
  }
  async function load(id: string) {
    setBusy(true);
    setError("");
    try {
      setArtifact(
        await readResponse(
          await secureFetch(`${path}/${encodeURIComponent(id)}`),
        ),
      );
      setDraft(null);
      setFallbackModel(undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load the plan.");
    } finally {
      setBusy(false);
    }
  }
  function apply() {
    if (!artifact || disabled) return;
    const currentNodes = getNodes();
    const currentEdges = getEdges();
    try {
      if (
        artifact.baseSnapshot !== canvasFingerprint(currentNodes, currentEdges)
      )
        throw new Error(
          "The canvas changed since this plan was created. Create a fresh plan before applying it.",
        );
      validatePlanGraph(artifact.plan, currentNodes);
      const viewport = getViewport();
      const center = {
        x: (-viewport.x + window.innerWidth / 2) / viewport.zoom,
        y: (-viewport.y + window.innerHeight / 2) / viewport.zoom,
      };
      const result = executeCanvasToolCalls(
        currentNodes,
        currentEdges,
        [
          {
            action: "add",
            nodes: artifact.plan.components,
            edges: artifact.plan.connections,
          },
        ],
        center,
      );
      if (!result.applied) throw new Error("The plan could not be applied.");
      onBeforeApply();
      setNodes(result.nodes);
      setEdges(result.edges);
      onApplied(result, currentNodes, currentEdges);
      setArtifact(null);
      setOpen(false);
      setTimeout(() => fitView({ duration: 500, padding: 0.2 }), 100);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not apply the plan.",
      );
    }
  }
  return (
    <>
      <button
        type="button"
        onClick={() => void showSaved()}
        className="assistant-icon-button"
        aria-label="Open saved architecture plans"
        title="Open saved architecture plans"
      >
        <FolderOpen size={16} aria-hidden />
      </button>
      <button
        type="button"
        onClick={() => void generate()}
        disabled={!prompt.trim() || disabled || busy}
        className="assistant-plan-button"
      >
        Create plan
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="w-[calc(100%-2rem)] max-w-2xl max-h-[calc(100dvh-2rem)] overflow-y-auto flex flex-col p-5 gap-3 select-text">
          <div className="flex justify-between items-center">
            <DialogTitle className="text-lg font-semibold">
              Architecture plans
            </DialogTitle>
          </div>
          <DialogDescription className="text-sm ws-muted">
            Review the plan before adding anything to your canvas.
          </DialogDescription>
          {busy && (
            <p role="status" className="text-sm">
              Working on your plan…
            </p>
          )}
          {error && (
            <p role="alert" className="text-sm ws-error-text">
              {error}
            </p>
          )}
          {saved.length > 0 && (
            <label className="text-sm">
              Saved plans{" "}
              <select
                className="sketch-select ml-2"
                value={artifact?.id || ""}
                onChange={(e) => {
                  if (e.target.value) void load(e.target.value);
                }}
              >
                <option value="">Choose a plan</option>
                {saved.map((item) => (
                  <option key={item.id} value={item.id}>
                    {new Date(item.createdAt).toLocaleString()}
                  </option>
                ))}
              </select>
            </label>
          )}
          {(artifact || draft) && (
            <div className="overflow-auto flex-1 min-h-0 rounded-[10px] border border-[var(--hairline)] bg-[var(--well)] p-4">
              <GeminiFallbackNotice model={fallbackModel} />
              <ChatMarkdown
                content={artifact?.markdown || planToMarkdown(draft!.plan)}
              />
            </div>
          )}
          {draft && (
            <div>
              <p className="text-sm">This draft has not been saved yet.</p>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setBusy(true);
                  setError("");
                  void save(draft)
                    .catch((err) => setError(err.message))
                    .finally(() => setBusy(false));
                }}
                className="btn btn--primary mt-2"
              >
                Retry save
              </button>
            </div>
          )}
          {artifact && (
            <div className="flex items-center justify-between gap-2">
              {stale ? (
                <p className="text-sm ws-muted">
                  Canvas changed. Create a new plan to apply it.
                </p>
              ) : (
                <p className="text-sm ws-muted">Saved to this project.</p>
              )}
              <button
                type="button"
                onClick={apply}
                disabled={stale || busy || disabled}
                className="btn btn--primary"
              >
                Apply to canvas
              </button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
