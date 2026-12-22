import {
  Controls,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  type Edge,
  type Node,
} from "@xyflow/react";
import {
  ArrowUturnLeftIcon,
  ArrowUturnRightIcon,
  ChatBubbleLeftRightIcon,
  CursorArrowRaysIcon,
  EllipsisHorizontalIcon,
  HandRaisedIcon,
  MagnifyingGlassIcon,
  MoonIcon,
  PencilSquareIcon,
  PlusIcon,
  RectangleStackIcon,
  Squares2X2Icon,
} from "@heroicons/react/24/outline";
import { nodeTypes } from "@/features/canvas/nodes/node-types";
import { edgeTypes } from "@/features/canvas/edges/SketchEdge";
import { createDiagramStarter } from "@/features/workspace/utils/diagram-starters";
import type { NodeData } from "@/types/canvas";
import "@xyflow/react/dist/style.css";
import "@/workspace-theme.css";
import "./hero-canvas-preview.css";

// Use the exact diagram starter shown in the real canvas so the preview has
// familiar Meshwork components, topology, connection labels, and routing.
let nextPreviewId = 0;
const orderStarter = createDiagramStarter(
  "orders",
  { x: 0, y: 0 },
  () => `hero-order-${nextPreviewId++}`,
  false,
);
const previewNodes: Node<NodeData>[] = orderStarter.nodes;
const previewEdges: Edge[] = orderStarter.edges.map((edge) => ({
  ...edge,
}));

function CanvasGraph() {
  return (
    <ReactFlow
      nodes={previewNodes}
      edges={previewEdges}
      nodeTypes={nodeTypes}
      edgeTypes={edgeTypes}
      fitView
      fitViewOptions={{ padding: 0.12, minZoom: 0.4, maxZoom: 0.82 }}
      minZoom={0.35}
      maxZoom={1.1}
      nodesDraggable={false}
      nodesConnectable={false}
      elementsSelectable={false}
      panOnDrag={false}
      zoomOnScroll={false}
      zoomOnDoubleClick={false}
      proOptions={{ hideAttribution: true }}
      colorMode="dark"
    >
      <Controls
        position="bottom-left"
        showInteractive={false}
        className="hero-flow-controls"
      />
      <MiniMap
        position="bottom-right"
        pannable={false}
        zoomable={false}
        className="hero-flow-minimap"
        nodeColor="var(--editor-panel-hover)"
        maskColor="rgba(12, 12, 14, 0.45)"
      />
    </ReactFlow>
  );
}

export function HeroCanvasPreview() {
  return (
    <div className="hero-canvas-frame">
      <div className="hero-canvas-window workspace-editor-shell">
        <header className="hero-canvas-header">
          <button
            className="hero-project-pill"
            type="button"
            aria-label="Order processing project menu"
          >
            <EllipsisHorizontalIcon aria-hidden="true" />
            <strong>Order processing</strong>
            <span className="hero-project-saved" aria-label="Saved">
              ✓
            </span>
          </button>
          <div className="hero-header-actions" aria-label="Canvas actions">
            <button type="button" aria-label="Undo">
              <ArrowUturnLeftIcon />
            </button>
            <button type="button" aria-label="Redo">
              <ArrowUturnRightIcon />
            </button>
            <i aria-hidden="true" />
            <button type="button" aria-label="Components">
              <Squares2X2Icon />
            </button>
            <button type="button" aria-label="Search">
              <MagnifyingGlassIcon />
            </button>
            <span className="hero-avatar" aria-label="Ari">
              A
            </span>
            <button type="button" aria-label="Theme">
              <MoonIcon />
            </button>
            <button type="button" aria-label="Comments">
              <ChatBubbleLeftRightIcon />
            </button>
          </div>
        </header>

        <div
          className="hero-canvas-board workspace-canvas board"
          aria-label="Order processing canvas preview"
        >
          <ReactFlowProvider>
            <CanvasGraph />
          </ReactFlowProvider>
          <div
            className="hero-canvas-toolbar workspace-toolbar"
            aria-label="Canvas tools"
          >
            <button type="button" className="is-active" aria-label="Select">
              <CursorArrowRaysIcon />
            </button>
            <button type="button" aria-label="Pan">
              <HandRaisedIcon />
            </button>
            <span aria-hidden="true" />
            <button type="button" aria-label="Add component">
              <PlusIcon />
            </button>
            <button type="button" aria-label="Add note">
              <RectangleStackIcon />
            </button>
            <button type="button" aria-label="Draw">
              <PencilSquareIcon />
            </button>
          </div>
          <div className="hero-canvas-caption">
            <span>Order processing</span>
            <span>6 components · 5 connections</span>
          </div>
        </div>
      </div>
    </div>
  );
}
