import { useState } from "react";
import type { Node } from "@xyflow/react";
import {
  canFold,
  overlaps,
  stackId,
  withFold,
  type Fold,
  type FoldScene,
  type Stack,
} from "./folds";
import type { FoldPrompt } from "./FoldControls";

export function useFoldEditor({
  nodes,
  scene,
  editable,
  commit,
  preview,
  reveal,
}: {
  nodes: Node[];
  scene: FoldScene;
  editable: boolean;
  commit: (nodes: Node[]) => void;
  reveal: (stack: Stack) => void;
  preview: (id: string, closed: boolean | undefined) => void;
}) {
  const [prompt, setPrompt] = useState<FoldPrompt>();
  const picked = nodes.filter((n) => n.selected);
  const eligible = (selection: Node[]) =>
    selection.every((n) => !scene.membership.has(n.id)) &&
    canFold(nodes, selection);
  const create =
    editable && picked.length >= 2 && eligible(picked)
      ? () => setPrompt({ kind: "create", ids: picked.map((n) => n.id) })
      : undefined;
  function write(selection: Node[], fold?: Fold) {
    if (!editable) return;
    const ids = new Set(selection.map((n) => n.id));
    commit(
      nodes.map((n) =>
        ids.has(n.id)
          ? withFold(n, fold)
          : n.selected
            ? { ...n, selected: false }
            : n,
      ),
    );
  }
  function change(stack: Stack, closed: boolean) {
    if (!closed) reveal(stack);
    if (!editable) {
      preview(stack.id, closed);
      return;
    }
    preview(stack.id, undefined);
    write(stack.members, { id: stack.id, label: stack.label, closed });
  }
  function toggle(id: string) {
    const stack = scene.stacks.get(id);
    if (!stack) return;
    if (stack.closed && editable) {
      const obstacles = overlaps(stack, scene.nodes);
      if (obstacles.length) {
        setPrompt({ kind: "overlap", stack, obstacles });
        return;
      }
    }
    change(stack, !stack.closed);
  }
  function confirm(name: string) {
    if (!prompt) return;
    setPrompt(undefined);
    if (prompt.kind === "create") {
      const ids = new Set(prompt.ids);
      const selection = nodes.filter((n) => ids.has(n.id));
      if (selection.length === ids.size && eligible(selection))
        write(selection, {
          id: crypto.randomUUID(),
          label: name,
          closed: true,
        });
    } else {
      const stack = scene.stacks.get(stackId(prompt.stack.id));
      if (!stack) return;
      if (prompt.kind === "rename")
        write(stack.members, {
          id: stack.id,
          label: name,
          closed: stack.closed,
        });
      else change(stack, false);
    }
  }
  return {
    prompt,
    confirm,
    close: () => setPrompt(undefined),
    create,
    toggle,
    rename: editable
      ? (stack: Stack) => setPrompt({ kind: "rename", stack })
      : undefined,
    release: editable ? (stack: Stack) => write(stack.members) : undefined,
  };
}
