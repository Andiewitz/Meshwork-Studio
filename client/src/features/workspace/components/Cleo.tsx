/** Cleo's tail ends in a connection handle, like the ones on the canvas. */
export function CleoFace({
  size = 24,
  thinking = false,
}: {
  size?: number;
  thinking?: boolean;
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
    >
      <g
        stroke="var(--cleo-outline)"
        strokeWidth={detailed ? 3 : 4}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {detailed && (
          <>
            <path d="M68 71h9q10 0 10-10V47" stroke="currentColor" />
            <circle
              cx="87"
              cy="43"
              r="5"
              fill="var(--cleo-mint)"
              stroke="currentColor"
            />
          </>
        )}
        <path
          fill="var(--cleo-mint)"
          d="M11 47 14 21Q15 14 21 18L35 28Q43 26 51 28L65 18Q71 14 72 21L75 47C84 74 67 81 43 81S2 74 11 47Z"
        />
        {detailed && (
          <>
            <path d="m20 33 1-7 6 5m32 0 6-5 1 7" strokeWidth="2.5" />
            <path d="M21 61h4m36 0h4" stroke="#f49b81" strokeWidth="5" />
          </>
        )}
        {thinking ? (
          <path d="M24 53h9m20 0h9" strokeWidth="5" />
        ) : (
          <path d="M29 48v6m28-6v6" strokeWidth={detailed ? 6 : 8} />
        )}
        <path d="M36 59q3 6 7 1 4 5 7-1" strokeWidth={detailed ? 3 : 4} />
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
