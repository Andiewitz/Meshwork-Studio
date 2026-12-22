import { ProjectInvitations } from "@/features/projects/sharing/ProjectInvitations";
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
  ChevronDownIcon as ChevronDown,
  CheckIcon as Check,
} from "@heroicons/react/24/outline";
import { Hand } from "@/lib/sketch/Hand";
import { getRecentProjectIds } from "@/features/projects/recent-projects";

type Tab = "mine" | "shared" | "recent";
type SortKey = "edited" | "name" | "created";
type ViewMode = "grid" | "list";

const SORT_LABELS: Record<SortKey, string> = {
  edited: "Last edited",
  name: "Name",
  created: "Date created",
};
const VIEW_KEY = "meshwork.home.view";
const SORT_KEY = "meshwork.home.sort";

function readView(): ViewMode {
  try {
    return localStorage.getItem(VIEW_KEY) === "list" ? "list" : "grid";
  } catch {
    return "grid";
  }
}
function readSort(): SortKey {
  try {
    const v = localStorage.getItem(SORT_KEY);
    return v === "name" || v === "created" ? v : "edited";
  } catch {
    return "edited";
  }
}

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
  const [activeTab, setActiveTab] = useState<Tab>("mine");
  const [viewMode, setViewMode] = useState<ViewMode>(readView);
  const [sortKey, setSortKey] = useState<SortKey>(readSort);
  const [sortOpen, setSortOpen] = useState(false);
  const sortRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      localStorage.setItem(VIEW_KEY, viewMode);
    } catch {
      /* private mode: keep the choice in memory only */
    }
  }, [viewMode]);
  useEffect(() => {
    try {
      localStorage.setItem(SORT_KEY, sortKey);
    } catch {
      /* private mode: keep the choice in memory only */
    }
  }, [sortKey]);
  useEffect(() => {
    if (!sortOpen) return;
    const onDown = (e: MouseEvent) => {
      if (sortRef.current && !sortRef.current.contains(e.target as Node)) {
        setSortOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSortOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [sortOpen]);

  const isWorkspacesPage = location === "/workspaces";
  const isStarredPage = location === "/starred";

  const handleDelete = (id: string) => {
    const project = workspaces?.find((item) => item.id === id);
    if (project) deletion.requestDeletion(id, project.title || "Untitled");
  };

  const firstName = user?.firstName || user?.email?.split("@")[0] || "there";

  const filteredWorkspaces = useMemo(() => {
    if (!workspaces) return [];
    const q = searchTerm.trim().toLowerCase();
    let result = workspaces.filter((ws) => {
      if (q && !ws.title.toLowerCase().includes(q)) return false;
      const owned = !ws.userId || !user?.id || ws.userId === user.id;
      if (isStarredPage) return owned && !!ws.isFavorite;
      if (activeTab === "mine") return owned;
      if (activeTab === "shared") return !owned;
      return true;
    });
    const edited = (ws: (typeof workspaces)[number]) =>
      new Date(ws.updatedAt || ws.createdAt || 0).getTime();
    if (activeTab === "recent" && !isStarredPage) {
      const recentIds = getRecentProjectIds();
      const order = new Map(recentIds.map((id, index) => [id, index]));
      result = result
        .filter((workspace) => order.has(workspace.id))
        .sort(
          (a, b) =>
            (order.get(a.id) ?? Infinity) - (order.get(b.id) ?? Infinity),
        );
    } else if (sortKey === "name") {
      result = [...result].sort((a, b) =>
        a.title.localeCompare(b.title, undefined, { sensitivity: "base" }),
      );
    } else if (sortKey === "created") {
      result = [...result].sort(
        (a, b) =>
          new Date(b.createdAt || 0).getTime() -
          new Date(a.createdAt || 0).getTime(),
      );
    } else {
      result = [...result].sort((a, b) => edited(b) - edited(a));
    }
    return result;
  }, [workspaces, searchTerm, activeTab, sortKey, user?.id, isStarredPage]);

  const displayWorkspaces =
    isWorkspacesPage || isStarredPage
      ? filteredWorkspaces
      : filteredWorkspaces.slice(0, 20);

  const TABS: { key: Tab; long: string; short: string }[] = [
    { key: "mine", long: "My projects", short: "My projects" },
    { key: "shared", long: "Shared with me", short: "Shared" },
    { key: "recent", long: "Recently viewed", short: "Recent" },
  ];

  const sortLabel =
    activeTab === "recent" ? "Last viewed" : SORT_LABELS[sortKey];

  return (
    <>
      <Helmet>
        <title>
          {isStarredPage
            ? "Starred projects"
            : isWorkspacesPage
              ? "Projects"
              : "Home"}
        </title>
      </Helmet>

      <header className="page dash-page">
        <div>
          <h1>
            {isStarredPage
              ? "Starred projects"
              : `What should we build, ${firstName}?`}
          </h1>
          <p>
            {isStarredPage
              ? "Your saved diagrams, ready when you are."
              : "Design, auto-sync, and manage cloud infrastructure diagrams."}
          </p>
        </div>
        <div className="actions">
          <Hand seed="act-templates" r={8}>
            <Link href="/templates" className="btn">
              <Package aria-hidden="true" /> Browse templates
            </Link>
          </Hand>
          <Hand seed="act-new" r={8}>
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => setIsCreateOpen(true)}
            >
              <Plus aria-hidden="true" /> New project
            </button>
          </Hand>
        </div>
      </header>
      {user?.id && <ProjectInvitations key={user.id} userId={user.id} />}

      {isGeneratingBlueprint && (
        <div className="dash-blueprint" role="status">
          Generating Architecture Blueprint... Please wait.
        </div>
      )}

      {templateError && (
        <div role="alert" className="dash-error">
          <span>{templateError}</span>
          <button
            type="button"
            className="btn"
            onClick={() => void executeTemplateCreation()}
          >
            Retry template
          </button>
          {pendingProjectId && (
            <Link href={`/workspace/${pendingProjectId}`} className="btn">
              Open project
            </Link>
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

      <div className="bar">
        {!isStarredPage && (
          <Hand seed="tabs" r={10}>
            <div className="seg" id="tabs" role="group" aria-label="Projects">
              {TABS.map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  aria-pressed={activeTab === tab.key}
                  onClick={() => setActiveTab(tab.key)}
                >
                  <span className="tl">{tab.long}</span>
                  <span className="ts">{tab.short}</span>
                </button>
              ))}
            </div>
          </Hand>
        )}

        <div className="bar__r">
          <Hand seed="search2" r={6}>
            <label className="field search2 dash-search2">
              <Search className="dash-field-icon" aria-hidden="true" />
              <input
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                type="search"
                placeholder="Search projects"
                aria-label="Search projects"
                autoComplete="off"
                spellCheck={false}
              />
            </label>
          </Hand>

          <div ref={sortRef} style={{ position: "relative" }}>
            <Hand seed="sort" r={8}>
              <button
                type="button"
                id="sortBtn"
                className="btn"
                disabled={activeTab === "recent"}
                aria-haspopup="menu"
                aria-expanded={sortOpen}
                onClick={() => setSortOpen((v) => !v)}
              >
                <span>{sortLabel}</span>
                <ChevronDown aria-hidden="true" />
              </button>
            </Hand>
            {sortOpen && activeTab !== "recent" && (
              <div className="paper menu dash-pop dash-menu" role="menu">
                <div className="mi-list">
                  {(Object.keys(SORT_LABELS) as SortKey[]).map((key) => (
                    <button
                      key={key}
                      type="button"
                      role="menuitemradio"
                      aria-checked={sortKey === key}
                      className="mi"
                      onClick={() => {
                        setSortKey(key);
                        setSortOpen(false);
                      }}
                    >
                      <span>{SORT_LABELS[key]}</span>
                      {sortKey === key && (
                        <span className="ck">
                          <Check aria-hidden="true" />
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <Hand seed="view" r={10}>
            <div className="seg" id="view" role="group" aria-label="View mode">
              <button
                type="button"
                aria-label="Grid view"
                aria-pressed={viewMode === "grid"}
                onClick={() => setViewMode("grid")}
              >
                <LayoutGrid aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label="List view"
                aria-pressed={viewMode === "list"}
                onClick={() => setViewMode("list")}
              >
                <List aria-hidden="true" />
              </button>
            </div>
          </Hand>
        </div>
      </div>

      {isWorkspacesError && (
        <div role="alert" className="dash-error">
          <span>
            {formatUserErrorMessage(
              workspacesError,
              "Project listing is temporarily unavailable.",
            )}
            {workspaces && " Previously loaded projects may be out of date."}
          </span>
          <button
            type="button"
            className="btn"
            disabled={isWorkspacesFetching}
            onClick={() => {
              void refetchWorkspaces();
            }}
          >
            Retry
          </button>
        </div>
      )}

      {isWorkspacesLoading ? (
        <div
          role="status"
          aria-label="Loading projects"
          className={`grid dash-grid ${viewMode === "list" ? "is-list" : ""}`}
        >
          {[1, 2, 3].map((i) => (
            <div key={i} className="proj" aria-hidden="true">
              <div className="thumb">
                <div className="dash-skel" style={{ height: "100%" }} />
              </div>
              <div className="meta">
                <div
                  className="dash-skel"
                  style={{ height: 14, width: "60%" }}
                />
                <div
                  className="dash-skel"
                  style={{ height: 12, width: "40%" }}
                />
              </div>
            </div>
          ))}
        </div>
      ) : isWorkspacesError &&
        !workspaces ? null : filteredWorkspaces.length === 0 ? (
        <div className="empty-state dash-empty-state">
          <h2>
            {searchTerm
              ? "No projects match your search"
              : isStarredPage
                ? "No starred projects yet"
                : activeTab === "shared"
                  ? "Nothing shared with you yet"
                  : activeTab === "recent"
                    ? "No recently viewed projects"
                    : "No projects yet"}
          </h2>
          <p>
            {searchTerm
              ? "Try a different search."
              : isStarredPage
                ? "Star a project from its card to keep it close at hand."
                : activeTab === "recent"
                  ? "Projects you open will appear here."
                  : "Create your first project to get started."}
          </p>
          {!searchTerm && !isStarredPage && activeTab === "mine" && (
            <div className="actions">
              <Hand seed="empty-new" r={8}>
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={() => setIsCreateOpen(true)}
                >
                  <Plus aria-hidden="true" /> New project
                </button>
              </Hand>
            </div>
          )}
        </div>
      ) : (
        <>
          <section
            aria-label="Projects"
            className={`grid dash-grid ${viewMode === "list" ? "is-list" : ""}`}
          >
            {displayWorkspaces.map((workspace) => (
              <WorkspaceCard
                key={workspace.id}
                workspace={workspace}
                onDelete={handleDelete}
                isDeleting={isDeleting}
                viewMode={viewMode}
              />
            ))}
            {!isStarredPage && activeTab === "mine" && !searchTerm && (
              <NewProjectTile onClick={() => setIsCreateOpen(true)} />
            )}
          </section>

          {!isWorkspacesPage && filteredWorkspaces.length > 20 && (
            <Link href="/workspaces" className="dash-browseall">
              Browse all →
            </Link>
          )}
        </>
      )}

      <DeleteProjectDialog deletion={deletion} />
      <CreateWorkspaceDialog
        open={isCreateOpen}
        onOpenChange={setIsCreateOpen}
      />
    </>
  );
}

function NewProjectTile({ onClick }: { onClick: () => void }) {
  const svgRef = useRef<SVGSVGElement>(null);
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const host = svg.parentElement;
    if (!host) return;
    const w = host.offsetWidth;
    const h = host.offsetHeight;
    if (!w || !h) return;
    // Same dashed hand loop as the demo (Sketch.box with dasharray stroke).
    import("@/lib/sketch/sketch").then(({ Sketch }) => {
      if (!svgRef.current?.isConnected) return;
      svgRef.current.setAttribute("viewBox", `0 0 ${w} ${h}`);
      const b = Sketch.box(w, h, 12, "newtile", { amp: 1.1 });
      const path = svgRef.current.querySelector("path");
      path?.setAttribute("d", b.a);
    });
  }, []);
  return (
    <button type="button" className="new dash-new" onClick={onClick}>
      <svg
        ref={svgRef}
        className="dash"
        aria-hidden="true"
        preserveAspectRatio="none"
      >
        <path />
      </svg>
      <span className="ghost t dash-skel-ghost" aria-hidden="true" />
      <span className="ghost m dash-skel-ghost" aria-hidden="true" />
      <span className="lbl">
        <span className="ic">
          <Plus aria-hidden="true" />
        </span>
        New project
      </span>
    </button>
  );
}
