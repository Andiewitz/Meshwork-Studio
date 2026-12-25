import "./cleo.css";

export type CleoPhase = "idle" | "thinking" | "answering";

// Keep path commands paired so the ears can melt into the same outline.
const cat =
  "M11 47 L14 21 Q15 14 21 18 L35 28 Q43 26 51 28 L65 18 Q71 14 72 21 L75 47 C84 74 67 81 43 81 S2 74 11 47 Z";
const blob =
  "M9 47 L12 38 Q15 29 24 25 L34 21 Q43 18 53 22 L63 26 Q72 30 75 39 L77 47 C84 69 66 81 43 81 S2 69 9 47 Z";

/** Cleo's tail ends in a connection handle, like the ones on the canvas. */
export function CleoFace({
  size = 24,
  phase = "idle",
}: {
  size?: number;
  phase?: CleoPhase;
}) {
  const detailed = size >= 48;
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox={detailed ? "0 0 96 96" : "3 11 79 79"}
      fill="none"
      className="cleo-face"
      data-phase={phase}
    >
      <g
        stroke="var(--cleo-outline)"
        strokeWidth={detailed ? 3 : 4}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {detailed && (
          <g className="cleo-details">
            <path d="M68 71h9q10 0 10-10V47" stroke="currentColor" />
            <circle
              cx="87"
              cy="43"
              r="5"
              fill="var(--cleo-mint)"
              stroke="currentColor"
            />
          </g>
        )}
        <g className="cleo-body">
          <path
            className="cleo-silhouette"
            fill="var(--cleo-mint)"
            d={phase === "idle" ? cat : blob}
          />
          <g className="cleo-features">
            {detailed && (
              <>
                <path d="m20 33 1-7 6 5m32 0 6-5 1 7" strokeWidth="2.5" />
                <path d="M21 61h4m36 0h4" stroke="#f49b81" strokeWidth="5" />
              </>
            )}
            <path d="M29 48v6m28-6v6" strokeWidth={detailed ? 6 : 8} />
            <path d="M36 59q3 6 7 1 4 5 7-1" strokeWidth={detailed ? 3 : 4} />
          </g>
        </g>
        <g className="cleo-signal" fill="var(--cleo-outline)" stroke="none">
          {[27, 43, 59].map((x) => (
            <rect key={x} x={x - 4.5} y="47" width="9" height="9" rx="4.5" />
          ))}
        </g>
        <g className="cleo-drops" fill="var(--cleo-mint)" stroke="none">
          <circle cx="20" cy="34" r="5" />
          <circle cx="65" cy="32" r="4" />
        </g>
      </g>
    </svg>
  );
}

export function CleoWelcome() {
  return (
    <div className="cleo-welcome" aria-hidden="true">
      <svg viewBox="0 0 240 100" fill="none" className="cleo-connections">
        <g stroke="currentColor" strokeWidth="1.5">
          <path d="M35 65h18q6 0 6-6V46q0-6 6-6h27M160 45h15q6 0 6-6v-4q0-6 6-6h18" />
          <rect
            x="24"
            y="59"
            width="12"
            height="12"
            rx="3"
            fill="var(--wash-stream)"
          />
          <circle cx="211" cy="29" r="6" fill="var(--wash-compute)" />
        </g>
      </svg>
      <CleoFace size={96} />
    </div>
  );
}
