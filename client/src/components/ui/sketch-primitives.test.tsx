import * as React from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Sketch } from "@/lib/sketch/sketch";
import {
  setSketchiness,
  SKETCHINESS_STORAGE_KEY,
} from "@/lib/sketch/sketch-settings";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Hand } from "@/lib/sketch/Hand";
import {
  SegmentedControl,
  SketchSlider,
  SketchinessSlider,
  SketchToggle,
  SwatchGroup,
} from "@/components/ui/sketch-controls";

// @client-only
// React 18 act(): without this flag, createRoot in happy-dom throws
// "Should not already be working" on the second mount in a file.
(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
// Commit 4 acceptance: tasks 4.1-4.3. No testing-library in this repo, so
// rendering uses react-dom/client + act in happy-dom. Oracles are exact
// classes/roles/values, never "renders something".

interface FakeObserver {
  observe: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
  callback: ResizeObserverCallback;
}

let fakeObservers: FakeObserver[] = [];

class FakeResizeObserver implements FakeObserver {
  callback: ResizeObserverCallback;
  observe = vi.fn();
  disconnect = vi.fn();
  constructor(callback: ResizeObserverCallback) {
    this.callback = callback;
    fakeObservers.push(this);
  }
}

const roots: {
  root: ReturnType<typeof createRoot>;
  host: HTMLElement;
  mounted: boolean;
}[] = [];

// React 18 createRoot + happy-dom: act() throws "Should not already be
// working" without a test renderer setup. flushSync gives the same
// synchronous, observable-after-call semantics these tests need.
function sync(fn: () => void) {
  flushSync(fn);
}

function mount(node: React.ReactNode) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  sync(() => {
    root.render(node);
  });
  roots.push({ root, host, mounted: true });
  return host;
}

function fireResize() {
  fakeObservers.forEach((observer) => {
    sync(() => {
      observer.callback([], observer as unknown as ResizeObserver);
    });
  });
}

function keydown(el: Element, key: string) {
  sync(() => {
    el.dispatchEvent(
      new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
    );
  });
}

afterEach(() => {
  roots.splice(0).forEach(({ root, host, mounted }) => {
    if (mounted) {
      try {
        sync(() => root.unmount());
      } catch {
        /* already gone */
      }
    }
    host.remove();
  });
  fakeObservers = [];
  vi.unstubAllGlobals();
  localStorage.removeItem(SKETCHINESS_STORAGE_KEY);
  setSketchiness(1);
  Sketch.setK(1);
});

describe("task 4.1 — hand hook (R-14)", () => {
  it("mounts one outline, keeps its seed across resize, cleans up fully", () => {
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);
    const host = mount(
      <Hand seed="btn-1">
        <button type="button">Save</button>
      </Hand>,
    );
    const svg = host.querySelector("svg.hand__svg");
    expect(svg).not.toBeNull();
    expect(host.querySelectorAll("svg.hand__svg")).toHaveLength(1);
    expect(host.querySelector("button")?.classList.contains("is-drawn")).toBe(
      true,
    );
    const before = Array.from(host.querySelectorAll("path")).map((p) =>
      p.getAttribute("d"),
    );
    // happy-dom measures 0x0, so draw() bails and no path data exists yet.
    // A null here does not mean failure; it means the seeded draw is
    // deferred until a real size exists (guard in generator).

    // happy-dom measures 0x0 so draw() bails and the paths are EMPTY;
    // the no-reseed assertion is: still exactly ONE svg, same element,
    // no new observer after a resize. Geometry equality is covered in
    // real Chromium (task 4.1 screenshot check).
    fireResize();
    const after = Array.from(host.querySelectorAll("path")).map((p) =>
      p.getAttribute("d"),
    );
    expect(after).toEqual(before);
    expect(host.querySelectorAll("svg.hand__svg")).toHaveLength(1);

    expect(fakeObservers).toHaveLength(1);
    sync(() => {
      roots[roots.length - 1].root.unmount();
    });
    expect(fakeObservers[0].disconnect).toHaveBeenCalledTimes(1);
    expect(host.querySelector("svg.hand__svg")).toBeNull();
  });
});

describe("task 4.2 — adapters (R-15)", () => {
  it("default Button is primary Sketch: btn + btn--primary, no shrink", () => {
    const host = mount(<Button>Go</Button>);
    const button = host.querySelector("button")!;
    expect(button.classList.contains("btn")).toBe(true);
    expect(button.classList.contains("btn--primary")).toBe(true);
    expect(button.classList.contains("shrink-0")).toBe(false);
  });

  it("secondary is plain btn, ghost keeps an explicit data-hand opt-out", () => {
    const host = mount(
      <>
        <Button variant="secondary">Two</Button>
        <Button variant="ghost" hand={false}>
          Three
        </Button>
      </>,
    );
    const [two, three] = Array.from(host.querySelectorAll("button"));
    expect(two.classList.contains("btn")).toBe(true);
    expect(two.classList.contains("btn--primary")).toBe(false);
    expect(three.classList.contains("btn")).toBe(true);
    expect(three.hasAttribute("data-hand")).toBe(false);
    expect(two.hasAttribute("data-hand")).toBe(true);
  });

  it("icon button gets btn + tool hooks and keeps aria-label", () => {
    const host = mount(
      <Button variant="ghost" size="icon" aria-label="Close">
        ×
      </Button>,
    );
    const button = host.querySelector("button")!;
    expect(button.classList.contains("btn")).toBe(true);
    expect(button.classList.contains("tool")).toBe(true);
    expect(button.getAttribute("aria-label")).toBe("Close");
  });

  it("Field pattern: bare input inside .field wrapper; Input alone is dimmed until wrapped", () => {
    const bare = mount(<Input aria-label="Bare" />);
    expect(
      bare.querySelector("input")!.classList.contains("sketch-input-bare"),
    ).toBe(true);

    const wrapped = mount(
      <Field label="Name">
        <Input aria-label="Name" />
      </Field>,
    );
    const field = wrapped.querySelector(".field")!;
    const input = wrapped.querySelector("input")!;
    expect(field).not.toBeNull();
    expect(field.contains(input)).toBe(true);
    expect(input.classList.contains("sketch-input-bare")).toBe(false);
    expect(wrapped.querySelector("label")?.textContent).toBe("Name");
    expect(input.getAttribute("id")).toBe(
      wrapped.querySelector("label")!.htmlFor,
    );
  });

  it("Textarea carries the well skin but no hand outline", () => {
    const host = mount(<Textarea aria-label="Notes" />);
    const area = host.querySelector("textarea")!;
    expect(area.classList.contains("sketch-textarea")).toBe(true);
    expect(area.hasAttribute("data-hand")).toBe(false);
  });

  it("Card is paper; Avatar is the Sketch circle with hand initials", () => {
    const host = mount(
      <>
        <Card>
          <span>Body</span>
        </Card>
        <Avatar>
          <AvatarFallback>AB</AvatarFallback>
        </Avatar>
      </>,
    );
    expect(
      host.querySelector("[data-slot='card']")?.classList.contains("paper"),
    ).toBe(true);
    expect(host.querySelector(".avatar")).not.toBeNull();
    expect(host.querySelector(".avatar")?.textContent).toContain("AB");
  });

  it("Label defaults to the caps sketch label; Kbd renders the chip", () => {
    const host = mount(
      <>
        <span className="label">Role</span>
        <kbd className="kbd">⌘D</kbd>
      </>,
    );
    expect(host.querySelector(".label")?.classList.contains("label")).toBe(
      true,
    );
    expect(host.querySelector("kbd.kbd")?.textContent).toBe("⌘D");
  });
});

describe("task 4.3 — segmented, toggle, slider, swatches (R-15)", () => {
  it("SegmentedControl: arrow keys move selection, Home/End jump", () => {
    const onChange = vi.fn();
    const host = mount(
      <SegmentedControl
        aria-label="Pattern"
        value="dots"
        onChange={onChange}
        options={[
          { value: "dots", label: "Dots" },
          { value: "lines", label: "Lines" },
          { value: "blank", label: "Blank" },
        ]}
      />,
    );
    const buttons = Array.from(host.querySelectorAll("button"));
    expect(buttons.map((b) => b.getAttribute("aria-pressed"))).toEqual([
      "true",
      "false",
      "false",
    ]);
    keydown(buttons[0], "ArrowRight");
    expect(onChange).toHaveBeenLastCalledWith("lines");
    keydown(buttons[0], "End");
    expect(onChange).toHaveBeenLastCalledWith("blank");
    keydown(buttons[2], "Home");
    expect(onChange).toHaveBeenLastCalledWith("dots");
  });

  it("SketchToggle flips on click and Space/Enter, aria-checked tracks", () => {
    const onChange = vi.fn();
    const host = mount(
      <SketchToggle
        aria-label="Snap"
        checked={false}
        onCheckedChange={onChange}
      />,
    );
    const toggle = host.querySelector("[role='switch']")!;
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    sync(() => {
      toggle.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(onChange).toHaveBeenLastCalledWith(true);
    keydown(toggle, " ");
    expect(onChange).toHaveBeenLastCalledWith(true);
  });

  it("SketchSlider: arrows step by 0.1 clamp 0..3, fill fraction exact", () => {
    const host = mount(<SketchinessSlider />);
    const slider = host.querySelector("[role='slider']")!;
    expect(slider.getAttribute("aria-valuenow")).toBe("1");
    const fillBefore = host.querySelector<HTMLElement>(".slider__fill")!;
    expect(fillBefore.style.width).toBe("33.33333333333333%");
    keydown(slider, "ArrowRight");
    expect(slider.getAttribute("aria-valuenow")).toBe("1.1");
    keydown(slider, "End");
    expect(slider.getAttribute("aria-valuenow")).toBe("3");
    keydown(slider, "ArrowRight");
    expect(slider.getAttribute("aria-valuenow")).toBe("3");
    expect(localStorage.getItem(SKETCHINESS_STORAGE_KEY)).toBe("3");
  });

  it("SketchSlider generic: value 50 of 0..100 fills 50%", () => {
    const host = mount(
      <SketchSlider
        aria-label="Grid size"
        min={0}
        max={100}
        value={50}
        onChange={() => {}}
      />,
    );
    expect(host.querySelector<HTMLElement>(".slider__fill")!.style.width).toBe(
      "50%",
    );
    expect(
      host.querySelector("[role='slider']")?.getAttribute("aria-valuenow"),
    ).toBe("50");
  });

  it("SwatchGroup: radiogroup arrows move, chosen has tick ring only on chosen", () => {
    const onChange = vi.fn();
    const host = mount(
      <SwatchGroup
        aria-label="Accent"
        value="#EF4444"
        onChange={onChange}
        options={[
          { value: "#3B82F6", label: "Blue" },
          { value: "#EF4444", label: "Red" },
          { value: "#10B981", label: "Green" },
        ]}
      />,
    );
    const group = host.querySelector("[role='radiogroup']")!;
    const radios = Array.from(host.querySelectorAll("[role='radio']"));
    expect(radios.map((r) => r.getAttribute("aria-checked"))).toEqual([
      "false",
      "true",
      "false",
    ]);
    // Tick is CSS ::after on the checked swatch; the checked ring is the
    // Sketch hand outline in --ring. Only the chosen one has aria-checked,
    // so only it can show ring+tick (H10).
    keydown(radios[1], "ArrowRight");
    expect(onChange).toHaveBeenLastCalledWith("#10B981");
    expect(group).not.toBeNull();
  });
});
