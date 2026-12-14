import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { useCanvasNodeEdits } from "@/features/canvas/editing/use-canvas-node-edits";
import { useCanvasEdgeEdits } from "@/features/canvas/editing/use-canvas-edge-edits";

vi.mock("@xyflow/react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@xyflow/react")>()),
  useReactFlow: () => ({ fitView: vi.fn() }),
}));

const node = {
  id: "a",
  type: "note",
  position: { x: 0, y: 0 },
  data: { label: "A" },
};
const edge = { id: "edge", source: "a", target: "a", selected: true };
let cleanup = () => {};
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it.each([
  { canEdit: false, conflicted: false, label: "viewer" },
  { canEdit: true, conflicted: true, label: "editor with an unresolved draft" },
])("blocks canvas mutations for a $label", ({ canEdit, conflicted }) => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const setNodes = vi.fn(),
    setEdges = vi.fn(),
    snapshot = vi.fn(),
    send = vi.fn();
  const setSelectedNodeId = vi.fn(),
    setSelectedEdgeId = vi.fn(),
    setActiveTab = vi.fn();
  const guards = { canEdit, draftConflictRef: { current: conflicted } };
  let nodes!: ReturnType<typeof useCanvasNodeEdits>;
  let edges!: ReturnType<typeof useCanvasEdgeEdits>;
  function Harness() {
    nodes = useCanvasNodeEdits({
      graph: { nodes: [node], edges: [edge], setNodes, setEdges },
      guards,
      selection: {
        selectedNodeId: "a",
        setSelectedNodeId,
        setSelectedEdgeId,
        setActiveTab,
      },
      takeSnapshot: snapshot,
      broadcastSnapshotChange: send,
    });
    edges = useCanvasEdgeEdits({
      graph: { nodes: [node], edges: [edge], setEdges },
      guards,
      selection: { selectedEdgeId: "edge", setSelectedEdgeId },
      connection: {
        preset: "sync",
        edgeType: "default",
        edgeStyle: "solid",
        hasArrow: false,
        dark: false,
      },
      takeSnapshot: snapshot,
      sendEdgesChange: send,
    });
    return null;
  }
  const element = document.createElement("div");
  document.body.appendChild(element);
  const root = createRoot(element);
  act(() => root.render(<Harness />));
  cleanup = () => {
    act(() => root.unmount());
    element.remove();
  };
  act(() => {
    nodes.addNode("note", "new");
    nodes.deleteNode("a");
    nodes.updateNodeData("a", { label: "changed" });
    nodes.updateNodeStyle("a", { backgroundColor: "red" });
    nodes.updateNodeType("a", "server");
    nodes.duplicateNode("a");
    nodes.duplicateSelection(["a"]);
    edges.deleteEdge("edge");
    edges.updateEdgeData("edge", { label: "changed" });
    edges.updateSelectedConnections((item) => item);
    edges.onConnect({
      source: "a",
      target: "a",
      sourceHandle: null,
      targetHandle: null,
    });
  });
  expect(snapshot).not.toHaveBeenCalled();
  expect(setNodes).not.toHaveBeenCalled();
  expect(setEdges).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();
});
