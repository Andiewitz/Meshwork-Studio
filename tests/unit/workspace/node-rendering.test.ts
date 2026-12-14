// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ReactFlow, type Node } from "@xyflow/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SystemNode } from "@/components/canvas/nodes/SystemNode";
import { nodeAccessibleLabel } from "@/components/canvas/nodes/nodePresentation";
import { executeEditCanvas } from "@/features/workspace/agent/tools/canvasToolExecutor";

const nodeTypes = {
  database: SystemNode,
  "workflow-decision": SystemNode,
  "workflow-lane": SystemNode,
  "data-source": SystemNode,
  "data-transform": SystemNode,
};

describe("node appearance through React Flow", () => {
  let root: Root;
  let container: HTMLDivElement;
  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(private callback: ResizeObserverCallback) {}
        observe(target: Element) {
          if (target.classList.contains("sketch-node-portrait")) {
            queueMicrotask(() =>
              this.callback(
                [
                  {
                    target,
                    contentRect: { width: 144, height: 120 },
                  } as ResizeObserverEntry,
                ],
                this as unknown as ResizeObserver,
              ),
            );
          }
        }
        unobserve() {}
        disconnect() {}
      },
    );
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });
  async function renderNode(node: Node) {
    await act(async () =>
      root.render(
        createElement(ReactFlow, {
          nodes: [node],
          edges: [],
          nodeTypes,
          width: 800,
          height: 600,
        }),
      ),
    );
  }
  it("renders pipeline roles with their labels", async () => {
    await renderNode({
      id: "source",
      type: "data-source",
      position: { x: 0, y: 0 },
      width: 168,
      height: 72,
      data: { label: "Orders" },
    });
    expect(container.textContent).toContain("Orders");
    expect(container.textContent).toContain("Data source");
    await renderNode({
      id: "transform",
      type: "data-transform",
      position: { x: 0, y: 0 },
      width: 168,
      height: 72,
      data: { label: "Clean" },
    });
    expect(container.textContent).toContain("Clean");
    expect(container.textContent).toContain("Transformation");
  });
  it("renders workflow decisions and swimlanes with their labels", async () => {
    await renderNode({
      id: "decision",
      type: "workflow-decision",
      position: { x: 0, y: 0 },
      width: 168,
      height: 72,
      data: { label: "Approved?" },
    });
    expect(container.textContent).toContain("Approved?");
    expect(container.textContent).toContain("Decision");
    await renderNode({
      id: "lane",
      type: "workflow-lane",
      position: { x: 0, y: 0 },
      width: 552,
      height: 336,
      data: { label: "Support" },
    });
    expect(container.textContent).toContain("LANE");
    expect(container.textContent).toContain("Support");
  });
  it("displays the redesigned shape for older editor defaults without changing saved data", async () => {
    const style = {
      backgroundColor: "#4169E1",
      borderColor: "#3050B0",
      borderRadius: 8,
      opacity: 1,
      fontSize: 13,
    };
    await renderNode({
      id: "db",
      type: "database",
      position: { x: 0, y: 0 },
      width: 144,
      height: 120,
      data: {
        label: "Orders",
        fontColor: "#ffffff",
        theme: "default",
        icon: null,
      },
      style,
    });
    const surface = container.querySelector<HTMLElement>(
      ".sketch-node-portrait",
    )!;
    expect(surface.dataset.cat).toBe("data");
    expect(
      surface.querySelector<SVGPathElement>(".node__paper .sheet-fill")?.style
        .fill,
    ).toBe("");
    expect(
      surface.querySelector<SVGPathElement>(".node__ink .pencil2")?.style.stroke,
    ).toBe("");
    expect(style.backgroundColor).toBe("#4169E1");
  });
  it("applies custom background, border, text, size and icon from saved node fields", async () => {
    await renderNode({
      id: "db",
      type: "database",
      position: { x: 0, y: 0 },
      width: 144,
      height: 120,
      data: { label: "Orders", fontColor: "#112233", icon: "Server" },
      style: {
        backgroundColor: "#ddeeff",
        borderColor: "#123456",
        borderRadius: 20,
        fontSize: 16,
      },
    });
    const title = container.querySelector<HTMLElement>(".node__title")!;
    expect(title.style.fontSize).toBe("16px");
    expect(title.parentElement?.style.color).toBe("#112233");
    const surface = container.querySelector<HTMLElement>(
      ".sketch-node-portrait",
    )!;
    expect(
      surface.querySelector<SVGPathElement>(".sheet-fill")?.style.fill,
    ).toBe("#ddeeff");
    expect(
      surface.querySelector<SVGPathElement>(".node__ink .pencil2")?.style.stroke,
    ).toBe("#123456");
    const customIconPath = surface
      .querySelector(".glyph svg path")
      ?.getAttribute("d");
    expect(customIconPath).toBeTruthy();
    await renderNode({
      id: "db",
      type: "database",
      position: { x: 0, y: 0 },
      width: 144,
      height: 120,
      data: { label: "Orders" },
    });
    const defaultIconPath = container
      .querySelector(".glyph svg path")
      ?.getAttribute("d");
    expect(defaultIconPath).toBeTruthy();
    expect(customIconPath).not.toBe(defaultIconPath);
  });
  it("renders an AI-generated database with the layer palette instead of a generic dark box", async () => {
    const result = executeEditCanvas([], [], {
      action: "add",
      nodes: [{ id: "db", type: "database", label: "Orders" }],
    });
    await renderNode(result.nodes[0]);
    const surface = container.querySelector<HTMLElement>(
      ".sketch-node-portrait",
    )!;
    expect(surface.dataset.cat).toBe("data");
    expect(
      surface.querySelector<SVGPathElement>(".sheet-fill")?.style.fill,
    ).toBe("");
  });
  it("exposes the full description when the canvas node receives keyboard focus", async () => {
    const data = {
      label: "Orders",
      provider: "PostgreSQL",
      description: "Stores all order records",
    };
    await renderNode({
      id: "db",
      type: "database",
      position: { x: 0, y: 0 },
      width: 144,
      height: 120,
      data,
      ariaLabel: nodeAccessibleLabel("database", data),
    });
    const node = container.querySelector<HTMLElement>('[data-id="db"]')!;
    expect(node.getAttribute("aria-label")).toBe(
      "Orders. PostgreSQL. Stores all order records",
    );
    await act(async () => node.focus());
    expect(document.activeElement).toBe(node);
    expect(node.querySelector('[role="tooltip"]')?.textContent).toContain(
      "Stores all order records",
    );
  });
});
