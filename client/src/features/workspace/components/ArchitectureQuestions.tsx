import { useState } from "react";
import type { Questions } from "../agent/tools/architecture-tools";

export function ArchitectureQuestions({
  items,
  onAnswer,
}: {
  items: Questions;
  onAnswer: (answer: string) => void;
}) {
  const [answers, setAnswers] = useState<Partial<Record<number, string>>>({});
  const answer = (i: number, value: string) =>
    setAnswers((current) => ({ ...current, [i]: value }));
  return (
    <form
      className="mt-3 space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        onAnswer(
          items
            .map((item, i) => item.question + " " + (answers[i] ?? "").trim())
            .join("\n"),
        );
      }}
    >
      {items.map(({ question, options }, i) => (
        <fieldset key={i} className="min-w-0">
          <legend className="mb-2 text-sm font-medium">{question}</legend>
          <div className="flex flex-wrap gap-1.5">
            {options.map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={answers[i] === option}
                onClick={() => answer(i, option)}
                className={
                  "max-w-full break-words rounded-xl border ws-border px-3 py-2 text-left text-xs " +
                  (answers[i] === option ? "ws-primary" : "ws-surface-soft")
                }
              >
                {option}
              </button>
            ))}
          </div>
          <input
            aria-label={`Custom answer ${i + 1}`}
            maxLength={500}
            className="mt-2 w-full rounded-lg border ws-border bg-transparent p-2 text-sm"
            value={options.includes(answers[i] ?? "") ? "" : (answers[i] ?? "")}
            placeholder="Or type your answer"
            onChange={(e) => answer(i, e.target.value)}
          />
        </fieldset>
      ))}
      <button
        className="assistant-send ws-primary disabled:opacity-50"
        disabled={!items.every((_, i) => answers[i]?.trim())}
      >
        Continue with answers
      </button>
    </form>
  );
}
