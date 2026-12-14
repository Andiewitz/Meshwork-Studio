import "@/components/layout/dashboard-theme.css";
import { Workspace } from "@shared/schema";
import { formatDistanceToNow } from "date-fns/formatDistanceToNow";
import { motion } from "framer-motion";
import {
  EllipsisVerticalIcon,
  PencilIcon,
  TrashIcon,
  ArrowTopRightOnSquareIcon,
  DocumentDuplicateIcon,
  StarIcon,
  UserGroupIcon,
  ArrowPathIcon,
  ExclamationTriangleIcon,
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
  // Card = a small paper sheet with a pencil outline (R-16). Seed per
  // workspace so a re-render or resize keeps the same drawn shape.
  const cardHandRef = useHandOutline<HTMLDivElement>({
    seed: `workspace-card-${workspace.id}`,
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
      <DropdownMenuItem
        onClick={openWorkspace}
        className="cursor-figma-pointer focus:bg-surface-container-high focus:text-primary"
      >
        <ArrowTopRightOnSquareIcon className="w-4 h-4 mr-2" /> Open
      </DropdownMenuItem>
      {!isShared && (
        <DropdownMenuItem
          onClick={(e) => {
            e.stopPropagation();
            setIsRenaming(true);
          }}
          className="cursor-figma-pointer focus:bg-surface-container-high dashboard-focus-ink"
        >
          <PencilIcon className="w-4 h-4 mr-2" /> Rename
        </DropdownMenuItem>
      )}
      {!isShared && (
        <DropdownMenuItem
          onClick={(e) => {
            e.stopPropagation();
            handleDuplicate();
          }}
          className="cursor-figma-pointer focus:bg-surface-container-high dashboard-focus-ink"
        >
          <DocumentDuplicateIcon className="w-4 h-4 mr-2" /> Duplicate
        </DropdownMenuItem>
      )}
      {canvasCopyFailed && !isShared && (
        <DropdownMenuItem
          onClick={(event) => {
            event.stopPropagation();
            void handleRetryCanvasCopy();
          }}
          className="cursor-figma-pointer focus:bg-surface-container-high dashboard-focus-ink"
        >
          <ArrowPathIcon className="w-4 h-4 mr-2" /> Retry canvas copy
        </DropdownMenuItem>
      )}
      {!isShared && (
        <>
          <DropdownMenuSeparator className="bg-outline-variant/20" />
          <DropdownMenuItem
            onClick={(e) => {
              e.stopPropagation();
              onDelete?.(workspace.id);
            }}
            className="text-error focus:bg-error/10 focus:text-error cursor-figma-pointer"
          >
            <TrashIcon className="w-4 h-4 mr-2" /> Delete
          </DropdownMenuItem>
        </>
      )}
    </>
  );

  return (
    <ContextMenu>
      <ContextMenuTrigger>
        <motion.div
          ref={cardHandRef}
          data-hand=""
          layout
          whileHover={viewMode === "grid" ? { y: -4 } : { x: 4 }}
          className={cn(
            "sketch-hand-host group transition-all duration-300 cursor-figma-pointer relative dashboard-workspace-card",
            viewMode === "grid"
              ? "p-1 rounded-[14px] flex flex-col"
              : "p-3 rounded-[14px] flex flex-row items-center gap-6",
            isSelected && "dashboard-workspace-card--selected",
            isDeleting && "opacity-50 pointer-events-none grayscale",
          )}
          onClick={() =>
            isMultiSelectMode ? onToggleSelect?.(workspace.id) : openWorkspace()
          }
        >
          {isSelected && (
            <div className="absolute inset-0 bg-primary/5 rounded-lg pointer-events-none z-10 border border-primary/30" />
          )}

          {/* Thumbnail */}
          <div
            className={cn(
              "overflow-hidden rounded-sm relative shrink-0 dashboard-workspace-preview",
              viewMode === "grid"
                ? "aspect-video mb-3 w-full"
                : "w-32 aspect-video",
            )}
          >
            <WorkspacePreview workspaceId={workspace.id} />

            {/* Shared badge */}
            {isShared && (
              <div className="paper workspace-shared-badge absolute top-3 left-3 z-20 flex items-center gap-1 px-2 py-0.5 rounded-full border-[1.5px] dashboard-border">
                <UserGroupIcon className="w-3 h-3" />
                <span className="text-[9px] font-bold uppercase tracking-widest">
                  Shared
                </span>
              </div>
            )}

            {(canvasCopyPending || canvasCopyFailed) && (
              <div
                className={cn(
                  "paper absolute bottom-3 left-3 z-20 flex items-center gap-1 px-2 py-0.5 rounded-full border",
                  canvasCopyFailed
                    ? "workspace-copy-failed bg-red-500/20 border-red-400/30 text-red-300"
                    : "workspace-copy-pending bg-amber-500/20 border-amber-300/30 text-amber-200",
                )}
              >
                {canvasCopyFailed ? (
                  <ExclamationTriangleIcon className="w-3 h-3" />
                ) : (
                  <ArrowPathIcon className="w-3 h-3 animate-spin" />
                )}
                <span className="text-[9px] font-bold uppercase tracking-widest">
                  {canvasCopyFailed ? "Copy failed" : "Copying"}
                </span>
              </div>
            )}

            {/* Favorite star */}
            {!isShared && (
              <button
                onClick={handleToggleFavorite}
                aria-label={
                  workspace.isFavorite
                    ? "Remove from favorites"
                    : "Add to favorites"
                }
                className={cn(
                  "absolute top-3 right-3 w-7 h-7 flex items-center justify-center rounded-full transition-all duration-200 z-20",
                  workspace.isFavorite
                    ? "dashboard-ink"
                    : "dashboard-muted opacity-0 group-hover:opacity-100 dashboard-hover-ink",
                )}
              >
                {workspace.isFavorite ? (
                  <StarSolid className="w-4 h-4 fill-current" />
                ) : (
                  <StarIcon className="w-4 h-4" />
                )}
              </button>
            )}
          </div>

          <div
            className={cn(
              "flex-1 flex",
              viewMode === "grid"
                ? "px-3 pb-3 flex-col justify-between"
                : "items-center justify-between pr-4",
            )}
          >
            <div>
              {isRenaming ? (
                <input
                  ref={inputRef}
                  value={title}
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
                  className="bg-transparent font-sans font-semibold dashboard-ink border-b-[1.5px] border-[var(--ring)] outline-none py-0 w-full mb-2"
                />
              ) : (
                <h4
                  className={cn(
                    "font-sans font-semibold dashboard-ink group-hover:text-primary transition-colors",
                    viewMode === "grid" ? "text-sm mb-1.5" : "text-lg mb-1",
                  )}
                >
                  {workspace.title || "Untitled"}
                </h4>
              )}
              {viewMode === "list" && (
                <span className="text-[10px] dashboard-muted font-label tracking-tight uppercase">
                  Last edited {updatedText}
                </span>
              )}
            </div>

            <div
              className={cn(
                "flex items-center",
                viewMode === "grid" ? "justify-between mt-auto" : "gap-8",
              )}
            >
              {viewMode === "grid" && (
                <span className="text-[10px] dashboard-muted font-label tracking-tight uppercase truncate mr-4">
                  Last edited {updatedText}
                </span>
              )}

              {/* 3-dot vertical menu */}
              <div onClick={(e) => e.stopPropagation()}>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button className="w-7 h-7 rounded-md flex items-center justify-center dashboard-muted dashboard-hover-ink dashboard-hover-tint transition-all opacity-0 group-hover:opacity-100 cursor-figma-pointer">
                      <EllipsisVerticalIcon className="w-4 h-4" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    align="end"
                    className="dashboard-workspace-menu rounded-xl shadow-2xl overflow-hidden p-1 min-w-[160px] z-50"
                  >
                    <MenuItems />
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </div>
          </div>
        </motion.div>
      </ContextMenuTrigger>

      <ContextMenuContent className="dashboard-workspace-menu rounded-xl shadow-2xl p-1 min-w-[160px]">
        <MenuItems />
      </ContextMenuContent>
    </ContextMenu>
  );
}
