import { useState, useMemo, useEffect, useRef } from "react";
import { Helmet } from "react-helmet-async";
import { Link, useLocation } from "wouter";
import {
  useWorkspaces,
  useCreateWorkspace,
} from "@/features/projects/api/use-workspaces";
import { useAuth } from "@/hooks/use-auth";
import { DeleteProjectDialog } from "@/features/projects/components/DeleteProjectDialog";
import { useProjectDeletion } from "@/features/projects/actions/use-project-deletion";
import {
  PENDING_TEMPLATE_KEY,
  readPendingTemplate,
  writePendingTemplate,
  saveTemplateCanvas,
} from "@/features/projects/templates/template-recovery";
import { formatUserErrorMessage } from "@/lib/error-utils";
import { WorkspaceCard } from "@/features/projects/components/WorkspaceCard";
import { CreateWorkspaceDialog } from "@/features/projects/components/CreateWorkspaceDialog";
import {
  MagnifyingGlassIcon as Search,
  Squares2X2Icon as LayoutGrid,
  Bars3Icon as List,
  CubeIcon as Package,
  PlusIcon as Plus,
} from "@heroicons/react/24/outline";
import { motion, AnimatePresence } from "framer-motion";

const TABS = ["My projects", "Recently updated"] as const;
type Tab = (typeof TABS)[number];

export default function Home() {
  const [location, setLocation] = useLocation();
  const { user } = useAuth();
  const {
    data: workspaces,
    isLoading: isWorkspacesLoading,
    isError: isWorkspacesError,
    error: workspacesError,
    isFetching: isWorkspacesFetching,
    refetch: refetchWorkspaces,
  } = useWorkspaces();
  const deletion = useProjectDeletion();
  const { isDeleting } = deletion;
  const createWorkspace = useCreateWorkspace();

  const [isGeneratingBlueprint, setIsGeneratingBlueprint] = useState(false);
  const [templateError, setTemplateError] = useState("");
  const [pendingProjectId, setPendingProjectId] = useState<string>();
  const attemptedTemplate = useRef(false);
  const templateInFlight = useRef(false);

  async function executeTemplateCreation() {
    if (!user || templateInFlight.current) return;
    templateInFlight.current = true;
    setIsGeneratingBlueprint(true);
    setTemplateError("");
    try {
      let pending = readPendingTemplate(user.id);
      if (!pending) return;
      // Claim legacy, unowned pending templates before making any requests.
      writePendingTemplate(pending);
      if (!pending.projectId) {
        if (pending.creationStarted)
          throw new Error(
            "Project creation may have completed. Check your project list before discarding this template and trying again.",
          );
        pending = { ...pending, creationStarted: true };
        writePendingTemplate(pending);
        const ws = await createWorkspace.mutateAsync({
          title: pending.template.title,
          description: pending.template.description,
          type: "architecture",
          groups: [],
          tags: [pending.template.category],
        });
        pending = { ...pending, projectId: ws.id };
        writePendingTemplate(pending);
      }
      setPendingProjectId(pending.projectId);
      await saveTemplateCanvas(pending);
      localStorage.removeItem(PENDING_TEMPLATE_KEY);
      setLocation(`/workspace/${pending.projectId}`);
    } catch (error) {
      setTemplateError(
        error instanceof Error
          ? error.message
          : "Could not create the project. Try again.",
      );
    } finally {
      templateInFlight.current = false;
      setIsGeneratingBlueprint(false);
    }
  }

  useEffect(() => {
    if (
      user &&
      !attemptedTemplate.current &&
      localStorage.getItem(PENDING_TEMPLATE_KEY)
    ) {
      attemptedTemplate.current = true;
      void executeTemplateCreation();
    }
  }, [user]);

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [activeTab, setActiveTab] = useState<Tab>("My projects");
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");

  const isWorkspacesPage = location === "/workspaces";

  const handleDelete = (id: string) => {
    const project = workspaces?.find((item) => item.id === id);
    if (project) deletion.requestDeletion(id, project.title || "Untitled");
  };

  const firstName = user?.firstName || user?.email?.split("@")[0] || "there";

  const filteredWorkspaces = useMemo(() => {
    if (!workspaces) return [];
    let result = workspaces.filter(
      (ws) =>
        ws.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
        ws.type.toLowerCase().includes(searchTerm.toLowerCase()),
    );
    if (activeTab === "Recently updated") {
      result = [...result].sort((a, b) => {
        const dateA = new Date(a.updatedAt || a.createdAt || 0).getTime();
        const dateB = new Date(b.updatedAt || b.createdAt || 0).getTime();
        return dateB - dateA;
      });
    } else {
      result = [...result].sort((a, b) => {
        if (a.isFavorite && !b.isFavorite) return -1;
        if (!a.isFavorite && b.isFavorite) return 1;
        const dateA = new Date(a.updatedAt || a.createdAt || 0).getTime();
        const dateB = new Date(b.updatedAt || b.createdAt || 0).getTime();
        return dateB - dateA;
      });
    }
    return result;
  }, [workspaces, searchTerm, activeTab]);

  const displayWorkspaces = isWorkspacesPage
    ? filteredWorkspaces
    : filteredWorkspaces.slice(0, 20);

  return (
    <>
      <Helmet>
        <title>{isWorkspacesPage ? "Projects" : "Home"}</title>
      </Helmet>

      {/* Blueprint Generation Banner */}
      {isGeneratingBlueprint && (
        <div className="absolute top-0 left-0 right-0 z-50 bg-primary/10 border-b border-primary/20 px-6 py-2 flex items-center justify-center animate-pulse">
          <span className="text-xs text-primary font-medium">
            Generating Architecture Blueprint... Please wait.
          </span>
        </div>
      )}

      {templateError && (
        <div role="alert" className="p-4 dashboard-ink">
          <p>{templateError}</p>
          <button
            type="button"
            className="btn"
            onClick={() => void executeTemplateCreation()}
          >
            Retry template
          </button>
          {pendingProjectId && (
            <Link href={`/workspace/${pendingProjectId}`}>Open project</Link>
          )}
          <button
            type="button"
            className="btn"
            onClick={() => {
              localStorage.removeItem(PENDING_TEMPLATE_KEY);
              setTemplateError("");
            }}
          >
            Discard template
          </button>
        </div>
      )}

      {/* Main Canvas view sitting inside DashboardLayout's rounded container */}
      <div className="home-canvas relative flex-1 flex flex-col justify-between overflow-hidden dashboard-home-surface min-h-full">
        {/* Board paper: the same dot grid + tonal mottle as the canvas.
            Replaces the old blurred colour blobs (no blur, no glass, H2). */}
        <div
          aria-hidden="true"
          className="board absolute inset-0 -z-0 pointer-events-none"
        />

        {/* ── Center Hero ── */}
        <div className="flex-1 flex flex-col items-center justify-center pt-10 pb-6 relative z-10 px-6">
          {/* Heading */}
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1], delay: 0.1 }}
            className="flex flex-col items-center text-center"
          >
            <h1 className="text-[clamp(2.2rem,4vw,3.2rem)] font-bold dashboard-ink leading-tight tracking-tight mb-3 font-headline">
              What should we build, {firstName}?
            </h1>
            <p className="text-[14.5px] dashboard-secondary mb-8 max-w-md leading-relaxed">
              Design, auto-sync, and manage cloud infrastructure diagrams.
            </p>
            <div className="flex flex-wrap justify-center gap-3">
              <button
                onClick={() => setIsCreateOpen(true)}
                className="btn btn--primary px-6 text-sm cursor-figma-pointer"
              >
                <Plus className="w-4 h-4" />
                New project
              </button>
              <Link href="/templates" className="btn px-6 text-sm">
                <Package className="h-4 w-4" /> Browse templates
              </Link>
            </div>
          </motion.div>
        </div>

        {/* ── Bottom Floating Card Container (Nested inside the curved canvas) ── */}
        <div className="p-4 sm:p-6 relative z-20 shrink-0">
          <motion.div
            initial={{ opacity: 0, y: 30 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1], delay: 0.2 }}
            className="home-projects w-full dashboard-projects-surface rounded-[14px] p-5 sm:p-6 flex flex-col min-h-[480px] max-h-[600px]"
          >
            {/* Header / Tabs */}
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b dashboard-border mb-3">
              <div className="flex flex-wrap items-center gap-2">
                {/* Search icon button */}
                <div className="relative flex items-center">
                  <Search className="absolute left-2.5 w-3.5 h-3.5 dashboard-muted" />
                  <input
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    type="text"
                    placeholder="Search..."
                    className="dashboard-tint border-[1.5px] dashboard-border rounded-[6px] pl-8 pr-3 py-1.5 text-xs dashboard-ink dashboard-placeholder outline-none dashboard-focus-border transition-colors w-36 sm:w-44"
                  />
                </div>

                {/* Tabs: Sketch segmented control (pressed = raised paper). */}
                <div className="seg" role="group" aria-label="Project list">
                  {TABS.map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      aria-pressed={activeTab === tab}
                      onClick={() => setActiveTab(tab)}
                      className="px-3 cursor-figma-pointer"
                    >
                      {tab}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-2">
                {/* View toggle: Sketch segmented control. */}
                <div className="seg" role="group" aria-label="View mode">
                  <button
                    type="button"
                    aria-label="Grid view"
                    aria-pressed={viewMode === "grid"}
                    onClick={() => setViewMode("grid")}
                    className="w-7 cursor-figma-pointer"
                  >
                    <LayoutGrid className="mx-auto h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="List view"
                    aria-pressed={viewMode === "list"}
                    onClick={() => setViewMode("list")}
                    className="w-7 cursor-figma-pointer"
                  >
                    <List className="mx-auto h-3.5 w-3.5" />
                  </button>
                </div>

                {!isWorkspacesPage && filteredWorkspaces.length > 20 && (
                  <Link href="/workspaces">
                    <span className="text-xs dashboard-muted dashboard-hover-ink transition-colors cursor-figma-pointer font-medium ml-2">
                      Browse all →
                    </span>
                  </Link>
                )}
              </div>
            </div>

            {/* Grid / Content Container */}
            <div className="overflow-y-auto flex-1 pr-1">
              {isWorkspacesError && (
                <div
                  role="alert"
                  className="mb-3 rounded-lg border dashboard-border p-3 text-xs dashboard-secondary"
                >
                  <p>
                    {formatUserErrorMessage(
                      workspacesError,
                      "Project listing is temporarily unavailable.",
                    )}
                  </p>
                  {workspaces && (
                    <p className="mt-1">
                      Previously loaded projects may be out of date.
                    </p>
                  )}
                  <button
                    type="button"
                    disabled={isWorkspacesFetching}
                    onClick={() => {
                      void refetchWorkspaces();
                    }}
                    className="mt-2 rounded-lg dashboard-tint px-3 py-1 dashboard-ink dashboard-hover-tint disabled:opacity-50"
                  >
                    Retry
                  </button>
                </div>
              )}
              {isWorkspacesLoading ? (
                <div
                  role="status"
                  aria-label="Loading projects"
                  className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3"
                >
                  {[1, 2, 3].map((i) => (
                    <div
                      key={i}
                      aria-hidden="true"
                      className="overflow-hidden rounded-xl border dashboard-border motion-safe:animate-pulse"
                    >
                      <div className="aspect-video dashboard-tint" />
                      <div className="space-y-2 p-4">
                        <div className="h-4 w-2/3 rounded dashboard-tint" />
                        <div className="h-3 w-1/2 rounded dashboard-tint" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : isWorkspacesError &&
                !workspaces ? null : filteredWorkspaces.length === 0 &&
                !searchTerm ? (
                <div className="flex flex-col items-center justify-center py-8 text-center gap-2">
                  <Package className="h-6 w-6 dashboard-muted" />
                  <p className="text-xs font-medium dashboard-secondary">
                    No projects yet
                  </p>
                  <button
                    onClick={() => setIsCreateOpen(true)}
                    className="px-3 py-1 rounded-lg dashboard-tint text-xs dashboard-ink dashboard-hover-tint transition-all cursor-figma-pointer"
                  >
                    Create one
                  </button>
                </div>
              ) : (
                <AnimatePresence mode="popLayout">
                  {viewMode === "grid" ? (
                    <motion.div
                      key="grid"
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3"
                    >
                      {displayWorkspaces.map((workspace) => (
                        <WorkspaceCard
                          key={workspace.id}
                          workspace={workspace}
                          onDelete={handleDelete}
                          isDeleting={isDeleting}
                          viewMode="grid"
                        />
                      ))}
                      <button
                        type="button"
                        onClick={() => setIsCreateOpen(true)}
                        className="dashboard-create-tile flex min-h-40 flex-col items-center justify-center gap-2 rounded-[10px] border-[1.5px] border-dashed p-6 text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
                      >
                        <Plus className="h-7 w-7" /> New project
                      </button>
                    </motion.div>
                  ) : (
                    <motion.div
                      key="list"
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      className="flex flex-col gap-2"
                    >
                      {displayWorkspaces.map((workspace) => (
                        <WorkspaceCard
                          key={workspace.id}
                          workspace={workspace}
                          onDelete={handleDelete}
                          isDeleting={isDeleting}
                          viewMode="list"
                        />
                      ))}
                    </motion.div>
                  )}
                </AnimatePresence>
              )}
            </div>
          </motion.div>
        </div>
      </div>

      <DeleteProjectDialog deletion={deletion} />
      <CreateWorkspaceDialog
        open={isCreateOpen}
        onOpenChange={setIsCreateOpen}
      />
    </>
  );
}
