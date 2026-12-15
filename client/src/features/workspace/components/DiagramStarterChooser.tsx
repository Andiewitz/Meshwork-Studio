import React from "react";
import type { DiagramStarter } from "../utils/diagram-starters";

const choices: { id: DiagramStarter; label: string; description: string }[] = [
  {
    id: "architecture",
    label: "Architecture",
    description: "User, service, and database",
  },
  {
    id: "workflow",
    label: "Workflow",
    description: "Request, review, decision, and outcome",
  },
  {
    id: "data",
    label: "Data pipeline",
    description: "Source, transform, dataset, and destination",
  },
];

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
      className="paper sketch-menu absolute top-20 left-1/2 z-30 w-[min(32rem,calc(100%-2rem))] -translate-x-1/2 p-4 select-text"
    >
      <h2 id="diagram-starter-title" className="text-base font-semibold ws-ink">
        Start your diagram
      </h2>
      <p className="mt-1 text-sm ws-muted">
        Choose an editable example or start with a blank canvas.
      </p>
      <div className="mt-3 space-y-1">
        {choices.map((choice) => (
          <button
            key={choice.id}
            type="button"
            onClick={() => onChoose(choice.id)}
            className="sketch-mi"
          >
            <span className="block text-sm font-medium ws-ink">
              {choice.label}
            </span>
            <span className="block text-xs ws-muted mt-0.5">
              {choice.description}
            </span>
          </button>
        ))}
      </div>
      <button type="button" onClick={onBlank} className="btn mt-3">
        Start blank
      </button>
    </section>
  );
}
