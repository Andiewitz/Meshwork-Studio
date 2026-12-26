import { useEffect, useRef, useState } from "react";
import {
  ReactFlow,
  ReactFlowProvider,
  Controls,
  useReactFlow,
  getViewportForBounds,
  useStore,
} from "@xyflow/react";
import { toPng } from "html-to-image";
import type { ArtifactDocument } from "@shared/artifacts";
import {
  artifactDrawing,
  compileArtifact,
} from "../../../../../diagram/artifact";
import { DiagramError, type Graph } from "../../../../../diagram/operations";
import { nodeTypes } from "@/features/canvas/nodes/node-types";
import { edgeTypes } from "@/features/canvas/edges/SketchEdge";
import { ChatMarkdown } from "@/components/ui/streaming-text";
import { exportAsJson } from "../utils/export-canvas";

function FitPreview() {
  const {
    getNodes,
    getNodesBounds,
    setViewport,
    viewportInitialized: ready,
  } = useReactFlow();
  const root = useStore((state) => state.domNode);

  useEffect(() => {
    if (!ready || !root) return;
    const observer = new ResizeObserver(() => {
      const { clientWidth: width, clientHeight: height } = root;
      if (!width || !height) return;
      const bounds = getNodesBounds(getNodes());
      void setViewport(
        getViewportForBounds(bounds, width, height, 0.02, 1.12, 0.42),
      );
    });
    observer.observe(root);
    return () => observer.disconnect();
  }, [root, ready, getNodes, getNodesBounds, setViewport]);
  return null;
}

export function ArtifactPreview({
  doc,
  graph,
  review,
  disabled,
  rebase,
}: {
  doc: ArtifactDocument;
  graph: Graph;
  disabled: boolean;
  rebase?: (revision: number) => void;
  review: (drawing: Omit<ReturnType<typeof compileArtifact>, "next">) => void;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const [error, setError] = useState("");
  const stale = doc.baseRevision !== graph.revision;
  // A historical version remains viewable as a standalone drawing where possible.
  let compiled: ReturnType<typeof compileArtifact> | undefined;
  let diagnostic = "";
  let details;

  try {
    details = artifactDrawing
      .pick({ details: true })
      .strip()
      .parse(JSON.parse(doc.source)).details;
    compiled = compileArtifact(
      stale ? { nodes: [], edges: [], revision: graph.revision } : graph,
      doc.source,
      graph.revision,
    );
  } catch (e) {
    diagnostic =
      e instanceof DiagramError
        ? e.message
        : "Check component IDs, connection fields and JSON syntax in Source.";
  }
  const image = async () => {
    if (!frame.current) return;
    try {
      const a = document.createElement("a");
      a.download = "preview.png";
      a.href = await toPng(frame.current, {
        filter: (node) => !node.classList?.contains("react-flow__controls"),
        pixelRatio: 2,
      });
      a.click();
    } catch {
      setError("Could not export the image. Download JSON instead.");
    }
  };
  const drawing = compiled?.next;
  return (
    <div className="space-y-2">
      {details && (
        <article className="file-prose">
          <h1>{details.title}</h1>
          <ChatMarkdown content={details.summary} />
          {details.assumptions.length > 0 && (
            <>
              <h2>Assumptions</h2>
              <ul>
                {details.assumptions.map((text, i) => (
                  <li key={i}>{text}</li>
                ))}
              </ul>
            </>
          )}
          {details.risks.length > 0 && (
            <>
              <h2>Risks</h2>
              <ul>
                {details.risks.map((text, i) => (
                  <li key={i}>{text}</li>
                ))}
              </ul>
            </>
          )}
        </article>
      )}
      {stale && (
        <div role="alert">
          This version has a different or unknown canvas revision.{" "}
          {rebase ? (
            <button
              className="btn"
              disabled={disabled}
              onClick={() => rebase(graph.revision)}
            >
              Compare against revision {graph.revision}
            </button>
          ) : (
            "Restore as a draft to compare with the board."
          )}
        </div>
      )}
      {diagnostic && <p role="alert">{diagnostic}</p>}
      {drawing && compiled && (
        <>
          <p>
            {stale ? "Standalone draft" : "Board with proposed additions"} ·{" "}
            {compiled.components.length} new nodes ·{" "}
            {compiled.connections.length} new connections
          </p>
          <div
            ref={frame}
            className="workspace-canvas paper h-80 overflow-hidden relative [&_.react-flow__node]:!pointer-events-none"
          >
            <ReactFlowProvider>
              <ReactFlow
                key={String(stale) + graph.revision}
                nodes={drawing.nodes}
                edges={drawing.edges}
                nodeTypes={nodeTypes}
                edgeTypes={edgeTypes}
                nodesDraggable={false}
                nodesConnectable={false}
                nodesFocusable={false}
                edgesFocusable={false}
                elementsSelectable={false}
                deleteKeyCode={null}
                minZoom={0.02}
                proOptions={{ hideAttribution: true }}
              >
                <FitPreview />
                <Controls
                  showInteractive={false}
                  fitViewOptions={{ padding: 0.42, maxZoom: 1.12 }}
                />
              </ReactFlow>
            </ReactFlowProvider>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              className="btn"
              onClick={() =>
                exportAsJson(drawing.nodes, drawing.edges, doc.title)
              }
            >
              Export preview JSON
            </button>
            <button className="btn" onClick={() => void image()}>
              PNG
            </button>
            <button
              className="btn btn--primary"
              disabled={disabled || stale}
              onClick={() => {
                try {
                  review({
                    components: compiled.components,
                    connections: compiled.connections,
                  });
                } catch (e) {
                  setError(
                    e instanceof Error ? e.message : "Refresh the board.",
                  );
                }
              }}
            >
              Review before applying
            </button>
          </div>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
