import { useEffect, useRef, useState } from "react";

export type WorkspaceTab = "layers" | "properties";
export type WorkspaceSidebarTab = "ai" | "nodes";
export type WorkspaceViewMode = "ai" | "canvas" | "properties";

/**
 * Which panel, dialog, tab or sidebar the workspace shows.
 * Holds visibility state only; the page still decides what to render.
 */
export function useWorkspacePanels(workspaceId: string) {
  const [isLayoutOpen, setIsLayoutOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isConnectionReviewOpen, setIsConnectionReviewOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>("layers");
  const [isSidebarOpen, setIsSidebarOpen] = useState(
    () => window.innerWidth >= 768,
  );
  const [isChatExpanded, setIsChatExpanded] = useState(false);
  const [isChatCollapsed, setIsChatCollapsed] = useState(false);
  const [sidebarTab, setSidebarTab] = useState<WorkspaceSidebarTab>("ai");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [activeView, setActiveView] = useState<WorkspaceViewMode>("canvas");
  const collapsedChatRef = useRef<HTMLButtonElement>(null);

  // A different workspace starts with its layout dialog closed.
  useEffect(() => setIsLayoutOpen(false), [workspaceId]);

  // Keep keyboard focus inside the collapsed chat toggle.
  useEffect(() => {
    if (isChatCollapsed && isSidebarOpen) collapsedChatRef.current?.focus();
  }, [isChatCollapsed, isSidebarOpen]);

  return {
    isLayoutOpen,
    setIsLayoutOpen,
    isSettingsOpen,
    setIsSettingsOpen,
    isConnectionReviewOpen,
    setIsConnectionReviewOpen,
    activeTab,
    setActiveTab,
    isSidebarOpen,
    setIsSidebarOpen,
    isChatExpanded,
    setIsChatExpanded,
    isChatCollapsed,
    setIsChatCollapsed,
    sidebarTab,
    setSidebarTab,
    sidebarCollapsed,
    setSidebarCollapsed,
    activeView,
    setActiveView,
    collapsedChatRef,
  };
}
