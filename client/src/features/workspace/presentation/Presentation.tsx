import { useEffect, useMemo, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import {
  ConnectionMode,
  ReactFlowProvider,
  useNodesInitialized,
  useReactFlow,
  type Node,
  type Edge,
} from "@xyflow/react";
import {
  ArrowLeft,
  ArrowRight,
  Maximize,
  Minimize,
  Pause,
  Play,
  Presentation as Screen,
  RotateCcw,
  Scan,
  X,
} from "lucide-react";
import { FoldCanvas, FoldFrames } from "@/features/canvas/folds/FoldControls";
import { foldScene } from "@/features/canvas/folds/folds";
import { edgeTypes } from "@/features/canvas/edges/SketchEdge";
import {
  caption,
  componentName,
  connectionName,
  currentFrame,
  presentationGraph,
  reframeRoute,
  type Route,
} from "./route";
import "./presentation.css";

interface Props {
  nodes: Node[];
  edges: Edge[];
  localFolds?: ReadonlyMap<string, boolean>;
  title: string;
  theme: "light" | "dark";
  onClose: () => void;
}

/** A detached snapshot keeps remote edits and editor selection out of the talk. */
export function Presentation({
  nodes,
  edges,
  localFolds,
  title,
  theme,
  onClose,
}: Props) {
  const [snapshot] = useState(() => ({ nodes, edges, localFolds }));
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <ReactFlowProvider>
        <Walkthrough title={title} theme={theme} snapshot={snapshot} />
      </ReactFlowProvider>
    </Dialog.Root>
  );
}

function Walkthrough({
  snapshot,
  title,
  theme,
}: {
  snapshot: Pick<Props, "nodes" | "edges" | "localFolds">;
  title: string;
  theme: Props["theme"];
}) {
  const [folds, setFolds] = useState(() => new Map(snapshot.localFolds));
  const scene = useMemo(
    () => foldScene(snapshot.nodes, snapshot.edges, folds),
    [snapshot, folds],
  );
  const graph = useMemo(
    () => presentationGraph(scene.nodes, scene.edges),
    [scene],
  );
  const [route, setRoute] = useState<Route>({
    start: graph.start?.id ?? "",
    steps: [],
  });
  const [overview, setOverview] = useState(
    graph.nodes.filter((n) => n.selected).length !== 1,
  );
  const [playing, setPlaying] = useState(false);
  function toggleFold(id: string) {
    const stack = scene.stacks.get(id);
    if (!stack) return;
    setPlaying(false);
    const next = new Map(folds).set(stack.id, !stack.closed);
    const visible = foldScene(snapshot.nodes, snapshot.edges, next);
    const fallback = visible.nodes.some((n) => n.id === route.start)
      ? route.start
      : stack.closed
        ? stack.members[0].id
        : id;
    setRoute(reframeRoute(route, visible.edges, fallback));
    setFolds(next);
  }
  const [fullscreen, setFullscreen] = useState(false);
  const [fullscreenError, setFullscreenError] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const { fitView } = useReactFlow();
  const ready = useNodesInitialized();
  const frame = currentFrame(graph, route);
  const { current, previous, choices, edge, loop } = frame;
  const only = choices.length === 1 ? choices[0] : undefined;
  const atEnd = !choices.length;
  const start = graph.byId.get(route.start);
  const focus = useMemo(
    () =>
      overview
        ? []
        : graph.nodes.filter((n) => n === current || n === previous),
    [graph, overview, current, previous],
  );
  const cards = useMemo(
    () =>
      graph.nodes.map((n) => ({
        ...n,
        selected: false,
        dragging: false,
        draggable: false,
        selectable: false,
        connectable: false,
        className: overview
          ? ""
          : n === current
            ? "talk-current"
            : n === previous
              ? "talk-previous"
              : "talk-muted",
      })),
    [graph, overview, current, previous],
  );
  const arrows = useMemo(
    () =>
      graph.edges.map((e) => ({
        ...e,
        type: "sketch",
        selected: !overview && edge === e,
        animated: false,
        selectable: false,
        className: overview ? "" : edge === e ? "talk-active" : "talk-muted",
        label:
          overview || edge === e
            ? caption(e.label) || caption(e.data?.label)
            : undefined,
        labelStyle: { color: "var(--ink)", fontWeight: 600, fontSize: 12 },
        labelShowBg: true,
        labelBgStyle: { fill: "var(--paper-top)" },
        labelBgPadding: [7, 4] as [number, number],
        labelBgBorderRadius: 6,
      })),
    [graph, overview, edge],
  );

  useEffect(() => {
    const box = stage.current;
    if (!box || !ready) return;
    const refit = (animate: boolean) => {
      const reduce = window.matchMedia(
        "(prefers-reduced-motion: reduce)",
      ).matches;
      void fitView({
        nodes: focus.length ? focus : undefined,
        padding: overview ? 0.12 : 0.32,
        minZoom: 0.015,
        maxZoom: overview ? 1.2 : 1.65,
        duration: animate && !reduce ? 480 : 0,
      });
    };
    let width = box.clientWidth,
      height = box.clientHeight;
    const observer = new ResizeObserver(() => {
      if (width === box.clientWidth && height === box.clientHeight) return;
      width = box.clientWidth;
      height = box.clientHeight;
      refit(false);
    });
    observer.observe(box);
    const id = requestAnimationFrame(() => refit(true));
    return () => {
      cancelAnimationFrame(id);
      observer.disconnect();
    };
  }, [fitView, focus, overview, ready]);

  useEffect(() => {
    if (!playing) return;
    if (!frame.automatic || !only) {
      setPlaying(false);
      return;
    }
    const timer = setTimeout(
      () => setRoute({ start: route.start, steps: [...route.steps, only] }),
      3800,
    );
    return () => clearTimeout(timer);
  }, [playing, route, frame.automatic, only]);
  useEffect(() => {
    const changed = () =>
      setFullscreen(document.fullscreenElement === root.current);
    document.addEventListener("fullscreenchange", changed);
    return () => document.removeEventListener("fullscreenchange", changed);
  }, []);
  async function toggleScreen() {
    try {
      if (fullscreen) await document.exitFullscreen();
      else await root.current?.requestFullscreen();
    } catch {
      setFullscreenError(true);
    }
  }
  function begin(id: string) {
    setPlaying(false);
    setRoute({ start: id, steps: [] });
    setOverview(false);
  }
  function follow(link: Edge) {
    setPlaying(false);
    setRoute({ ...route, steps: [...route.steps, link] });
    setOverview(false);
  }
  function back() {
    setPlaying(false);
    if (route.steps.length)
      setRoute({ ...route, steps: route.steps.slice(0, -1) });
    else setOverview(true);
  }
  function toggleOverview() {
    setPlaying(false);
    setOverview(!overview);
  }
  function next() {
    if (overview) toggleOverview();
    else if (only) follow(only);
    else if (atEnd) begin(route.start);
  }
  function keyDown(e: React.KeyboardEvent) {
    e.stopPropagation();
    if (
      e.target instanceof HTMLSelectElement ||
      e.altKey ||
      e.ctrlKey ||
      e.metaKey
    )
      return;
    if (e.key === "ArrowRight") next();
    else if (e.key === "ArrowLeft" && !overview) back();
    else if (e.key === "Home") begin(route.start);
    else if (e.key.toLowerCase() === "o") toggleOverview();
    else if (!overview && /^[1-9]$/.test(e.key)) {
      const choice = choices.at(Number(e.key) - 1);
      if (choice) follow(choice);
    } else return;
    e.preventDefault();
  }
  useEffect(() => {
    // When Next is replaced by branch buttons, keep keyboard controls inside the dialog.
    if (root.current && !root.current.contains(document.activeElement))
      root.current.focus();
  }, [route, overview]);
  const description = [
    caption(edge?.data?.description),
    caption(edge?.data?.dataExchanged),
    caption(current?.data.description),
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <Dialog.Portal>
      <Dialog.Content
        ref={root}
        className="mesh-talk workspace-editor-shell board"
        onKeyDown={keyDown}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          const present = document.querySelector<HTMLButtonElement>(
            '[aria-label="Present diagram"]',
          );
          if (present?.offsetWidth) present.focus();
          else
            document
              .querySelector<HTMLButtonElement>('[aria-label="Project menu"]')
              ?.focus();
        }}
      >
        <Dialog.Description className="sr-only">
          Read-only walkthrough. Use left and right arrows to navigate, number
          keys to choose a path, O for overview, Home to restart and Escape to
          exit.
        </Dialog.Description>
        <header className="talk-top">
          <div className="paper talk-brand">
            <Screen size={18} />
            <Dialog.Title className="truncate font-semibold">
              {title}
            </Dialog.Title>
          </div>
          <div className="paper talk-actions">
            <button
              type="button"
              aria-label={overview ? "Return to route" : "Show overview"}
              title="Toggle overview (O)"
              onClick={toggleOverview}
              aria-pressed={overview}
            >
              <Scan size={17} />
              <span>Overview</span>
            </button>
            {document.fullscreenEnabled && !fullscreenError && (
              <button
                type="button"
                aria-label={fullscreen ? "Exit fullscreen" : "Enter fullscreen"}
                title="Fullscreen"
                onClick={() => void toggleScreen()}
              >
                {fullscreen ? <Minimize size={17} /> : <Maximize size={17} />}
              </button>
            )}
            <Dialog.Close
              aria-label="Exit presentation"
              title="Exit presentation (Esc)"
            >
              <X size={18} />
            </Dialog.Close>
          </div>
        </header>
        <div className="workspace-canvas talk-stage" ref={stage}>
          <FoldCanvas
            toggle={toggleFold}
            id="mesh-presentation"
            nodes={cards}
            edges={arrows}
            edgeTypes={edgeTypes}
            colorMode={theme}
            minZoom={0.015}
            maxZoom={3}
            connectionMode={ConnectionMode.Loose}
            elementsSelectable={false}
            nodesDraggable={false}
            nodesConnectable={false}
            nodesFocusable={false}
            edgesFocusable={false}
            disableKeyboardA11y
            deleteKeyCode={null}
            selectionKeyCode={null}
            multiSelectionKeyCode={null}
            panActivationKeyCode={null}
            zoomOnDoubleClick={false}
            onMoveStart={(event) => {
              if (event) setPlaying(false);
            }}
            onNodeClick={(_, node) => {
              if (overview) {
                if (scene.stacks.has(node.id)) toggleFold(node.id);
                else begin(node.id);
                return;
              }
              const paths = choices.filter((e) => e.target === node.id);
              if (paths.length === 1) follow(paths[0]);
            }}
          >
            <FoldFrames scene={scene} />
          </FoldCanvas>
        </div>
        <footer className="paper talk-console">
          {current && start ? (
            <>
              <div className="talk-info" aria-live="polite" aria-atomic="true">
                <div className="talk-eyebrow">
                  {overview ? "Overview" : `Step ${route.steps.length + 1}`}
                  {!overview && edge && previous && (
                    <span>
                      {componentName(previous)} → {connectionName(edge)}
                    </span>
                  )}
                </div>
                <h2>
                  {overview
                    ? "Choose a starting point"
                    : componentName(current)}
                </h2>
                <p>
                  {overview
                    ? "Select a component on the map or choose one below."
                    : description}
                </p>
                {!overview && (loop || atEnd) && (
                  <p className="font-semibold">
                    {loop
                      ? "Loop reached. Continue manually or go back."
                      : "End of this path"}
                  </p>
                )}
              </div>
              {overview ? (
                <div className="talk-row">
                  <select
                    aria-label="Starting component"
                    className="sketch-select"
                    value={route.start}
                    onChange={(e) =>
                      setRoute({ start: e.target.value, steps: [] })
                    }
                  >
                    {graph.nodes.map((n) => (
                      <option key={n.id} value={n.id}>
                        {componentName(n)}
                      </option>
                    ))}
                  </select>
                  <button
                    className="btn btn--primary"
                    onClick={() => begin(start.id)}
                  >
                    Start <ArrowRight size={16} />
                  </button>
                </div>
              ) : (
                <>
                  {choices.length > 1 && (
                    <div
                      className="talk-choices"
                      role="group"
                      aria-label="Choose a path"
                    >
                      {choices.map((link, index) => {
                        const target = graph.byId.get(link.target);
                        return (
                          target && (
                            <button
                              key={link.id}
                              className="btn"
                              onClick={() => follow(link)}
                            >
                              <span className="talk-number">{index + 1}</span>
                              {connectionName(link)} <ArrowRight size={14} />
                              {componentName(target)}
                            </button>
                          )
                        );
                      })}
                    </div>
                  )}
                  <div className="talk-row">
                    <button className="btn" onClick={back} title="Previous (←)">
                      <ArrowLeft size={16} />
                      Back
                    </button>
                    <div className="talk-progress">
                      {choices.length > 1
                        ? "Choose a path"
                        : only
                          ? "Next · " +
                            componentName(
                              graph.byId.get(only.target) ?? current,
                            )
                          : "Path complete"}
                    </div>
                    {frame.automatic && (
                      <button
                        className="btn"
                        aria-label={playing ? "Pause playback" : "Autoplay"}
                        onClick={() => setPlaying(!playing)}
                        title={
                          playing
                            ? "Pause playback"
                            : "Autoplay until the next decision"
                        }
                      >
                        {playing ? <Pause size={16} /> : <Play size={16} />}
                      </button>
                    )}
                    {choices.length < 2 && (
                      <button
                        className="btn btn--primary"
                        onClick={next}
                        title={atEnd ? "Replay (Home)" : "Next (→)"}
                      >
                        {atEnd ? (
                          <>
                            Replay <RotateCcw size={16} />
                          </>
                        ) : (
                          <>
                            Next <ArrowRight size={16} />
                          </>
                        )}
                      </button>
                    )}
                  </div>
                </>
              )}
            </>
          ) : (
            <p>No visible components to present.</p>
          )}
        </footer>
      </Dialog.Content>
    </Dialog.Portal>
  );
}
