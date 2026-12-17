import { it, expect } from "vitest";
import type { Node, Edge } from "@xyflow/react";
import {
  presentationGraph,
  reframeRoute,
  currentFrame,
  connectionName,
} from "@/features/workspace/presentation/route";
const node = (id: string): Node => ({
  id,
  position: { x: 0, y: 0 },
  data: { label: id },
});
const edge = (id: string, source: string, target: string): Edge => ({
  id,
  source,
  target,
});
const nodes = ["db", "api", "worker", "client"].map(node);
const request = edge("request", "client", "api");
const write = edge("save", "api", "db");
const enqueue = edge("publish", "api", "worker");

it("finds the entry point, pauses at a fork, and preserves both possible routes", () => {
  const graph = presentationGraph(nodes, [request, write, enqueue]);
  expect(graph.start?.id).toBe("client");
  const route = { start: "client", steps: [request] };
  const fork = currentFrame(graph, route);
  expect(fork.automatic).toBe(false);
  expect(fork.choices).toEqual([write, enqueue]);
  expect(
    currentFrame(graph, { ...route, steps: [request, write] }).choices,
  ).toEqual([]);
  expect(
    currentFrame(graph, { ...route, steps: [request, enqueue] }).current?.id,
  ).toBe("worker");
  expect(route.steps).toEqual([request]);
});
it("respects selection, ignores hidden descendants and dangling links, and handles empty diagrams", () => {
  const graph = presentationGraph(
    [
      ...nodes,
      { ...node("x"), selected: true },
      { ...node("group"), hidden: true },
      { ...node("child"), parentId: "group" },
    ],
    [request, edge("hidden", "x", "child"), edge("missing", "x", "y")],
  );
  expect(graph.start?.id).toBe("x");
  expect(graph.edges).toEqual([request]);
  expect(graph.byId.has("child")).toBe(false);
  expect(presentationGraph([], []).start).toBeUndefined();
});
it("stops on cycles, including self loops, and keeps parallel events distinct", () => {
  const reply = edge("response", "api", "client");
  const graph = presentationGraph(nodes, [request, reply]);
  expect(
    currentFrame(graph, { start: "client", steps: [request] }).automatic,
  ).toBe(true);
  expect(
    currentFrame(graph, { start: "client", steps: [request, reply] }),
  ).toMatchObject({ automatic: false, loop: true });
  const loop = edge("loop", "api", "api");
  expect(
    currentFrame(presentationGraph(nodes, [loop]), {
      start: "api",
      steps: [loop],
    }).automatic,
  ).toBe(false);
  const other = { ...enqueue, id: "archive", data: { label: "Archive" } };
  expect(
    presentationGraph(nodes, [enqueue, other])
      .outgoing.get("api")
      ?.map(connectionName),
  ).toEqual(["Connects to", "Archive"]);
});

it("keeps the current step through folds without inventing a path through a stack", () => {
  const incoming = edge("request", "client", "stack");
  const outgoing = edge("publish", "stack", "worker");
  expect(
    reframeRoute(
      { start: "client", steps: [request, write] },
      [incoming, outgoing],
      "client",
    ),
  ).toEqual({ start: "client", steps: [incoming] });
  expect(
    reframeRoute(
      { start: "client", steps: [incoming] },
      [request, write],
      "client",
    ),
  ).toEqual({ start: "client", steps: [request] });
  const otherExit = edge("publish", "db", "worker");
  expect(
    reframeRoute(
      { start: "client", steps: [incoming, outgoing] },
      [request, write, otherExit],
      "client",
    ),
  ).toEqual({ start: "db", steps: [otherExit] });
});
