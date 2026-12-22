import React, { Suspense } from "react";
import { ThemeProvider, GlobalThemeToggle } from "@/components/ThemeProvider";
import {
  Switch,
  Route,
  Redirect,
  useLocation,
  Router as WouterRouter,
} from "wouter";
import { queryClient } from "./lib/query-client";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { CookieBanner } from "@/components/ui/cookie-banner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useAuth, AuthProvider } from "@/hooks/use-auth";
import { useCsrfTokenInitializer } from "@/lib/secure-fetch";
import { DefaultLoading, RedirectLoading } from "@/components/loading-states";
import { AnimatePresence, motion } from "framer-motion";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { HelmetProvider } from "react-helmet-async";
import { ErrorBoundary } from "@/components/ui/error-boundary";
import { SketchDefs } from "@/lib/sketch/SketchDefs";

// Route-level code splitting via React.lazy
const SharedDiagram = React.lazy(() => import("@/pages/SharedDiagram"));
const lazyMap = {
  NotFound: React.lazy(() => import("@/pages/not-found")),
  Home: React.lazy(() => import("@/pages/Home")),
  Landing: React.lazy(() => import("@/pages/Landing")),
  Settings: React.lazy(() => import("@/pages/Settings")),
  Workspace: React.lazy(() => import("@/pages/Workspace")),
  Dev: React.lazy(() => import("@/pages/Dev")),
  Connectors: React.lazy(() => import("@/pages/Connectors")),
  SeeYourProject: React.lazy(() => import("@/pages/SeeYourProject")),
  Templates: React.lazy(() => import("@/pages/Templates")),
  TermsOfService: React.lazy(() => import("@/pages/TermsOfService")),
  PrivacyPolicy: React.lazy(() => import("@/pages/PrivacyPolicy")),
  AuthPage: React.lazy(() => import("@/pages/AuthPage")),
  ForgotPasswordPage: React.lazy(() =>
    import("@/pages/auth-recovery").then((m) => ({
      default: m.ForgotPasswordPage,
    })),
  ),
  ResetPasswordPage: React.lazy(() =>
    import("@/pages/auth-recovery").then((m) => ({
      default: m.ResetPasswordPage,
    })),
  ),
  VerifyEmailPage: React.lazy(() =>
    import("@/pages/auth-recovery").then((m) => ({
      default: m.VerifyEmailPage,
    })),
  ),
};

const {
  NotFound,
  Home,
  Landing,
  Settings,
  Workspace,
  Dev,
  Connectors,
  SeeYourProject,
  Templates,
  TermsOfService,
  PrivacyPolicy,
  AuthPage,
  ForgotPasswordPage,
  ResetPasswordPage,
  VerifyEmailPage,
} = lazyMap;

// Preload route chunks on hover or intent
export function preloadRoute(path: string) {
  if (path === "/" || path === "/landing")
    void import("@/pages/Landing").catch(() => {});
  else if (path === "/home" || path === "/workspaces" || path === "/starred")
    void import("@/pages/Home").catch(() => {});
  else if (path === "/settings")
    void import("@/pages/Settings").catch(() => {});
  else if (path.startsWith("/workspace/"))
    void import("@/pages/Workspace").catch(() => {});
  else if (path === "/dev" || path === "/docs")
    void import("@/pages/Dev").catch(() => {});
  else if (path === "/team" || path === "/connectors")
    void import("@/pages/Connectors").catch(() => {});
  else if (path === "/templates")
    void import("@/pages/Templates").catch(() => {});
  else if (path === "/terms")
    void import("@/pages/TermsOfService").catch(() => {});
  else if (path === "/privacy")
    void import("@/pages/PrivacyPolicy").catch(() => {});
  else if (path === "/login" || path === "/register")
    void import("@/pages/AuthPage").catch(() => {});
}

// Preload current route immediately on initial script execution
const initialPath = window.location.pathname;
preloadRoute(initialPath);

function RouteErrorBoundary({ children }: { children: React.ReactNode }) {
  const [location] = useLocation();
  return <ErrorBoundary resetKey={location}>{children}</ErrorBoundary>;
}

function ProtectedRoute({
  component: Component,
}: {
  component: React.ComponentType;
}) {
  const { user, isLoading, isRedirecting, isLoggingOut } = useAuth();
  const [, navigate] = useLocation();
  // Redirect to landing when auth resolves to unauthenticated
  React.useEffect(() => {
    if (isLoading) return;
    const key = "meshwork:connector-request";
    if (user) {
      const request = sessionStorage.getItem(key);
      if (request && /^[a-zA-Z0-9_-]{43}$/.test(request)) {
        sessionStorage.removeItem(key);
        navigate("/settings?tab=connectors&request=" + request);
      }
      return;
    }
    if (window.location.pathname === "/settings") {
      const request = new URLSearchParams(window.location.search).get(
        "request",
      );
      if (request) sessionStorage.setItem(key, request);
    }
    navigate("/");
  }, [user, isLoading, navigate]);

  // Show default loader during initial auth verification
  if (isLoading && user === undefined) {
    return <DefaultLoading />;
  }

  // Redirecting state during logout transition
  if (isLoggingOut || isRedirecting) {
    return <RedirectLoading message="Signing out..." />;
  }

  // Not authenticated — show loading while navigating
  if (!user && !isLoading) {
    return <RedirectLoading message="Redirecting to landing page..." />;
  }

  return <Component />;
}

function DashboardRoutes() {
  const [location] = useLocation();

  return (
    <DashboardLayout>
      <AnimatePresence mode="wait">
        <motion.div
          key={location}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18, ease: "easeOut" }}
          className="h-full"
        >
          <Switch location={location}>
            <Route path="/home" component={Home} />
            <Route path="/workspaces" component={Home} />
            <Route path="/starred" component={Home} />
            <Route path="/settings" component={Settings} />
            <Route path="/connectors" component={Connectors} />
            <Route path="/dev" component={Dev} />
            <Route path="/see-your-project" component={SeeYourProject} />
            <Route path="/templates" component={Templates} />
            <Route component={NotFound} />
          </Switch>
        </motion.div>
      </AnimatePresence>
    </DashboardLayout>
  );
}

function Router() {
  const [location] = useLocation();
  const { user, isLoading } = useAuth();

  // Backwards compat: redirect old /auth/* routes
  if (location.startsWith("/auth/")) {
    const mode = location.includes("register") ? "register" : "login";
    return <Redirect to={`/${mode}`} />;
  }

  // Helper for public/guest pages that redirect authenticated users to dashboard
  const renderGuestRoute = (guestComponent: React.ReactNode) => {
    if (isLoading && user === undefined) {
      return <DefaultLoading />;
    }
    if (user) {
      return <Redirect to="/home" />;
    }
    return guestComponent;
  };

  return (
    <Switch>
      {/* Public Pages */}
      <Route path="/s" component={SharedDiagram} />
      <Route path="/">{renderGuestRoute(<Landing />)}</Route>
      <Route path="/login">{renderGuestRoute(<AuthPage />)}</Route>
      <Route path="/register">{renderGuestRoute(<AuthPage />)}</Route>
      <Route path="/forgot-password">
        {renderGuestRoute(<ForgotPasswordPage />)}
      </Route>
      <Route path="/reset-password">
        {renderGuestRoute(<ResetPasswordPage />)}
      </Route>
      <Route path="/verify-email" component={VerifyEmailPage} />
      <Route path="/terms" component={TermsOfService} />
      <Route path="/privacy" component={PrivacyPolicy} />
      <Route path="/docs" component={Dev} />

      {/* Standalone Workspace Route */}
      <Route path="/workspace/:id">
        <ProtectedRoute component={Workspace} />
      </Route>

      {/* Dashboard Protected Routes */}
      <Route path="/home">
        <ProtectedRoute component={DashboardRoutes} />
      </Route>
      <Route path="/workspaces">
        <ProtectedRoute component={DashboardRoutes} />
      </Route>
      <Route path="/settings">
        <ProtectedRoute component={DashboardRoutes} />
      </Route>
      <Route path="/team">
        <Redirect to="/connectors" />
      </Route>
      <Route path="/connectors">
        <ProtectedRoute component={DashboardRoutes} />
      </Route>
      <Route path="/dev">
        <ProtectedRoute component={DashboardRoutes} />
      </Route>
      <Route path="/see-your-project">
        <ProtectedRoute component={DashboardRoutes} />
      </Route>
      <Route path="/templates">
        <ProtectedRoute component={DashboardRoutes} />
      </Route>

      {/* 404 Fallback */}
      <Route component={NotFound} />
    </Switch>
  );
}

function App() {
  // Initialize CSRF token on app load
  useCsrfTokenInitializer();

  return (
    <HelmetProvider>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <WouterRouter>
            <ThemeProvider>
              <SketchDefs />
              <TooltipProvider>
                <GlobalThemeToggle />
                <Toaster />
                <CookieBanner />
                <RouteErrorBoundary>
                  <Suspense fallback={<DefaultLoading />}>
                    <Router />
                  </Suspense>
                </RouteErrorBoundary>
              </TooltipProvider>
            </ThemeProvider>
          </WouterRouter>
        </AuthProvider>
      </QueryClientProvider>
    </HelmetProvider>
  );
}

export default App;
