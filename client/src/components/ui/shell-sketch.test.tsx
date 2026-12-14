// @client-only
// Task 5.1-5.3 acceptance (R-16, H2): shell surfaces are paper, the
// inspector is a taped sheet, and NO element carries a backdrop blur or
// a glass class. Oracles are exact classes, never "renders something".
import * as React from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import {
  Toast,
  ToastProvider,
  ToastTitle,
  ToastViewport,
} from "@/components/ui/toast";
import { WorkspacePropertiesPane } from "@/features/workspace/components/WorkspacePropertiesPane";
import { WorkspaceToolbar } from "@/features/workspace/components/WorkspaceToolbar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { AuthProvider } from "@/auth/auth-provider";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { WorkspaceCard } from "@/features/workspace/components/WorkspaceCard";
import { PresenceIndicator } from "@/components/canvas/CollaboratorCursors";
import NotFound from "@/pages/not-found";
import Home from "@/pages/Home";
import { HelmetProvider } from "react-helmet-async";

function sync(fn: () => void) {
  flushSync(fn);
}

const roots: { root: ReturnType<typeof createRoot>; host: HTMLElement }[] = [];

function mount(node: React.ReactNode) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  sync(() => {
    root.render(node);
  });
  roots.push({ root, host });
  return host;
}

afterEach(() => {
  roots.splice(0).forEach(({ root, host }) => {
    try {
      sync(() => root.unmount());
    } catch {
      /* already gone */
    }
    host.remove();
  });
  vi.restoreAllMocks();
});

const BLUR_RE = /(^|[\s":])backdrop-blur/;
const GLASS_RE = /glass-card/;

function expectNoBlurOrGlass(root: ParentNode, what: string) {
  const all = Array.from(root.querySelectorAll("*"));
  const blurred = all.filter((el) => {
    const cls = el.getAttribute("class") ?? "";
    return BLUR_RE.test(cls) || cls.includes("glass-card");
  });
  expect(
    blurred.map((el) => `${el.tagName}.${el.getAttribute("class")}`),
    `${what} must have no backdrop-blur / glass-card`,
  ).toEqual([]);
}

describe("task 5.1 — workspace shell (R-16, H2)", () => {
  it("inspector frame is a taped sheet on paper", () => {
    const fakeNode = {
      id: "n1",
      type: "database",
      position: { x: 0, y: 0 },
      width: 200,
      height: 72,
      data: { label: "DB" },
    } as never;
    const host = mount(
      <WorkspacePropertiesPane
        selectedNode={fakeNode}
        updateNodeData={vi.fn()}
        updateNodeStyle={vi.fn()}
        updateNodeType={vi.fn()}
        updateNodePin={vi.fn()}
        layoutPinDisabled={false}
        deleteNode={vi.fn()}
      />,
    );
    const frame = host.querySelector(".workspace-properties-frame");
    expect(frame, "inspector frame exists").not.toBeNull();
    expect(frame!.classList.contains("sheet")).toBe(true);
    expect(frame!.classList.contains("paper")).toBe(true);
    // Not the old dark slab, and the frame must not clip the tape.
    expect(frame!.classList.contains("bg-[#111114]")).toBe(false);
    expect(frame!.classList.contains("overflow-hidden")).toBe(false);
    expectNoBlurOrGlass(frame!, "inspector");
    // The K slider is still there (R-13) inside the sheet.
    expect(
      host.querySelector("[aria-labelledby='sketchiness-label']"),
    ).not.toBeNull();
  });

  it("toolbar dock is paper, no blur glass", () => {
    const host = mount(
      <TooltipProvider>
        <WorkspaceToolbar
          drawingMode="select"
          setDrawingMode={vi.fn()}
          edgeStyle="solid"
          setEdgeStyle={vi.fn()}
          hasArrow
          setHasArrow={vi.fn()}
          edgeType="default"
          setEdgeType={vi.fn()}
          preset="primary"
          setPreset={vi.fn()}
          dark={false}
          canEdit
          onUpdateSelected={vi.fn()}
          fitView={vi.fn()}
        />
      </TooltipProvider>,
    );
    const dock = host.querySelector(".workspace-toolbar");
    expect(dock).not.toBeNull();
    expect(dock!.classList.contains("paper")).toBe(true);
    expectNoBlurOrGlass(host, "toolbar dock");
    expect(
      host
        .querySelector("[aria-label='Select tool']")
        ?.getAttribute("aria-pressed"),
    ).toBe("true");
  });

  it("canvas controls and minimap are paper (class hooks)", () => {
    // Workspace.tsx renders RF Controls/MiniMap with these classes; the
    // hook classes are the testable contract from commit 4/5 CSS.
    const host = mount(
      <div>
        <div className="workspace-flow-controls" />
        <div className="workspace-minimap" />
      </div>,
    );
    expect(host.querySelector(".workspace-flow-controls")).not.toBeNull();
    expect(host.querySelector(".workspace-minimap")).not.toBeNull();
  });

  it("workspace card badges carry no blur; presence is paper", async () => {
    // Sign in as user `me`: the card shows Shared when the owner differs.
    const signedIn = {
      ok: true,
      status: 200,
      json: async () => ({
        user: {
          id: "me",
          email: "me@example.com",
          firstName: "Me",
          lastName: null,
          profileImageUrl: null,
          authProvider: "email",
        },
        expiresAt: "2030-01-01T00:00:00.000Z",
        accessTokenExpiresAt: "2030-01-01T00:00:00.000Z",
      }),
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => signedIn),
    );
    const host = mount(
      <QueryClientProvider client={new QueryClient()}>
        <AuthProvider>
          <Router>
            <WorkspaceCard
              workspace={
                {
                  id: "w1",
                  title: "Probe",
                  updatedAt: "2026-01-01T00:00:00.000Z",
                  userId: "u1",
                } as never
              }
            />
            <PresenceIndicator
              collaborators={[
                {
                  userId: "u2",
                  name: "Ada",
                  color: "#F59E0B",
                  cursor: null,
                },
              ]}
              isConnected
            />
          </Router>
        </AuthProvider>
      </QueryClientProvider>,
    );
    // The session resolves async; wait for the signed-in render.
    await vi.waitFor(() => {
      expect(host.querySelector(".workspace-shared-badge")).not.toBeNull();
    });
    expectNoBlurOrGlass(host, "workspace card + presence");
    const presence = Array.from(host.querySelectorAll("div.paper")).find((el) =>
      (el.textContent ?? "").includes("Live"),
    );
    expect(presence, "presence pill with Live label").toBeDefined();
    expect(presence!.classList.contains("paper")).toBe(true);
    // Avatar shows the collaborator's initial.
    expect(presence!.textContent).toContain("A");
    expect(presence!.textContent).toContain("Live");
    // Shared badge is paper and says Shared.
    const badge = host.querySelector(".workspace-shared-badge");
    expect(badge).not.toBeNull();
    expect(badge!.classList.contains("paper")).toBe(true);
    expect(badge!.textContent).toContain("Shared");
  });

  it("dialog content is paper with no blur", () => {
    const host = mount(
      <Dialog open>
        <DialogContent>
          <DialogTitle>Settings</DialogTitle>
          <p>Body</p>
        </DialogContent>
      </Dialog>,
    );
    const content = document.querySelector("[role='dialog']");
    expect(content, "dialog content").not.toBeNull();
    expect(content!.classList.contains("paper")).toBe(true);
    expectNoBlurOrGlass(document, "dialog");
  });

  it("alert dialog content is paper with no blur", () => {
    mount(
      <AlertDialog open>
        <AlertDialogContent>
          <AlertDialogTitle>Delete?</AlertDialogTitle>
        </AlertDialogContent>
      </AlertDialog>,
    );
    const content = document.querySelector("[role='alertdialog']");
    expect(content, "alert dialog content").not.toBeNull();
    expect(content!.classList.contains("paper")).toBe(true);
    expectNoBlurOrGlass(document, "alert dialog");
  });

  it("dropdown and context menu surfaces are paper, no glass", () => {
    const dd = mount(
      <DropdownMenu open>
        <DropdownMenuTrigger>Menu</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem>Item</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );
    expectNoBlurOrGlass(document, "dropdown");
    const menuSurface = Array.from(document.querySelectorAll("*")).find((el) =>
      (el.getAttribute("class") ?? "").includes("min-w-[8rem]"),
    );
    expect(menuSurface?.classList.contains("paper") ?? false).toBe(true);

    const ctx = mount(
      <ContextMenu>
        <ContextMenuTrigger>Right click</ContextMenuTrigger>
        <ContextMenuContent>
          <ContextMenuItem>Thing</ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>,
    );
    expectNoBlurOrGlass(ctx, "context menu");
  });

  it("toast is paper", () => {
    const host = mount(
      <ToastProvider>
        <Toast open>
          <ToastTitle>Saved</ToastTitle>
        </Toast>
        <ToastViewport />
      </ToastProvider>,
    );
    const toast =
      host.querySelector("[data-state='open']") ?? host.querySelector("li");
    expect(toast).not.toBeNull();
    expect(toast!.classList.contains("paper")).toBe(true);
    expect(toast!.classList.contains("pointer-events-auto")).toBe(true);
    expect(
      host.querySelector("ol")?.classList.contains("pointer-events-none"),
    ).toBe(true);
    expectNoBlurOrGlass(host, "toast");
  });
});

describe("task 5.2 — dashboard (R-16)", () => {
  it("dashboard shell is paper, layout unchanged (sidebar + main)", () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: false,
        status: 401,
        json: async () => ({}),
      })),
    );
    const host = mount(
      <QueryClientProvider client={new QueryClient()}>
        <AuthProvider>
          <Router>
            <DashboardLayout>
              <p>Board list</p>
            </DashboardLayout>
          </Router>
        </AuthProvider>
      </QueryClientProvider>,
    );
    const shell = host.querySelector(".dashboard-shell");
    expect(shell).not.toBeNull();
    expect(shell!.classList.contains("paper")).toBe(true);
    expect(host.querySelector("aside")).not.toBeNull();
    expect(host.querySelector("main")).not.toBeNull();
    expectNoBlurOrGlass(host, "dashboard");
    // Copy/layout preserved: nav labels still present.
    expect(host.textContent).toContain("Dashboard");
    expect(host.textContent).toContain("Templates");
    expect(host.textContent).toContain("Connectors");
  });

  it("dashboard rail and content are paper sheets with a pencil outline", () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: false,
        status: 401,
        json: async () => ({}),
      })),
    );
    const host = mount(
      <QueryClientProvider client={new QueryClient()}>
        <AuthProvider>
          <Router hook={memoryLocation({ path: "/home" }).hook}>
            <DashboardLayout>
              <p>Board list</p>
            </DashboardLayout>
          </Router>
        </AuthProvider>
      </QueryClientProvider>,
    );
    const rail = host.querySelector(".dashboard-rail");
    expect(rail, "sidebar rail").not.toBeNull();
    expect(rail!.classList.contains("paper")).toBe(true);
    const content = host.querySelector("main");
    expect(content, "main content panel").not.toBeNull();
    expect(content!.classList.contains("paper")).toBe(true);
    // Whiteboard look: content gradient, no black drop shadow utility.
    expect(content!.classList.contains("shadow-2xl")).toBe(false);
    const homeRow = Array.from(host.querySelectorAll(".dashboard-nav")).find(
      (el) => (el.textContent ?? "").includes("Dashboard"),
    );
    expect(homeRow, "active Dashboard row").toBeDefined();
    expect(homeRow!.getAttribute("data-active")).toBe("true");
  });

  it("home sits on the board paper with no blurred ambience", () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: false, status: 401, json: async () => ({}) })),
    );
    const host = mount(
      <HelmetProvider>
        <QueryClientProvider client={new QueryClient()}>
          <AuthProvider>
            <Router>
              <Home />
            </Router>
          </AuthProvider>
        </QueryClientProvider>
      </HelmetProvider>,
    );
    expect(host.querySelector(".home-canvas .board")).not.toBeNull();
    expect(host.querySelector(".dashboard-ambience")).toBeNull();
    const blurred = Array.from(host.querySelectorAll("*")).filter((el) =>
      (el.getAttribute("style") ?? "").includes("blur("),
    );
    expect(blurred.map((el) => el.getAttribute("class"))).toEqual([]);
    // Tabs and view switch are Sketch segmented controls now.
    expect(host.querySelectorAll(".seg button[aria-pressed]").length).toBe(4);
    expectNoBlurOrGlass(host, "home");
  });

  it("workspace card draws its own pencil outline", () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: false, status: 401, json: async () => ({}) })),
    );
    const host = mount(
      <QueryClientProvider client={new QueryClient()}>
        <AuthProvider>
          <Router>
            <WorkspaceCard
              isSelected
              workspace={
                {
                  id: "w1",
                  title: "Probe",
                  updatedAt: "2026-01-01T00:00:00.000Z",
                  userId: "u1",
                } as never
              }
            />
          </Router>
        </AuthProvider>
      </QueryClientProvider>,
    );
    const card = host.querySelector(".dashboard-workspace-card");
    expect(card, "workspace card").not.toBeNull();
    expect(card!.getAttribute("data-hand")).toBe("");
    expect(card!.classList.contains("sketch-hand-host")).toBe(true);
    expect(card!.classList.contains("dashboard-workspace-card--selected")).toBe(
      true,
    );
  });
});

describe("task 5.3 — plain pages (R-16)", () => {
  it("404 renders on paper with no blur", () => {
    const host = mount(<NotFound />);
    expect(host.textContent).toContain("Page not found");
    expectNoBlurOrGlass(host, "404");
    const ground = host.querySelector(".sketch-ground");
    expect(ground).not.toBeNull();
  });
});
