import { act, createElement, useRef, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { Edge, Node } from "@xyflow/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useCanvasPersistence } from "@/features/canvas/persistence/use-canvas-persistence";
import { useCanvasSaveState } from "@/features/canvas/persistence/use-canvas-save-state";
import {
  getCanvasFromLocalCache,
  saveCanvasToLocalCache,
} from "@/features/canvas/persistence/canvas-cache";
const { toast, sync } = vi.hoisted(() => ({ toast: vi.fn(), sync: vi.fn() }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }));
(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
const first: Node = {
  id: "one",
  type: "default",
  position: { x: 0, y: 0 },
  data: { label: "one" },
};
const syncAsync = (input: unknown) =>
  new Promise<{ success: boolean; revision: number }>((resolve, reject) =>
    sync(input, { onSuccess: resolve, onError: reject }),
  );
const canvas = { nodes: [first], edges: [] as Edge[], revision: 2 };
let root: Root;
let changeNodes: React.Dispatch<React.SetStateAction<Node[]>>;
let saveState: ReturnType<typeof useCanvasSaveState>;
let saveNow: () => void;
function Harness({ project = "project" }: { project?: string }) {
  const [nodes, setNodes] = useState<Node[]>([]);
  const [edges, setEdges] = useState<Edge[]>([]);
  const [stack, setStack] = useState<never[]>([]);
  const [transition, setTransition] = useState<"idle" | "entering" | "exiting">(
    "idle",
  );
  const activeIdRef = useRef(project);
  activeIdRef.current = project;
  const remote = useRef(false);
  const state = useCanvasSaveState({
    workspaceId: project,
    activeWorkspaceIdRef: activeIdRef,
    cacheOwner: "editor",
  });
  changeNodes = setNodes;
  saveState = state;
  ({ saveNow } = useCanvasPersistence({
    state,
    server: { data: canvas, syncAsync },
    graph: { nodes, edges, setNodes, setEdges },
    nested: { stack, transition, setStack, setTransition },
    workspace: {
      id: project,
      cacheOwner: "editor",
      activeIdRef,
      onHydrated: vi.fn(),
    },
    isRemoteUpdate: remote,
  }));
  return null;
}
beforeEach(async () => {
  vi.useFakeTimers();
  localStorage.clear();
  vi.clearAllMocks();
  root = createRoot(document.createElement("div"));
  await act(async () => {
    root.render(createElement(Harness));
  });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(500);
  });
});
afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
  localStorage.clear();
});
describe("canvas persistence", () => {
  it("never writes a selection or measurement and keeps a pending edit on schedule", async () => {
    await act(async () =>
      changeNodes((items) =>
        items.map((n) => ({
          ...n,
          selected: true,
          measured: { width: 120, height: 60 },
        })),
      ),
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3100);
    });
    expect(sync).not.toHaveBeenCalled();
    expect(getCanvasFromLocalCache("project")).toBeNull();
    await act(async () =>
      changeNodes((items) =>
        items.map((n) => ({ ...n, data: { label: "Orders" } })),
      ),
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    await act(async () =>
      changeNodes((items) => items.map((n) => ({ ...n, selected: false }))),
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(sync).toHaveBeenCalledOnce();
    expect(sync.mock.calls[0][0].nodes[0].data.label).toBe("Orders");
    expect(sync.mock.calls[0][0].nodes[0]).not.toHaveProperty("selected");
  });
  it("keeps a draft when the saved canvas cannot be fetched", async () => {
    saveCanvasToLocalCache("project", [first], [], 4, 2, true, "editor");
    const reload = vi.fn();
    const result = await saveState.loadSavedCanvas(
      async () => {
        throw new Error("offline");
      },
      () => true,
      reload,
    );
    expect(result).toContain("Could not reach");
    expect(getCanvasFromLocalCache("project")).not.toBeNull();
    expect(reload).not.toHaveBeenCalled();
  });
  it("does not clear a draft written by another editor during a fetch", async () => {
    saveCanvasToLocalCache("project", [first], [], 4, 2, true, "editor");
    let finish!: (value: { isError: boolean; data: unknown }) => void;
    const refetch = () =>
      new Promise<{ isError: boolean; data: unknown }>((resolve) => {
        finish = resolve;
      });
    const reload = vi.fn();
    const pending = saveState.loadSavedCanvas(refetch, () => true, reload);
    saveCanvasToLocalCache(
      "project",
      [first],
      [],
      5,
      2,
      true,
      "another-editor",
    );
    finish({ isError: false, data: canvas });
    expect(await pending).toContain("another editor");
    expect(getCanvasFromLocalCache("project")?.owner).toBe("another-editor");
    expect(reload).not.toHaveBeenCalled();
  });
  it("clears only its unchanged draft after a successful fetch", async () => {
    saveCanvasToLocalCache("project", [first], [], 4, 2, true, "editor");
    const reload = vi.fn();
    expect(
      await saveState.loadSavedCanvas(
        async () => ({ isError: false, data: canvas }),
        () => true,
        reload,
      ),
    ).toBeNull();
    expect(getCanvasFromLocalCache("project")).toBeNull();
    expect(reload).toHaveBeenCalledOnce();
  });
  it("preserves the current draft and pauses saving after a connection gap", async () => {
    const changed = { ...first, position: { x: 7, y: 9 } };
    await act(async () => {
      changeNodes([changed]);
    });
    await act(async () => {
      saveState.markConnectionGap([], { nodes: [changed], edges: [] }, "idle");
    });
    expect(saveState.draftConflict).toBe(true);
    expect(getCanvasFromLocalCache("project")?.requiresReview).toBe(true);
    expect(getCanvasFromLocalCache("project")?.nodes[0].position).toEqual({
      x: 7,
      y: 9,
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(sync).not.toHaveBeenCalled();
  });
  it("manual save cancels the pending automatic save", async () => {
    await act(async () => {
      changeNodes([{ ...first, position: { x: 8, y: 9 } }]);
    });
    await act(async () => {
      saveNow();
    });
    expect(sync).toHaveBeenCalledTimes(1);
    expect(sync.mock.calls[0][0].baseRevision).toBe(2);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(sync).toHaveBeenCalledTimes(1);
  });
  it("caches changes immediately and saves after the debounce", async () => {
    await act(async () => {
      changeNodes([{ ...first, position: { x: 8, y: 9 } }]);
    });
    expect(getCanvasFromLocalCache("project")?.nodes[0].position).toEqual({
      x: 8,
      y: 9,
    });
    expect(sync).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(sync).toHaveBeenCalledTimes(1);
    expect(sync.mock.calls[0][0].baseRevision).toBe(2);
  });
  it("retains a local draft and pauses saving after a conflict", async () => {
    await act(async () => {
      changeNodes([{ ...first, position: { x: 8, y: 9 } }]);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    const error = Object.assign(new Error("conflict"), { status: 409 });
    await act(async () => {
      sync.mock.calls[0][1].onError(error);
    });
    expect(saveState.draftConflict).toBe(true);
    expect(getCanvasFromLocalCache("project")?.requiresReview).toBe(true);
    await act(async () => {
      changeNodes([{ ...first, position: { x: 10, y: 10 } }]);
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(sync).toHaveBeenCalledTimes(1);
  });
  it("does not mark newer edits saved when an older request completes", async () => {
    await act(async () => {
      changeNodes([{ ...first, position: { x: 8, y: 9 } }]);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    await act(async () => {
      changeNodes([{ ...first, position: { x: 12, y: 13 } }]);
    });
    await act(async () => {
      sync.mock.calls[0][1].onSuccess({ revision: 3 });
    });
    expect(saveState.saveStatus).toBe("unsaved");
    expect(getCanvasFromLocalCache("project")?.nodes[0].position).toEqual({
      x: 12,
      y: 13,
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(sync.mock.calls[1][0].baseRevision).toBe(3);
  });
  it("serializes overlapping writes and uses the acknowledged revision", async () => {
    await act(async () => {
      changeNodes([{ ...first, position: { x: 8, y: 9 } }]);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    await act(async () => {
      changeNodes([{ ...first, position: { x: 12, y: 13 } }]);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(sync).toHaveBeenCalledTimes(1);
    await act(async () => {
      sync.mock.calls[0][1].onSuccess({ revision: 3 });
    });
    expect(sync).toHaveBeenCalledTimes(2);
    expect(sync.mock.calls[1][0].baseRevision).toBe(3);
    expect(sync.mock.calls[1][0].nodes[0].position).toEqual({ x: 12, y: 13 });
  });
  it("queues a manual save behind an active automatic save", async () => {
    await act(async () => {
      changeNodes([{ ...first, position: { x: 8, y: 9 } }]);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    await act(async () => {
      changeNodes([{ ...first, position: { x: 12, y: 13 } }]);
    });
    await act(async () => {
      saveNow();
    });
    expect(sync).toHaveBeenCalledTimes(1);
    await act(async () => {
      sync.mock.calls[0][1].onSuccess({ revision: 3 });
    });
    expect(sync).toHaveBeenCalledTimes(2);
    expect(sync.mock.calls[1][0].baseRevision).toBe(3);
    await act(async () => {
      sync.mock.calls[1][1].onSuccess({ revision: 4 });
    });
    expect(saveState.saveStatus).toBe("saved");
  });
  it("preserves the newest queued draft if an earlier write conflicts", async () => {
    await act(async () => {
      changeNodes([{ ...first, position: { x: 8, y: 9 } }]);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    await act(async () => {
      changeNodes([{ ...first, position: { x: 12, y: 13 } }]);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    await act(async () => {
      sync.mock.calls[0][1].onError(
        Object.assign(new Error("conflict"), { status: 409 }),
      );
    });
    expect(sync).toHaveBeenCalledTimes(1);
    expect(saveState.draftConflict).toBe(true);
    expect(getCanvasFromLocalCache("project")?.nodes[0].position).toEqual({
      x: 12,
      y: 13,
    });
    expect(getCanvasFromLocalCache("project")?.requiresReview).toBe(true);
  });
  it("ignores an old save response after switching projects", async () => {
    await act(async () => {
      changeNodes([{ ...first, position: { x: 8, y: 9 } }]);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    await act(async () => {
      root.render(createElement(Harness, { project: "other" }));
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
    await act(async () => {
      changeNodes([{ ...first, position: { x: 12, y: 13 } }]);
    });
    await act(async () => {
      sync.mock.calls[0][1].onSuccess({ revision: 99 });
    });
    expect(saveState.canvasRevisionRef.current).toBe(2);
    expect(getCanvasFromLocalCache("other")?.nodes[0].position).toEqual({
      x: 12,
      y: 13,
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(sync.mock.calls[1][0].baseRevision).toBe(2);
  });
  it("does not apply a save response from an earlier visit to the same project", async () => {
    await act(async () => {
      changeNodes([{ ...first, position: { x: 8, y: 9 } }]);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    await act(async () => {
      root.render(createElement(Harness, { project: "other" }));
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
    await act(async () => {
      root.render(createElement(Harness, { project: "project" }));
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
    await act(async () => {
      changeNodes([{ ...first, position: { x: 12, y: 13 } }]);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    await act(async () => {
      sync.mock.calls[0][1].onSuccess({ revision: 3 });
    });
    expect(sync.mock.calls[1][0].baseRevision).toBe(2);
  });
});
