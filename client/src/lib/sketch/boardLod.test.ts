import { describe, expect, it } from "vitest";
import { boardLod, LOD_THRESHOLDS } from "./lod";
import { sketchCategory } from "@/components/canvas/nodes/nodePresentation";
import {
  clampSketchiness,
  SKETCHINESS_MAX,
  SKETCHINESS_MIN,
} from "./sketchSettings";
import { Sketch } from "./sketch";

describe("boardLod placeholder rule (R-6, D7)", () => {
  it("small board at normal zoom is full detail", () => {
    expect(boardLod(1, 0)).toBe(0);
    expect(boardLod(1.5, 50)).toBe(0);
    expect(boardLod(1, LOD_THRESHOLDS.liteNodes - 1)).toBe(0);
  });

  it("reaching the lite node count drops to lite, and flat at the flat count", () => {
    expect(boardLod(1, LOD_THRESHOLDS.liteNodes)).toBe(1);
    expect(boardLod(1, LOD_THRESHOLDS.flatNodes - 1)).toBe(1);
    expect(boardLod(1, LOD_THRESHOLDS.flatNodes)).toBe(2);
  });

  it("zooming far out drops detail even on a small board", () => {
    expect(boardLod(LOD_THRESHOLDS.liteZoom, 5)).toBe(1);
    expect(boardLod(0.2, 5)).toBe(1);
    expect(boardLod(LOD_THRESHOLDS.liteZoom + 0.01, 5)).toBe(0);
  });

  it("busy board zoomed out is flat", () => {
    expect(boardLod(LOD_THRESHOLDS.flatZoom, LOD_THRESHOLDS.liteNodes)).toBe(2);
    expect(boardLod(0.8, LOD_THRESHOLDS.liteNodes)).toBe(1);
  });

  it("degenerate inputs never throw and fall back to full detail", () => {
    expect(boardLod(Number.NaN, Number.NaN)).toBe(0);
    expect(boardLod(-1, -5)).toBe(0);
    expect(boardLod(0, 0)).toBe(0);
  });
});

describe("sketchCategory mapping (R-9, D5)", () => {
  it("maps each layer group to its Sketch category", () => {
    const cases: [string, string][] = [
      ["server", "compute"],
      ["microservice", "compute"],
      ["database", "data"],
      ["cache", "data"],
      ["storage", "data"],
      ["search", "data"],
      ["gateway", "network"],
      ["dns", "network"],
      ["route53", "network"],
      ["cdn", "network"],
      ["loadBalancer", "network"],
      ["k8s-ingress", "network"],
      ["queue", "stream"],
      ["bus", "stream"],
      ["nats", "stream"],
      ["scheduler", "stream"],
      ["k8s-job", "stream"],
      ["stripe", "external"],
      ["api", "external"],
      ["pusher", "external"],
      ["user", "compute"],
      ["app", "compute"],
      ["workflow-decision", "external"],
      ["generic", "external"],
      ["no-such-type", "external"],
    ];
    for (const [type, expected] of cases) {
      expect(sketchCategory(type), type).toBe(expected);
    }
  });

  it("pulls security types out of their layers", () => {
    for (const type of [
      "vault",
      "auth0",
      "okta",
      "identity-provider",
      "secrets-manager",
      "waf",
      "firewall",
    ]) {
      expect(sketchCategory(type), type).toBe("security");
    }
  });
});

describe("sketchiness clamp (R-13, R-18)", () => {
  it("clamps to 0..3 and defaults corrupt values to 1", () => {
    expect(SKETCHINESS_MIN).toBe(0);
    expect(SKETCHINESS_MAX).toBe(3);
    expect(clampSketchiness(-2)).toBe(0);
    expect(clampSketchiness(99)).toBe(3);
    expect(clampSketchiness(1.5)).toBe(1.5);
    expect(clampSketchiness("2")).toBe(2);
    expect(clampSketchiness("blue")).toBe(1);
    expect(clampSketchiness(undefined)).toBe(1);
    expect(clampSketchiness(Number.NaN)).toBe(1);
  });

  it("Sketch.setK obeys the same floor (0 = ruler-straight)", () => {
    Sketch.setK(clampSketchiness(-1));
    expect(Sketch.K).toBe(0);
    Sketch.setK(1);
  });
});
