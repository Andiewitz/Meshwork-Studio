import { repositorySource } from "@shared/repository-map";
import { SHORTCUTS } from "@/features/canvas/shortcuts/shortcuts";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  SegmentedControl,
  SketchSlider,
  SketchToggle,
} from "@/components/ui/sketch-controls";
import {
  BG_VARIANTS,
  BG_VARIANT_LABELS,
  GRID_SIZE_MAX,
  GRID_SIZE_MIN,
  type BgVariant,
} from "@/features/workspace/utils/canvas-settings";
import {
  ArrowPathIcon,
  ArrowUpTrayIcon,
  ArrowUturnLeftIcon,
  ArrowUturnRightIcon,
  Bars3Icon,
  CheckCircleIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ClipboardDocumentCheckIcon,
  Cog6ToothIcon,
  CommandLineIcon,
  DocumentDuplicateIcon,
  DocumentTextIcon,
  ExclamationTriangleIcon,
  MagnifyingGlassIcon,
  MoonIcon,
  PencilSquareIcon,
  PhotoIcon,
  PresentationChartLineIcon,
  ShareIcon,
  Squares2X2Icon,
  SunIcon,
  TrashIcon,
} from "@heroicons/react/24/outline";
import React, { useRef, useState } from "react";
import {
  Background,
  ReactFlow,
  ReactFlowProvider,
  type Edge,
  type Node,
} from "@xyflow/react";
import { LuPanelLeft } from "react-icons/lu";
import { Link } from "wouter";
import { CollaboratorsDialog } from "@/features/projects/sharing/CollaboratorsDialog";
import { WorkspaceMembers } from "@/features/projects/sharing/WorkspaceMembers";
import type { DiagramImportMode } from "@/features/canvas/editing/use-canvas-export";

function saveStatusLabel(status: string) {
  switch (status) {
    case "saving":
      return "Saving changes";
    case "saved":
      return "All changes saved";
    case "offline_saved":
      return "Changes saved locally; waiting to sync";
    default:
      return "Changes not saved";
  }
}

export interface WorkspaceHeaderProps {
  theme: "dark" | "light";
  onToggleTheme: (source?: HTMLElement) => void;
  onOpenSearch: () => void;
  onPresent: () => void;
  presentDisabled: boolean;
  onReviewConnections: () => void;
  onArrangeNodes: () => void;
  arrangeDisabled: boolean;
  workspace:
    | {
        title?: string | null;
        userId?: string | null;
        description?: string | null;
      }
    | null
    | undefined;
  workspaceId: string;
  user:
    | {
        id?: string;
        firstName?: string | null;
        email?: string | null;
        profileImageUrl?: string | null;
      }
    | null
    | undefined;
  userRole: string;
  canEdit: boolean;
  canDelete: boolean;
  hasCanvasContent: boolean;
  saveStatus: string;
  canUndo: boolean;
  canRedo: boolean;
  undo: () => void;
  redo: () => void;
  isSidebarOpen: boolean;
  setIsSidebarOpen: (open: boolean) => void;
  collaborators: { userId: string; name: string; color: string }[];
  handleExportPng: () => void;
  handleExportSvg: () => void;
  handleExportJson: () => void;
  handleExportWholeJson?: () => void;
  handleExportDiagramJson?: () => void;
  handleImportJson: (
    e: React.ChangeEvent<HTMLInputElement>,
    mode?: DiagramImportMode,
  ) => void;
  previewImportJson: (text: string) => Promise<{
    title?: string;
    nodes: Node[];
    edges: Edge[];
  }>;
  handleImportText: (text: string, mode?: DiagramImportMode) => void;
  handleDuplicate: () => void;
  handleDeleteWorkspace: () => void;
  handleRename: (newName: string) => void;
  openSettings: () => void;
  snapToGrid: boolean;
  setSnapToGrid: (v: boolean) => void;
  gridSize: number;
  setGridSize: (v: number) => void;
  bgVariant: BgVariant;
  setBgVariant: (v: BgVariant) => void;
}

export function WorkspaceHeader({
  theme,
  onToggleTheme,
  onOpenSearch,
  onPresent,
  presentDisabled,
  onReviewConnections,
  onArrangeNodes,
  arrangeDisabled,
  workspace,
  workspaceId,
  user,
  userRole,
  canEdit,
  canDelete,
  hasCanvasContent,
  saveStatus,
  canUndo,
  canRedo,
  undo,
  redo,
  isSidebarOpen,
  setIsSidebarOpen,
  collaborators,
  handleExportPng,
  handleExportSvg,
  handleExportJson,
  handleExportWholeJson,
  handleExportDiagramJson,
  handleImportJson,
  previewImportJson,
  handleImportText,
  handleDuplicate,
  handleDeleteWorkspace,
  handleRename,
  openSettings,
  snapToGrid,
  setSnapToGrid,
  gridSize,
  setGridSize,
  bgVariant,
  setBgVariant,
}: WorkspaceHeaderProps) {
  const isOwner = Boolean(
    user?.id && workspace?.userId === user.id && userRole === "workspace-owner",
  );
  const source = repositorySource(workspace?.description);
  const [projectMenuOpen, setProjectMenuOpen] = useState(false);
  const [sharingOpen, setSharingOpen] = useState(false);
  const [isRenaming, setIsRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState(workspace?.title || "");
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  React.useEffect(() => {
    const open = () => setShortcutsOpen(true);
    window.addEventListener("meshwork:show-shortcuts", open);
    return () => window.removeEventListener("meshwork:show-shortcuts", open);
  }, []);
  const [jsonEditorOpen, setJsonEditorOpen] = useState(false);
  const [jsonText, setJsonText] = useState("");
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [jsonPreview, setJsonPreview] = useState<{
    title?: string;
    nodes: Node[];
    edges: Edge[];
  } | null>(null);
  const [jsonImportMode, setJsonImportMode] =
    useState<DiagramImportMode>("NEW");
  const importFileRef = useRef<HTMLInputElement>(null);
  const selectedImportFile = useRef<File | null>(null);

  const handleSelectImportFile = async (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0];
    if (!file) return;
    selectedImportFile.current = file;
    setJsonImportMode(hasCanvasContent ? "NEW" : "REPLACE");
    setJsonText("");
    setJsonPreview(null);
    setJsonError(null);
    setJsonEditorOpen(true);
    event.target.value = "";

    try {
      const text = await file.text();
      if (selectedImportFile.current !== file) return;
      setJsonText(text);
      const preview = await previewImportJson(text);
      if (selectedImportFile.current === file) setJsonPreview(preview);
    } catch (error: unknown) {
      if (selectedImportFile.current === file) {
        setJsonPreview(null);
        setJsonError(error instanceof Error ? error.message : String(error));
      }
    }
  };

  const handleStartRename = () => {
    setRenameValue(workspace?.title || "");
    setIsRenaming(true);
  };

  const handleFinishRename = () => {
    const trimmed = renameValue.trim();
    if (trimmed && trimmed !== workspace?.title) {
      handleRename(trimmed);
    }
    setIsRenaming(false);
  };

  const userName = user?.firstName || user?.email?.split("@")[0] || "User";
  const userInitial = (userName[0] || "U").toUpperCase();

  return (
    <>
      <header className="workspace-floating-header" aria-label="Canvas toolbar">
        <div className="workspace-floating-group workspace-title-group">
          <Popover open={projectMenuOpen} onOpenChange={setProjectMenuOpen}>
            <PopoverTrigger asChild>
              <button
                type="button"
                className="workspace-floating-icon"
                aria-label="Project menu"
                title="Project menu"
              >
                <Bars3Icon aria-hidden="true" className="h-[18px] w-[18px]" />
              </button>
            </PopoverTrigger>

            <PopoverContent
              className="sketch-menu workspace-chrome-menu w-72 max-w-[calc(100vw-2rem)] max-h-[min(75vh,680px)] overflow-y-auto z-[200] space-y-1"
              side="bottom"
              align="start"
              sideOffset={8}
            >
              <Link href="/home">
                <button className="sketch-mi">
                  <ChevronLeftIcon className="w-4 h-4 ws-muted" />
                  Dashboard
                </button>
              </Link>

              <button
                type="button"
                className="sketch-mi"
                disabled={presentDisabled}
                onClick={() => {
                  setProjectMenuOpen(false);
                  onPresent();
                }}
              >
                <PresentationChartLineIcon className="h-4 w-4" />
                Presentation mode
              </button>
              {source && (
                <div className="mx-2 my-2 border-y ws-border py-2 text-xs">
                  <a
                    className="block break-all underline"
                    href={"https://github.com/" + source.repo}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {source.repo}
                  </a>
                  <span className="ws-muted">
                    Tree {source.tree.slice(0, 8)}
                  </span>
                  {canEdit && (
                    <Link
                      className="mt-1 block font-semibold"
                      href={
                        "/see-your-project?repo=" +
                        encodeURIComponent(source.repo)
                      }
                    >
                      Check GitHub for updates
                    </Link>
                  )}
                </div>
              )}
              {canEdit && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setProjectMenuOpen(false);
                      setIsSidebarOpen(!isSidebarOpen);
                    }}
                    className="sketch-mi"
                  >
                    <LuPanelLeft aria-hidden="true" className="h-4 w-4" />
                    {isSidebarOpen ? "Close AI chat" : "Open AI chat"}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setProjectMenuOpen(false);
                      onArrangeNodes();
                    }}
                    disabled={arrangeDisabled}
                    className="sketch-mi"
                  >
                    <Squares2X2Icon aria-hidden="true" className="h-4 w-4" />
                    Arrange nodes
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setProjectMenuOpen(false);
                      onReviewConnections();
                    }}
                    className="sketch-mi"
                  >
                    <ClipboardDocumentCheckIcon
                      aria-hidden="true"
                      className="h-4 w-4"
                    />
                    Review connections
                  </button>
                  <button
                    type="button"
                    disabled={!canUndo}
                    onClick={() => {
                      setProjectMenuOpen(false);
                      undo();
                    }}
                    className="sketch-mi"
                  >
                    <ArrowUturnLeftIcon
                      aria-hidden="true"
                      className="h-4 w-4"
                    />
                    Undo
                  </button>
                  <button
                    type="button"
                    disabled={!canRedo}
                    onClick={() => {
                      setProjectMenuOpen(false);
                      redo();
                    }}
                    className="sketch-mi"
                  >
                    <ArrowUturnRightIcon
                      aria-hidden="true"
                      className="h-4 w-4"
                    />
                    Redo
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={(event) => {
                  setProjectMenuOpen(false);
                  onToggleTheme(event.currentTarget);
                }}
                className="sketch-mi"
              >
                {theme === "dark" ? (
                  <SunIcon aria-hidden="true" className="h-4 w-4" />
                ) : (
                  <MoonIcon aria-hidden="true" className="h-4 w-4" />
                )}
                {theme === "dark" ? "Light appearance" : "Dark appearance"}
              </button>

              <div className="p-2.5 my-1 rounded-[10px] border border-[var(--hairline)] bg-[var(--well)] flex items-center justify-between">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="avatar" style={{ width: 28, height: 28 }}>
                    {userInitial}
                  </div>
                  <div className="min-w-0">
                    <div className="text-[12px] font-semibold ws-ink truncate">
                      {userName}
                    </div>
                    <div className="text-[10px] ws-muted capitalize">
                      {isOwner
                        ? "Owner"
                        : userRole === "editor"
                          ? "Can edit"
                          : userRole === "viewer"
                            ? "View only"
                            : "Checking access"}
                    </div>
                  </div>
                </div>
              </div>

              {canEdit && (
                <button
                  onClick={() => {
                    setProjectMenuOpen(false);
                    handleStartRename();
                  }}
                  className="sketch-mi"
                >
                  <span className="flex items-center gap-2.5">
                    <PencilSquareIcon className="w-3.5 h-3.5 ws-muted" />
                    Rename
                  </span>
                </button>
              )}

              {canEdit && (
                <button
                  onClick={() => {
                    setProjectMenuOpen(false);
                    openSettings();
                  }}
                  className="sketch-mi"
                >
                  <Cog6ToothIcon className="w-3.5 h-3.5 ws-muted" />
                  Settings
                </button>
              )}

              {canDelete && (
                <button
                  onClick={() => {
                    setProjectMenuOpen(false);
                    handleDuplicate();
                  }}
                  className="sketch-mi"
                >
                  <span className="flex items-center gap-2.5">
                    <DocumentDuplicateIcon className="w-3.5 h-3.5 ws-muted" />
                    Duplicate Project
                  </span>
                </button>
              )}

              <Popover>
                <PopoverTrigger asChild>
                  <button className="sketch-mi">
                    <span className="flex items-center gap-2.5">
                      <Squares2X2Icon className="w-3.5 h-3.5 ws-muted" />
                      Appearance & Grid
                    </span>
                    <ChevronRightIcon className="w-3 h-3 ws-dim" />
                  </button>
                </PopoverTrigger>
                <PopoverContent
                  className="sketch-menu workspace-chrome-menu w-60 p-3 z-[300] space-y-3"
                  side="right"
                  align="start"
                  sideOffset={8}
                >
                  <div className="text-[10px] font-bold uppercase tracking-wider ws-muted">
                    Grid & Snapping
                  </div>
                  <div className="flex items-center justify-between gap-2 px-1 py-1">
                    <span className="text-[11px] ws-muted">Snap to Grid</span>
                    <SketchToggle
                      aria-label="Snap to grid"
                      checked={snapToGrid}
                      onCheckedChange={setSnapToGrid}
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] ws-muted">
                      <span>Grid Size</span>
                      <span className="font-mono text-[10px] ws-muted">
                        {gridSize}px
                      </span>
                    </div>
                    <SketchSlider
                      aria-label="Grid size"
                      min={GRID_SIZE_MIN}
                      max={GRID_SIZE_MAX}
                      step={5}
                      value={gridSize}
                      onChange={setGridSize}
                    />
                  </div>

                  <div className="space-y-1 pt-1">
                    <span className="text-[10px] uppercase font-bold ws-muted">
                      Pattern
                    </span>
                    <SegmentedControl
                      aria-label="Background pattern"
                      value={bgVariant}
                      onChange={setBgVariant}
                      options={BG_VARIANTS.map((v) => ({
                        value: v,
                        label: BG_VARIANT_LABELS[v],
                      }))}
                    />
                  </div>
                </PopoverContent>
              </Popover>

              <button
                onClick={() => {
                  setProjectMenuOpen(false);
                  setShortcutsOpen(true);
                }}
                className="sketch-mi"
              >
                <span className="flex items-center gap-2.5">
                  <CommandLineIcon className="w-3.5 h-3.5 ws-muted" />
                  Shortcuts
                </span>
                <span className="text-[10px] font-mono ws-dim">?</span>
              </button>

              <div className="sketch-msep" />

              <button
                onClick={() => {
                  setProjectMenuOpen(false);
                  handleExportPng();
                }}
                className="sketch-mi"
              >
                <PhotoIcon className="w-3.5 h-3.5 ws-muted" />
                Export as PNG
              </button>
              <button
                onClick={() => {
                  setProjectMenuOpen(false);
                  handleExportSvg();
                }}
                className="sketch-mi"
              >
                <PhotoIcon className="w-3.5 h-3.5 ws-muted" />
                Export as SVG
              </button>
              <button
                onClick={() => {
                  setProjectMenuOpen(false);
                  handleExportJson();
                }}
                className="sketch-mi"
              >
                <DocumentTextIcon className="w-3.5 h-3.5 ws-muted" />
                Export this level as JSON
              </button>
              {handleExportWholeJson && (
                <button
                  onClick={() => {
                    setProjectMenuOpen(false);
                    handleExportWholeJson();
                  }}
                  className="sketch-mi"
                >
                  <DocumentTextIcon className="w-3.5 h-3.5 ws-muted" />
                  Export whole diagram as JSON
                </button>
              )}
              <button
                onClick={() => {
                  setProjectMenuOpen(false);
                  handleExportDiagramJson?.();
                }}
                className="sketch-mi"
              >
                <DocumentTextIcon className="w-3.5 h-3.5 ws-muted" />
                Export editable diagram JSON
              </button>

              {canEdit && (
                <>
                  <button
                    onClick={() => importFileRef.current?.click()}
                    className="sketch-mi"
                  >
                    <ArrowUpTrayIcon className="w-3.5 h-3.5 ws-muted" />
                    Import JSON
                  </button>
                  <button
                    onClick={() => {
                      setProjectMenuOpen(false);
                      selectedImportFile.current = null;
                      setJsonEditorOpen(true);
                      setJsonText("");
                      setJsonPreview(null);
                      setJsonError(null);
                      setJsonImportMode(hasCanvasContent ? "NEW" : "REPLACE");
                    }}
                    className="sketch-mi"
                  >
                    <DocumentTextIcon className="w-3.5 h-3.5 ws-muted" />
                    Paste or edit JSON…
                  </button>
                  <input
                    ref={importFileRef}
                    type="file"
                    accept=".json"
                    onChange={handleSelectImportFile}
                    className="hidden"
                  />
                </>
              )}

              {canDelete && (
                <>
                  <div className="sketch-msep" />
                  <button
                    onClick={() => {
                      setProjectMenuOpen(false);
                      handleDeleteWorkspace();
                    }}
                    className="sketch-mi sketch-mi--danger"
                  >
                    <TrashIcon className="w-3.5 h-3.5" />
                    Delete Project
                  </button>
                </>
              )}
            </PopoverContent>
          </Popover>

          <span
            className="workspace-floating-title"
            title={workspace?.title || "Untitled project"}
          >
            {workspace?.title || "Untitled project"}
          </span>

          {/* Save status */}
          <div
            className="workspace-save-indicator gap-1.5"
            role="status"
            aria-label={saveStatusLabel(saveStatus)}
            title={saveStatusLabel(saveStatus)}
          >
            {saveStatus === "saving" ? (
              <ArrowPathIcon className="w-3.5 h-3.5 text-amber-400 animate-spin" />
            ) : saveStatus === "unsaved" ? (
              <ExclamationTriangleIcon className="w-3.5 h-3.5 text-red-400" />
            ) : (
              <CheckCircleIcon
                className={`w-3.5 h-3.5 ${
                  saveStatus === "saved" ? "text-emerald-400" : "text-amber-400"
                }`}
              />
            )}
            <span
              className={`hidden whitespace-nowrap text-[10px] font-medium sm:inline ${
                saveStatus === "saved"
                  ? "text-emerald-400"
                  : saveStatus === "unsaved"
                    ? "text-red-400"
                    : "text-amber-400"
              }`}
            >
              {saveStatus === "saving"
                ? "Saving…"
                : saveStatus === "saved"
                  ? "Saved"
                  : saveStatus === "offline_saved"
                    ? "Saved locally"
                    : "Unsaved"}
            </span>
          </div>
        </div>
        <div className="workspace-floating-group workspace-actions-group">
          {canEdit && (
            <>
              <button
                disabled={!canUndo}
                onClick={undo}
                type="button"
                aria-label="Undo"
                className="workspace-floating-icon workspace-desktop-action"
                title="Undo (Ctrl+Z)"
              >
                <ArrowUturnLeftIcon className="w-3.5 h-3.5" />
              </button>

              {/* Redo (Always fixed on the left) */}
              <button
                disabled={!canRedo}
                onClick={redo}
                type="button"
                aria-label="Redo"
                className="workspace-floating-icon workspace-desktop-action"
                title="Redo (Ctrl+Shift+Z)"
              >
                <ArrowUturnRightIcon className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={() => setIsSidebarOpen(!isSidebarOpen)}
                aria-expanded={isSidebarOpen}
                aria-controls="workspace-ai-chat"
                title={isSidebarOpen ? "Close AI chat" : "Open AI chat"}
                aria-label={isSidebarOpen ? "Close AI chat" : "Open AI chat"}
                className="workspace-floating-icon"
              >
                <LuPanelLeft aria-hidden="true" className="w-4 h-4" />
              </button>
            </>
          )}
          {canEdit && (
            <button
              type="button"
              onClick={onArrangeNodes}
              disabled={arrangeDisabled}
              aria-label="Arrange nodes"
              title="Arrange nodes"
              className="workspace-floating-icon workspace-desktop-action"
            >
              <Squares2X2Icon className="h-4 w-4" />
            </button>
          )}
          {canEdit && (
            <button
              type="button"
              onClick={onReviewConnections}
              aria-label="Review connections"
              title="Review connections"
              className="workspace-floating-icon workspace-desktop-action"
            >
              <ClipboardDocumentCheckIcon className="h-4 w-4" />
            </button>
          )}
          <button
            type="button"
            onClick={onOpenSearch}
            aria-label="Search projects and canvas"
            title="Search (Ctrl/⌘ K)"
            className="workspace-floating-icon"
          >
            <MagnifyingGlassIcon className="h-4 w-4" />
          </button>
          <span className="workspace-desktop-action">
            <WorkspaceMembers
              workspaceId={workspaceId}
              isOwner={isOwner}
              user={user}
              online={collaborators}
              onShare={() => setSharingOpen(true)}
            />
          </span>

          <button
            type="button"
            onClick={(event) => onToggleTheme(event.currentTarget)}
            aria-label={
              theme === "dark" ? "Switch to light mode" : "Switch to dark mode"
            }
            title={
              theme === "dark" ? "Switch to light mode" : "Switch to dark mode"
            }
            className="workspace-floating-icon workspace-desktop-action"
          >
            {theme === "dark" ? (
              <SunIcon className="h-4 w-4" />
            ) : (
              <MoonIcon className="h-4 w-4" />
            )}
          </button>

          <button
            type="button"
            className="workspace-floating-icon workspace-desktop-action"
            disabled={presentDisabled}
            onClick={onPresent}
            title="Present diagram"
            aria-label="Present diagram"
          >
            <PresentationChartLineIcon className="w-4 h-4" />
          </button>
          {isOwner ? (
            <button
              type="button"
              aria-label="Share project"
              title="Share project"
              onClick={() => setSharingOpen(true)}
              className="workspace-floating-icon"
            >
              <ShareIcon aria-hidden="true" className="h-4 w-4" />
            </button>
          ) : userRole === "viewer" ? (
            <span
              className="px-2 text-xs font-medium whitespace-nowrap"
              title="Only the project owner can change access"
            >
              View only
            </span>
          ) : null}
        </div>
      </header>

      <CollaboratorsDialog
        key={workspaceId}
        workspaceId={workspaceId}
        open={sharingOpen}
        onOpenChange={setSharingOpen}
        isOwner={isOwner}
        ownerName={userName}
      />

      <Dialog open={jsonEditorOpen} onOpenChange={setJsonEditorOpen}>
        <DialogContent className="w-[calc(100%-2rem)] max-w-6xl max-h-[calc(100dvh-2rem)] overflow-y-auto p-5">
          <DialogHeader>
            <DialogTitle>Edit or paste diagram JSON</DialogTitle>
            <DialogDescription className="ws-muted">
              Paste a diagram or choose a JSON file. Review the preview, then
              open it as a project, insert it here, or replace this diagram.
            </DialogDescription>
          </DialogHeader>
          <div className="grid min-h-[420px] gap-4 lg:grid-cols-2">
            <section className="flex min-h-[380px] flex-col gap-2">
              <label
                htmlFor="diagram-json-editor"
                className="text-sm font-medium ws-ink"
              >
                Diagram JSON
              </label>
              <textarea
                id="diagram-json-editor"
                aria-label="Diagram JSON"
                className="min-h-[360px] flex-1 resize-y rounded-md border border-[var(--hairline)] bg-[var(--surface)] p-3 font-mono text-xs ws-ink"
                spellCheck={false}
                value={jsonText}
                onChange={(event) => {
                  selectedImportFile.current = null;
                  setJsonText(event.target.value);
                  setJsonPreview(null);
                  setJsonError(null);
                }}
                placeholder={'{\n  "nodes": [],\n  "edges": []\n}'}
              />
            </section>
            <section className="flex min-h-[380px] flex-col gap-2">
              <div className="flex items-center justify-between gap-3">
                <h3 className="text-sm font-medium ws-ink">
                  Live graph preview
                </h3>
                <span className="text-xs ws-muted">
                  {jsonPreview
                    ? `${jsonPreview.nodes.length} nodes · ${jsonPreview.edges.length} connections`
                    : "Preview after editing"}
                </span>
              </div>
              <div className="relative min-h-[360px] flex-1 overflow-hidden rounded-md border border-[var(--hairline)] bg-[var(--surface)]">
                {jsonPreview ? (
                  <ReactFlowProvider>
                    <ReactFlow
                      nodes={jsonPreview.nodes}
                      edges={jsonPreview.edges}
                      fitView
                      fitViewOptions={{ padding: 0.2 }}
                      nodesDraggable={false}
                      nodesConnectable={false}
                      elementsSelectable={false}
                      proOptions={{ hideAttribution: true }}
                    >
                      <Background />
                    </ReactFlow>
                  </ReactFlowProvider>
                ) : (
                  <div className="flex h-full min-h-[360px] items-center justify-center px-8 text-center text-sm ws-muted">
                    Validate the JSON to inspect the diagram here.
                  </div>
                )}
              </div>
            </section>
          </div>
          {jsonError && (
            <p
              role="alert"
              className="rounded-md border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300"
            >
              {jsonError}
            </p>
          )}
          <fieldset className="flex flex-wrap items-center gap-2 border-0 p-0">
            <legend className="mb-2 w-full text-sm font-medium ws-ink">
              Import behavior
            </legend>
            {(
              [
                ["NEW", "Open as new project"],
                ["INSERT", "Insert into this diagram"],
                ["REPLACE", "Replace this diagram"],
              ] as const
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                aria-pressed={jsonImportMode === mode}
                className={`btn ${jsonImportMode === mode ? "btn--primary" : ""}`}
                onClick={() => setJsonImportMode(mode)}
                disabled={mode !== "NEW" && !canEdit}
              >
                {label}
              </button>
            ))}
          </fieldset>
          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              className="btn"
              onClick={() => setJsonEditorOpen(false)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn"
              disabled={!jsonText.trim()}
              onClick={() => {
                setJsonError(null);
                void previewImportJson(jsonText)
                  .then((preview) => setJsonPreview(preview))
                  .catch((error: unknown) => {
                    setJsonPreview(null);
                    setJsonError(
                      error instanceof Error ? error.message : String(error),
                    );
                  });
              }}
            >
              Validate and preview
            </button>
            <button
              type="button"
              className="btn btn--primary"
              disabled={!jsonPreview || !canEdit}
              onClick={() => {
                if (!jsonPreview) return;
                const file = selectedImportFile.current;
                selectedImportFile.current = null;
                if (file) {
                  const target = {
                    files: [file],
                    value: "",
                  } as unknown as HTMLInputElement;
                  handleImportJson(
                    { target } as React.ChangeEvent<HTMLInputElement>,
                    jsonImportMode,
                  );
                } else {
                  handleImportText(jsonText, jsonImportMode);
                }
                setJsonEditorOpen(false);
              }}
            >
              Import diagram
            </button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={shortcutsOpen} onOpenChange={setShortcutsOpen}>
        <DialogContent className="max-w-sm p-5 max-h-[calc(100dvh-2rem)] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Keyboard shortcuts</DialogTitle>
            <DialogDescription className="ws-muted">
              Quick actions for this canvas.
            </DialogDescription>
          </DialogHeader>
          <dl className="space-y-3 pt-2 text-sm">
            {SHORTCUTS.map(({ label, key }) => (
              <div key={label} className="flex justify-between gap-4">
                <dt className="ws-muted">{label}</dt>
                <dd className="ws-ink">{key}</dd>
              </div>
            ))}
          </dl>
        </DialogContent>
      </Dialog>

      {/* Rename Dialog */}
      <Dialog open={isRenaming} onOpenChange={setIsRenaming}>
        <DialogContent className="max-w-sm p-5 space-y-3">
          <DialogHeader>
            <DialogTitle className="text-sm font-semibold">
              Rename Project
            </DialogTitle>
          </DialogHeader>
          <div className="field">
            <input
              autoFocus
              type="text"
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") handleFinishRename();
                if (e.key === "Escape") setIsRenaming(false);
              }}
              placeholder="Project name..."
            />
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <button onClick={() => setIsRenaming(false)} className="btn">
              Cancel
            </button>
            <button onClick={handleFinishRename} className="btn btn--primary">
              Save
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
