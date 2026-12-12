import * as React from "react";

/**
 * Shared SVG gradients for Sketch paper fills (design system §13.2).
 * Mounted once per page. Stops read CSS variables, so they follow the
 * theme automatically. There are no filters.
 */
export function SketchDefs() {
  return (
    <svg
      width="0"
      height="0"
      style={{ position: "absolute" }}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id="g-paper" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" style={{ stopColor: "var(--paper-top)" }} />
          <stop offset="1" style={{ stopColor: "var(--paper-bot)" }} />
        </linearGradient>
        <linearGradient id="g-paper-hover" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" style={{ stopColor: "var(--paper-hover-top)" }} />
          <stop offset="1" style={{ stopColor: "var(--paper-hover-bot)" }} />
        </linearGradient>
      </defs>
    </svg>
  );
}
