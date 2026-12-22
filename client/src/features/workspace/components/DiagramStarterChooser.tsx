import React from "react";
import { DiagramPreview } from "@/features/projects/components/WorkspacePreview";
import {
  createDiagramStarter,
  type DiagramStarter,
} from "../utils/diagram-starters";

const choices = [
  {
    id: "architecture",
    label: "Architecture",
    description: "User, service and database",
  },
  {
    id: "workflow",
    label: "Workflow",
    description: "Review a request and branch on a decision",
  },
  {
    id: "data",
    label: "Data pipeline",
    description: "Transform and publish a dataset",
  },
  {
    id: "orders",
    label: "Order processing",
    description: "Trace an API call and an async event",
  },
] as const;

const examples = choices.map((choice) => {
  let index = 0;
  return {
    ...choice,
    graph: createDiagramStarter(
      choice.id,
      { x: 0, y: 0 },
      () => String(++index),
      false,
    ),
  };
});

export function DiagramStarterChooser({
  onChoose,
  onBlank,
}: {
  onChoose: (kind: DiagramStarter) => void;
  onBlank: () => void;
}) {
  return (
    <section
      aria-labelledby="diagram-starter-title"
      className="paper sketch-menu workspace-chrome-menu absolute top-1/2 left-1/2 z-30 w-[min(37rem,calc(100%-2rem))] max-h-[calc(100dvh-10rem)] overflow-y-auto -translate-x-1/2 -translate-y-1/2 p-5 select-text"
    >
      <h2 id="diagram-starter-title" className="text-lg font-semibold ws-ink">
        Start your diagram
      </h2>
      <p className="mt-1 text-sm ws-muted">
        Choose an example, then select a node to edit or connect it.
      </p>
      <div className="my-4 grid gap-2 sm:grid-cols-2">
        {examples.map(({ id, label, description, graph }) => (
          <button
            key={id}
            type="button"
            onClick={() => onChoose(id)}
            className="group flex items-center gap-3 rounded-lg border ws-border ws-hover-surface p-3 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500 sm:block"
          >
            <span className="block h-12 w-24 shrink-0 sm:h-16 sm:w-full sm:mb-2">
              <DiagramPreview data={graph} compact />
            </span>
            <span>
              <span className="block text-sm font-semibold ws-ink">
                {label}
              </span>
              <span className="block mt-0.5 text-xs ws-muted">
                {description}
              </span>
            </span>
          </button>
        ))}
      </div>
      <button
        type="button"
        onClick={onBlank}
        className="btn w-full justify-center"
      >
        Start blank
      </button>
    </section>
  );
}
