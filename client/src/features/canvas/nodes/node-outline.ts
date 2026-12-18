import { Sketch } from "@/lib/sketch/sketch";
import type { NodeShape } from "./node-presentation";

/** Draw in the original frame. In particular, the middle of each side
 * must stay on the handle, regardless of the shape or aspect ratio. */
export function nodeOutline(
  shape: NodeShape,
  w: number,
  h: number,
  id: string,
  radius: number,
  k: number,
  dashed = false,
) {
  const unit = Math.min(1, h / 62, w / 115);
  const r = Math.min(radius, w / 2, h / 2);
  const rim = Math.min(h * 0.14, 13);
  let detail = "";
  switch (shape) {
    case "database":
      detail = `M0 ${rim} C 0 ${rim * 2.34} ${w} ${rim * 2.34} ${w} ${rim}`;
      break;
    case "queue":
      detail = `M${11 * unit} 3 Q ${8 * unit} ${h / 2} ${11 * unit} ${h - 3} M${w - 11 * unit} 3 Q ${w - 8 * unit} ${h / 2} ${w - 11 * unit} ${h - 3}`;
      break;
    case "window":
      detail = `M1 ${13 * unit} Q ${w / 2} ${12 * unit} ${w - 1} ${13 * unit} M${14 * unit} ${7 * unit}h1 m5 0h1 m5 0h1`;
      break;
    case "rack":
      detail = `M1 ${h - 14 * unit} H${w - 1} M${12 * unit} ${h - 7 * unit}h${w * 0.2} m5 0h2 m4 0h2`;
      break;
    case "stack":
      detail = [8, 15]
        .map(
          (y) =>
            `M3 ${h - y * unit} Q${w * 0.5} ${h - (y - 3) * unit} ${w - 3} ${h - y * unit}`,
        )
        .join(" ");
      break;
    case "stream":
      detail = [0, 1]
        .map(
          (i) =>
            `M5 ${h - (8 + 5 * i) * unit} q ${w * 0.23} ${-7 * unit} ${w * 0.46} 0 t ${w * 0.48} 0`,
        )
        .join(" ");
      break;
  }
  if (
    shape !== "gate" &&
    shape !== "decision" &&
    shape !== "database" &&
    shape !== "io" &&
    shape !== "ticket"
  ) {
    const box = dashed ? Sketch.loop : Sketch.box;
    return { ...box(w, h, r, id), detail };
  }
  // Warp the seeded pencil passes, leaving the saved node size unchanged.
  const points = Sketch.roundRect(
    w,
    h,
    Math.min(9 * unit, r),
    Math.max(3, 7 * unit),
  );
  const noise = Sketch.noise(id + ":profile");
  function outline(pass: number) {
    return Sketch.smooth(
      points.map(({ x, y, nx, ny, s }) => {
        const dx = (x / w) * 2 - 1,
          dy = (y / h) * 2 - 1;
        const wobble = unit * k * (noise(s / 36 + pass) * 1.15 + pass * 0.05);
        if (shape === "database") {
          y -= dy * rim * (1 - Math.sqrt(Math.max(0, 1 - dx * dx)));
        } else if (shape === "ticket") {
          x -=
            dx *
            Math.max(
              0,
              1 - Math.abs(Math.abs(y - h / 2) - h * 0.25) / (8 * unit),
            ) *
            8 *
            unit;
        } else if (shape === "io") {
          x -= (dx * Math.abs(dy) + dy) * 7 * unit;
        } else {
          x -= dx * Math.abs(dy) * (shape === "gate" ? 17 : 33) * unit;
          if (shape === "decision") y -= dy * Math.abs(dx) * 10 * unit;
        }
        return { x: x + nx * wobble, y: y + ny * wobble };
      }),
      true,
    );
  }
  const a = outline(0);
  return { fill: a, a, b: outline(8), detail };
}
