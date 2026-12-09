import { useEffect, useState } from "react";

/**
 * Cmd/Ctrl+K and the header search button open the workspace search palette.
 * The listener sits on window, so the page does not own it.
 */
export function useWorkspaceShortcuts() {
  const [searchOpen, setSearchOpen] = useState(false);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  // The header search button asks the page to open the palette.
  useEffect(() => {
    const handleOpen = () => setSearchOpen(true);
    window.addEventListener("meshwork:open-search", handleOpen);
    return () => window.removeEventListener("meshwork:open-search", handleOpen);
  }, []);

  return { searchOpen, setSearchOpen };
}
