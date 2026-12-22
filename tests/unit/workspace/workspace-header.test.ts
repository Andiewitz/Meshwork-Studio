// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import {
  WorkspaceHeader,
  type WorkspaceHeaderProps,
} from "@/features/workspace/components/WorkspaceHeader";
vi.mock("@/features/projects/sharing/WorkspaceMembers", () => ({
  WorkspaceMembers: () => null,
}));
vi.mock("@/features/projects/sharing/CollaboratorsDialog", () => ({
  CollaboratorsDialog: () => null,
}));
afterEach(() => {
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});
it("keeps one project title and provides actions through the project menu", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const el = document.createElement("div");
  document.body.appendChild(el);
  const root = createRoot(el);
  const onArrangeNodes = vi.fn();
  const handleExportPng = vi.fn();
  const noOp = vi.fn();
  const props: WorkspaceHeaderProps = {
    theme: "dark",
    onToggleTheme: noOp,
    onOpenSearch: noOp,
    onPresent: noOp,
    presentDisabled: false,
    onReviewConnections: noOp,
    onArrangeNodes,
    arrangeDisabled: false,
    workspace: { title: "Payments", userId: "u" },
    workspaceId: "ws",
    user: { id: "u" },
    userRole: "workspace-owner",
    canEdit: true,
    canDelete: true,
    hasCanvasContent: false,
    saveStatus: "saved",
    canUndo: true,
    canRedo: true,
    undo: noOp,
    redo: noOp,
    isSidebarOpen: false,
    setIsSidebarOpen: noOp,
    collaborators: [],
    handleExportPng,
    handleExportSvg: noOp,
    handleExportJson: noOp,
    handleExportWholeJson: noOp,
    handleImportJson: noOp,
    previewImportJson: vi.fn().mockResolvedValue({ nodes: [], edges: [] }),
    handleImportText: noOp,
    handleDuplicate: noOp,
    handleDeleteWorkspace: noOp,
    handleRename: noOp,
    openSettings: noOp,
    snapToGrid: false,
    setSnapToGrid: noOp,
    gridSize: 20,
    setGridSize: noOp,
    bgVariant: "dots",
    setBgVariant: noOp,
  };
  await act(async () => root.render(createElement(WorkspaceHeader, props)));
  expect(
    [...document.querySelectorAll(".workspace-floating-title")].map(
      (e) => e.textContent,
    ),
  ).toEqual(["Payments"]);
  expect(document.body.textContent).not.toContain("Upgrade");
  expect(document.body.textContent).not.toContain("Publish");
  await act(async () =>
    document
      .querySelector<HTMLButtonElement>('[aria-label="Project menu"]')!
      .click(),
  );
  expect(document.body.textContent).toContain("Presentation mode");
  expect(document.body.textContent).toContain("Export as PNG");
  expect(document.body.textContent).toContain("Export this level as JSON");
  expect(document.body.textContent).toContain("Export whole diagram as JSON");
  const arrange = [...document.querySelectorAll("button")].find(
    (b) => b.textContent?.trim() === "Arrange nodes",
  )!;
  await act(async () => arrange.click());
  expect(onArrangeNodes).toHaveBeenCalledOnce();
  await act(async () =>
    document
      .querySelector<HTMLButtonElement>('[aria-label="Project menu"]')!
      .click(),
  );
  const pasteJson = [...document.querySelectorAll("button")].find((button) =>
    button.textContent?.includes("Paste or edit JSON"),
  );
  expect(pasteJson).toBeTruthy();
  await act(async () => pasteJson!.click());
  expect(document.body.textContent).toContain("Edit or paste diagram JSON");
  expect(document.querySelector("#diagram-json-editor")).toBeTruthy();
  await act(async () => root.unmount());
});
