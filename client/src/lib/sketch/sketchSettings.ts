/**
 * Sketchiness (K) store for the Sketch redesign (R-13, R-18, plan D6).
 *
 * One persisted value (`meshwork-sketchiness`, clamped 0..3, default 1) shared
 * by the inspector slider (commit 3) and the Settings field (commit 6).
 * Changing it calls `Sketch.setK` so every seeded path redraws with the same
 * seeds — shapes change amplitude, never identity (H3).
 *
 * Why a tiny external store instead of React context: `SystemNode` and the
 * edge renderer memoise paths by `(seed, size, K)`. A module-level store with
 * `useSyncExternalStore` keeps that memo honest without re-rendering the board.
 */
import { useSyncExternalStore } from "react";
import { Sketch } from "./sketch";

export const SKETCHINESS_STORAGE_KEY = "meshwork-sketchiness";
export const SKETCHINESS_DEFAULT = 1;
export const SKETCHINESS_MIN = 0;
export const SKETCHINESS_MAX = 3;

export function clampSketchiness(value: unknown): number {
  const n =
    typeof value === "number"
      ? value
      : typeof value === "string"
        ? Number(value)
        : Number.NaN;
  if (!Number.isFinite(n)) return SKETCHINESS_DEFAULT;
  return Math.min(SKETCHINESS_MAX, Math.max(SKETCHINESS_MIN, n));
}

export function readStoredSketchiness(): number {
  try {
    const raw = localStorage.getItem(SKETCHINESS_STORAGE_KEY);
    return raw === null ? SKETCHINESS_DEFAULT : clampSketchiness(Number(raw));
  } catch {
    return SKETCHINESS_DEFAULT;
  }
}

let current = readStoredSketchiness();
const listeners = new Set<() => void>();

function setCurrent(next: number) {
  current = clampSketchiness(next);
  Sketch.setK(current);
  try {
    localStorage.setItem(SKETCHINESS_STORAGE_KEY, String(current));
  } catch {
    /* Storage is optional; the session still uses the chosen value. */
  }
  listeners.forEach((listener) => listener());
}

// Apply the persisted value before the first board paint.
Sketch.setK(current);

/** Current K. Read synchronously by memoised path builders. */
export function getSketchiness(): number {
  return current;
}

export function setSketchiness(value: number): void {
  if (clampSketchiness(value) === current) return;
  setCurrent(value);
}

/** React hook: re-renders the subscriber when K changes. */
export function useSketchiness(): number {
  return useSyncExternalStore(
    (callback) => {
      listeners.add(callback);
      return () => listeners.delete(callback);
    },
    getSketchiness,
    () => SKETCHINESS_DEFAULT,
  );
}

/** Cross-tab sync: another tab's K change applies here too. */
export function handleSketchinessStorage(event: StorageEvent): void {
  if (event.key !== SKETCHINESS_STORAGE_KEY) return;
  const next = clampSketchiness(
    event.newValue === null ? SKETCHINESS_DEFAULT : Number(event.newValue),
  );
  if (next === current) return;
  current = next;
  Sketch.setK(current);
  listeners.forEach((listener) => listener());
}
