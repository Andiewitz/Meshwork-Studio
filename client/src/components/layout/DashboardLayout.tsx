import "@/components/layout/dashboard-theme.css";
import { ReactNode, useState, useRef, useEffect, useCallback } from "react";
import { Link, useLocation } from "wouter";
import { AnimatePresence, motion } from "framer-motion";
import {
  GitFork as Github,
  LayoutDashboard,
  Box as Package,
  Cable as Users,
  Settings,
  CircleHelp as HelpCircle,
  LogOut,
  Search,
  Star,
  Folder as FolderKanban,
  Plus,
  ChevronRight,
  UserPlus,
  Menu as MenuIcon,
  X as XIcon,
} from "lucide-react";
import { CollaboratorsDialog } from "@/features/projects/sharing/CollaboratorsDialog";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { useAuth } from "@/hooks/use-auth";
import { useWorkspaces } from "@/features/projects/api/use-workspaces";
import {
  OnboardingFlow,
  useOnboardingComplete,
} from "@/components/ui/onboarding-modal";
import { PageErrorBoundary } from "@/components/ui/page-error-boundary";
import { ActionSearchBar } from "@/components/ui/action-searchbar";
import { Hand } from "@/lib/sketch/Hand";
import { Sketch } from "@/lib/sketch/sketch";
import {
  getRecentProjectIds,
  subscribeToRecentProjects,
} from "@/features/projects/recent-projects";

/**
 * Brand glyph from the dashboard HTML (mesh network mark, currentColor).
 * The demo's logo tile is a light sheet with this dark mark in dark mode,
 * so a colored-gradient logo does not fit the tile tokens.
 */
function MeshBrandMark() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="6" cy="6" r="2.2" />
      <circle cx="18" cy="8" r="2.2" />
      <circle cx="9" cy="18" r="2.2" />
      <path d="M7.9 7l8.2.7M7.2 8l1.1 7.8M16.9 9.9l-6.6 6.7" />
    </svg>
  );
}

/**
 * DashboardLayout (dashboard fit, R-26/R-27/R-30): fixed 248px paper
 * sidebar + scrolling main. On narrow screens the sidebar becomes a
 * drawer behind a top bar. Keeps the onboarding gate, the ⌘K search
 * dialog, and the account menu; scrolls natively (no Lenis).
 */
export function DashboardLayout({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth();
  const { data: workspaces } = useWorkspaces();
  const [location] = useLocation();

  const isOverview = location === "/home" || location === "/workspaces";
  const isStarred = location === "/starred";
  const isTemplates = location === "/templates";
  const isConnectors = location === "/connectors";

  const [choosing, setChoosing] = useState(false);
  const [sharing, setSharing] = useState<string>();
  const owned = (workspaces ?? []).filter(
    (project) =>
      user?.id &&
      project.userId === user.id &&
      project.canvasCopyStatus !== "failed" &&
      project.canvasCopyStatus !== "copying",
  );
  const project = owned.find((item) => item.id === sharing);
  const [profileOpen, setProfileOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [projectsOpen, setProjectsOpen] = useState(true);
  const profileRef = useRef<HTMLDivElement>(null);
  const sideRef = useRef<HTMLElement>(null);
  const edgeRef = useRef<SVGSVGElement>(null);
  const menuBtnRef = useRef<HTMLButtonElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);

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

  useEffect(() => {
    const handleOpen = () => setSearchOpen(true);
    window.addEventListener("meshwork:open-search", handleOpen);
    return () => window.removeEventListener("meshwork:open-search", handleOpen);
  }, []);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        profileRef.current &&
        !profileRef.current.contains(e.target as Node)
      ) {
        setProfileOpen(false);
      }
    };
    if (profileOpen) document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [profileOpen]);

  // Onboarding gate
  const [onboardingComplete, setOnboardingComplete] = useState(() =>
    useOnboardingComplete(user),
  );
  useEffect(() => {
    const handler = () => setOnboardingComplete(true);
    window.addEventListener("onboarding-complete", handler);
    return () => window.removeEventListener("onboarding-complete", handler);
  }, []);

  // Sidebar pencil edge: one long connector line along the right edge,
  // redrawn on resize (same seeds as the demo, R-26).
  const drawEdge = useCallback(() => {
    const side = sideRef.current;
    const svg = edgeRef.current;
    if (!side || !svg) return;
    const h = side.offsetHeight;
    if (!h) return;
    svg.setAttribute("viewBox", `0 0 4 ${h}`);
    const e1 = svg.querySelector(".e1");
    const e2 = svg.querySelector(".e2");
    e1?.setAttribute(
      "d",
      Sketch.connector([2, 0], "b", [2, h], "t", "edge:1").d,
    );
    e2?.setAttribute(
      "d",
      Sketch.connector([2.8, 0], "b", [2.8, h], "t", "edge:2").d,
    );
  }, []);

  useEffect(() => {
    drawEdge();
    if (typeof ResizeObserver === "undefined" || !sideRef.current) return;
    const ro = new ResizeObserver(drawEdge);
    ro.observe(sideRef.current);
    return () => ro.disconnect();
  }, [drawEdge, drawerOpen]);

  // Drawer: body class hides the theme toggle; Escape closes; focus moves
  // to the close button on open and back to the menu button on close.
  useEffect(() => {
    document.body.classList.toggle("drawer-open", drawerOpen);
    if (drawerOpen) {
      closeBtnRef.current?.focus({ preventScroll: true });
      const onKey = (e: KeyboardEvent) => {
        if (e.key === "Escape") setDrawerOpen(false);
      };
      document.addEventListener("keydown", onKey);
      return () => {
        document.removeEventListener("keydown", onKey);
        document.body.classList.remove("drawer-open");
      };
    }
    document.body.classList.remove("drawer-open");
  }, [drawerOpen]);

  const closeDrawer = () => {
    setDrawerOpen(false);
    menuBtnRef.current?.focus({ preventScroll: true });
  };

  const userName = user?.firstName || user?.email?.split("@")[0] || "User";
  const userInitial = userName.charAt(0).toUpperCase();
  const [recentProjectIds, setRecentProjectIds] = useState(getRecentProjectIds);
  useEffect(
    () =>
      subscribeToRecentProjects(() =>
        setRecentProjectIds(getRecentProjectIds()),
      ),
    [],
  );
  const recentById = new Map((workspaces ?? []).map((item) => [item.id, item]));
  const recents = recentProjectIds
    .map((id) => recentById.get(id))
    .filter((item): item is NonNullable<typeof item> => !!item)
    .slice(0, 3);

  if (location === "/settings") {
    return (
      <div className="paper dashboard-shell dashboard-ground dashboard-ink font-body selection:bg-primary/20 selection:text-foreground min-h-screen antialiased flex flex-col">
        {children}
      </div>
    );
  }

  const navRow = (
    label: string,
    icon: React.ReactNode,
    href: string,
    current: boolean,
    seed: string,
  ) => {
    const row = (
      <Link
        href={href}
        className="nav dash-nav cursor-figma-pointer"
        aria-current={current ? "page" : undefined}
        onClick={() => setDrawerOpen(false)}
      >
        {icon}
        <span>{label}</span>
      </Link>
    );
    return current ? (
      <Hand seed={seed} r={9}>
        {row}
      </Hand>
    ) : (
      row
    );
  };

  return (
    <div
      className={`app dash-app paper dashboard-shell dashboard-ground dashboard-ink font-body antialiased ${
        drawerOpen ? "drawer-open" : ""
      }`}
    >
      <header className="topbar dash-topbar">
        <button
          ref={menuBtnRef}
          type="button"
          className="tbtn"
          aria-label="Open menu"
          aria-controls="dash-side"
          aria-expanded={drawerOpen}
          onClick={() => setDrawerOpen(true)}
        >
          <MenuIcon aria-hidden="true" />
        </button>
        <span className="logo dash-logo" aria-hidden="true">
          <MeshBrandMark />
        </span>
        <span className="tname">Meshwork Studio</span>
      </header>

      <div
        className={`scrim dash-scrim ${drawerOpen ? "is-open" : ""}`}
        aria-hidden="true"
        onClick={closeDrawer}
      />

      <aside
        ref={sideRef}
        id="dash-side"
        className={`side dash-side paper ${drawerOpen ? "is-open" : ""}`}
        aria-label="Sidebar"
      >
        <svg ref={edgeRef} className="edge dash-edge" aria-hidden="true">
          <path className="e2" />
          <path className="e1" />
        </svg>

        <div className="brand dash-brand">
          <span className="logo dash-logo" aria-hidden="true">
            <MeshBrandMark />
          </span>
          <span>Meshwork Studio</span>
          <button
            ref={closeBtnRef}
            type="button"
            className="mini close cursor-figma-pointer"
            aria-label="Close menu"
            onClick={closeDrawer}
          >
            <XIcon aria-hidden="true" />
          </button>
        </div>

        <div className="nav ws dash-ws" aria-label="Personal studio">
          <span
            className="avatar"
            style={{ "--wash": "var(--wash-compute)" } as React.CSSProperties}
            aria-hidden="true"
          >
            {userInitial}
          </span>
          <span className="grow">Personal studio</span>
        </div>

        <Hand seed="global-search" r={6}>
          <label className="field sf dash-sf">
            <Search className="dash-field-icon" aria-hidden="true" />
            <input
              readOnly
              placeholder="Search"
              aria-label="Search"
              onClick={() => setSearchOpen(true)}
              onFocus={() => setSearchOpen(true)}
            />
            <span className="keycap" aria-hidden="true">
              ⌘K
            </span>
          </label>
        </Hand>

        <nav aria-label="Main" style={{ display: "grid", gap: 2 }}>
          {navRow(
            "Dashboard",
            <LayoutDashboard aria-hidden="true" />,
            "/home",
            isOverview,
            "nav:home",
          )}
          {navRow(
            "Templates",
            <Package aria-hidden="true" />,
            "/templates",
            isTemplates,
            "nav:templates",
          )}
          {navRow(
            "See Your Project",
            <Github aria-hidden="true" />,
            "/see-your-project",
            location === "/see-your-project",
            "nav:github",
          )}
          {navRow(
            "Connectors",
            <Users aria-hidden="true" />,
            "/connectors",
            isConnectors,
            "nav:connectors",
          )}
        </nav>

        <div className="sec dash-sec">
          <span className="label">Library</span>
        </div>
        <nav aria-label="Library" style={{ display: "grid", gap: 2 }}>
          {navRow(
            "Starred",
            <Star aria-hidden="true" />,
            "/starred",
            isStarred,
            "nav:starred",
          )}
          <button
            type="button"
            className="nav dash-nav cursor-figma-pointer"
            aria-expanded={projectsOpen}
            onClick={() => setProjectsOpen((v) => !v)}
          >
            <FolderKanban aria-hidden="true" />
            <span>Projects</span>
            <span className="pchev">
              <ChevronRight aria-hidden="true" />
            </span>
          </button>
          {projectsOpen && (
            <Link
              href="/workspaces"
              className="nav sub dash-nav cursor-figma-pointer"
              aria-current={location === "/workspaces" ? "location" : undefined}
              onClick={() => setDrawerOpen(false)}
            >
              <span>All projects</span>
            </Link>
          )}
        </nav>

        <div className="sec dash-sec">
          <span className="label">Recents</span>
          <Link
            href="/workspaces"
            className="mini cursor-figma-pointer"
            aria-label="New project"
            onClick={() => setDrawerOpen(false)}
          >
            <Plus aria-hidden="true" />
          </Link>
        </div>
        <nav className="recents dash-recents" aria-label="Recents">
          {recents.map((ws) => (
            <Link
              key={ws.id}
              href={`/workspace/${ws.id}`}
              className="nav dash-nav cursor-figma-pointer"
              onClick={() => setDrawerOpen(false)}
            >
              <span className="truncate">{ws.title || "Untitled"}</span>
            </Link>
          ))}
        </nav>

        <div className="grow-1" />

        <div className="side__foot dash-side__foot">
          {owned.length > 0 && (
            <Hand seed="share-box" r={12}>
              <button
                type="button"
                className="share dash-share w-full text-left"
                onClick={() => {
                  setDrawerOpen(false);
                  if (owned.length === 1) setSharing(owned[0].id);
                  else setChoosing(true);
                }}
              >
                <span>
                  <b>Share a project</b>
                  <span>Invite a collaborator</span>
                </span>
                <span className="btn sq dash-gift" aria-hidden="true">
                  <UserPlus />
                </span>
              </button>
            </Hand>
          )}
          <div className="relative dash-me-wrap" ref={profileRef}>
            <button
              type="button"
              onClick={() => setProfileOpen((v) => !v)}
              className="me dash-me cursor-figma-pointer"
              aria-haspopup="menu"
              aria-expanded={profileOpen}
            >
              <span
                className="avatar overflow-hidden"
                style={
                  { "--wash": "var(--wash-compute)" } as React.CSSProperties
                }
                aria-hidden="true"
              >
                {user?.profileImageUrl ? (
                  <img
                    alt=""
                    className="w-full h-full object-cover"
                    src={user.profileImageUrl}
                  />
                ) : (
                  userInitial
                )}
              </span>
              <span className="grow truncate">{userName}</span>
              <span className="mini" aria-hidden="true">
                <HelpCircle />
              </span>
            </button>

            <AnimatePresence>
              {profileOpen && (
                <motion.div
                  initial={{ opacity: 0, scale: 0.95, y: -4 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.95, y: -4 }}
                  transition={{ duration: 0.12 }}
                  className="paper menu dash-pop dash-menu dashboard-popover overflow-hidden z-50"
                  role="menu"
                  style={{
                    bottom: "calc(100% + 6px)",
                    top: "auto",
                    left: 0,
                    right: 0,
                  }}
                >
                  <div className="mi-list">
                    <div style={{ padding: "6px 10px" }}>
                      <div
                        style={{
                          font: "700 13px/18px var(--font-ui)",
                          color: "var(--ink)",
                        }}
                        className="truncate"
                      >
                        {userName}
                      </div>
                      <div
                        className="truncate"
                        style={{
                          font: "500 11.5px/15px var(--font-ui)",
                          color: "var(--graphite-soft)",
                        }}
                      >
                        {user?.email}
                      </div>
                    </div>
                    <Link
                      href="/settings"
                      className="mi cursor-figma-pointer"
                      role="menuitem"
                      onClick={() => setProfileOpen(false)}
                    >
                      <Settings aria-hidden="true" /> Settings
                    </Link>
                    <button
                      type="button"
                      className="mi cursor-figma-pointer"
                      role="menuitem"
                      onClick={() => {
                        setProfileOpen(false);
                        logout();
                      }}
                    >
                      <LogOut aria-hidden="true" /> Log out
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </aside>

      <main className="main dash-main" id="main">
        <PageErrorBoundary resetKey={location}>{children}</PageErrorBoundary>
      </main>

      <Dialog open={choosing} onOpenChange={setChoosing}>
        <DialogContent className="share-picker max-w-sm w-[calc(100%-2rem)]">
          <DialogTitle>Share a project</DialogTitle>
          <DialogDescription>Choose a project you own.</DialogDescription>
          <div className="max-h-[50dvh] overflow-auto">
            {owned.map((item) => (
              <button
                key={item.id}
                type="button"
                className="sketch-mi flex w-full justify-between"
                onClick={() => {
                  setChoosing(false);
                  setSharing(item.id);
                }}
              >
                <span>{item.title}</span>
                <ChevronRight size={16} />
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>
      {project && (
        <CollaboratorsDialog
          key={project.id}
          isOwner
          workspaceId={project.id}
          projectName={project.title}
          ownerName={userName}
          open
          onOpenChange={(value) => {
            if (!value) setSharing(undefined);
          }}
        />
      )}
      {!onboardingComplete && <OnboardingFlow />}
      <ActionSearchBar
        isModal
        isOpen={searchOpen}
        onClose={() => setSearchOpen(false)}
      />
    </div>
  );
}
