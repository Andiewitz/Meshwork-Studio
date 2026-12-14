import { useEffect, useState } from "react";

/**
 * Holds search state and responds to the header search event.
 */
export function useWorkspaceShortcuts() {
  const [searchOpen, setSearchOpen] = useState(false);

  // The header search button asks the page to open the palette.
  useEffect(() => {
    const handleOpen = () => setSearchOpen(true);
    window.addEventListener("meshwork:open-search", handleOpen);
    return () => window.removeEventListener("meshwork:open-search", handleOpen);
  }, []);

  return { searchOpen, setSearchOpen };
}
