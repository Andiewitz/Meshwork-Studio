const RECENT_PROJECTS_KEY = "meshwork.projects.recent";
const RECENT_PROJECTS_UPDATED = "meshwork:recent-projects-updated";
const MAX_RECENT_PROJECTS = 20;

export function getRecentProjectIds(): string[] {
  try {
    const parsed: unknown = JSON.parse(
      localStorage.getItem(RECENT_PROJECTS_KEY) ?? "[]",
    );
    return Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === "string")
      : [];
  } catch {
    return [];
  }
}

export function recordRecentProject(id: string): void {
  try {
    const recent = [
      id,
      ...getRecentProjectIds().filter((item) => item !== id),
    ].slice(0, MAX_RECENT_PROJECTS);
    localStorage.setItem(RECENT_PROJECTS_KEY, JSON.stringify(recent));
    window.dispatchEvent(new Event(RECENT_PROJECTS_UPDATED));
  } catch {
    // Recent projects are a convenience and can be unavailable in private mode.
  }
}

export function subscribeToRecentProjects(onChange: () => void): () => void {
  window.addEventListener(RECENT_PROJECTS_UPDATED, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(RECENT_PROJECTS_UPDATED, onChange);
    window.removeEventListener("storage", onChange);
  };
}
