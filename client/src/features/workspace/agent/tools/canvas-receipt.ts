import type { Edge, Node } from "@xyflow/react";
import { describeCanvasChanges } from "./canvas-change-preview";

export interface CanvasExecutionResult {
  nodes: Node[];
  edges: Edge[];
  summary: string;
  applied: boolean;
  error?: string;
  counts: {
    addedNodes: number;
    changedNodes: number;
    removedNodes: number;
    addedEdges: number;
    changedEdges: number;
    removedEdges: number;
  };
}

/** Count the same net changes the user reviews, including indirect deletions. */
export function canvasReceipt(
  beforeNodes: Node[],
  beforeEdges: Edge[],
  nodes: Node[],
  edges: Edge[],
  explanation?: string,
): CanvasExecutionResult {
  const diff = describeCanvasChanges(beforeNodes, beforeEdges, nodes, edges);
  const counts = {
    addedNodes: diff.addedNodes.length,
    changedNodes: diff.changedNodes.length,
    removedNodes: diff.removedNodes.length,
    addedEdges: diff.addedEdges.length,
    changedEdges: diff.changedEdges.length,
    removedEdges: diff.removedEdges.length,
  };
  const changes = [
    [counts.addedNodes, "added", "node"],
    [counts.changedNodes, "updated", "node"],
    [counts.removedNodes, "removed", "node"],
    [counts.addedEdges, "added", "edge"],
    [counts.changedEdges, "updated", "edge"],
    [counts.removedEdges, "removed", "edge"],
  ] as const;
  const details = changes
    .filter(([n]) => n)
    .map(([n, action, item]) => `${action} ${n} ${item}${n === 1 ? "" : "s"}`);
  const applied = details.length > 0;
  return {
    nodes: applied ? nodes : beforeNodes,
    edges: applied ? edges : beforeEdges,
    applied,
    counts,
    summary: applied
      ? [`Canvas changes: ${details.join(", ")}.`, explanation]
          .filter(Boolean)
          .join(" ")
      : "No canvas changes were needed.",
  };
}

export function rejectCanvasEdit(
  nodes: Node[],
  edges: Edge[],
  error: string,
): CanvasExecutionResult {
  return {
    ...canvasReceipt(nodes, edges, nodes, edges),
    error,
    summary: `${error} No changes were applied.`,
  };
}
