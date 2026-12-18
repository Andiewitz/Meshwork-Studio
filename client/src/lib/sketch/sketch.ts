/* eslint-disable @typescript-eslint/ban-ts-comment -- Verbatim port of design-system Appendix B. Logic is kept byte-for-byte so seeded paths stay identical to the audited reference. */
// @ts-nocheck
/* ==========================================================================
   MESHWORK STUDIO — sketch generator v2.1
   Seeded, stable hand-drawn geometry. Same seed => same wobble, so nothing
   shimmers while you work. No dependencies.
   K is the global "sketchiness" (0 = ruler-straight, 1 = default, 3 = shaky).
   ========================================================================== */
const _Sketch = (() => {
  const hash = (s) => {
    let h = 2166136261;
    for (const c of String(s)) {
      h ^= c.charCodeAt(0);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  };
  const rng = (seed) => () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  /* smooth 1D value noise, range -1..1 */
  const noise = (seed) => {
    const r = rng(hash(seed));
    const T = Array.from({ length: 256 }, () => r() * 2 - 1);
    return (x) => {
      const i = Math.floor(x),
        f = x - i,
        u = f * f * (3 - 2 * f),
        a = T[i & 255],
        b = T[(i + 1) & 255];
      return a + (b - a) * u;
    };
  };
  let K = 1;
  const setK = (v) => {
    K = Math.max(0, +v || 0);
  };
  const f1 = (n) => Math.round(n * 10) / 10;

  /* Catmull-Rom -> cubic Bezier through points */
  function smooth(pts, closed) {
    const n = pts.length;
    if (n < 3) return "";
    const P = (i) =>
      closed ? pts[(i + n) % n] : pts[Math.max(0, Math.min(n - 1, i))];
    let d = `M${f1(pts[0].x)},${f1(pts[0].y)}`;
    const last = closed ? n : n - 1;
    for (let i = 0; i < last; i++) {
      const p0 = P(i - 1),
        p1 = P(i),
        p2 = P(i + 1),
        p3 = P(i + 2),
        k = 1 / 6;
      d += `C${f1(p1.x + (p2.x - p0.x) * k)},${f1(p1.y + (p2.y - p0.y) * k)} ${f1(p2.x - (p3.x - p1.x) * k)},${f1(p2.y - (p3.y - p1.y) * k)} ${f1(p2.x)},${f1(p2.y)}`;
    }
    return closed ? d + "Z" : d;
  }

  /* Evenly spaced points around a rounded rectangle, with outward normals */
  function roundRect(w, h, r, step = 9) {
    r = Math.min(r, w / 2, h / 2);
    const pts = [];
    let s = 0;
    const line = (x0, y0, x1, y1, nx, ny) => {
      const L = Math.hypot(x1 - x0, y1 - y0);
      if (L < 0.5)
        return; /* circles and pills have zero-length edges: skip them, or the spline spikes */
      const n = Math.max(1, Math.round(L / step));
      for (let i = 0; i < n; i++) {
        const t = i / n;
        pts.push({ x: x0 + (x1 - x0) * t, y: y0 + (y1 - y0) * t, nx, ny, s });
        s += L / n;
      }
    };
    const arc = (cx, cy, a0) => {
      const L = (r * Math.PI) / 2,
        n = Math.max(2, Math.round(L / step));
      for (let i = 0; i < n; i++) {
        const a = a0 + (Math.PI / 2) * (i / n);
        pts.push({
          x: cx + Math.cos(a) * r,
          y: cy + Math.sin(a) * r,
          nx: Math.cos(a),
          ny: Math.sin(a),
          s,
        });
        s += L / n;
      }
    };
    line(r, 0, w - r, 0, 0, -1);
    arc(w - r, r, -Math.PI / 2);
    line(w, r, w, h - r, 1, 0);
    arc(w - r, h - r, 0);
    line(w - r, h, r, h, 0, 1);
    arc(r, h - r, Math.PI / 2);
    line(0, h - r, 0, r, -1, 0);
    arc(r, r, Math.PI);
    pts.total = s;
    return pts;
  }

  /* A hand-drawn rounded rectangle. Returns the closed shape (for fills) and
     two open pencil passes that overshoot at the join like a real stroke. */
  function box(w, h, r, seed, o = {}) {
    const amp = (o.amp ?? 1.0) * K,
      wl = o.wavelength ?? 80,
      step = o.step ?? 9;
    const base = roundRect(w, h, r, step),
      total = base.total;
    const nA = noise(seed + ":a"),
      nB = noise(seed + ":b"),
      nC = noise(seed + ":c");
    const wob = (p, k, extra = 0) => {
      const s = p.s;
      const d =
        (nA(s / wl + k) * 0.7 + nB(s / (wl * 0.33) + k) * 0.3) * amp +
        nC(s / 5 + k) * amp * 0.14 +
        extra;
      return {
        x: p.x + p.nx * d,
        y: p.y + p.ny * d,
        nx: p.nx,
        ny: p.ny,
        s: p.s,
      };
    };
    const closed = base.map((p) => wob(p, 0));
    const pass = (k, startFrac, extra, over) => {
      const n = base.length,
        i0 = Math.floor(n * startFrac),
        pts = [];
      for (let i = 0; i < n; i++) pts.push(wob(base[(i0 + i) % n], k, extra));
      const ovN = Math.max(
        2,
        Math.round(over / step),
      ); /* overshoot past the start */
      for (let j = 0; j < ovN; j++) {
        const q = base[(i0 + j) % n],
          t = (j + 1) / ovN;
        const e = wob(q, k, extra + 0.9 * t + nC(k * 7 + j) * 0.3);
        pts.push(e);
      }
      return pts;
    };
    const A = pass(0, o.startA ?? 0.02, 0, o.overshoot ?? 15);
    const B = pass(
      11.3,
      o.startB ?? 0.55,
      o.offsetB ?? 0.55,
      (o.overshoot ?? 15) * 0.8,
    );
    return {
      fill: smooth(closed, true),
      a: smooth(A, false),
      b: smooth(B, false),
    };
  }

  /* Hand-drawn dashed loop for big boundaries: segments of the same wobble */
  function loop(w, h, r, seed, o = {}) {
    return box(w, h, r, seed, {
      amp: 1.7,
      wavelength: 140,
      step: 12,
      overshoot: 26,
      ...o,
    });
  }

  /* Irregular highlighter blob, slightly smaller than its box, for washes */
  function blob(w, h, seed, o = {}) {
    const n = noise(seed + ":blob"),
      r = o.r ?? Math.min(w, h) * 0.34,
      base = roundRect(w, h, r, 8),
      amp = (o.amp ?? 1.6) * K;
    const pts = base.map((p) => {
      const d = n(p.s / 28) * amp;
      return { x: p.x + p.nx * d, y: p.y + p.ny * d };
    });
    return smooth(pts, true);
  }

  /* Marker connector between two anchors (side = l r t b). Wobble tapers to
     zero at both ends so endpoints stay exactly on the anchors. */
  const DIR = { l: [-1, 0], r: [1, 0], t: [0, -1], b: [0, 1] };
  function connector(
    a: [number, number],
    sa,
    b: [number, number],
    sb,
    seed,
    o = {},
  ) {
    const d = Math.max(50, Math.hypot(b[0] - a[0], b[1] - a[1]) * 0.38);
    const c1 = [a[0] + DIR[sa][0] * d, a[1] + DIR[sa][1] * d],
      c2 = [b[0] + DIR[sb][0] * d, b[1] + DIR[sb][1] * d];
    // Collinear control points preserve straight routes and rotate the pencil
    // head towards the destination, even on a diagonal.
    if (o.straight) {
      for (const axis of [0, 1]) {
        c1[axis] = (2 * a[axis] + b[axis]) / 3;
        c2[axis] = (a[axis] + 2 * b[axis]) / 3;
      }
    }
    const at = (t) => {
      const u = 1 - t;
      return [
        u * u * u * a[0] +
          3 * u * u * t * c1[0] +
          3 * u * t * t * c2[0] +
          t * t * t * b[0],
        u * u * u * a[1] +
          3 * u * u * t * c1[1] +
          3 * u * t * t * c2[1] +
          t * t * t * b[1],
      ];
    };
    const tan = (t) => {
      const u = 1 - t;
      const x =
          3 * u * u * (c1[0] - a[0]) +
          6 * u * t * (c2[0] - c1[0]) +
          3 * t * t * (b[0] - c2[0]),
        y =
          3 * u * u * (c1[1] - a[1]) +
          6 * u * t * (c2[1] - c1[1]) +
          3 * t * t * (b[1] - c2[1]);
      const L = Math.hypot(x, y) || 1;
      return [x / L, y / L];
    };
    let len = 0,
      prev = at(0);
    for (let i = 1; i <= 24; i++) {
      const p = at(i / 24);
      len += Math.hypot(p[0] - prev[0], p[1] - prev[1]);
      prev = p;
    }
    const n = Math.max(8, Math.round(len / 11)),
      nA = noise(seed + ":w1"),
      nB = noise(seed + ":w2"),
      amp = (o.amp ?? Math.min(1.7, 0.7 + len / 380)) * K;
    const pts = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n,
        p = at(t),
        tg = tan(t),
        env = Math.pow(Math.sin(Math.PI * t), 0.6),
        s = t * len;
      const dd = (nA(s / 90) * 0.75 + nB(s / 31) * 0.25) * amp * env;
      pts.push({ x: p[0] - tg[1] * dd, y: p[1] + tg[0] * dd });
    }
    const E = pts[pts.length - 1],
      tg = tan(1),
      jit = noise(seed + ":head"),
      L = 11 + jit(1) * 1.6,
      ang = 0.46 + jit(2) * 0.05,
      ang2 = 0.46 + jit(3) * 0.06;
    const rot = (v, th) => [
      v[0] * Math.cos(th) - v[1] * Math.sin(th),
      v[0] * Math.sin(th) + v[1] * Math.cos(th),
    ];
    const h1 = rot([-tg[0], -tg[1]], ang),
      h2 = rot([-tg[0], -tg[1]], -ang2);
    const head = `M${f1(E.x + h1[0] * L)},${f1(E.y + h1[1] * L)} L${f1(E.x)},${f1(E.y)} L${f1(E.x + h2[0] * (L - 0.8))},${f1(E.y + h2[1] * (L - 0.8))}`;
    return {
      d: smooth(pts, false),
      head,
      start: pts[0],
      end: E,
      middle: at(0.5),
    };
  }

  /* hand(): draw a pencil outline around any positioned element (buttons, fields,
     panels, avatars...). The element keeps its real CSS border as a no-JS fallback;
     once drawn it gets .is-drawn and the border goes transparent. The outline is
     redrawn on resize, with the same seed, so it never "re-rolls". */
  const NS = "http://www.w3.org/2000/svg";
  function hand(el, o = {}) {
    if (typeof document === "undefined" || el._redraw) return el._redraw;
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("class", "hand__svg");
    svg.setAttribute("aria-hidden", "true");
    svg.innerHTML = '<path class="pencil2"/><path class="pencil"/>';
    el.appendChild(svg);
    const seed =
      o.seed ||
      el.dataset.seed ||
      el.id ||
      (el.getAttribute("aria-label") || el.textContent || el.className)
        .trim()
        .slice(0, 14) +
        ":" +
        el.offsetWidth;
    const draw = () => {
      const w = el.offsetWidth,
        h = el.offsetHeight;
      if (!w || !h) return;
      const m = Math.min(w, h),
        r = Math.min(
          parseFloat(
            o.r ?? el.dataset.r ?? getComputedStyle(el).borderTopLeftRadius,
          ) || 8,
          w / 2,
          h / 2,
        );
      const b = box(w, h, r, seed, {
        amp: +(
          o.amp ??
          el.dataset.amp ??
          Math.max(0.35, Math.min(0.9, m / 70))
        ),
        wavelength: Math.max(30, m * 1.4),
        step: 7,
        overshoot: Math.min(7, m / 7),
      });
      const cs =
        getComputedStyle(
          el,
        ); /* the outline sits on the border box, not inside the padding box */
      svg.style.left = -(parseFloat(cs.borderLeftWidth) || 0) + "px";
      svg.style.top = -(parseFloat(cs.borderTopWidth) || 0) + "px";
      svg.style.width = w + "px";
      svg.style.height = h + "px";
      svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
      svg.children[0].setAttribute("d", b.b);
      svg.children[1].setAttribute("d", b.a);
    };
    draw();
    el.classList.add("is-drawn");
    el._redraw = draw;
    // The hook needs a clean unmount (R-14): the App-side wrapper owns
    // removal of the observer and the SVG. Generator geometry is unchanged;
    // `destroy` is only the missing inverse of `hand`.
    let observer: ResizeObserver | null = null;
    const destroy = () => {
      observer?.disconnect();
      observer = null;
      svg.remove();
      el.classList.remove("is-drawn");
      if (el._redraw === draw) delete el._redraw;
    };
    draw.destroy = destroy;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(draw);
      observer.observe(el);
    }
    return draw;
  }
  const handAll = (root = document) =>
    root.querySelectorAll("[data-hand]").forEach((el) => hand(el));
  const redrawAll = (root = document) =>
    root.querySelectorAll("[data-hand]").forEach((el) => el._redraw?.());

  return {
    hash,
    rng,
    noise,
    smooth,
    roundRect,
    box,
    loop,
    blob,
    connector,
    hand,
    handAll,
    redrawAll,
    setK,
    get K() {
      return K;
    },
  };
})();

export interface SketchDrawFunction {
  (): void;
  destroy?: () => void;
}

export interface SketchApi {
  hash: (s: string) => number;
  rng: (seed: number) => () => number;
  noise: (seed: string) => (x: number) => number;
  smooth: (pts: { x: number; y: number }[], closed: boolean) => string;
  roundRect: (
    w: number,
    h: number,
    r: number,
    step?: number,
  ) => { x: number; y: number; nx: number; ny: number; s: number }[] & {
    total: number;
  };
  box: (
    w: number,
    h: number,
    r: number,
    seed: string,
    o?: Record<string, number>,
  ) => { fill: string; a: string; b: string };
  loop: (
    w: number,
    h: number,
    r: number,
    seed: string,
    o?: Record<string, number>,
  ) => { fill: string; a: string; b: string };
  blob: (
    w: number,
    h: number,
    seed: string,
    o?: { r?: number; amp?: number },
  ) => string;
  connector: (
    a: [number, number],
    sa: string,
    b: [number, number],
    sb: string,
    seed: string,
    o?: Record<string, number>,
  ) => {
    d: string;
    head: string;
    middle: [number, number];
    start: { x: number; y: number };
    end: { x: number; y: number };
  };
  hand: (
    el: HTMLElement,
    o?: Record<string, unknown>,
  ) => SketchDrawFunction | undefined;
  handAll: (root?: Document) => void;
  redrawAll: (root?: Document) => void;
  setK: (v: number) => void;
  readonly K: number;
}

export const Sketch = _Sketch as unknown as SketchApi;
