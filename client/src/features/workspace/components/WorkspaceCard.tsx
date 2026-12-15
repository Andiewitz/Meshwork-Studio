import "@/components/layout/dashboard-theme.css";
import { Workspace } from "@shared/schema";
import { formatDistanceToNow } from "date-fns/formatDistanceToNow";
import {
  EllipsisHorizontalIcon,
  PencilIcon,
  TrashIcon,
  DocumentDuplicateIcon,
  StarIcon,
  ArrowPathIcon,
  ExclamationTriangleIcon,
  LinkIcon,
} from "@heroicons/react/24/outline";
import { StarIcon as StarSolid } from "@heroicons/react/24/solid";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { useLocation } from "wouter";
import { useState, useRef, useEffect } from "react";
import {
  useUpdateWorkspace,
  useDuplicateWorkspace,
  useRetryCanvasCopy,
} from "@/hooks/use-workspaces";
import { useAuth } from "@/hooks/use-auth";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { useHandOutline } from "@/lib/sketch/Hand";
import { WorkspacePreview } from "./WorkspacePreview";

interface WorkspaceCardProps {
  workspace: Workspace;
  onDelete?: (id: string) => void;
  isSelected?: boolean;
  onToggleSelect?: (id: string) => void;
  isMultiSelectMode?: boolean;
  isDeleting?: boolean;
  viewMode?: "grid" | "list";
}

/**
 * WorkspaceCard (dashboard fit, R-29): a flat paper project card.
 * Keeps every real action (open, rename, duplicate, favorite, delete,
 * retry canvas copy) and adds Copy link; the name is a stretched link so
 * the whole card opens the project. No lift transform (R-30).
 */
export function WorkspaceCard({
  workspace,
  onDelete,
  isSelected,
  onToggleSelect,
  isMultiSelectMode,
  isDeleting,
  viewMode = "grid",
}: WorkspaceCardProps) {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const { user } = useAuth();
  const updateWorkspace = useUpdateWorkspace();
  const duplicateWorkspace = useDuplicateWorkspace();
  const retryCanvasCopy = useRetryCanvasCopy();
  const isShared =
    workspace.userId !== null &&
    user?.id !== undefined &&
    workspace.userId !== user.id;

  const [isRenaming, setIsRenaming] = useState(false);
  const [title, setTitle] = useState(workspace.title);
  const inputRef = useRef<HTMLInputElement>(null);
  // Card = a small paper sheet with a pencil outline (R-16/R-29). Seed per
  // workspace so a re-render or resize keeps the same drawn shape.
  const cardHandRef = useHandOutline<HTMLDivElement>({
    seed: `proj:${workspace.id}`,
  });

  useEffect(() => {
    if (isRenaming) {
      setTimeout(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      }, 50);
    }
  }, [isRenaming]);

  const handleRename = async () => {
    if (!title.trim() || title === workspace.title) {
      setIsRenaming(false);
      setTitle(workspace.title);
      return;
    }
    try {
      await updateWorkspace.mutateAsync({
        id: workspace.id,
        title: title.trim(),
      });
      setIsRenaming(false);
    } catch {
      toast({
        title: "Error",
        description: "Failed to rename project.",
        variant: "destructive",
      });
    }
  };

  const handleDuplicate = async () => {
    try {
      await duplicateWorkspace.mutateAsync({
        id: workspace.id,
        title: `${workspace.title} (Copy)`,
      });
    } catch {
      toast({
        title: "Error",
        description: "Failed to duplicate project.",
        variant: "destructive",
      });
    }
  };

  const handleRetryCanvasCopy = async () => {
    try {
      await retryCanvasCopy.mutateAsync(workspace.id);
      toast({ title: "Canvas copy retrying" });
    } catch {
      toast({
        title: "Retry failed",
        description: "The canvas copy could not be queued.",
        variant: "destructive",
      });
    }
  };

  const handleToggleFavorite = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await updateWorkspace.mutateAsync({
        id: workspace.id,
        isFavorite: !workspace.isFavorite,
      });
    } catch {
      toast({
        title: "Error",
        description: "Failed to update favorite.",
        variant: "destructive",
      });
    }
  };

  const handleCopyLink = async (e?: React.MouseEvent) => {
    e?.stopPropagation();
    const url = `${window.location.origin}/workspace/${workspace.id}`;
    try {
      await navigator.clipboard.writeText(url);
      toast({ title: "Link copied" });
    } catch {
      toast({
        title: "Copy failed",
        description: "The link could not be copied.",
        variant: "destructive",
      });
    }
  };

  const displayDate = workspace.updatedAt
    ? new Date(workspace.updatedAt)
    : workspace.createdAt
      ? new Date(workspace.createdAt)
      : new Date();
  const updatedText = formatDistanceToNow(displayDate, { addSuffix: true });
  const canvasCopyPending = workspace.canvasCopyStatus === "copying";
  const canvasCopyFailed = workspace.canvasCopyStatus === "failed";
  const openWorkspace = () => {
    if (canvasCopyPending || canvasCopyFailed) {
      toast({
        title: canvasCopyPending
          ? "Canvas copy in progress"
          : "Canvas copy failed",
        description: canvasCopyPending
          ? "This project will open when its canvas is ready."
          : "Retry the canvas copy from this project's menu.",
        variant: canvasCopyFailed ? "destructive" : undefined,
      });
      return;
    }
    setLocation(`/workspace/${workspace.id}`);
  };

  const MenuItems = () => (
    <>
      {!isShared && (
        <>
          <DropdownMenuItem
            onClick={(e) => {
              e.stopPropagation();
              setIsRenaming(true);
            }}
            className="dash-mi cursor-figma-pointer dashboard-focus-ink"
          >
            <PencilIcon className="w-4 h-4 mr-2" aria-hidden="true" /> Rename
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={(e) => {
              e.stopPropagation();
              handleDuplicate();
            }}
            className="dash-mi cursor-figma-pointer dashboard-focus-ink"
          >
            <DocumentDuplicateIcon
              className="w-4 h-4 mr-2"
              aria-hidden="true"
            />{" "}
            Duplicate
          </DropdownMenuItem>
        </>
      )}
      {canvasCopyFailed && (
        <DropdownMenuItem
          onClick={(event) => {
            event.stopPropagation();
            void handleRetryCanvasCopy();
          }}
          className="dash-mi cursor-figma-pointer dashboard-focus-ink"
        >
          <ArrowPathIcon className="w-4 h-4 mr-2" aria-hidden="true" /> Retry
          canvas copy
        </DropdownMenuItem>
      )}
      <DropdownMenuItem
        onClick={(e) => void handleCopyLink(e)}
        className="dash-mi cursor-figma-pointer dashboard-focus-ink"
      >
        <LinkIcon className="w-4 h-4 mr-2" aria-hidden="true" /> Copy link
      </DropdownMenuItem>
      {!isShared && (
        <>
          <DropdownMenuSeparator className="bg-outline-variant/20" />
          <DropdownMenuItem
            onClick={(e) => {
              e.stopPropagation();
              onDelete?.(workspace.id);
            }}
            className="dash-mi cursor-figma-pointer text-error focus:bg-error/10 focus:text-error"
          >
            <TrashIcon className="w-4 h-4 mr-2" aria-hidden="true" /> Delete
          </DropdownMenuItem>
        </>
      )}
    </>
  );

  const ContextMenuItems = () => (
    <>
      {!isShared && (
        <>
          <ContextMenuItem
            onClick={(e) => {
              e.stopPropagation();
              setIsRenaming(true);
            }}
            className="dash-mi cursor-figma-pointer"
          >
            <PencilIcon className="w-4 h-4 mr-2" aria-hidden="true" /> Rename
          </ContextMenuItem>
          <ContextMenuItem
            onClick={(e) => {
              e.stopPropagation();
              handleDuplicate();
            }}
            className="dash-mi cursor-figma-pointer"
          >
            <DocumentDuplicateIcon
              className="w-4 h-4 mr-2"
              aria-hidden="true"
            />{" "}
            Duplicate
          </ContextMenuItem>
        </>
      )}
      {canvasCopyFailed && (
        <ContextMenuItem
          onClick={(event) => {
            event.stopPropagation();
            void handleRetryCanvasCopy();
          }}
          className="dash-mi cursor-figma-pointer"
        >
          <ArrowPathIcon className="w-4 h-4 mr-2" aria-hidden="true" /> Retry
          canvas copy
        </ContextMenuItem>
      )}
      <ContextMenuItem
        onClick={(e) => void handleCopyLink(e)}
        className="dash-mi cursor-figma-pointer"
      >
        <LinkIcon className="w-4 h-4 mr-2" aria-hidden="true" /> Copy link
      </ContextMenuItem>
      {!isShared && (
        <ContextMenuItem
          onClick={(e) => {
            e.stopPropagation();
            onDelete?.(workspace.id);
          }}
          className="dash-mi cursor-figma-pointer text-error focus:bg-error/10 focus:text-error"
        >
          <TrashIcon className="w-4 h-4 mr-2" aria-hidden="true" /> Delete
        </ContextMenuItem>
      )}
    </>
  );

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div
          ref={cardHandRef}
          data-hand=""
          data-seed={`proj:${workspace.id}`}
          data-pid={workspace.id}
          className={cn(
            "proj sketch-hand-host group relative dashboard-workspace-card",
            isSelected && "dashboard-workspace-card--selected",
            isDeleting && "opacity-50 pointer-events-none grayscale",
          )}
          onClick={() =>
            isMultiSelectMode ? onToggleSelect?.(workspace.id) : openWorkspace()
          }
        >
          {isSelected && (
            <div
              aria-hidden="true"
              className="absolute inset-0 rounded-[12px] pointer-events-none z-10"
              style={{ boxShadow: "0 0 0 2px var(--ring)" }}
            />
          )}

          {/* Thumbnail */}
          <div className="thumb">
            <WorkspacePreview workspaceId={workspace.id} />

            {/* Shared badge (kept hook for presence tests; chip in meta carries the label) */}
            {isShared && (
              <span className="paper workspace-shared-badge chip sr-only">
                Shared
              </span>
            )}

            {(canvasCopyPending || canvasCopyFailed) && (
              <div
                className={cn(
                  "paper dash-copy-badge flex items-center gap-1 px-2 py-0.5 rounded-full border",
                  canvasCopyFailed
                    ? "workspace-copy-failed bg-red-500/20 border-red-400/30 text-red-300"
                    : "workspace-copy-pending bg-amber-500/20 border-amber-300/30 text-amber-200",
                )}
              >
                {canvasCopyFailed ? (
                  <ExclamationTriangleIcon
                    className="w-3 h-3"
                    aria-hidden="true"
                  />
                ) : (
                  <ArrowPathIcon
                    className="w-3 h-3 animate-spin"
                    aria-hidden="true"
                  />
                )}
                <span className="text-[9px] font-bold uppercase tracking-widest">
                  {canvasCopyFailed ? "Copy failed" : "Copying"}
                </span>
              </div>
            )}

            {/* Favorite star */}
            {!isShared && (
              <button
                type="button"
                onClick={handleToggleFavorite}
                aria-pressed={!!workspace.isFavorite}
                aria-label={
                  workspace.isFavorite
                    ? "Remove from favorites"
                    : "Add to favorites"
                }
                className={cn(
                  "tool star cursor-figma-pointer",
                  workspace.isFavorite ? "dashboard-ink" : "dashboard-muted",
                )}
              >
                {workspace.isFavorite ? (
                  <StarSolid
                    className="w-4 h-4 fill-current"
                    aria-hidden="true"
                  />
                ) : (
                  <StarIcon className="w-4 h-4" aria-hidden="true" />
                )}
              </button>
            )}

            {/* Actions menu */}
            <div onClick={(e) => e.stopPropagation()}>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-label="Project actions"
                    className="tool more cursor-figma-pointer dashboard-muted dashboard-hover-ink"
                  >
                    <EllipsisHorizontalIcon
                      className="w-4 h-4"
                      aria-hidden="true"
                    />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="end"
                  className="menu dash-menu dashboard-workspace-menu overflow-hidden p-1.5 min-w-[200px] z-50"
                >
                  <MenuItems />
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>

          <div className="meta">
            <div className="name">
              {isRenaming ? (
                <input
                  ref={inputRef}
                  value={title}
                  aria-label="Project name"
                  onChange={(e) => setTitle(e.target.value)}
                  onBlur={handleRename}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleRename();
                    if (e.key === "Escape") {
                      setIsRenaming(false);
                      setTitle(workspace.title);
                    }
                  }}
                  onClick={(e) => e.stopPropagation()}
                  className="rename"
                />
              ) : (
                <>
                  <button
                    type="button"
                    className="proj__link"
                    onClick={(e) => {
                      e.stopPropagation();
                      openWorkspace();
                    }}
                  >
                    {workspace.title || "Untitled"}
                  </button>
                  {isShared && <span className="chip">Shared</span>}
                </>
              )}
            </div>
            <span>
              {isShared
                ? `Shared · edited ${updatedText}`
                : `Last edited ${updatedText}`}
            </span>
          </div>
        </div>
      </ContextMenuTrigger>

      <ContextMenuContent className="menu dash-menu dashboard-workspace-menu p-1.5 min-w-[200px]">
        <ContextMenuItems />
      </ContextMenuContent>
    </ContextMenu>
  );
}
