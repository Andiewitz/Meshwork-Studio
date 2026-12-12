/**
 * Theme storage and resolution for the Sketch redesign (R-1, R-2, R-18).
 *
 * Why: `data-theme` on `<html>` is the single source of truth. Tailwind's
 * `dark:` utilities still read the `.dark` class, so `applyTheme` keeps both
 * in sync. A saved choice always wins over the operating-system choice.
 * Storage failures (private mode) fall back to the OS choice for the session.
 */

export type Theme = "light" | "dark";

/** Existing keys. Kept unchanged so saved choices survive the redesign. */
export const THEME_STORAGE_KEY = "meshwork-theme";
export const WORKSPACE_THEME_STORAGE_KEY = "meshwork-workspace-theme";

function parseTheme(value: string | null): Theme | null {
  return value === "light" || value === "dark" ? value : null;
}

/**
 * Pure resolution rule, unit-testable without a DOM.
 * Saved key first, then the legacy workspace key, then the OS preference.
 */
export function resolveInitialTheme(input: {
  savedTheme: string | null;
  legacyTheme: string | null;
  prefersDark: boolean;
}): Theme {
  return (
    parseTheme(input.savedTheme) ??
    parseTheme(input.legacyTheme) ??
    (input.prefersDark ? "dark" : "light")
  );
}

function readStorage(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** Browser entry point: saved choice, legacy key, then OS preference. */
export function readInitialTheme(): Theme {
  const prefersDark =
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(prefers-color-scheme: dark)").matches
      : true;
  return resolveInitialTheme({
    savedTheme: readStorage(THEME_STORAGE_KEY),
    legacyTheme: readStorage(WORKSPACE_THEME_STORAGE_KEY),
    prefersDark,
  });
}

/**
 * Apply a theme: set `data-theme` (source of truth) and sync the `.dark`
 * class Tailwind reads, then persist. Returns the applied theme.
 */
export function applyTheme(theme: Theme): Theme {
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.classList.toggle("dark", theme === "dark");
  root.style.colorScheme = theme;
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    /* Storage is optional; the session still uses the chosen theme. */
  }
  return theme;
}
