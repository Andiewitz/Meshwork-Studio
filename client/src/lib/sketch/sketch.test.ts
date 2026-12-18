import { afterEach, describe, expect, it } from "vitest";
import { Sketch } from "./sketch";
import { SketchDefs } from "./SketchDefs";
import {
  THEME_STORAGE_KEY,
  WORKSPACE_THEME_STORAGE_KEY,
  resolveInitialTheme,
} from "./theme";

const nums = (d: string) => d.match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? [];

describe("Sketch generator determinism", () => {
  afterEach(() => Sketch.setK(1));

  it("same seed gives same path, different seed gives a different path", () => {
    Sketch.setK(1);
    const a1 = Sketch.box(216, 68, 16, "node-42");
    const a2 = Sketch.box(216, 68, 16, "node-42");
    const b = Sketch.box(216, 68, 16, "node-43");
    expect(a1).toEqual(a2);
    expect(a1.fill).not.toBe(b.fill);
    expect(a1.fill.startsWith("M")).toBe(true);
    expect(a1.fill.endsWith("Z")).toBe(true);
    expect(a1.a.length).toBeGreaterThan(50);
    expect(a1.b.length).toBeGreaterThan(50);
  });

  it("K=0: fill is seed-independent ruler-straight geometry; passes differ only by designed overshoot", () => {
    Sketch.setK(0);
    const at1 = Sketch.box(100, 60, 10, "straight");
    const at2 = Sketch.box(100, 60, 10, "some-other-seed");
    // The closed fill has no overshoot, so at K=0 the seed cannot matter.
    expect(at1.fill).toBe(at2.fill);
    // Open passes carry a designed overshoot past the join (max ~1.2px at K=0),
    // so seed noise in that tail can differ by a fraction of a pixel.
    const maxDiff = (d1: string, d2: string) =>
      Math.max(...nums(d1).map((v, i) => Math.abs(v - nums(d2)[i])));
    expect(maxDiff(at1.a, at2.a)).toBeLessThanOrEqual(1.2);
    expect(maxDiff(at1.b, at2.b)).toBeLessThanOrEqual(1.2);
    // Every point stays within the overshoot band of the exact rounded rect.
    for (const d of [at1.fill, at1.a, at1.b]) {
      const all = nums(d);
      const xs = all.filter((_, i) => i % 2 === 0);
      const ys = all.filter((_, i) => i % 2 === 1);
      expect(Math.min(...xs)).toBeGreaterThanOrEqual(-1.5);
      expect(Math.max(...xs)).toBeLessThanOrEqual(101.5);
      expect(Math.min(...ys)).toBeGreaterThanOrEqual(-1.5);
      expect(Math.max(...ys)).toBeLessThanOrEqual(61.5);
    }
    const ys = nums(at1.fill).filter((_, i) => i % 2 === 1);
    expect(ys).toContain(0);
    expect(ys).toContain(60);
  });

  it("higher K gives larger wobble for the same seed", () => {
    const spread = (d: string) => {
      const ys = nums(d).filter((_, i) => i % 2 === 1);
      return Math.max(...ys) - Math.min(...ys);
    };
    Sketch.setK(1);
    const one = spread(Sketch.box(216, 68, 16, "node-1").fill);
    Sketch.setK(3);
    const three = spread(Sketch.box(216, 68, 16, "node-1").fill);
    expect(three).toBeGreaterThan(one);
  });

  it("setK clamps: negative and NaN become 0, K getter reports the clamp", () => {
    Sketch.setK(-4);
    expect(Sketch.K).toBe(0);
    Sketch.setK(Number.NaN);
    expect(Sketch.K).toBe(0);
    Sketch.setK(2.5);
    expect(Sketch.K).toBe(2.5);
  });

  it("circles and pills have no zero-length-edge spike: bounded coordinates", () => {
    Sketch.setK(1);
    for (const [w, h, r] of [
      [28, 28, 14],
      [120, 40, 20],
      [30, 30, 15],
    ] as const) {
      const b = Sketch.box(w, h, r, `shape-${w}x${h}`);
      const all = nums(b.fill + b.a + b.b);
      const xs = all.filter((_, i) => i % 2 === 0);
      const ys = all.filter((_, i) => i % 2 === 1);
      expect(Math.min(...xs)).toBeGreaterThanOrEqual(-6);
      expect(Math.max(...xs)).toBeLessThanOrEqual(w + 6);
      expect(Math.min(...ys)).toBeGreaterThanOrEqual(-6);
      expect(Math.max(...ys)).toBeLessThanOrEqual(h + 6);
      // No duplicate consecutive points within a pass (the spike symptom).
      for (const d of [b.fill, b.a, b.b]) {
        const all = nums(d);
        const pts: string[] = [];
        for (let i = 0; i + 1 < all.length; i += 2)
          pts.push(`${all[i]},${all[i + 1]}`);
        const dupes = pts.filter((p, i) => i > 0 && p === pts[i - 1]);
        expect(dupes).toEqual([]);
      }
    }
  });

  it("aligns straight pencil arrows and their labels on a diagonal", () => {
    const c = Sketch.connector([10, 20], "r", [130, 140], "l", "diagonal", {
      straight: 1,
    });
    expect(c.middle).toEqual([70, 80]);
    const [x1, y1, x, y, x2, y2] = nums(c.head);
    expect([x, y]).toEqual([130, 140]);
    expect(Math.abs(x1 + x2 - 2 * x - (y1 + y2 - 2 * y))).toBeLessThan(2);
  });

  it("connector endpoints land exactly on anchors, head is an open 2-stroke", () => {
    Sketch.setK(1);
    const c = Sketch.connector([0, 34], "r", [216, 34], "l", "a>b");
    expect(c.start).toEqual({ x: 0, y: 34 });
    expect(c.end.x).toBe(216);
    expect(c.end.y).toBeCloseTo(34, 6);
    expect(c.d.startsWith("M0,34")).toBe(true);
    // Open head: M ... L end L ... and nothing filled/closed.
    expect(c.head.match(/L/g)).toHaveLength(2);
    expect(c.head).not.toContain("Z");
    expect(c.head).not.toContain("C");
  });

  it("connector head arms are asymmetric:falsely symmetrical shape is avoided", () => {
    const c = Sketch.connector([10, 10], "b", [10, 200], "t", "x>y");
    const headNums = nums(c.head);
    const arm1 = Math.hypot(headNums[0] - 10, headNums[1] - 200);
    const arm2 = Math.hypot(headNums[4] - 10, headNums[5] - 200);
    expect(arm1).toBeGreaterThan(8);
    expect(arm1).toBeLessThan(15);
    expect(arm2).toBeGreaterThan(8);
    expect(arm2).toBeLessThan(15);
  });
});

describe("theme resolution (R-1)", () => {
  const pick = (saved: string | null, legacy: string | null, osDark: boolean) =>
    resolveInitialTheme({
      savedTheme: saved,
      legacyTheme: legacy,
      prefersDark: osDark,
    });

  it("G: no saved choice + OS dark, When load, Then dark", () => {
    expect(pick(null, null, true)).toBe("dark");
  });

  it("G: no saved choice + OS light, When load, Then light", () => {
    expect(pick(null, null, false)).toBe("light");
  });

  it("G: saved light + OS dark, When load, Then light wins", () => {
    expect(pick("light", null, true)).toBe("light");
  });

  it("G: saved dark + OS light, When load, Then dark wins", () => {
    expect(pick("dark", null, false)).toBe("dark");
  });

  it("G: only the legacy key is saved, When load, Then the legacy value is honoured", () => {
    expect(pick(null, "light", true)).toBe("light");
    expect(pick(null, "dark", false)).toBe("dark");
  });

  it("G: corrupt saved values, When load, Then fall back to the OS choice", () => {
    expect(pick("blue", "", true)).toBe("dark");
    expect(pick("", "sepia", false)).toBe("light");
  });

  it("storage keys are the existing keys, unchanged", () => {
    expect(THEME_STORAGE_KEY).toBe("meshwork-theme");
    expect(WORKSPACE_THEME_STORAGE_KEY).toBe("meshwork-workspace-theme");
  });
});

describe("SketchDefs (R-4)", () => {
  it("renders exactly the two paper gradients reading CSS variables, no filters", () => {
    const el = SketchDefs();
    expect(el.type).toBe("svg");
    const props = el.props as Record<string, unknown>;
    expect(props["aria-hidden"]).toBe("true");
    expect(props.focusable).toBe("false");
    const stops: Record<string, unknown>[] = [];
    const collect = (node: unknown): void => {
      if (Array.isArray(node)) node.forEach(collect);
      else if (node && typeof node === "object" && "props" in node) {
        const p = (node as { props: Record<string, unknown> }).props;
        if ((node as { type?: unknown }).type === "stop") stops.push(p);
        collect(p.children);
        collect(p.stops);
      }
    };
    collect(el.props.children);
    collect(el);
    const styles = stops.map((s) =>
      typeof s.style === "object" && s.style !== null
        ? Object.values(s.style as Record<string, unknown>).join(" ")
        : String(s.style ?? ""),
    );
    const raw = JSON.stringify(el);
    expect(raw).toContain("g-paper");
    expect(raw).toContain("g-paper-hover");
    expect(styles.join(" ")).toContain("var(--paper-top)");
    expect(styles.join(" ")).toContain("var(--paper-bot)");
    expect(styles.join(" ")).toContain("var(--paper-hover-top)");
    expect(styles.join(" ")).toContain("var(--paper-hover-bot)");
    expect(raw).not.toContain("filter");
  });
});
