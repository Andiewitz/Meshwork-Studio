/**
 * Board detail level (LOD) for the Sketch redesign (R-6, plan D7).
 *
 * Sketch `sketch.css` already provides the three grades:
 *   0 full — drop shadows, gradients, two pencil passes, washes, mottle
 *   1 lite — `--d-lite`, no ghosts, no mottle
 *   2 flat — no shadow, flat `--paper-bot` fill, no second pass/wash/meta
 *
 * The design system leaves thresholds undefined. The thresholds below are a
 * documented placeholder (D7): tune only from a profile of a few-hundred-node
 * board, recorded in `docs/redesign-plan.md`.
 *
 * Why count AND zoom: zoom-out shrinks every node on screen (fewer effective
 * pixels, cheaper to simplify), while a busy graph costs at any zoom.
 */
export type BoardLod = 0 | 1 | 2;

/** Placeholder thresholds (D7). Node-count dominates at high zoom. */
export const LOD_THRESHOLDS = {
  /** At or above this many nodes the board is always at least lite. */
  liteNodes: 150,
  /** At or above this many nodes the board is always flat. */
  flatNodes: 400,
  /** At or below this zoom, a board with >= liteNodes drops to flat. */
  flatZoom: 0.5,
  /** At or below this zoom, any board is at least lite. */
  liteZoom: 0.35,
} as const;

export function boardLod(zoom: number, nodeCount: number): BoardLod {
  const z = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
  const n = Number.isFinite(nodeCount) && nodeCount > 0 ? nodeCount : 0;
  if (n >= LOD_THRESHOLDS.flatNodes) return 2;
  if (n >= LOD_THRESHOLDS.liteNodes && z <= LOD_THRESHOLDS.flatZoom) return 2;
  if (n >= LOD_THRESHOLDS.liteNodes || z <= LOD_THRESHOLDS.liteZoom) return 1;
  return 0;
}
