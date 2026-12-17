import { createContext, useContext, useEffect, useState } from "react";
import {
  Handle,
  ReactFlow,
  type ReactFlowProps,
  Position,
  ViewportPortal,
  useUpdateNodeInternals,
  useStore,
  type NodeProps,
  type Node,
} from "@xyflow/react";
import { Layers, ChevronDown, ChevronUp, Pencil, Ungroup } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { nodeTypes } from "../nodes/node-types";
import { getNodeDimensions } from "../nodes/node-geometry";
import { foldNameLimit, stackId, type FoldScene, type Stack } from "./folds";
import "./folds.css";

const FoldToggle = createContext<((id: string) => void) | null>(null);

function FoldNode({ id, data }: NodeProps) {
  const toggle = useContext(FoldToggle);
  const label = String(data.label);
  const update = useUpdateNodeInternals();
  const ports = Array.isArray(data.ports)
    ? data.ports.filter((port): port is string => typeof port === "string")
    : [];
  const signature = ports.join("|");
  useEffect(() => {
    update(id);
  }, [signature, update, id]);
  return (
    <div className="fold-card">
      <div className="fold-icon">
        <Layers size={23} />
      </div>
      <div className="min-w-0 flex-1">
        <strong title={label}>{label}</strong>
        <span>{String(data.count)} components</span>
      </div>
      <button
        type="button"
        className="nodrag nopan"
        aria-label={"Open " + label + " stack"}
        title="Open stack"
        onClick={(e) => {
          e.stopPropagation();
          toggle?.(id);
        }}
      >
        <ChevronDown size={18} />
      </button>
      {ports.map((port) => {
        const [side, index, total] = port.split("-");
        const offset = `${(100 * (Number(index) + 1)) / (Number(total) + 1)}%`;
        return (
          <Handle
            key={port}
            id={port}
            position={side as Position}
            type="source"
            isConnectable={false}
            style={
              side === "left" || side === "right"
                ? { top: offset }
                : { left: offset }
            }
          />
        );
      })}
    </div>
  );
}
const canvasTypes = { ...nodeTypes, foldStack: FoldNode };

export function FoldCanvas({
  toggle,
  ...props
}: ReactFlowProps & { toggle: (id: string) => void }) {
  return (
    <FoldToggle.Provider value={toggle}>
      <ReactFlow {...props} nodeTypes={canvasTypes} />
    </FoldToggle.Provider>
  );
}

export function FoldFrames({
  scene,
  rename,
  release,
}: {
  scene: FoldScene;
  rename?: (stack: Stack) => void;
  release?: (stack: Stack) => void;
}) {
  const toggle = useContext(FoldToggle);
  // Keep the controls usable when a large drawing is fitted on a phone.
  const scale = useStore((state) =>
    scene.stacks.size ? Math.max(1, 1 / state.transform[2]) : 1,
  );
  if (!scene.stacks.size) return null;
  return (
    <ViewportPortal>
      {[...scene.stacks.values()]
        .filter((s) => !s.closed)
        .map((s) => {
          const { x, y, width, height } = s.bounds;
          return (
            <div
              key={s.id}
              className="fold-frame"
              style={{
                left: x - 22,
                top: y - 58,
                width: width + 44,
                height: height + 80,
              }}
            >
              <div
                className="fold-caption nodrag nopan"
                style={{ transform: `scale(${scale})` }}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  title="Fold back"
                  aria-label={"Fold " + s.label + " back"}
                  onClick={() => toggle?.(stackId(s.id))}
                >
                  <Layers size={15} />
                  <span>{s.label}</span>
                  <ChevronUp size={15} />
                </button>
                {rename && (
                  <button
                    type="button"
                    title="Rename stack"
                    aria-label={"Rename " + s.label + " stack"}
                    onClick={() => rename(s)}
                  >
                    <Pencil size={14} />
                  </button>
                )}
                {release && (
                  <button
                    type="button"
                    title="Ungroup and keep components"
                    aria-label={"Ungroup " + s.label}
                    onClick={() => release(s)}
                  >
                    <Ungroup size={15} />
                  </button>
                )}
              </div>
            </div>
          );
        })}
    </ViewportPortal>
  );
}

export type FoldPrompt =
  | { kind: "create"; ids: string[] }
  | { kind: "rename"; stack: Stack }
  | { kind: "overlap"; stack: Stack; obstacles: Node[] };

export function FoldDialog({
  prompt,
  close,
  confirm,
}: {
  prompt: FoldPrompt;
  close: () => void;
  confirm: (name: string) => void;
}) {
  const [name, setName] = useState(
    prompt.kind === "create" ? "" : prompt.stack.label,
  );
  const title =
    prompt.kind === "create"
      ? "Fold selection"
      : prompt.kind === "rename"
        ? "Rename stack"
        : "Check the layout";
  const action =
    prompt.kind === "create"
      ? "Fold"
      : prompt.kind === "rename"
        ? "Rename"
        : "Open anyway";
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent className="w-[calc(100%-2rem)] max-w-sm">
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription className="break-words">
          {prompt.kind === "create"
            ? `Keep ${prompt.ids.length} components together. You can open the stack in place.`
            : prompt.kind === "rename"
              ? "Give this stack a new name."
              : `Opening ${name} here will overlap ${prompt.obstacles.length} other ${prompt.obstacles.length === 1 ? "item" : "items"}. Move the stack first or open it here.`}
        </DialogDescription>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) confirm(name.trim());
          }}
        >
          {prompt.kind === "overlap" ? (
            <OverlapPreview {...prompt} />
          ) : (
            <label className="text-sm font-medium">
              Stack name
              <input
                className="sketch-select mt-2 w-full"
                autoComplete="off"
                autoFocus
                required
                value={name}
                maxLength={foldNameLimit}
                placeholder="e.g. Checkout"
                onFocus={(e) => e.target.select()}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
          )}
          <div className="flex justify-end gap-2 mt-5">
            <button type="button" className="btn" onClick={close}>
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn--primary"
              disabled={!name.trim()}
            >
              {action}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function OverlapPreview({
  stack,
  obstacles,
}: {
  stack: Stack;
  obstacles: Node[];
}) {
  const { x, y, width, height } = stack.bounds;
  return (
    <figure className="fold-preview">
      <svg
        width="100%"
        height="148"
        viewBox={[x - 12, y - 12, width + 24, height + 24].join(" ")}
        aria-hidden="true"
      >
        {[...stack.members, ...obstacles].map((n, index) => (
          <rect
            key={n.id}
            {...n.position}
            {...getNodeDimensions(n)}
            rx="12"
            vectorEffect="non-scaling-stroke"
            strokeWidth={2}
            className={
              index < stack.members.length ? "fold-inside" : "fold-outside"
            }
          />
        ))}
      </svg>
      <figcaption>Dashed outlines show existing items.</figcaption>
    </figure>
  );
}
